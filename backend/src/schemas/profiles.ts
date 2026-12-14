import { z } from 'zod';
import { LIMITS, displayNameSchema } from './common.js';
import { removePhotoSchema } from './photos.js';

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
 * Text part of PATCH /me/profile. Send only what changes. A new photo travels as
 * a multipart file; `removePhoto` drops the current one. The route checks that
 * at least one of the four was sent.
 */
export const profileUpdateSchema = z.object({
  displayName: displayNameSchema.optional(),
  bio: bioUpdateSchema.optional(),
  removePhoto: removePhotoSchema.optional(),
});