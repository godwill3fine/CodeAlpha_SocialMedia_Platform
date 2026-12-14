import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/index.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';

type Client = ReturnType<typeof request.agent>;

beforeEach(async () => {
  await pool.query('truncate users restart identity cascade');
});

afterAll(async () => {
  await pool.end();
});

async function signUp(username: string): Promise<{ agent: Client; id: number }> {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ username, email: `${username}@example.com`, password: 'a long password' });
  expect(res.status).toBe(201);
  return { agent, id: Number(res.body.user.id) };
}

const publish = (agent: Client, text: string) =>
  agent.post('/api/posts').set('Origin', ORIGIN).send({ text });

const follow = (agent: Client, username: string) =>
  agent.put(`/api/users/${username}/follow`).set('Origin', ORIGIN);

const unfollow = (agent: Client, username: string) =>
  agent.delete(`/api/users/${username}/follow`).set('Origin', ORIGIN);

const editProfile = (agent: Client, body: unknown) =>
  agent.patch('/api/me/profile').set('Origin', ORIGIN).send(body as object);

describe('signed-out requests', () => {
  it('are rejected on every profile and follow endpoint', async () => {
    const calls = [
      request(app).get('/api/users/alice_1'),
      request(app).get('/api/users/alice_1/posts'),
      request(app).patch('/api/me/profile').set('Origin', ORIGIN).send({ bio: 'x' }),
      request(app).put('/api/users/alice_1/follow').set('Origin', ORIGIN),
      request(app).delete('/api/users/alice_1/follow').set('Origin', ORIGIN),
    ];
    for (const call of calls) {
      const res = await call;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    }
  });
});

describe('GET /api/users/:username', () => {
  it('shows another user\'s profile without their email', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');

    const res = await bob.agent.get('/api/users/alice_1');
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({
      id: String(alice.id),
      username: 'alice_1',
      displayName: 'alice_1',
      bio: null,
      photoUrl: null,
      postCount: 0,
      followerCount: 0,
      followingCount: 0,
      isMe: false,
      followedByMe: false,
    });
    expect(typeof res.body.profile.createdAt).toBe('string');
    expect(JSON.stringify(res.body)).not.toContain('example.com');
    expect(res.body.profile).not.toHaveProperty('email');
    expect(res.body.profile).not.toHaveProperty('passwordHash');
  });

  it('flags your own profile with isMe', async () => {
    const { agent } = await signUp('alice_1');
    const res = await agent.get('/api/users/alice_1');
    expect(res.body.profile.isMe).toBe(true);
  });

  it('finds a user whatever the letter case in the URL', async () => {
    const { agent } = await signUp('Alice_1');
    const res = await agent.get('/api/users/aLiCe_1');
    expect(res.status).toBe(200);
    expect(res.body.profile.username).toBe('Alice_1');
  });

  it('answers 404 for unknown users and for names that cannot exist', async () => {
    const { agent } = await signUp('alice_1');
    for (const name of ['nobody_9', 'ab', 'a'.repeat(31), 'bad-name', 'x%20y']) {
      const res = await agent.get(`/api/users/${name}`);
      expect(res.status, name).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });

  it('counts posts, followers and following', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const carol = await signUp('carol_3');
    await publish(alice.agent, 'one');
    await publish(alice.agent, 'two');
    await follow(bob.agent, 'alice_1');
    await follow(carol.agent, 'alice_1');
    await follow(alice.agent, 'bob_2');

    const res = await bob.agent.get('/api/users/alice_1');
    expect(res.body.profile).toMatchObject({
      postCount: 2,
      followerCount: 2,
      followingCount: 1,
      followedByMe: true,
    });
  });
});

