import connectPgSimple from 'connect-pg-simple';
import session from 'express-session';
import { config } from '../config.js';
import { pool } from '../db/index.js';

declare module 'express-session' {
    interface SessionData {
    userId?: number;
    }
}

const PgStore = connectPgSimple(session);

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const SESSION_COOKIE_NAME = 'sid';

/**
 * - httpOnly: scripts cannot read the cookie.
 * - SameSite=Lax: not sent on cross-site POSTs (first line of CSRF defence).
 * - secure: HTTPS only in production.
 */
export const sessionCookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
} as const;

/** Cookie sessions stored in Postgres. `rolling` slides the 7-day expiry while the user is active. */
export const sessionMiddleware = session({
    name: SESSION_COOKIE_NAME,
    secret: config.SESSION_SECRET,
    store: new PgStore({ pool, tableName: 'session', createTableIfMissing: true }),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { ...sessionCookieOptions, maxAge: SEVEN_DAYS_MS },
});