import { z } from 'zod';
import { LIMITS, displayNameSchema } from './common.js';

/**
 * Optional bio on an update. Unlike the shared bio schema, a missing field stays
 * missing ("leave it alone"). An empty string or null clears the bio.
 */
const bioUpdateSchema = z
  .string({ error: 'Bio must be text' })
  .trim()
  .refine(
    (value) => Array.from(value).length <= LIMITS.bioMax,
    `Bio must be ${LIMITS.bioMax} characters or fewer`,
  )
  .nullable();

/**
 * Body of PATCH /me/profile. Send only what changes. Photos are added in a later step.
 */
export const profileUpdateSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    bio: bioUpdateSchema.optional(),
  })
  .refine((value) => value.displayName !== undefined || value.bio !== undefined, {
    message: 'Provide a display name or a bio to update',
    path: ['displayName'],
  });