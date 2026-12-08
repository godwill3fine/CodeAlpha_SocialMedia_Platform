import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

/** Runs once before all tests: make sure the test database has the latest schema. */
export default async function setup(project: TestProject) {
    const url: string | undefined = project.config.env?.DATABASE_URL;
    if (!url) throw new Error('No test database URL configured');

    // Safety net: the tests delete every row, so refuse anything that is not a test database.
    const databaseName = new URL(url).pathname.replace(/^\//, '');
    if (!databaseName.endsWith('_test')) {
    throw new Error(
        `Refusing to run tests against "${databaseName}". ` +
        'Set TEST_DATABASE_URL in .env to a database whose name ends in _test.',
        );
    }

    const pool = new pg.Pool({ connectionString: url });
    try {
        await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
        } finally {
            await pool.end();
        }
    }