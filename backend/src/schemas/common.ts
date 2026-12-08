import { z } from 'zod';
import { validationFailed } from '../errors.js';

/**
 * Field limits for the MVP. These mirror the constraints in the database.
 * Lengths count Unicode code points (what Postgres counts), so an emoji counts as one.
 */
export const LIMITS = {
  usernameMin: 3,
  usernameMax: 30,
  emailMax: 254,
  passwordMin: 8,
  passwordMax: 128,
  displayNameMax: 50,
  bioMax: 300,
  postMax: 2000,
  commentMax: 1000,
} as const;

const codePoints = (value: string) => Array.from(value).length;

/** Trimmed text with at least one character and at most `max` code points. */
export const boundedText = (max: number, label = 'This field') =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} cannot be blank`)
    .refine((value) => codePoints(value) <= max, `${label} must be ${max} characters or fewer`);

// Each schema lists the "required" check first, so a blank field reports
// "required" and not a confusing format message.

export const usernameSchema = z
  .string({ error: 'Username is required' })
  .trim()
  .min(1, 'Username is required')
  .regex(/^[A-Za-z0-9_]+$/, 'Username can only contain letters, numbers and underscores')
  .min(LIMITS.usernameMin, `Username must be at least ${LIMITS.usernameMin} characters`)
  .max(LIMITS.usernameMax, `Username must be ${LIMITS.usernameMax} characters or fewer`);

export const emailSchema = z
  .string({ error: 'Email address is required' })
  .trim()
  .min(1, 'Email address is required')
  .max(LIMITS.emailMax, 'Email address is too long')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string({ error: 'Password is required' })
  .min(1, 'Password is required')
  .min(LIMITS.passwordMin, `Password must be at least ${LIMITS.passwordMin} characters`)
  .max(LIMITS.passwordMax, `Password must be ${LIMITS.passwordMax} characters or fewer`);

export const displayNameSchema = boundedText(LIMITS.displayNameMax, 'Display name');

/** Optional bio: empty or missing becomes null. */
export const bioSchema = z
    .string()
    .trim()
    .refine(
    (value) => codePoints(value) <= LIMITS.bioMax,
    `Bio must be ${LIMITS.bioMax} characters or fewer`,
    )
    .nullish()
    .transform((value) => (value ? value : null));

export const postTextSchema = boundedText(LIMITS.postMax, 'Post');
export const commentTextSchema = boundedText(LIMITS.commentMax, 'Comment');

// ---------------------------------------------------------------------------
// Parsing helper: the one place that turns Zod issues into the API's error shape.
// ---------------------------------------------------------------------------

export function fieldErrors(error: z.ZodError): Record<string, string> {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_';
    // Keep the first message per field.
    fields[key] ??= issue.message;
    }
    return fields;
}

/** Validate request input. Throws a 422 with field-level messages on failure. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
    const result = schema.safeParse(input ?? {});
    if (!result.success) throw validationFailed(fieldErrors(result.error));
    return result.data;
}