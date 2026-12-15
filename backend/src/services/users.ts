import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { follows, posts, profiles, users } from '../db/schema.js';
import type { StoredPhoto } from './photos.js';

/** What the API returns for someone's profile. Never includes the email address. */
export interface ProfileJson {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  photoUrl: string | null;
  createdAt: string;
  postCount: number;
  followerCount: number;
  followingCount: number;
  /** True when the viewer is looking at their own profile. */
  isMe: boolean;
  followedByMe: boolean;
}

/** The user id for a username, ignoring letter case. Null when nobody has it. */
export async function findUserIdByUsername(username: string): Promise<number | null> {
  const [row] = await db
    .select({ userId: users.userId })
    .from(users)
    .where(sql`lower(${users.username}) = ${username.toLowerCase()}`)
    .limit(1);
  return row ? row.userId : null;
}

export async function getProfile(viewerId: number, userId: number): Promise<ProfileJson | null> {
  const [row] = await db
    .select({
      userId: users.userId,
      username: users.username,
      displayName: profiles.displayName,
      bio: profiles.bio,
      photoUrl: profiles.photoUrl,
      createdAt: users.createdAt,
      postCount: sql<number>`(select count(*)::int from ${posts} where ${posts.userId} = ${users.userId})`,
      followerCount: sql<number>`(select count(*)::int from ${follows} where ${follows.followedId} = ${users.userId})`,
      followingCount: sql<number>`(select count(*)::int from ${follows} where ${follows.followerId} = ${users.userId})`,
      followedByMe: sql<boolean>`exists (select 1 from ${follows} where ${follows.followerId} = ${viewerId} and ${follows.followedId} = ${users.userId})`,
    })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.userId))
    .where(eq(users.userId, userId))
    .limit(1);
  if (!row) return null;

  return {
    id: String(row.userId),
    username: row.username,
    displayName: row.displayName,
    bio: row.bio,
    photoUrl: row.photoUrl ? `/api/photos/${row.photoUrl}` : null,
    createdAt: row.createdAt.toISOString(),
    postCount: row.postCount,
    followerCount: row.followerCount,
    followingCount: row.followingCount,
    isMe: row.userId === viewerId,
    followedByMe: row.followedByMe,
  };
}

/**
 * Change only the fields that were sent. For the photo, a StoredPhoto replaces
 * it, null removes it and undefined keeps it. Returns null when the profile does
 * not exist, otherwise the key of the file that is no longer used (or null).
 */
export async function updateProfile(
  userId: number,
  changes: {
    displayName?: string | undefined;
    bio?: string | null | undefined;
    photo?: StoredPhoto | null | undefined;
  },
): Promise<{ replacedPhotoKey: string | null } | null> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ photoUrl: profiles.photoUrl })
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .for('update');
    if (!current) return null;

    const values: Partial<typeof profiles.$inferInsert> = {};
    if (changes.displayName !== undefined) values.displayName = changes.displayName;
    if (changes.bio !== undefined) values.bio = changes.bio === '' ? null : changes.bio;
    if (changes.photo === null) {
      values.photoUrl = null;
      values.photoContentType = null;
    } else if (changes.photo) {
      values.photoUrl = changes.photo.key;
      values.photoContentType = changes.photo.contentType;
    }
    if (Object.keys(values).length > 0) {
      await tx.update(profiles).set(values).where(eq(profiles.userId, userId));
    }

    return { replacedPhotoKey: changes.photo === undefined ? null : current.photoUrl };
  });
}