import { z } from 'zod';

const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    SESSION_SECRET: z.string().min(32),
    UPLOAD_DIR: z.string().default('./uploads'),
    APP_ORIGIN: z.url().default('http://localhost:5173'),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
    console.error('Invalid environment:', result.error.issues);
    process.exit(1);
}
export const config = result.data;
