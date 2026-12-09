import { Router } from 'express';
import { notFound, unauthorized } from '../errors.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { signOut } from '../http/sign-in.js';
import { parseInput } from '../schemas/common.js';
import { profileUpdateSchema } from '../schemas/profiles.js';
import { getAccount } from '../services/accounts.js';
import { getProfile, updateProfile } from '../services/users.js';

export const meRouter = Router();

// Everything under /me needs a signed-in user.
meRouter.use(requireAuth);

/** The signed-in user's account and profile. The front end calls this on page load. */
meRouter.get('/', async (req, res) => {
  const account = await getAccount(currentUserId(req));
  if (!account) {
    // The session points at a user that no longer exists: end it.
    await signOut(req, res);
    throw unauthorized();
  }
  res.json({ user: account });
});

/**
 * R2: change your own display name and/or bio. Send only what changes; an empty
 * bio clears it. There is no user id in the path, so there is no way to edit
 * someone else's profile.
 */
meRouter.patch('/profile', async (req, res) => {
  const me = currentUserId(req);
  const changes = parseInput(profileUpdateSchema, req.body);
  if (!(await updateProfile(me, changes))) throw notFound('Profile');

  const profile = await getProfile(me, me);
  if (!profile) throw notFound('Profile');
  res.json({ profile });
});