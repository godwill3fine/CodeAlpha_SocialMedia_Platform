import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/index.js';
import { mapDatabaseError } from '../src/errors.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';

type Client = ReturnType<typeof request.agent>;
type Comment = { id: string; text: string };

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

async function publish(agent: Client, text = 'a post'): Promise<string> {
  const res = await agent.post('/api/posts').set('Origin', ORIGIN).send({ text });
  expect(res.status).toBe(201);
  return res.body.post.id as string;
}

const comment = (agent: Client, postId: string | number, text: unknown) =>
  agent.post(`/api/posts/${postId}/comments`).set('Origin', ORIGIN).send({ text });

const like = (agent: Client, postId: string | number) =>
  agent.put(`/api/posts/${postId}/like`).set('Origin', ORIGIN);

const unlike = (agent: Client, postId: string | number) =>
  agent.delete(`/api/posts/${postId}/like`).set('Origin', ORIGIN);

/** Read all comments of a post page by page, the way the front end does. */
async function readComments(agent: Client, postId: string, limit: number) {
  const ids: string[] = [];
  const sizes: number[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const res: request.Response = await agent
      .get(`/api/posts/${postId}/comments`)
      .query({ limit, ...(cursor ? { cursor } : {}) });
    expect(res.status).toBe(200);
    ids.push(...res.body.items.map((item: Comment) => item.id));
    sizes.push(res.body.items.length);
    cursor = res.body.nextCursor;
    // A paging bug must fail the test, not hang it.
    expect(++pages).toBeLessThan(500);
  } while (cursor);
  return { ids, sizes };
}

describe('signed-out requests', () => {
  it('are rejected on every comment and like endpoint', async () => {
    const calls = [
      request(app).get('/api/posts/1/comments'),
      request(app).post('/api/posts/1/comments').set('Origin', ORIGIN).send({ text: 'hi' }),
      request(app).delete('/api/comments/1').set('Origin', ORIGIN),
      request(app).put('/api/posts/1/like').set('Origin', ORIGIN),
      request(app).delete('/api/posts/1/like').set('Origin', ORIGIN),
    ];
    for (const call of calls) {
      const res = await call;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthorized');
    }
  });
});

describe('POST /api/posts/:id/comments', () => {
  it('adds a comment and returns it with its author', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);

    const res = await comment(bob.agent, postId, 'Nice post');
    expect(res.status).toBe(201);
    expect(res.body.comment).toMatchObject({
      id: '1',
      postId,
      text: 'Nice post',
      author: { id: String(bob.id), username: 'bob_2', displayName: 'bob_2', photoUrl: null },
    });
    expect(typeof res.body.comment.createdAt).toBe('string');
  });

  it('trims the text', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);
    const res = await comment(agent, postId, '  padded  ');
    expect(res.body.comment.text).toBe('padded');
  });

  it('rejects blank, missing and too-long text, and saves nothing', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);

    for (const text of ['', '   ', ' \n\t ']) {
      const res = await comment(agent, postId, text);
      expect(res.status, JSON.stringify(text)).toBe(422);
      expect(res.body.error.fields).toEqual({ text: 'Comment cannot be blank' });
    }

    const missing = await agent.post(`/api/posts/${postId}/comments`).set('Origin', ORIGIN).send({});
    expect(missing.status).toBe(422);
    expect(missing.body.error.fields).toEqual({ text: 'Comment is required' });

    expect((await comment(agent, postId, 'x'.repeat(1000))).status).toBe(201);
    const tooLong = await comment(agent, postId, 'x'.repeat(1001));
    expect(tooLong.status).toBe(422);
    expect(tooLong.body.error.fields).toEqual({ text: 'Comment must be 1000 characters or fewer' });

    const { rows } = await pool.query('select count(*)::int as n from comments');
    expect(rows[0].n).toBe(1);
  });

  it('answers 404 for a post that does not exist, even when the text is also invalid', async () => {
    const { agent } = await signUp('alice_1');
    for (const id of ['999', '0', 'abc', '1.5', '99999999999999999999']) {
      const res = await comment(agent, id, '');
      expect(res.status, id).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });

  it('raises the comment count on the post', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);
    await comment(bob.agent, postId, 'one');
    await comment(alice.agent, postId, 'two');

    const detail = await alice.agent.get(`/api/posts/${postId}`);
    expect(detail.body.post.commentCount).toBe(2);
    const feed = await alice.agent.get('/api/posts');
    expect(feed.body.items[0].commentCount).toBe(2);
  });
});