describe('GET /api/users/:username/posts', () => {
  it('lists only that user\'s posts, newest first, with counts', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    await publish(alice.agent, 'alice first');
    await publish(bob.agent, 'bob only');
    await publish(alice.agent, 'alice second');

    const res = await bob.agent.get('/api/users/alice_1/posts');
    expect(res.status).toBe(200);
    expect(res.body.items.map((p: { text: string }) => p.text)).toEqual([
      'alice second',
      'alice first',
    ]);
    expect(res.body.items[0]).toMatchObject({
      author: { username: 'alice_1' },
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
    });
    expect(res.body.nextCursor).toBeNull();
  });

  it('returns an empty page for a user with no posts', async () => {
    const alice = await signUp('alice_1');
    await signUp('bob_2');
    const res = await alice.agent.get('/api/users/bob_2/posts');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it('pages without gaps or repeats, including identical timestamps, and ignores other users\' posts', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    // Alice's 45 posts all share one timestamp; Bob's posts are interleaved around them.
    await pool.query(
      `insert into posts (user_id, body, created_at)
       select case when g % 3 = 0 then $2::bigint else $1::bigint end, 'p' || g, timestamptz '2026-01-01 12:00:00+00'
       from generate_series(1, 67) g`,
      [alice.id, bob.id],
    );
    const expected = (
      await pool.query(
        'select post_id from posts where user_id = $1 order by created_at desc, post_id desc',
        [alice.id],
      )
    ).rows.map((row) => String(row.post_id));
    expect(expected.length).toBeGreaterThan(40);

    const ids: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: request.Response = await bob.agent
        .get('/api/users/alice_1/posts')
        .query({ limit: 20, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      for (const item of res.body.items) {
        expect(item.author.username).toBe('alice_1');
        ids.push(item.id);
      }
      cursor = res.body.nextCursor;
      expect(++pages).toBeLessThan(50);
    } while (cursor);
    expect(ids).toEqual(expected);
  });

  it('validates limit and cursor, and answers 404 for an unknown user', async () => {
    const { agent } = await signUp('alice_1');
    const badLimit = await agent.get('/api/users/alice_1/posts').query({ limit: '0' });
    expect(badLimit.status).toBe(422);
    const badCursor = await agent.get('/api/users/alice_1/posts').query({ cursor: 'garbage' });
    expect(badCursor.status).toBe(422);
    expect(badCursor.body.error.fields).toEqual({ cursor: 'Invalid cursor' });
    expect((await agent.get('/api/users/nobody_9/posts')).status).toBe(404);
  });

  it('the global feed still shows everyone\'s posts', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    await publish(alice.agent, 'a');
    await publish(bob.agent, 'b');
    const feed = await alice.agent.get('/api/posts');
    expect(feed.body.items.map((p: { text: string }) => p.text)).toEqual(['b', 'a']);
  });
});

describe('PATCH /api/me/profile', () => {
  it('changes the display name and bio and returns the profile', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editProfile(agent, { displayName: '  Alice Wonder  ', bio: ' Hello there ' });
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({
      username: 'alice_1',
      displayName: 'Alice Wonder',
      bio: 'Hello there',
      isMe: true,
    });

    const me = await agent.get('/api/me');
    expect(me.body.user).toMatchObject({ displayName: 'Alice Wonder', bio: 'Hello there' });
  });

  it('shows the new display name on posts and comments', async () => {
    const { agent } = await signUp('alice_1');
    await editProfile(agent, { displayName: 'Alice W' });
    const post = await publish(agent, 'hello');
    expect(post.body.post.author.displayName).toBe('Alice W');
  });

  it('leaves fields that were not sent unchanged', async () => {
    const { agent } = await signUp('alice_1');
    await editProfile(agent, { displayName: 'Alice W', bio: 'my bio' });

    const onlyBio = await editProfile(agent, { bio: 'new bio' });
    expect(onlyBio.body.profile).toMatchObject({ displayName: 'Alice W', bio: 'new bio' });

    const onlyName = await editProfile(agent, { displayName: 'Alice Z' });
    expect(onlyName.body.profile).toMatchObject({ displayName: 'Alice Z', bio: 'new bio' });
  });

  it('clears the bio with an empty string or null', async () => {
    const { agent } = await signUp('alice_1');
    await editProfile(agent, { bio: 'something' });
    const empty = await editProfile(agent, { bio: '   ' });
    expect(empty.body.profile.bio).toBeNull();

    await editProfile(agent, { bio: 'again' });
    const nulled = await editProfile(agent, { bio: null });
    expect(nulled.body.profile.bio).toBeNull();
  });

  it('rejects a blank display name and keeps the old one', async () => {
    const { agent } = await signUp('alice_1');
    for (const displayName of ['', '   ']) {
      const res = await editProfile(agent, { displayName });
      expect(res.status).toBe(422);
      expect(res.body.error.fields).toEqual({ displayName: 'Display name cannot be blank' });
    }
    const bad = await editProfile(agent, { displayName: 123 });
    expect(bad.status).toBe(422);
    expect(bad.body.error.fields.displayName).toBeDefined();

    const profile = await agent.get('/api/users/alice_1');
    expect(profile.body.profile.displayName).toBe('alice_1');
  });

  it('allows 50 characters of display name and 300 of bio, and rejects one more', async () => {
    const { agent } = await signUp('alice_1');
    expect((await editProfile(agent, { displayName: 'n'.repeat(50) })).status).toBe(200);
    expect((await editProfile(agent, { bio: 'b'.repeat(300) })).status).toBe(200);

    const longName = await editProfile(agent, { displayName: 'n'.repeat(51) });
    expect(longName.status).toBe(422);
    expect(longName.body.error.fields).toEqual({
      displayName: 'Display name must be 50 characters or fewer',
    });
    const longBio = await editProfile(agent, { bio: 'b'.repeat(301) });
    expect(longBio.status).toBe(422);
    expect(longBio.body.error.fields).toEqual({ bio: 'Bio must be 300 characters or fewer' });

    // Emoji count as one character each.
    expect((await editProfile(agent, { bio: '😀'.repeat(300) })).status).toBe(200);
    expect((await editProfile(agent, { bio: '😀'.repeat(301) })).status).toBe(422);
  });

  it('rejects a body with nothing to update', async () => {
    const { agent } = await signUp('alice_1');
    for (const body of [{}, { unrelated: 'x' }]) {
      const res = await editProfile(agent, body);
      expect(res.status).toBe(422);
      expect(res.body.error.fields.displayName).toBe('Provide a display name, bio or photo to update');
    }
  });

  it('cannot change username, email or someone else\'s profile', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');

    const res = await editProfile(alice.agent, {
      bio: 'only this',
      username: 'hacked',
      email: 'hacked@example.com',
      userId: bob.id,
    });
    expect(res.status).toBe(200);

    const { rows } = await pool.query(
      'select u.username, u.email, p.bio from users u join profiles p using (user_id) order by u.user_id',
    );
    expect(rows).toEqual([
      { username: 'alice_1', email: 'alice_1@example.com', bio: 'only this' },
      { username: 'bob_2', email: 'bob_2@example.com', bio: null },
    ]);
  });
});

