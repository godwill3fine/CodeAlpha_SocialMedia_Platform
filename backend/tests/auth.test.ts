import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/index.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';

const alice = { username: 'alice_1', email: 'Alice@Example.com', password: 'correct horse battery' };

beforeEach(async () => {
    await pool.query('truncate users restart identity cascade');
});

afterAll(async () => {
    await pool.end();
});

type Agent = ReturnType<typeof request.agent>;

const register = (client: Agent | ReturnType<typeof request>, body?: object) =>
    client.post('/api/auth/register').set('Origin', ORIGIN).send(body);

const login = (client: Agent | ReturnType<typeof request>, body?: object) =>
    client.post('/api/auth/login').set('Origin', ORIGIN).send(body);

/** The session id inside the signed "sid" cookie (cookie value is s:<id>.<signature>). */
function sessionIdFrom(res: request.Response): string | undefined {
    const header = res.headers['set-cookie'] as unknown as string[] | string | undefined;
    const cookies = Array.isArray(header) ? header : header ? [header] : [];
    const sid = cookies.find((cookie) => cookie.startsWith('sid='));
    if (!sid) return undefined;
    const value = decodeURIComponent(sid.split(';')[0]!.slice('sid='.length));
    return value.slice(2).split('.')[0];
}

async function sessionRows(sid: string): Promise<number> {
    const result = await pool.query('select count(*)::int as n from session where sid = $1', [sid]);
    return result.rows[0].n;
}

