import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { likes } from '../db/schema.js';

export interface LikeState {
  liked: boolean;
  likeCount: number;
}

async function countLikes(postId: number): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(likes)
    .where(eq(likes.postId, postId));
  return row?.count ?? 0;
}

/**
 * Like a post (R6). Safe to repeat: the (user, post) primary key plus
 * ON CONFLICT DO NOTHING means a second like, or two at the same instant,
 * leaves exactly one row. If the post was deleted a moment ago the database
 * refuses the insert and the error handler turns that into a 404.
 */
export async function likePost(postId: number, userId: number): Promise<LikeState> {
  await db.insert(likes).values({ postId, userId }).onConflictDoNothing();
  return { liked: true, likeCount: await countLikes(postId) };
}

/** Remove the like. Also safe to repeat. */
export async function unlikePost(postId: number, userId: number): Promise<LikeState> {
  await db.delete(likes).where(and(eq(likes.postId, postId), eq(likes.userId, userId)));
  return { liked: false, likeCount: await countLikes(postId) };
}