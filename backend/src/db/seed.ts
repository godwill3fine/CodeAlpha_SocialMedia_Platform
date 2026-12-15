/**
 * Fills the database with demo people and posts so the feed, profiles and infinite
 * scroll have something to show. Safe to run again: it does nothing if the demo
 * people already exist. Never runs when NODE_ENV is "production".
 *
 *   npm run db:seed
 *
 * Every demo account has the password in DEMO_PASSWORD below.
 */
import { eq } from 'drizzle-orm';
import { createAccount } from '../services/accounts.js';
import { db, pool } from './index.js';
import { comments, follows, likes, posts, profiles, users } from './schema.js';

const DEMO_PASSWORD = 'LincDemo123!';

const PEOPLE = [
  { username: 'ada_codes', displayName: 'Ada Codes', bio: 'Compilers, coffee and tiny side projects.' },
  { username: 'bongani', displayName: 'Bongani M.', bio: 'Football, photography, repeat.' },
  { username: 'chidi_k', displayName: 'Chidi K.', bio: 'Learning something new every day.' },
  { username: 'dina_draws', displayName: 'Dina Draws', bio: 'Sketchbook in one hand, snack in the other.' },
  { username: 'eli_runs', displayName: 'Eli Runs', bio: 'Slow miles, big views.' },
  { username: 'fatima_f', displayName: 'Fatima F.', bio: null },
];

const OPENERS = [
  'Just shipped something small and it feels great.',
  'Unpopular opinion: breakfast is the best meal.',
  'Morning walk, clear head, new idea.',
  'Reading a book I should have started a year ago.',
  'Trying a new recipe tonight. Wish me luck.',
  'Rain all day, perfect excuse to stay in and build things.',
  'Small win today: finally fixed that bug.',
  'Anyone else love the quiet before sunrise?',
  'Weekend plan: nothing at all, on purpose.',
  'Learned something new about CSS and now I cannot stop.',
  'Coffee number three. No regrets.',
  'Sketched this on the bus. Not bad for five minutes.',
];

const REPLIES = ['Love this!', 'Same here.', 'Great point.', 'Haha, so true.', 'Needed to hear that today.'];

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');

  const [existing] = await db.select({ id: users.userId }).from(users).where(eq(users.username, PEOPLE[0]!.username));
  if (existing) {
    console.log('Demo people already exist, nothing to do.');
    return;
  }

  const ids: number[] = [];
  for (const person of PEOPLE) {
    const id = await createAccount({
      username: person.username,
      email: `${person.username}@example.com`,
      password: DEMO_PASSWORD,
    });
    await db.update(profiles).set({ displayName: person.displayName, bio: person.bio }).where(eq(profiles.userId, id));
    ids.push(id);
  }

  // 60 posts spread over the last 30 days, oldest first.
  const now = Date.now();
  const postIds: number[] = [];
  for (let i = 0; i < 60; i += 1) {
    const [row] = await db
      .insert(posts)
      .values({
        userId: ids[i % ids.length]!,
        body: `${OPENERS[i % OPENERS.length]} (#${i + 1})`,
        createdAt: new Date(now - (60 - i) * 12 * 60 * 60 * 1000),
      })
      .returning({ id: posts.postId });
    postIds.push(row!.id);
  }

  for (const [i, postId] of postIds.entries()) {
    if (i % 2 === 0) {
      await db.insert(comments).values({ postId, userId: ids[(i + 1) % ids.length]!, body: REPLIES[i % REPLIES.length]! });
    }
    await db
      .insert(likes)
      .values(ids.filter((_, k) => (i + k) % 3 === 0).map((userId) => ({ postId, userId })))
      .onConflictDoNothing();
  }

  for (const a of ids) {
    for (const b of ids) {
      if (a !== b && (a + b) % 3 !== 0) await db.insert(follows).values({ followerId: a, followedId: b }).onConflictDoNothing();
    }
  }

  console.log(`Seeded ${PEOPLE.length} people and ${postIds.length} posts. Password for all: ${DEMO_PASSWORD}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void pool.end());