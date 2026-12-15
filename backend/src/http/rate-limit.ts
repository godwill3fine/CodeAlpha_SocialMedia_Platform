import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { tooManyRequests } from '../errors.js';

/**
 * Limits guessing on register and login: 10 attempts per 15 minutes per IP.
 * Mount it on those two routes only. It is switched off in tests so that
 * repeated test logins do not trip it.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => config.NODE_ENV === 'test',
  handler: (_req, _res, next) => next(tooManyRequests()),
});

/**
 * Limits message sending: 30 messages per minute per signed-in user. Mount it
 * after `requireAuth`. Switched off in tests, like the auth limiter.
 */
export const messageRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => String(req.session.userId ?? 'anonymous'),
  skip: () => config.NODE_ENV === 'test',
  handler: (_req, _res, next) => next(tooManyRequests()),
});
