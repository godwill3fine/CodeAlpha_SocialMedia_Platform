import { Router } from 'express';
import { unauthorized } from '../errors.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { signOut } from '../http/sign-in.js';
import { getAccount } from '../services/accounts.js';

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