import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/index.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';

type Client = ReturnType<typeof request.agent>;
type Message = { id: string; senderId: string; text: string };

beforeEach(async () => {
  await pool.query('truncate users restart identity cascade');
});

afterAll(async () => {
  await pool.end();
});

async function signUp(username: string): Promise<{ agent: Client; id: string }> {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ username, email: `${username}@example.com`, password: 'a long password' });
  expect(res.status).toBe(201);
  return { agent, id: String(res.body.user.id) };
}

/** Start (or find) the chat with someone and return its id. */
async function openChat(agent: Client, username: string): Promise<string> {
  const res = await agent.put(`/api/users/${username}/conversation`).set('Origin', ORIGIN);
  expect(res.status).toBe(200);
  return res.body.conversation.id as string;
}

const send = (agent: Client, chatId: string, text: unknown) =>
  agent.post(`/api/conversations/${chatId}/messages`).set('Origin', ORIGIN).send({ text });

const markRead = (agent: Client, chatId: string) =>
  agent.post(`/api/conversations/${chatId}/read`).set('Origin', ORIGIN);

const unread = async (agent: Client) => {
  const res = await agent.get('/api/conversations/unread-count');
  expect(res.status).toBe(200);
  return res.body.unreadCount as number;
};

describe('starting a chat', () => {
  it('lets anyone start a chat with anyone, and repeating it finds the same chat', async () => {
    const ann = await signUp('ann');
    await signUp('bob');

    const first = await openChat(ann.agent, 'bob');
    const again = await openChat(ann.agent, 'bob');
    expect(again).toBe(first);

    const res = await ann.agent.put('/api/users/bob/conversation').set('Origin', ORIGIN);
    expect(res.body.conversation).toMatchObject({
      other: { username: 'bob' },
      lastMessage: null,
      unreadCount: 0,
    });
  });

  it('gives both people the same chat', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    expect(await openChat(bob.agent, 'ann')).toBe(await openChat(ann.agent, 'bob'));
  });

  it('refuses to message yourself, an unknown user, and a signed-out visitor', async () => {
    const ann = await signUp('ann');
    const self = await ann.agent.put('/api/users/ann/conversation').set('Origin', ORIGIN);
    expect(self.status).toBe(400);
    expect(self.body.error.code).toBe('cannot_message_self');

    const nobody = await ann.agent.put('/api/users/nobody/conversation').set('Origin', ORIGIN);
    expect(nobody.status).toBe(404);

    const anon = await request(app).put('/api/users/ann/conversation').set('Origin', ORIGIN);
    expect(anon.status).toBe(401);
  });
});

describe('sending and reading messages', () => {
  it('sends a message and returns it with 201', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');

    const res = await send(ann.agent, chat, '  hello there  ');
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({
      conversationId: chat,
      senderId: ann.id,
      text: 'hello there',
    });
  });

  it('shows the same messages to both people, newest first', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    await send(ann.agent, chat, 'one');
    await send(bob.agent, chat, 'two');
    await send(ann.agent, chat, 'three');

    for (const agent of [ann.agent, bob.agent]) {
      const res = await agent.get(`/api/conversations/${chat}/messages`);
      expect(res.status).toBe(200);
      expect(res.body.items.map((m: Message) => m.text)).toEqual(['three', 'two', 'one']);
      expect(res.body.nextCursor).toBeNull();
    }
  });

  it('pages through a long chat without gaps or repeats, even for messages in the same instant', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    // One statement, so every message gets the identical timestamp: only the id tells them apart.
    await pool.query(
      `insert into messages (conversation_id, sender_id, body)
       select $1, $2, 'm' || n from generate_series(1, 25) n`,
      [chat, ann.id],
    );

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: request.Response = await ann.agent
        .get(`/api/conversations/${chat}/messages`)
        .query({ limit: 10, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      seen.push(...res.body.items.map((m: Message) => m.text));
      cursor = res.body.nextCursor;
      pages += 1;
      expect(pages).toBeLessThanOrEqual(5);
    } while (cursor);

    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(25);
    expect(seen).toEqual(Array.from({ length: 25 }, (_, i) => `m${25 - i}`));
  });

  it('rejects blank, missing and too-long messages with a field error', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');

    for (const text of ['', '   ', undefined, 42, 'x'.repeat(2001)]) {
      const res = await send(ann.agent, chat, text);
      expect(res.status).toBe(422);
      expect(res.body.error.fields.text).toBeTruthy();
    }
    expect((await send(ann.agent, chat, 'x'.repeat(2000))).status).toBe(201);
  });

  it('counts an emoji as one character', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    expect((await send(ann.agent, chat, '😀'.repeat(2000))).status).toBe(201);
  });
});

