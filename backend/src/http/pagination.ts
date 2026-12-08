import { validationFailed } from '../errors.js';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

/** `?limit=` : a whole number from 1 to 50. Missing means 20. */
export function parseLimit(raw: unknown): number {
  if (raw === undefined) return DEFAULT_PAGE_SIZE;

  const invalid = validationFailed({
    limit: `Limit must be a whole number from 1 to ${MAX_PAGE_SIZE}`,
  });
  if (typeof raw !== 'string' || !/^\d{1,3}$/.test(raw)) throw invalid;

  const limit = Number(raw);
  if (limit < 1 || limit > MAX_PAGE_SIZE) throw invalid;
  return limit;
}

/**
 * Where the previous page ended: the last post's creation time and id.
 *
 * `createdAt` is kept as the exact text Postgres produced (microsecond
 * precision). A JavaScript Date only holds milliseconds, so rounding the time
 * through one would make posts created within the same millisecond skip or
 * repeat between pages.
 */
export interface PageCursor {
  createdAt: string;
  id: number;
}

// What Postgres prints for a timestamptz, for example 2026-12-08 07:15:06.123456+00
const TIMESTAMP_TEXT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;

/** The cursor is opaque to clients: they only hand back what the API gave them. */
export function encodeCursor(cursor: PageCursor): string {
  return Buffer.from(JSON.stringify([cursor.createdAt, cursor.id])).toString('base64url');
}

/** `?cursor=` : missing means the first page. Anything malformed is a 422. */
export function parseCursor(raw: unknown): PageCursor | undefined {
  if (raw === undefined) return undefined;

  const invalid = validationFailed({ cursor: 'Invalid cursor' });
  if (typeof raw !== 'string' || raw.length > 200) throw invalid;

  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === 2) {
      const [createdAt, id] = parsed;
      if (
        typeof createdAt === 'string' &&
        TIMESTAMP_TEXT.test(createdAt) &&
        Number.isSafeInteger(id) &&
        id > 0
      ) {
        return { createdAt, id };
      }
    }
  } catch {
    // Not base64 or not JSON: fall through to the error below.
  }
  throw invalid;
}