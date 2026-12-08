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

/** Register a user through the API and keep their session cookie. */
async function signUp(username: string): Promise<{ agent: Client; id: number }> {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ username, email: `${username}@example.com`, password: 'a long password' });
  expect(res.status).toBe(201);
  return { agent, id: Number(res.body.user.id) };
}

const publish = (agent: Client, text: unknown) =>
  agent.post('/api/posts').set('Origin', ORIGIN).send({ text });

/** Read the whole feed page by page, the way the front end does. */
async function readFeed(agent: Client, limit: number) {
  const ids: string[] = [];
  const sizes: number[] = [];
  let cursor: string | null = null;
  do {
    const res: request.Response = await agent
      .get('/api/posts')
      .query({ limit, ...(cursor ? { cursor } : {}) });
    expect(res.status).toBe(200);
    ids.push(...res.body.items.map((item: { id: string }) => item.id));
    sizes.push(res.body.items.length);
    cursor = res.body.nextCursor;
  } while (cursor);
  return { ids, sizes };
}

/** Every post id in the order the feed must show them. */
async function expectedOrder(): Promise<string[]> {
  const result = await pool.query('select post_id from posts order by created_at desc, post_id desc');
  return result.rows.map((row) => String(row.post_id));
}

describe('signed-out requests', () => {
  it('are rejected on every posts endpoint', async () => {
    const calls = [
      request(app).get('/api/posts'),
      request(app).post('/api/posts').set('Origin', ORIGIN).send({ text: 'hi' }),
      request(app).get('/api/posts/1'),
      request(app).patch('/api/posts/1').set('Origin', ORIGIN).send({ text: 'hi' }),
      request(app).delete('/api/posts/1').set('Origin', ORIGIN),
    ];
    for (const call of calls) {
      const res = await call;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    }
  });
});

describe('POST /api/posts', () => {
  it('creates a post and returns it with its author and zero counts', async () => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, 'Hello world');

    expect(res.status).toBe(201);
    expect(res.body.post).toMatchObject({
      id: '1',
      text: 'Hello world',
      photoUrl: null,
      edited: false,
      author: { username: 'alice_1', displayName: 'alice_1', photoUrl: null },
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
    });
    expect(typeof res.body.post.createdAt).toBe('string');
  });

  it('puts the new post at the top of the feed', async () => {
    const { agent } = await signUp('alice_1');
    await publish(agent, 'first');
    await publish(agent, 'second');

    const feed = await agent.get('/api/posts');
    expect(feed.body.items.map((item: { text: string }) => item.text)).toEqual(['second', 'first']);
  });

  it('trims the text', async () => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, '  padded  ');
    expect(res.body.post.text).toBe('padded');
  });

  it('rejects text that is blank or only whitespace', async () => {
    const { agent } = await signUp('alice_1');
    for (const text of ['', '   ', ' \n\t  ']) {
      const res = await publish(agent, text);
      expect(res.status, JSON.stringify(text)).toBe(422);
      expect(res.body.error.fields).toEqual({ text: 'Post cannot be blank' });
    }
  });

  it('rejects a missing text field', async () => {
    const { agent } = await signUp('alice_1');
    const res = await agent.post('/api/posts').set('Origin', ORIGIN).send({});
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ text: 'Post is required' });
  });

  it('allows exactly 2,000 characters and rejects 2,001', async () => {
    const { agent } = await signUp('alice_1');
    expect((await publish(agent, 'x'.repeat(2000))).status).toBe(201);

    const tooLong = await publish(agent, 'x'.repeat(2001));
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.error.fields).toEqual({ text: 'Post must be 2000 characters or fewer' });
  });

  it('counts an emoji as one character', async () => {
    const { agent } = await signUp('alice_1');
    expect((await publish(agent, '😀'.repeat(2000))).status).toBe(201);
    expect((await publish(agent, '😀'.repeat(2001))).status).toBe(422);
  });
});