describe('privacy', () => {
  it('hides other people’s chats completely (404, never 403)', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const cat = await signUp('cat');
    const chat = await openChat(ann.agent, 'bob');
    await send(ann.agent, chat, 'secret');

    const attempts = [
      cat.agent.get(`/api/conversations/${chat}`),
      cat.agent.get(`/api/conversations/${chat}/messages`),
      send(cat.agent, chat, 'let me in'),
      markRead(cat.agent, chat),
    ];
    for (const attempt of attempts) expect((await attempt).status).toBe(404);

    const inbox = await cat.agent.get('/api/conversations');
    expect(inbox.body.items).toEqual([]);
    expect(await unread(cat.agent)).toBe(0);
  });

  it('treats bad ids as not found and signed-out visitors as unauthorized', async () => {
    const ann = await signUp('ann');
    for (const id of ['abc', '0x10', '99999999999999999999', '-1']) {
      expect((await ann.agent.get(`/api/conversations/${id}`)).status).toBe(404);
    }
    expect((await ann.agent.get('/api/conversations/999999')).status).toBe(404);

    for (const path of ['/api/conversations', '/api/conversations/unread-count', '/api/conversations/1']) {
      expect((await request(app).get(path)).status).toBe(401);
    }
    expect((await request(app).post('/api/conversations/1/messages').set('Origin', ORIGIN).send({ text: 'hi' })).status).toBe(401);
  });

  it('rejects sending from another origin', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    const res = await ann.agent
      .post(`/api/conversations/${chat}/messages`)
      .set('Origin', 'http://evil.example')
      .send({ text: 'hi' });
    expect(res.status).toBe(403);
  });
});

describe('the inbox', () => {
  it('lists only chats that have messages, most recent activity first', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    await signUp('cat');
    await signUp('dan');

    const withBob = await openChat(ann.agent, 'bob');
    const withCat = await openChat(ann.agent, 'cat');
    await openChat(ann.agent, 'dan'); // never written in: stays out of the inbox

    await send(ann.agent, withBob, 'to bob');
    await send(ann.agent, withCat, 'to cat');

    let inbox = await ann.agent.get('/api/conversations');
    expect(inbox.status).toBe(200);
    expect(inbox.body.items.map((c: { id: string }) => c.id)).toEqual([withCat, withBob]);

    // A new message moves that chat back to the top.
    await send(ann.agent, withBob, 'again');
    inbox = await ann.agent.get('/api/conversations');
    expect(inbox.body.items.map((c: { id: string }) => c.id)).toEqual([withBob, withCat]);
    expect(inbox.body.items[0]).toMatchObject({
      other: { username: 'bob' },
      lastMessage: { text: 'again' },
    });
  });

  it('shows a new chat to the person who received the first message', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    await send(ann.agent, chat, 'hi bob');

    const inbox = await bob.agent.get('/api/conversations');
    expect(inbox.body.items).toHaveLength(1);
    expect(inbox.body.items[0]).toMatchObject({
      id: chat,
      other: { username: 'ann' },
      unreadCount: 1,
    });
  });

  it('pages the inbox with a cursor', async () => {
    const ann = await signUp('ann');
    const others = ['bob1', 'bob2', 'bob3', 'bob4', 'bob5'];
    const ids: string[] = [];
    for (const name of others) {
      await signUp(name);
      const chat = await openChat(ann.agent, name);
      await send(ann.agent, chat, `hi ${name}`);
      ids.push(chat);
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: request.Response = await ann.agent
        .get('/api/conversations')
        .query({ limit: 2, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      seen.push(...res.body.items.map((c: { id: string }) => c.id));
      cursor = res.body.nextCursor;
      pages += 1;
      expect(pages).toBeLessThanOrEqual(4);
    } while (cursor);

    expect(pages).toBe(3);
    expect(seen).toEqual([...ids].reverse());
  });

  it('rejects a bad limit or cursor with 422', async () => {
    const ann = await signUp('ann');
    expect((await ann.agent.get('/api/conversations').query({ limit: 0 })).status).toBe(422);
    expect((await ann.agent.get('/api/conversations').query({ cursor: 'nonsense' })).status).toBe(422);
  });
});