describe('POST /api/auth/register', () => {
    it('creates the account, returns it without secrets, and signs the user in', async () => {
        const agent = request.agent(app);
        const res = await register(agent, alice);

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
        id: '1',
        username: 'alice_1',
        email: 'Alice@Example.com',
        displayName: 'alice_1',
        bio: null,
        photoUrl: null,
    });
    expect(typeof res.body.user.createdAt).toBe('string');
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const me = await agent.get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe('alice_1');
    });

    it('stores an argon2id hash, never the password, and creates the profile', async () => {
    await register(request(app), alice);

    const user = await pool.query('select password_hash from users where username = $1', ['alice_1']);
    const hash: string = user.rows[0].password_hash;
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain(alice.password);

    const profile = await pool.query('select display_name, bio from profiles');
    expect(profile.rows).toEqual([{ display_name: 'alice_1', bio: null }]);
    });

    it('trims spaces around the username and email', async () => {
    const res = await register(request(app), {
        username: '  bob_2  ',
        email: '  bob@example.com ',
        password: 'a long password',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.username).toBe('bob_2');
    expect(res.body.user.email).toBe('bob@example.com');
    });

    it('rejects blank fields with a message for each', async () => {
        const res = await register(request(app), { username: '', email: '   ', password: '' });
        expect(res.status).toBe(422);
        expect(res.body.error.fields).toEqual({
            username: 'Username is required',
            email: 'Email address is required',
            password: 'Password is required',
        });
    });

    it('rejects a request with no body', async () => {
        const res = await register(request(app));
        expect(res.status).toBe(422);
        expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'password', 'username']);
    });

    it('rejects an invalid email address', async () => {
        const res = await register(request(app), { ...alice, email: 'not-an-email' });
        expect(res.status).toBe(422);
        expect(res.body.error.fields).toEqual({ email: 'Enter a valid email address' });
    });

    it('enforces the password length limits (8 to 128)', async () => {
        const tooShort = await register(request(app), { ...alice, password: '1234567' });
        expect(tooShort.body.error.fields).toEqual({
            password: 'Password must be at least 8 characters',
        });

    const tooLong = await register(request(app), { ...alice, password: 'x'.repeat(129) });
    expect(tooLong.body.error.fields).toEqual({
        password: 'Password must be 128 characters or fewer',
    });

    const justRight = await register(request(app), { ...alice, password: '12345678' });
    expect(justRight.status).toBe(201);
    });

    it('enforces the username rules', async () => {
        const cases: Array<[string, string]> = [
            ['ab', 'Username must be at least 3 characters'],
            ['a b c', 'Username can only contain letters, numbers and underscores'],
            ['emoji😀', 'Username can only contain letters, numbers and underscores'],
            ['x'.repeat(31), 'Username must be 30 characters or fewer'],
        ];
        for (const [username, message] of cases) {
            const res = await register(request(app), { ...alice, username });
            expect(res.status, username).toBe(422);
            expect(res.body.error.fields, username).toEqual({ username: message });
        }
    });

    it('names the username when it is taken, ignoring letter case', async () => {
        await register(request(app), alice);
        const res = await register(request(app), {
            username: 'ALICE_1',
            email: 'other@example.com',
            password: 'a long password',
        });
        expect(res.status).toBe(409);
        expect(res.body.error.fields).toEqual({ username: 'This username is already taken' });
    });

    it('names the email when it is taken, ignoring letter case', async () => {
        await register(request(app), alice);
        const res = await register(request(app), {
            username: 'someone_else',
            email: 'ALICE@EXAMPLE.COM',
            password: 'a long password',
        });
    expect(res.status).toBe(409);
    expect(res.body.error.fields).toEqual({ email: 'This email address is already registered' });
    });

    it('names both fields when both are taken', async () => {
        await register(request(app), alice);
        const res = await register(request(app), { ...alice, username: 'Alice_1' });
        expect(res.status).toBe(409);
        expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'username']);
    });

    it('lets exactly one of two simultaneous registrations through', async () => {
        const results = await Promise.all([register(request(app), alice), register(request(app), alice)]);
        expect(results.map((res) => res.status).sort()).toEqual([201, 409]);

    const counts = await pool.query(
        'select (select count(*)::int from users) as users, (select count(*)::int from profiles) as profiles',
    );
    expect(counts.rows[0]).toEqual({ users: 1, profiles: 1 });
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await register(request(app), alice);
  });

  it('signs in with the email in any letter case', async () => {
    const agent = request.agent(app);
    const res = await login(agent, { email: 'ALICE@example.COM', password: alice.password });
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe('alice_1');

    const me = await agent.get('/api/me');
    expect(me.status).toBe(200);
  });

  it('answers a wrong password with a general error and no session', async () => {
    const res = await login(request(app), { email: alice.email, password: 'wrong password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({
        code: 'invalid_credentials',
        message: 'Incorrect email or password',
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('answers an unknown email exactly like a wrong password', async () => {
    const wrongPassword = await login(request(app), {
      email: alice.email,
      password: 'wrong password',
    });
    const unknownEmail = await login(request(app), {
      email: 'nobody@example.com',
      password: 'wrong password',
    });
    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  it('rejects blank fields with a message for each', async () => {
    const res = await login(request(app), { email: '', password: '' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({
        email: 'Email address is required',
        password: 'Password is required',
    });
  });

  it('gives each login its own new session id', async () => {
    const first = await login(request(app), { email: alice.email, password: alice.password });
    const second = await login(request(app), { email: alice.email, password: alice.password });
    expect(sessionIdFrom(first)).toBeTruthy();
    expect(sessionIdFrom(first)).not.toBe(sessionIdFrom(second));
  });
});

describe('GET /api/me and POST /api/auth/logout', () => {
  it('requires a signed-in user', async () => {
    const res = await request(app).get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('logout ends the session on the server and clears the cookie', async () => {
    const agent = request.agent(app);
    const registered = await register(agent, alice);
    const sid = sessionIdFrom(registered)!;
    expect(await sessionRows(sid)).toBe(1);
    expect((await agent.get('/api/me')).status).toBe(200);

    const out = await agent.post('/api/auth/logout').set('Origin', ORIGIN);
    expect(out.status).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/sid=;/);

    expect(await sessionRows(sid)).toBe(0);
    expect((await agent.get('/api/me')).status).toBe(401);
  });

  it('logout works when nobody is signed in', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', ORIGIN);
    expect(res.status).toBe(204);
  });

  it('a stolen old cookie stops working after logout', async () => {
    const agent = request.agent(app);
    const registered = await register(agent, alice);
    const cookie = String(registered.headers['set-cookie']).split(';')[0]!;

    await agent.post('/api/auth/logout').set('Origin', ORIGIN);
    const replay = await request(app).get('/api/me').set('Cookie', cookie);
    expect(replay.status).toBe(401);
    });

    it('ends the session when its user no longer exists', async () => {
        const agent = request.agent(app);
        await register(agent, alice);
        await pool.query('delete from users');

        const res = await agent.get('/api/me');
        expect(res.status).toBe(401);
    });
});