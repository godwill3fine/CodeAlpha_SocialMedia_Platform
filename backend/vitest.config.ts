import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

// Read backend/.env so TEST_DATABASE_URL can live there next to the other settings.
const env = loadEnv('test', process.cwd(), '');

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        globalSetup: ['tests/global-setup.ts'],
        // Test files share one database, so run them one after another.
        fileParallelism: false,
        env: {
        NODE_ENV: 'test',
        SESSION_SECRET: 'test-secret-test-secret-test-secret-1234',
        // Tests empty tables, so they must never use DATABASE_URL. Only TEST_DATABASE_URL.
        DATABASE_URL: env.TEST_DATABASE_URL ?? 'postgres://social:social@localhost:5432/social_test',
        UPLOAD_DIR: './uploads-test',
        APP_ORIGIN: 'http://localhost:5173',
        },
    },
});