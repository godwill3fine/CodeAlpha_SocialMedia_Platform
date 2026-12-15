import { z } from 'zod';
import { postTextSchema } from './common.js';
import { removePhotoSchema } from './photos.js';

/** Text part of POST /posts. The optional photo travels as a multipart file. */
export const postInputSchema = z.object({
  text: postTextSchema,
});

/** Text part of PATCH /posts/:id. Add `removePhoto` to drop the current photo. */
export const postEditSchema = z.object({
  text: postTextSchema,
  removePhoto: removePhotoSchema.optional(),
});