describe('GET /api/posts/:id/comments', () => {
  it('lists comments oldest first, only for that post', async () => {
    const { agent } = await signUp('alice_1');
    const first = await publish(agent, 'first post');
    const second = await publish(agent, 'second post');
    await comment(agent, first, 'a');
    await comment(agent, second, 'other post');
    await comment(agent, first, 'b');
    await comment(agent, first, 'c');

    const res = await agent.get(`/api/posts/${first}/comments`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((c: { text: string }) => c.text)).toEqual(['a', 'b', 'c']);
    expect(res.body.nextCursor).toBeNull();
  });

  it('returns an empty list for a post without comments', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);
    const res = await agent.get(`/api/posts/${postId}/comments`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it('answers 404 for a post that does not exist or has a malformed id', async () => {
    const { agent } = await signUp('alice_1');
    for (const id of ['999', 'abc', '-1']) {
      const res = await agent.get(`/api/posts/${id}/comments`);
      expect(res.status, id).toBe(404);
    }
  });

  it('pages through 45 comments with no gaps or repeats, including identical timestamps', async () => {
    const { agent, id } = await signUp('alice_1');
    const postId = await publish(agent);
    // Every comment shares one timestamp, so only the id can keep the order stable.
    await pool.query(
      `insert into comments (post_id, user_id, body, created_at)
       select $1, $2, 'c' || g, timestamptz '2026-01-01 12:00:00+00'
       from generate_series(1, 45) g`,
      [postId, id],
    );
    const expected = (
      await pool.query('select comment_id from comments order by created_at, comment_id')
    ).rows.map((row) => String(row.comment_id));

    const { ids, sizes } = await readComments(agent, postId, 20);
    expect(ids).toEqual(expected);
    expect(sizes).toEqual([20, 20, 5]);
  });

  it('does not lose comments created within the same millisecond (microsecond timestamps)', async () => {
    const { agent, id } = await signUp('alice_1');
    const postId = await publish(agent);
    // 60 comments, one microsecond apart: a cursor rounded to milliseconds would repeat or skip.
    await pool.query(
      `insert into comments (post_id, user_id, body, created_at)
       select $1, $2, 'c' || g, timestamptz '2026-01-01 12:00:00.100000+00' + g * interval '1 microsecond'
       from generate_series(1, 60) g`,
      [postId, id],
    );
    const expected = (
      await pool.query('select comment_id from comments order by created_at, comment_id')
    ).rows.map((row) => String(row.comment_id));

    const { ids } = await readComments(agent, postId, 7);
    expect(ids).toEqual(expected);
  });

  it('is not disturbed by a comment added between two page requests', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);
    for (let i = 1; i <= 5; i++) await comment(agent, postId, `c${i}`);

    const page1 = await agent.get(`/api/posts/${postId}/comments`).query({ limit: 3 });
    await comment(agent, postId, 'late arrival');
    const page2 = await agent
      .get(`/api/posts/${postId}/comments`)
      .query({ limit: 3, cursor: page1.body.nextCursor });

    expect(page2.body.items.map((c: { text: string }) => c.text)).toEqual(['c4', 'c5', 'late arrival']);
  });

  it('validates limit and cursor', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);

    for (const limit of ['0', '51', 'abc', '-1', '1.5', '']) {
      const res = await agent.get(`/api/posts/${postId}/comments`).query({ limit });
      expect(res.status, `limit=${limit}`).toBe(422);
      expect(res.body.error.fields.limit).toBeDefined();
    }
    for (const cursor of ['garbage', Buffer.from('[1,2]').toString('base64url'), 'x'.repeat(300)]) {
      const res = await agent.get(`/api/posts/${postId}/comments`).query({ cursor });
      expect(res.status, cursor.slice(0, 20)).toBe(422);
      expect(res.body.error.fields).toEqual({ cursor: 'Invalid cursor' });
    }
  });
});

describe('DELETE /api/comments/:id', () => {
  it('lets the author delete their comment', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);
    const created = await comment(bob.agent, postId, 'oops');

    const res = await bob.agent.delete(`/api/comments/${created.body.comment.id}`).set('Origin', ORIGIN);
    expect(res.status).toBe(204);

    const list = await alice.agent.get(`/api/posts/${postId}/comments`);
    expect(list.body.items).toEqual([]);
    const detail = await alice.agent.get(`/api/posts/${postId}`);
    expect(detail.body.post.commentCount).toBe(0);
  });

  it('refuses anyone else, including the author of the post, and keeps the comment', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const carol = await signUp('carol_3');
    const postId = await publish(alice.agent);
    const created = await comment(bob.agent, postId, 'mine');
    const id = created.body.comment.id;

    for (const other of [alice, carol]) {
      const res = await other.agent.delete(`/api/comments/${id}`).set('Origin', ORIGIN);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    }
    const list = await alice.agent.get(`/api/posts/${postId}/comments`);
    expect(list.body.items).toHaveLength(1);
  });

  it('answers 404 for a comment that does not exist or a malformed id', async () => {
    const { agent } = await signUp('alice_1');
    for (const id of ['999', 'abc', '0', '1e3']) {
      const res = await agent.delete(`/api/comments/${id}`).set('Origin', ORIGIN);
      expect(res.status, id).toBe(404);
    }
  });

  it('answers 404 when deleted twice', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);
    const created = await comment(agent, postId, 'once');
    const url = `/api/comments/${created.body.comment.id}`;
    expect((await agent.delete(url).set('Origin', ORIGIN)).status).toBe(204);
    expect((await agent.delete(url).set('Origin', ORIGIN)).status).toBe(404);
  });

  it('disappears together with its post', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);
    await comment(agent, postId, 'x');
    await agent.delete(`/api/posts/${postId}`).set('Origin', ORIGIN);
    const { rows } = await pool.query('select count(*)::int as n from comments');
    expect(rows[0].n).toBe(0);
  });
});