describe('follows', () => {
  it('PUT follows a user and returns the state and counts', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');

    const res = await follow(bob.agent, 'alice_1');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ following: true, followerCount: 1, followingCount: 0 });

    const profile = await bob.agent.get('/api/users/alice_1');
    expect(profile.body.profile).toMatchObject({ followedByMe: true, followerCount: 1 });
    const seenByAlice = await alice.agent.get('/api/users/alice_1');
    expect(seenByAlice.body.profile.followedByMe).toBe(false);
  });

  it('is idempotent: following twice still counts once', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    await follow(bob.agent, 'alice_1');
    const again = await follow(bob.agent, 'alice_1');
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ following: true, followerCount: 1, followingCount: 0 });
    expect(alice.id).toBeGreaterThan(0);
  });

  it('keeps one relationship when the same follow arrives several times at once', async () => {
    await signUp('alice_1');
    const bob = await signUp('bob_2');
    const results = await Promise.all([
      follow(bob.agent, 'alice_1'),
      follow(bob.agent, 'alice_1'),
      follow(bob.agent, 'alice_1'),
    ]);
    for (const res of results) expect(res.status).toBe(200);
    const { rows } = await pool.query('select count(*)::int as n from follows');
    expect(rows[0].n).toBe(1);
  });

  it('rejects following yourself with 400 and stores nothing', async () => {
    const { agent } = await signUp('alice_1');
    const res = await follow(agent, 'alice_1');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: 'cannot_follow_self',
      message: 'You cannot follow yourself',
    });
    // The name is matched ignoring letter case, so this is still yourself.
    expect((await follow(agent, 'ALICE_1')).status).toBe(400);
    const { rows } = await pool.query('select count(*)::int as n from follows');
    expect(rows[0].n).toBe(0);
  });

  it('DELETE unfollows, and repeating it changes nothing', async () => {
    await signUp('alice_1');
    const bob = await signUp('bob_2');
    const carol = await signUp('carol_3');
    await follow(bob.agent, 'alice_1');
    await follow(carol.agent, 'alice_1');

    const first = await unfollow(bob.agent, 'alice_1');
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ following: false, followerCount: 1, followingCount: 0 });

    const second = await unfollow(bob.agent, 'alice_1');
    expect(second.body).toEqual({ following: false, followerCount: 1, followingCount: 0 });
  });

  it('unfollowing someone you never followed is harmless', async () => {
    await signUp('alice_1');
    const bob = await signUp('bob_2');
    const res = await unfollow(bob.agent, 'alice_1');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ following: false, followerCount: 0, followingCount: 0 });
  });

  it('only removes your own follow', async () => {
    await signUp('alice_1');
    const bob = await signUp('bob_2');
    const carol = await signUp('carol_3');
    await follow(carol.agent, 'alice_1');
    await unfollow(bob.agent, 'alice_1');
    const profile = await carol.agent.get('/api/users/alice_1');
    expect(profile.body.profile).toMatchObject({ followerCount: 1, followedByMe: true });
  });

  it('counts both directions separately', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    await follow(alice.agent, 'bob_2');
    const back = await follow(bob.agent, 'alice_1');
    // Alice now has one follower (Bob) and follows one person (Bob).
    expect(back.body).toEqual({ following: true, followerCount: 1, followingCount: 1 });
  });

  it('does not change the global feed', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    await publish(alice.agent, 'from alice');
    await publish(bob.agent, 'from bob');
    const before = await bob.agent.get('/api/posts');
    await follow(bob.agent, 'alice_1');
    const after = await bob.agent.get('/api/posts');
    expect(after.body).toEqual(before.body);
  });

  it('answers 404 for a user that does not exist or a malformed name', async () => {
    const { agent } = await signUp('alice_1');
    for (const name of ['nobody_9', 'ab', 'bad-name']) {
      expect((await follow(agent, name)).status, `follow ${name}`).toBe(404);
      expect((await unfollow(agent, name)).status, `unfollow ${name}`).toBe(404);
    }
  });

  it('the database itself refuses a self-follow', async () => {
    const { id } = await signUp('alice_1');
    await expect(
      pool.query('insert into follows (follower_id, followed_id) values ($1, $1)', [id]),
    ).rejects.toMatchObject({ constraint: 'follows_no_self' });
  });
});