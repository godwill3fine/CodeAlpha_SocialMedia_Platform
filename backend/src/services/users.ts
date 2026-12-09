import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { follows, posts, profiles, users } from '../db/schema.js';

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

/** Change only the fields that were sent. Returns false when the profile does not exist. */
export async function updateProfile(
  userId: number,
  changes: { displayName?: string | undefined; bio?: string | null | undefined },
): Promise<boolean> {
  const values: { displayName?: string; bio?: string | null } = {};
  if (changes.displayName !== undefined) values.displayName = changes.displayName;
  if (changes.bio !== undefined) values.bio = changes.bio === '' ? null : changes.bio;

  const updated = await db
    .update(profiles)
    .set(values)
    .where(eq(profiles.userId, userId))
    .returning({ userId: profiles.userId });
  return updated.length > 0;
}