describe('unread counts', () => {
  it('counts messages from the other person, and marking read clears them', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');

    await send(ann.agent, chat, 'one');
    await send(ann.agent, chat, 'two');
    await send(bob.agent, chat, 'reply');

    // Your own messages never count as unread.
    expect(await unread(ann.agent)).toBe(1);
    expect(await unread(bob.agent)).toBe(2);

    expect((await markRead(bob.agent, chat)).status).toBe(204);
    expect(await unread(bob.agent)).toBe(0);
    expect(await unread(ann.agent)).toBe(1); // bob reading does not change ann's count

    // Repeating it changes nothing; a newer message counts again.
    expect((await markRead(bob.agent, chat)).status).toBe(204);
    await send(ann.agent, chat, 'three');
    expect(await unread(bob.agent)).toBe(1);

    const detail = await bob.agent.get(`/api/conversations/${chat}`);
    expect(detail.body.conversation.unreadCount).toBe(1);
  });

  it('adds up across chats', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    const cat = await signUp('cat');
    const withBob = await openChat(ann.agent, 'bob');
    const withCat = await openChat(ann.agent, 'cat');

    await send(bob.agent, withBob, 'a');
    await send(bob.agent, withBob, 'b');
    await send(cat.agent, withCat, 'c');
    expect(await unread(ann.agent)).toBe(3);

    await markRead(ann.agent, withBob);
    expect(await unread(ann.agent)).toBe(1);
  });

  it('marking an empty chat read is harmless', async () => {
    const ann = await signUp('ann');
    await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    expect((await markRead(ann.agent, chat)).status).toBe(204);
  });
});

describe('deleting an account side effects', () => {
  it('removes the chats and messages when a user is deleted', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    const chat = await openChat(ann.agent, 'bob');
    await send(ann.agent, chat, 'hi');

    await pool.query('delete from users where user_id = $1', [bob.id]);

    expect((await ann.agent.get(`/api/conversations/${chat}`)).status).toBe(404);
    const { rows } = await pool.query('select count(*)::int as n from messages');
    expect(rows[0].n).toBe(0);
  });
});

describe('database rules', () => {
  it('stores each pair once, in order, and rejects a self-chat', async () => {
    const ann = await signUp('ann');
    const bob = await signUp('bob');
    await expect(
      pool.query('insert into conversations (user_low_id, user_high_id) values ($1, $1)', [ann.id]),
    ).rejects.toThrow();
    await expect(
      pool.query('insert into conversations (user_low_id, user_high_id) values ($1, $2)', [bob.id, ann.id]),
    ).rejects.toThrow();
    await pool.query('insert into conversations (user_low_id, user_high_id) values ($1, $2)', [ann.id, bob.id]);
    await expect(
      pool.query('insert into conversations (user_low_id, user_high_id) values ($1, $2)', [ann.id, bob.id]),
    ).rejects.toThrow();
  });
});
