import type { RequestHandler } from 'express';
import { config } from '../config.js';
import { forbidden } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defense for a same-origin app: sessions use SameSite=Lax cookies, and
 * on top of that every state-changing request that carries an Origin header
 * must come from the front end's origin.
 *
 * Browsers always send Origin on cross-site POST/PUT/PATCH/DELETE, so a missing
 * header means a non-browser client (curl, tests), which has no ambient cookies
 * to abuse.
 */
export const originCheck: RequestHandler = (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
    next();
    return;
    }
    const origin = req.get('origin');
    if (origin && origin !== config.APP_ORIGIN) {
    next(forbidden('Request origin is not allowed'));
    return;
    }
    next();
};