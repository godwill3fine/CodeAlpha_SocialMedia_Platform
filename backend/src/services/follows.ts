import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { follows } from '../db/schema.js';

export interface FollowState {
  following: boolean;
  /** How many people follow the user who was (un)followed. */
  followerCount: number;
  /** How many people that user follows. */
  followingCount: number;
}

async function readCounts(userId: number) {
  const [row] = await db
    .select({
      followerCount: sql<number>`(select count(*)::int from ${follows} where ${follows.followedId} = ${userId})`,
      followingCount: sql<number>`(select count(*)::int from ${follows} where ${follows.followerId} = ${userId})`,
    })
    .from(sql`(select 1) as one`);
  return { followerCount: row?.followerCount ?? 0, followingCount: row?.followingCount ?? 0 };
}

/**
 * Follow someone (R7). Safe to repeat: the (follower, followed) primary key plus
 * ON CONFLICT DO NOTHING leaves exactly one row, even for simultaneous requests.
 * The caller rejects self-follows; the follows_no_self constraint is the backstop.
 */
export async function followUser(followerId: number, followedId: number): Promise<FollowState> {
  await db.insert(follows).values({ followerId, followedId }).onConflictDoNothing();
  return { following: true, ...(await readCounts(followedId)) };
}

/** Stop following. Also safe to repeat. */
export async function unfollowUser(followerId: number, followedId: number): Promise<FollowState> {
  await db
    .delete(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followedId, followedId)));
  return { following: false, ...(await readCounts(followedId)) };
}