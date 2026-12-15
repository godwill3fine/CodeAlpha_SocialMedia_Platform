import { z } from 'zod';
import { LIMITS, boundedText } from './common.js';

export const messageTextSchema = boundedText(LIMITS.messageMax, 'Message');

/** Body of POST /conversations/:id/messages. */
export const messageInputSchema = z.object({
  text: messageTextSchema,
});