describe('likes', () => {
  it('PUT likes a post and reports the new state', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);

    const res = await like(bob.agent, postId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ liked: true, likeCount: 1 });
  });

  it('is idempotent: liking twice still counts once', async () => {
    const alice = await signUp('alice_1');
    const postId = await publish(alice.agent);
    await like(alice.agent, postId);
    const again = await like(alice.agent, postId);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ liked: true, likeCount: 1 });
  });

  it('counts each user once, and one like per user survives simultaneous requests', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);

    const results = await Promise.all([
      like(bob.agent, postId),
      like(bob.agent, postId),
      like(bob.agent, postId),
      like(alice.agent, postId),
    ]);
    for (const res of results) expect(res.status).toBe(200);

    const { rows } = await pool.query('select count(*)::int as n from likes where post_id = $1', [postId]);
    expect(rows[0].n).toBe(2);
  });

  it('DELETE removes the like, and repeating it changes nothing', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);
    await like(alice.agent, postId);
    await like(bob.agent, postId);

    const first = await unlike(bob.agent, postId);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ liked: false, likeCount: 1 });

    const second = await unlike(bob.agent, postId);
    expect(second.body).toEqual({ liked: false, likeCount: 1 });
  });

  it('unliking a post you never liked is harmless', async () => {
    const alice = await signUp('alice_1');
    const postId = await publish(alice.agent);
    const res = await unlike(alice.agent, postId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ liked: false, likeCount: 0 });
  });

  it('only removes your own like', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);
    await like(alice.agent, postId);
    await unlike(bob.agent, postId);
    const detail = await alice.agent.get(`/api/posts/${postId}`);
    expect(detail.body.post).toMatchObject({ likeCount: 1, likedByMe: true });
  });

  it('shows likeCount and likedByMe per viewer in the post and the feed', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const postId = await publish(alice.agent);
    await like(bob.agent, postId);

    const asBob = await bob.agent.get(`/api/posts/${postId}`);
    expect(asBob.body.post).toMatchObject({ likeCount: 1, likedByMe: true });
    const asAlice = await alice.agent.get(`/api/posts/${postId}`);
    expect(asAlice.body.post).toMatchObject({ likeCount: 1, likedByMe: false });

    const feed = await alice.agent.get('/api/posts');
    expect(feed.body.items[0]).toMatchObject({ likeCount: 1, likedByMe: false });
  });

  it('answers 404 for a post that does not exist or has a malformed id', async () => {
    const { agent } = await signUp('alice_1');
    for (const id of ['999', 'abc', '0']) {
      expect((await like(agent, id)).status, `like ${id}`).toBe(404);
      expect((await unlike(agent, id)).status, `unlike ${id}`).toBe(404);
    }
  });

  it('are removed with the post', async () => {
    const { agent } = await signUp('alice_1');
    const postId = await publish(agent);
    await like(agent, postId);
    await agent.delete(`/api/posts/${postId}`).set('Origin', ORIGIN);
    const { rows } = await pool.query('select count(*)::int as n from likes');
    expect(rows[0].n).toBe(0);
  });
});

describe('a post deleted while a comment or like is being written', () => {
  it('turns the database foreign-key error into a 404', async () => {
    const { id } = await signUp('alice_1');

    // Use the real error Postgres raises, not a hand-made imitation.
    const errors: unknown[] = [];
    for (const sql of [
      'insert into likes (user_id, post_id) values ($1, 999)',
      "insert into comments (user_id, post_id, body) values ($1, 999, 'x')",
    ]) {
      try {
        await pool.query(sql, [id]);
      } catch (error) {
        errors.push(error);
      }
    }
    expect(errors).toHaveLength(2);
    for (const error of errors) {
      const mapped = mapDatabaseError(error);
      expect(mapped?.status).toBe(404);
      expect(mapped?.code).toBe('not_found');
    }
  });

  it('does not map foreign-key errors on other tables', async () => {
    try {
      await pool.query("insert into posts (user_id, body) values (999, 'x')");
      expect.unreachable();
    } catch (error) {
      expect(mapDatabaseError(error)).toBeUndefined();
    }
  });
});