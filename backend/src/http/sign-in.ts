import type { Request, Response } from 'express';
import { SESSION_COOKIE_NAME, sessionCookieOptions } from './session.js';

/**
 * Start a signed-in session for a user.
 *
 * The session id is regenerated first, so an id that existed before login
 * (session fixation) is never reused for the signed-in user.
 */
export function signIn(req: Request, userId: number): Promise<void> {
    return new Promise((resolve, reject) => {
    req.session.regenerate((regenerateError) => {
        if (regenerateError) {
        reject(regenerateError);
        return;
        }
        req.session.userId = userId;
      // Save now so the session row exists before the response (and the cookie) go out.
        req.session.save((saveError) => (saveError ? reject(saveError) : resolve()));
    });
    });
}

/** End the session: delete it from the store and clear the cookie. Safe to call when signed out. */
export function signOut(req: Request, res: Response): Promise<void> {
    return new Promise((resolve, reject) => {
    req.session.destroy((error) => {
        if (error) {
        reject(error);
        return;
        }
        res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions);
        resolve();
    });
    });
}