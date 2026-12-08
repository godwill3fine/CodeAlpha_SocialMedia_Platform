export const USERNAME_TAKEN = "This username is already taken";
export const EMAIL_TAKEN = "This email address is already registered";

/**
 * One error type for everything the API deliberately rejects.
 *
 * Every error response has the same JSON shape:
 *   { "error": { "code": "validation_error", "message": "...", "fields": { "email": "..." } } }
 * `fields` maps a field name to its message (R1 requires field-level messages).
 */
export class AppError extends Error {
    constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
    ) {
    super(message);
    this.name = 'AppError';
    }
}

export const unauthorized = (message = 'Please log in to continue') =>
    new AppError(401, 'unauthorized', message);

export const forbidden = (message = 'You are not allowed to do that') =>
    new AppError(403, 'forbidden', message);

export const notFound = (what = 'Resource') => new AppError(404, 'not_found', `${what} not found`);

export const validationFailed = (fields: Record<string, string>) =>
    new AppError(422, 'validation_error', 'Some fields need attention', fields);

export const conflict = (fields: Record<string, string>) =>
    new AppError(409, 'conflict', 'Some values are already in use', fields);

export const tooManyRequests = () =>
    new AppError(429, 'rate_limited', 'Too many attempts. Please try again later.');

// ---------------------------------------------------------------------------
// Postgres error mapping
// ---------------------------------------------------------------------------

interface PgErrorLike {
    code: string;
    constraint?: string;
}

/**
 * Drizzle wraps driver errors, so the Postgres error may be a few `cause`
 * links down. Walk the chain and return the first thing that looks like one.
 */
function findPgError(error: unknown): PgErrorLike | undefined {
    let current: unknown = error;
    for (let depth = 0; depth < 5 && current; depth++) {
    if (
        typeof current === 'object' &&
        'code' in current &&
        typeof current.code === 'string' &&
        current.code.length === 5
    ) {
        const constraint = 'constraint' in current ? current.constraint : undefined;
        return {
        code: current.code,
        constraint: typeof constraint === 'string' ? constraint : undefined,
        };
    }
    current = typeof current === 'object' && 'cause' in current ? current.cause : undefined;
    }
    return undefined;
}

const UNIQUE_VIOLATION = '23505';

/** Unique index name -> the field the user needs to fix and the message to show. */
const UNIQUE_CONSTRAINT_FIELDS: Record<string, { field: string; message: string }> = {
    users_username_lower_uq: { field: 'username', message: USERNAME_TAKEN },
    users_email_lower_uq: { field: 'email', message: EMAIL_TAKEN },
};

const FOREIGN_KEY_VIOLATION = '23503';

/** Foreign keys to posts: a violation means the post was deleted while the request ran. */
const POST_FOREIGN_KEYS = new Set([
  'comments_post_id_posts_post_id_fk',
  'likes_post_id_posts_post_id_fk',
]);

/**
 * Turn a Postgres constraint violation into the API error the client should see:
 *  - unique violation on username/email -> 409 with a field-level message
 *  - comment/like pointing at a post that was just deleted -> 404
 * Returns undefined for anything else.
 */
export function mapDatabaseError(error: unknown): AppError | undefined {
  const pgError = findPgError(error);
  if (!pgError?.constraint) return undefined;

  if (pgError.code === UNIQUE_VIOLATION) {
    const target = UNIQUE_CONSTRAINT_FIELDS[pgError.constraint];
    return target ? conflict({ [target.field]: target.message }) : undefined;
  }
  if (pgError.code === FOREIGN_KEY_VIOLATION && POST_FOREIGN_KEYS.has(pgError.constraint)) {
    return notFound('Post');
  }
  return undefined;
}