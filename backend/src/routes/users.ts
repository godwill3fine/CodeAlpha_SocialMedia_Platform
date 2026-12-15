import { Router } from 'express';
import { AppError, notFound } from '../errors.js';
import { parseCursor, parseLimit } from '../http/pagination.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { followUser, unfollowUser } from '../services/follows.js';
import { openConversation } from '../services/messages.js';
import { listPostsByAuthor } from '../services/posts.js';
import { findUserIdByUsername, getProfile } from '../services/users.js';

export const usersRouter = Router();

// Profiles are visible to signed-in users only (R2, R8).
usersRouter.use(requireAuth);

/** Turn the :username in the path into a user id, or a plain 404. */
async function resolveUser(raw: string): Promise<number> {
  // Anything that cannot be a username cannot match anyone.
  if (!/^[A-Za-z0-9_]{3,30}$/.test(raw)) throw notFound('User');
  const userId = await findUserIdByUsername(raw);
  if (userId === null) throw notFound('User');
  return userId;
}

/** R2: someone's profile, with counts and whether you follow them. */
usersRouter.get('/:username', async (req, res) => {
  const userId = await resolveUser(req.params.username);
  const profile = await getProfile(currentUserId(req), userId);
  if (!profile) throw notFound('User');
  res.json({ profile });
});

/** R2: that user's posts, newest first, one page per request. */
usersRouter.get('/:username/posts', async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cursor = parseCursor(req.query.cursor);
  const userId = await resolveUser(req.params.username);
  res.json(await listPostsByAuthor(currentUserId(req), userId, limit, cursor));
});

/** R7: follow a user. Repeating it changes nothing. */
usersRouter.put('/:username/follow', async (req, res) => {
  const targetId = await resolveUser(req.params.username);
  const me = currentUserId(req);
  if (targetId === me) {
    throw new AppError(400, 'cannot_follow_self', 'You cannot follow yourself');
  }
  res.json(await followUser(me, targetId));
});

/** R7: unfollow a user. Repeating it changes nothing. */
usersRouter.delete('/:username/follow', async (req, res) => {
  const targetId = await resolveUser(req.params.username);
  res.json(await unfollowUser(currentUserId(req), targetId));
});

/**
 * Start (or find) your chat with this user. Anyone can message anyone. The chat
 * stays out of the inbox until its first message. Repeating it changes nothing.
 */
usersRouter.put('/:username/conversation', async (req, res) => {
  const targetId = await resolveUser(req.params.username);
  const me = currentUserId(req);
  if (targetId === me) {
    throw new AppError(400, 'cannot_message_self', 'You cannot message yourself');
  }
  res.json({ conversation: await openConversation(me, targetId) });
});
