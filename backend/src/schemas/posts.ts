import { z } from 'zod';
import { postTextSchema } from './common.js';

/** Body of POST /posts and PATCH /posts/:id. Photos are added in a later step. */
export const postInputSchema = z.object({
    text: postTextSchema,
});