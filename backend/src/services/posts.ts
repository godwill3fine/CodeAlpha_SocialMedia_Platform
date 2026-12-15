import { desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { comments, likes, posts, profiles, users } from '../db/schema.js';
import { type PageCursor, encodeCursor } from '../http/pagination.js';
import type { StoredPhoto } from './photos.js';

/** What the API returns for a post. Ids are strings, as agreed for JSON. */
export interface PostJson {
  id: string;
  text: string;
  photoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  /** True once the post has been edited, so the UI can show an "edited" label. */
  edited: boolean;
  author: {
    id: string;
    username: string;
    displayName: string;
    photoUrl: string | null;
  };
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
}

export interface PostPage {
  items: PostJson[];
  /** Pass this as ?cursor= to get the next page. Null on the last page. */
  nextCursor: string | null;
}

const photoPath = (key: string | null) => (key ? `/api/photos/${key}` : null);

// ---------------------------------------------------------------------------
// One query shape for every place a post is shown (feed, detail, after edit):
// the post, its author, the like and comment counts, and whether the viewer liked it.
// ---------------------------------------------------------------------------

function baseQuery(viewerId: number) {
  return db
    .select({
      postId: posts.postId,
      text: posts.body,
      photoUrl: posts.photoUrl,
      createdAt: posts.createdAt,
      // Exact text of the timestamp, for the cursor (a Date would drop microseconds).
      createdAtExact: sql<string>`${posts.createdAt}::text`,
      updatedAt: posts.updatedAt,
      authorId: users.userId,
      authorUsername: users.username,
      authorDisplayName: profiles.displayName,
      authorPhotoUrl: profiles.photoUrl,
      likeCount: sql<number>`(select count(*)::int from ${likes} where ${likes.postId} = ${posts.postId})`,
      commentCount: sql<number>`(select count(*)::int from ${comments} where ${comments.postId} = ${posts.postId})`,
      likedByMe: sql<boolean>`exists (select 1 from ${likes} where ${likes.postId} = ${posts.postId} and ${likes.userId} = ${viewerId})`,
    })
    .from(posts)
    .innerJoin(users, eq(users.userId, posts.userId))
    .innerJoin(profiles, eq(profiles.userId, posts.userId));
}

/** Newest first. The post id breaks ties, so the order is always the same. */
function selectPosts(viewerId: number, where: ReturnType<typeof sql> | undefined, limit: number) {
  return baseQuery(viewerId)
    .where(where)
    .orderBy(desc(posts.createdAt), desc(posts.postId))
    .limit(limit);
}

type PostRow = Awaited<ReturnType<typeof selectPosts>>[number];

function toPostJson(row: PostRow): PostJson {
  return {
    id: String(row.postId),
    text: row.text,
    photoUrl: photoPath(row.photoUrl),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    edited: row.updatedAt.getTime() > row.createdAt.getTime(),
    author: {
      id: String(row.authorId),
      username: row.authorUsername,
      displayName: row.authorDisplayName,
      photoUrl: photoPath(row.authorPhotoUrl),
    },
    likeCount: row.likeCount,
    commentCount: row.commentCount,
    likedByMe: row.likedByMe,
  };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * Newest first, one page. Paging is by cursor, not by offset: "posts older than
 * the last one you saw". A post published while someone scrolls therefore never
 * shifts, repeats or skips anything on the next page. We ask for one extra row
 * to learn whether another page exists.
 */
async function listPage(
  viewerId: number,
  limit: number,
  cursor: PageCursor | undefined,
  authorId: number | undefined,
): Promise<PostPage> {
  const conditions = [];
  if (authorId !== undefined) conditions.push(sql`${posts.userId} = ${authorId}`);
  if (cursor) {
    conditions.push(
      sql`(${posts.createdAt}, ${posts.postId}) < (${cursor.createdAt}::timestamptz, ${cursor.id})`,
    );
  }
  const where = conditions.length > 0 ? sql.join(conditions, sql` and `) : undefined;

  const rows = await selectPosts(viewerId, where, limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.map(toPostJson),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ createdAt: last.createdAtExact, id: last.postId })
        : null,
  };
}

/** The global feed (R4): everyone's posts. */
export function listFeed(
  viewerId: number,
  limit: number,
  cursor?: PageCursor,
): Promise<PostPage> {
  return listPage(viewerId, limit, cursor, undefined);
}

/** One user's posts for their profile (R2), in the same order and paging as the feed. */
export function listPostsByAuthor(
  viewerId: number,
  authorId: number,
  limit: number,
  cursor?: PageCursor,
): Promise<PostPage> {
  return listPage(viewerId, limit, cursor, authorId);
}

export async function getPost(viewerId: number, postId: number): Promise<PostJson | null> {
  const [row] = await selectPosts(viewerId, eq(posts.postId, postId), 1);
  return row ? toPostJson(row) : null;
}

/** The author's user id, or null when the post does not exist. */
export async function findPostOwner(postId: number): Promise<number | null> {
  const [row] = await db
    .select({ userId: posts.userId })
    .from(posts)
    .where(eq(posts.postId, postId))
    .limit(1);
  return row ? row.userId : null;
}


// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export async function createPost(
  userId: number,
  text: string,
  photo?: StoredPhoto,
): Promise<PostJson> {
  const [created] = await db
    .insert(posts)
    .values({
      userId,
      body: text,
      photoUrl: photo?.key ?? null,
      photoContentType: photo?.contentType ?? null,
    })
    .returning({ postId: posts.postId });
  if (!created) throw new Error('Inserting the post returned no row');

  const post = await getPost(userId, created.postId);
  if (!post) throw new Error('The new post could not be read back');
  return post;
}

/**
 * Change the text and, optionally, the photo: a StoredPhoto replaces it, null
 * removes it, undefined keeps it. Returns null when the post no longer exists,
 * otherwise the key of the file that is no longer used (so the caller can delete
 * it), or null when no file was replaced or removed.
 */
export async function updatePost(
  postId: number,
  text: string,
  photo: StoredPhoto | null | undefined,
): Promise<{ replacedPhotoKey: string | null } | null> {
  return db.transaction(async (tx) => {
    // Lock the row so two edits at once cannot both claim the same old file.
    const [current] = await tx
      .select({ photoUrl: posts.photoUrl })
      .from(posts)
      .where(eq(posts.postId, postId))
      .for('update');
    if (!current) return null;

    const values: Partial<typeof posts.$inferInsert> = { body: text };
    if (photo === null) {
      values.photoUrl = null;
      values.photoContentType = null;
    } else if (photo) {
      values.photoUrl = photo.key;
      values.photoContentType = photo.contentType;
    }
    await tx
      .update(posts)
      .set({ ...values, updatedAt: sql`now()` })
      .where(eq(posts.postId, postId));

    return { replacedPhotoKey: photo === undefined ? null : current.photoUrl };
  });
}

/**
 * Comments and likes go with it (ON DELETE CASCADE). Returns null when it was
 * already gone, otherwise the key of its photo file so the caller can delete it.
 */
export async function deletePost(postId: number): Promise<{ photoKey: string | null } | null> {
  const [deleted] = await db
    .delete(posts)
    .where(eq(posts.postId, postId))
    .returning({ photoUrl: posts.photoUrl });
  return deleted ? { photoKey: deleted.photoUrl } : null;
}



