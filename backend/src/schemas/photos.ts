import { z } from 'zod';

/**
 * `removePhoto` arrives as a real boolean in JSON and as the text "true" or
 * "false" in a multipart form.
 */
export const removePhotoSchema = z
  .union([z.boolean(), z.enum(['true', 'false'])], { error: 'removePhoto must be true or false' })
  .transform((value) => value === true || value === 'true');