describe('GET /api/posts (the feed)', () => {
  it('shows everyone\'s posts, newest first, with author details', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    await publish(alice.agent, 'from alice');
    await publish(bob.agent, 'from bob');

    const feed = await alice.agent.get('/api/posts');
    expect(feed.status).toBe(200);
    expect(feed.body.items.map((item: { text: string }) => item.text)).toEqual([
      'from bob',
      'from alice',
    ]);
    expect(feed.body.items[0].author).toMatchObject({ username: 'bob_2', displayName: 'bob_2' });
    expect(feed.body.nextCursor).toBeNull();
  });

  it('returns an empty page when there are no posts', async () => {
    const { agent } = await signUp('alice_1');
    const feed = await agent.get('/api/posts');
    expect(feed.status).toBe(200);
    expect(feed.body).toEqual({ items: [], nextCursor: null });
  });

  it('shows the right like count, comment count and "liked by me" for each post', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const first = await publish(alice.agent, 'first');
    const second = await publish(alice.agent, 'second');
    const [p1, p2] = [Number(first.body.post.id), Number(second.body.post.id)];

    // p1: liked by bob, two comments. p2: liked by alice, no comments.
    await pool.query('insert into likes (user_id, post_id) values ($1, $2), ($3, $4)', [
      bob.id, p1, alice.id, p2,
    ]);
    await pool.query(
      'insert into comments (post_id, user_id, body) values ($1, $2, $3), ($1, $4, $5)',
      [p1, bob.id, 'nice', alice.id, 'thanks'],
    );

    const feed = await bob.agent.get('/api/posts');
    const byId = Object.fromEntries(feed.body.items.map((item: { id: string }) => [item.id, item]));
    expect(byId[String(p1)]).toMatchObject({ likeCount: 1, commentCount: 2, likedByMe: true });
    expect(byId[String(p2)]).toMatchObject({ likeCount: 1, commentCount: 0, likedByMe: false });
  });
});

describe('feed paging (infinite scroll)', () => {
  it('uses a page size of 20 by default and says when more is coming', async () => {
    const { agent, id } = await signUp('alice_1');
    await pool.query(
      "insert into posts (user_id, body) select $1, 'post ' || g from generate_series(1, 25) g",
      [id],
    );
    const page = await agent.get('/api/posts');
    expect(page.body.items).toHaveLength(20);
    expect(page.body.nextCursor).toBeTypeOf('string');
  });

  it('walks 45 posts in pages of 20, 20 and 5, with none repeated or missing', async () => {
    const { agent, id } = await signUp('alice_1');
    // Posts share creation times in groups of five, so the id tie-breaker is exercised.
    await pool.query(
      `insert into posts (user_id, body, created_at)
       select $1, 'post ' || g, timestamptz '2026-01-01 00:00:00+00' + (g / 5) * interval '1 minute'
       from generate_series(1, 45) g`,
      [id],
    );

    const { ids, sizes } = await readFeed(agent, 20);
    expect(sizes).toEqual([20, 20, 5]);
    expect(new Set(ids).size).toBe(45);
    expect(ids).toEqual(await expectedOrder());
  });

  it('does not skip or repeat posts created within the same millisecond', async () => {
    const { agent, id } = await signUp('alice_1');
    // 60 posts one microsecond apart: a cursor that rounded to milliseconds would lose some.
    await pool.query(
      `insert into posts (user_id, body, created_at)
       select $1, 'post ' || g, timestamptz '2026-01-01 00:00:00+00' + g * interval '1 microsecond'
       from generate_series(1, 60) g`,
      [id],
    );

    const { ids } = await readFeed(agent, 7);
    expect(ids).toHaveLength(60);
    expect(new Set(ids).size).toBe(60);
    expect(ids).toEqual(await expectedOrder());
  });

  it('is not disturbed by a post published while the user is scrolling', async () => {
    const { agent, id } = await signUp('alice_1');
    await pool.query(
      "insert into posts (user_id, body, created_at) select $1, 'post ' || g, now() - g * interval '1 minute' from generate_series(1, 25) g",
      [id],
    );

    const first = await agent.get('/api/posts').query({ limit: 10 });
    const seen: string[] = first.body.items.map((item: { id: string }) => item.id);

    const fresh = await publish(agent, 'published mid-scroll');
    expect(fresh.status).toBe(201);

    const second = await agent
      .get('/api/posts')
      .query({ limit: 10, cursor: first.body.nextCursor });
    const secondIds: string[] = second.body.items.map((item: { id: string }) => item.id);

    expect(secondIds).toHaveLength(10);
    expect(secondIds.filter((postId) => seen.includes(postId))).toEqual([]);
    expect(secondIds).not.toContain(fresh.body.post.id);
  });

  it('accepts limits from 1 to 50 and rejects anything else', async () => {
    const { agent } = await signUp('alice_1');
    for (const limit of ['1', '50']) {
      expect((await agent.get('/api/posts').query({ limit })).status, limit).toBe(200);
    }
    for (const limit of ['0', '51', '-1', 'abc', '2.5', '']) {
      const res = await agent.get('/api/posts').query({ limit });
      expect(res.status, `limit=${limit}`).toBe(422);
      expect(res.body.error.fields).toEqual({ limit: 'Limit must be a whole number from 1 to 50' });
    }
  });

  it('rejects a cursor that was not issued by the API', async () => {
    const { agent } = await signUp('alice_1');
    const forged = Buffer.from(JSON.stringify(["2026-01-01'; drop table users; --", 1])).toString(
      'base64url',
    );
    for (const cursor of ['garbage', forged, Buffer.from('[1,2]').toString('base64url')]) {
      const res = await agent.get('/api/posts').query({ cursor });
      expect(res.status, cursor).toBe(422);
      expect(res.body.error.fields).toEqual({ cursor: 'Invalid cursor' });
    }
  });
});

