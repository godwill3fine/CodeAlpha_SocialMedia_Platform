import { z } from 'zod';
import { commentTextSchema } from './common.js';

/** Body of POST /posts/:id/comments. */
export const commentInputSchema = z.object({
    text: commentTextSchema,
});