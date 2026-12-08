import { Router } from 'express';
import { AppError, unauthorized } from '../errors.js';
import { authRateLimiter } from '../http/rate-limit.js';
import { signIn, signOut } from '../http/sign-in.js';
import { loginSchema, registerSchema } from '../schemas/auth.js';
import { parseInput } from '../schemas/common.js';
import { authenticate, createAccount, getAccount } from '../services/accounts.js';

export const authRouter = Router();

/** R1: create an account and its profile, and sign the new user in. */
authRouter.post('/register', authRateLimiter, async (req, res) => {
    const input = parseInput(registerSchema, req.body);
    const userId = await createAccount(input);
    await signIn(req, userId);

    const account = await getAccount(userId);
    if (!account) throw unauthorized();
    res.status(201).json({ user: account });
});

/** R1: sign in with email and password. Every failure gets the same general answer. */
authRouter.post('/login', authRateLimiter, async (req, res) => {
    const { email, password } = parseInput(loginSchema, req.body);

    const userId = await authenticate(email, password);
    if (userId === null) {
    throw new AppError(401, 'invalid_credentials', 'Incorrect email or password');
    }
    await signIn(req, userId);

    const account = await getAccount(userId);
    if (!account) throw unauthorized();
    res.json({ user: account });
});

/** R1: sign out. Works whether or not the caller is signed in. */
authRouter.post('/logout', async (req, res) => {
    await signOut(req, res);
    res.status(204).end();
});