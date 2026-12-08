import { z } from 'zod';
import { emailSchema, passwordSchema, usernameSchema } from './common.js';

export const registerSchema = z.object({
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
});

/**
 * Login only checks that both fields are filled in. It deliberately does not
 * check the email format or password length: a wrong guess must get the same
 * general "incorrect email or password" answer as any other wrong guess.
 */
export const loginSchema = z.object({
    email: z
        .string({ error: 'Email address is required' })
        .trim()
        .min(1, 'Email address is required'),
    password: z.string({ error: 'Password is required' }).min(1, 'Password is required'),
});

export type RegisterInput = z.output<typeof registerSchema>;