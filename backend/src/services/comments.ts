import { asc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { comments, profiles, users } from '../db/schema.js';
import { type PageCursor, encodeCursor } from '../http/pagination.js';

/** What the API returns for a comment. Ids are strings, as agreed for JSON. */
export interface CommentJson {
  id: string;
  postId: string;
  text: string;
  createdAt: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    photoUrl: string | null;
  };
}

export interface CommentPage {
  items: CommentJson[];
  /** Pass this as ?cursor= to get the next page. Null on the last page. */
  nextCursor: string | null;
}

const photoPath = (key: string | null) => (key ? `/api/photos/${key}` : null);

function baseQuery() {
  return db
    .select({
      commentId: comments.commentId,
      postId: comments.postId,
      text: comments.body,
      createdAt: comments.createdAt,
      // Exact text of the timestamp, for the cursor (a Date would drop microseconds).
      createdAtExact: sql<string>`${comments.createdAt}::text`,
      authorId: users.userId,
      authorUsername: users.username,
      authorDisplayName: profiles.displayName,
      authorPhotoUrl: profiles.photoUrl,
    })
    .from(comments)
    .innerJoin(users, eq(users.userId, comments.userId))
    .innerJoin(profiles, eq(profiles.userId, comments.userId));
}

/** Oldest first, like a conversation. The comment id breaks ties. */
function selectComments(where: ReturnType<typeof sql> | undefined, limit: number) {
  return baseQuery()
    .where(where)
    .orderBy(asc(comments.createdAt), asc(comments.commentId))
    .limit(limit);
}

type CommentRow = Awaited<ReturnType<typeof selectComments>>[number];

function toCommentJson(row: CommentRow): CommentJson {
  return {
    id: String(row.commentId),
    postId: String(row.postId),
    text: row.text,
    createdAt: row.createdAt.toISOString(),
    author: {
      id: String(row.authorId),
      username: row.authorUsername,
      displayName: row.authorDisplayName,
      photoUrl: photoPath(row.authorPhotoUrl),
    },
  };
}

/**
 * The comments on one post, oldest first, one page at a time (R5).
 * Same cursor idea as the feed, in the other direction: "comments after the
 * last one you saw", so a comment added meanwhile never shifts the next page.
 */
export async function listComments(
  postId: number,
  limit: number,
  cursor?: PageCursor,
): Promise<CommentPage> {
  const onThisPost = eq(comments.postId, postId);
  const where = cursor
    ? sql`${onThisPost} and (${comments.createdAt}, ${comments.commentId}) > (${cursor.createdAt}::timestamptz, ${cursor.id})`
    : onThisPost;

  const rows = await selectComments(where, limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.map(toCommentJson),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ createdAt: last.createdAtExact, id: last.commentId })
        : null,
  };
}

export async function getComment(commentId: number): Promise<CommentJson | null> {
  const [row] = await selectComments(eq(comments.commentId, commentId), 1);
  return row ? toCommentJson(row) : null;
}

/**
 * If the post was deleted a moment ago, the database refuses the insert and the
 * error handler turns that into a 404 (see mapDatabaseError).
 */
export async function createComment(
  postId: number,
  userId: number,
  text: string,
): Promise<CommentJson> {
  const [created] = await db
    .insert(comments)
    .values({ postId, userId, body: text })
    .returning({ commentId: comments.commentId });
  if (!created) throw new Error('Inserting the comment returned no row');

  const comment = await getComment(created.commentId);
  if (!comment) throw new Error('The new comment could not be read back');
  return comment;
}

/** The comment author's user id, or null when the comment does not exist. */
export async function findCommentOwner(commentId: number): Promise<number | null> {
  const [row] = await db
    .select({ userId: comments.userId })
    .from(comments)
    .where(eq(comments.commentId, commentId))
    .limit(1);
  return row ? row.userId : null;
}

/** Returns false when it was already gone. */
export async function deleteComment(commentId: number): Promise<boolean> {
  const deleted = await db
    .delete(comments)
    .where(eq(comments.commentId, commentId))
    .returning({ commentId: comments.commentId });
  return deleted.length > 0;
}