describe('GET /api/posts/:id', () => {
  it('opens a post, including one by another user', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const created = await publish(alice.agent, 'readable by all');

    const res = await bob.agent.get(`/api/posts/${created.body.post.id}`);
    expect(res.status).toBe(200);
    expect(res.body.post).toMatchObject({ text: 'readable by all', author: { username: 'alice_1' } });
  });

  it('answers 404 for a post that does not exist or an id that is not a number', async () => {
    const { agent } = await signUp('alice_1');
    for (const id of ['999', 'abc', '1.5', '99999999999999999999']) {
      const res = await agent.get(`/api/posts/${id}`);
      expect(res.status, id).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });
});

describe('PATCH /api/posts/:id', () => {
  it('lets the author edit, and marks the post as edited', async () => {
    const { agent } = await signUp('alice_1');
    const created = await publish(agent, 'typo here');
    await new Promise((resolve) => setTimeout(resolve, 15));

    const res = await agent
      .patch(`/api/posts/${created.body.post.id}`)
      .set('Origin', ORIGIN)
      .send({ text: 'fixed' });
    expect(res.status).toBe(200);
    expect(res.body.post).toMatchObject({ text: 'fixed', edited: true });
    expect(res.body.post.createdAt).toBe(created.body.post.createdAt);
    expect(res.body.post.updatedAt).not.toBe(created.body.post.updatedAt);
  });

  it('applies the same text limits as creating', async () => {
    const { agent } = await signUp('alice_1');
    const created = await publish(agent, 'original');
    const url = `/api/posts/${created.body.post.id}`;

    const blank = await agent.patch(url).set('Origin', ORIGIN).send({ text: '  ' });
    expect(blank.status).toBe(422);
    expect(blank.body.error.fields).toEqual({ text: 'Post cannot be blank' });

    const tooLong = await agent.patch(url).set('Origin', ORIGIN).send({ text: 'x'.repeat(2001) });
    expect(tooLong.status).toBe(422);

    const unchanged = await agent.get(url);
    expect(unchanged.body.post.text).toBe('original');
  });

  it('rejects an edit by another user with 403 and changes nothing', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const created = await publish(alice.agent, 'alice wrote this');
    const url = `/api/posts/${created.body.post.id}`;

    const res = await bob.agent.patch(url).set('Origin', ORIGIN).send({ text: 'hijacked' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');

    const after = await alice.agent.get(url);
    expect(after.body.post).toMatchObject({ text: 'alice wrote this', edited: false });
  });

  it('answers 404 for a post that does not exist', async () => {
    const { agent } = await signUp('alice_1');
    const res = await agent.patch('/api/posts/999').set('Origin', ORIGIN).send({ text: 'x' });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/posts/:id', () => {
  it('lets the author delete, and takes the comments and likes with it', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const created = await publish(alice.agent, 'to be deleted');
    const postId = Number(created.body.post.id);
    await pool.query('insert into likes (user_id, post_id) values ($1, $2)', [bob.id, postId]);
    await pool.query('insert into comments (post_id, user_id, body) values ($1, $2, $3)', [
      postId, bob.id, 'bye',
    ]);

    const res = await alice.agent.delete(`/api/posts/${postId}`).set('Origin', ORIGIN);
    expect(res.status).toBe(204);

    expect((await alice.agent.get(`/api/posts/${postId}`)).status).toBe(404);
    expect((await alice.agent.get('/api/posts')).body.items).toEqual([]);
    const leftovers = await pool.query(
      'select (select count(*)::int from likes) as likes, (select count(*)::int from comments) as comments',
    );
    expect(leftovers.rows[0]).toEqual({ likes: 0, comments: 0 });
  });

  it('rejects a delete by another user with 403 and keeps the post', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const created = await publish(alice.agent, 'keep me');

    const res = await bob.agent.delete(`/api/posts/${created.body.post.id}`).set('Origin', ORIGIN);
    expect(res.status).toBe(403);
    expect((await alice.agent.get(`/api/posts/${created.body.post.id}`)).status).toBe(200);
  });

  it('answers 404 when the post is already gone', async () => {
    const { agent } = await signUp('alice_1');
    const created = await publish(agent, 'once');
    const url = `/api/posts/${created.body.post.id}`;
    expect((await agent.delete(url).set('Origin', ORIGIN)).status).toBe(204);
    expect((await agent.delete(url).set('Origin', ORIGIN)).status).toBe(404);
  });
});