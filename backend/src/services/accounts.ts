import argon2 from 'argon2';
import { eq, or, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { profiles, users } from '../db/schema.js';
import { EMAIL_TAKEN, USERNAME_TAKEN, conflict } from '../errors.js';

/** What the API returns about an account. Ids are strings, as agreed for JSON. */
export interface Account {
    id: string;
    username: string;
    email: string;
    displayName: string;
    bio: string | null;
    photoUrl: string | null;
    createdAt: string;
}

interface AccountRow {
    userId: number;
    username: string;
    email: string;
    createdAt: Date;
    displayName: string;
    bio: string | null;
    photoUrl: string | null;
}

function toAccount(row: AccountRow): Account {
    return {
        id: String(row.userId),
        username: row.username,
        email: row.email,
        displayName: row.displayName,
        bio: row.bio,
        // The database stores the storage key; clients get the authenticated photo route.
        photoUrl: row.photoUrl ? `/api/photos/${row.photoUrl}` : null,
        createdAt: row.createdAt.toISOString(),
    };
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

/**
 * A real hash to compare against when the email is unknown, so "no such
 * email" takes as long as "wrong password" and cannot be told apart by timing.
 */
const dummyHash = hashPassword('not-a-real-password');

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function getAccount(userId: number): Promise<Account | null> {
    const [row] = await db
        .select({
            userId: users.userId,
            username: users.username,
            email: users.email,
            createdAt: users.createdAt,
            displayName: profiles.displayName,
            bio: profiles.bio,
            photoUrl: profiles.photoUrl,
    })
        .from(users)
        .innerJoin(profiles, eq(profiles.userId, users.userId))
        .where(eq(users.userId, userId))
        .limit(1);
    return row ? toAccount(row) : null;
}

/**
 * Create the user and their profile together. The display name starts as the
 * username. Returns the new user id.
 */
export async function createAccount(input: {
    username: string;
    email: string;
    password: string;
}): Promise<number> {
  // Friendly check first, so one response can name every field that needs attention (R1).
  // The unique indexes are the real guarantee: two requests racing past this check
  // still cannot both insert, and the error handler maps the loser to the same 409.
    const lowerUsername = input.username.toLowerCase();
    const lowerEmail = input.email.toLowerCase();
    const existing = await db
        .select({ username: users.username, email: users.email })
        .from(users)
        .where(
            or(
                sql`lower(${users.username}) = ${lowerUsername}`,
                sql`lower(${users.email}) = ${lowerEmail}`,
            ),
        );

    const taken: Record<string, string> = {};
        for (const row of existing) {
        if (row.username.toLowerCase() === lowerUsername) taken.username = USERNAME_TAKEN;
        if (row.email.toLowerCase() === lowerEmail) taken.email = EMAIL_TAKEN;
        }
        if (Object.keys(taken).length > 0) throw conflict(taken);

    const passwordHash = await hashPassword(input.password);

    return db.transaction(async (tx) => {
    const [user] = await tx
        .insert(users)
        .values({ username: input.username, email: input.email, passwordHash })
        .returning({ userId: users.userId });
    if (!user) throw new Error('Inserting the user returned no row');

    await tx.insert(profiles).values({ userId: user.userId, displayName: input.username });
    return user.userId;
    });
}

/** Check an email and password. Returns the user id, or null for any kind of failure. */
export async function authenticate(email: string, password: string): Promise<number | null> {
    const [row] = await db
        .select({ userId: users.userId, passwordHash: users.passwordHash })
        .from(users)
        .where(sql`lower(${users.email}) = ${email.toLowerCase()}`)
        .limit(1);

    const matches = await argon2.verify(row?.passwordHash ?? (await dummyHash), password);
    return row && matches ? row.userId : null;
}