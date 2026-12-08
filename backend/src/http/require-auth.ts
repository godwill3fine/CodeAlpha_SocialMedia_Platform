import type { Request, RequestHandler } from 'express';
import { unauthorized } from '../errors.js';

/**
 * Every endpoint except register and login uses this (R8). Authorization is
 * enforced here on the server, never only by hiding controls in the UI.
 */
export const requireAuth: RequestHandler = (req, _res, next) => {
    if (!req.session.userId) {
    next(unauthorized());
    return;
    }
    next();
};

/** The signed-in user's id. Call only after `requireAuth`. */
export function currentUserId(req: Request): number {
    const userId = req.session.userId;
    if (userId === undefined) throw unauthorized();
    return userId;
}