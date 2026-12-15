import { sql } from 'drizzle-orm';
import { Router } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { db, pool } from '../src/db/index.js';
import { currentUserId, requireAuth } from '../src/http/require-auth.js';

// Throwaway routes that exercise the plumbing. They are mounted only in tests.
const testRoutes = Router();
testRoutes.post('/test/login', (req, res) => {
  req.session.userId = 42;
  res.json({ ok: true });
});
testRoutes.get('/test/secret', requireAuth, (req, res) => {
  res.json({ userId: currentUserId(req) });
});
testRoutes.post('/test/register', async (req, res) => {
  const { username, email } = req.body as { username: string; email: string };
  await db.execute(
    sql`insert into users (username, email, password_hash) values (${username}, ${email}, 'h')`,
  );
  res.status(201).json({ ok: true });
});
testRoutes.get('/test/boom', () => {
  throw new Error('secret internal detail');
});

const app = createApp({ extraRoutes: testRoutes });
const GOOD_ORIGIN = 'http://localhost:5173';

beforeAll(async () => {
  await db.execute(sql`truncate users restart identity cascade`);
});

afterAll(async () => {
  await pool.end();
});

describe('error format and routing', () => {
  it('serves the health route', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns the JSON error shape for an unknown route', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
    expect(res.body.error.message).toBeTypeOf('string');
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/test/register')
      .set('Origin', GOOD_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_json');
  });

  it('returns 413 for an oversized body', async () => {
    const res = await request(app)
      .post('/api/test/register')
      .set('Origin', GOOD_ORIGIN)
      .send({ username: 'x'.repeat(200_000), email: 'a@b.co' });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('payload_too_large');
  });

  it('hides internal error details from the client', async () => {
    const res = await request(app).get('/api/test/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('internal_error');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });
});

describe('origin check (CSRF)', () => {
  it('rejects a state-changing request from another origin', async () => {
    const res = await request(app)
      .post('/api/test/register')
      .set('Origin', 'http://evil.example')
      .send({ username: 'mallory', email: 'm@x.com' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('allows the front end origin and requests with no Origin header', async () => {
    const fromApp = await request(app)
      .post('/api/test/register')
      .set('Origin', GOOD_ORIGIN)
      .send({ username: 'carol', email: 'carol@x.com' });
    expect(fromApp.status).toBe(201);

    const noOrigin = await request(app)
      .post('/api/test/register')
      .send({ username: 'dave', email: 'dave@x.com' });
    expect(noOrigin.status).toBe(201);
  });

  it('does not check safe methods', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://evil.example');
    expect(res.status).toBe(200);
  });
});

describe('duplicate username and email', () => {
  it('maps a duplicate username (different case) to a 409 on the username field', async () => {
    await request(app).post('/api/test/register').send({ username: 'Erin', email: 'erin@x.com' });
    const res = await request(app)
      .post('/api/test/register')
      .send({ username: 'ERIN', email: 'other@x.com' });
    expect(res.status).toBe(409);
    expect(res.body.error.fields).toEqual({ username: 'This username is already taken' });
  });

  it('maps a duplicate email (different case) to a 409 on the email field', async () => {
    await request(app).post('/api/test/register').send({ username: 'frank', email: 'frank@x.com' });
    const res = await request(app)
      .post('/api/test/register')
      .send({ username: 'frank2', email: 'FRANK@X.COM' });
    expect(res.status).toBe(409);
    expect(res.body.error.fields).toEqual({ email: 'This email address is already registered' });
  });

  it('still returns 500 for database errors that are not duplicates', async () => {
    // Username fails the format CHECK constraint (a space), which is not a unique violation.
    const res = await request(app)
      .post('/api/test/register')
      .send({ username: 'bad name', email: 'bad@x.com' });
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('internal_error');
  });
});

describe('sessions and requireAuth', () => {
  it('rejects a signed-out request with 401', async () => {
    const res = await request(app).get('/api/test/secret');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('keeps the user signed in with a secure cookie stored in Postgres', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/api/test/login');
    expect(login.status).toBe(200);

    const cookie = String(login.headers['set-cookie'] ?? '');
    expect(cookie).toContain('sid=');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const secret = await agent.get('/api/test/secret');
    expect(secret.status).toBe(200);
    expect(secret.body).toEqual({ userId: 42 });

    const stored = await pool.query('select count(*)::int as n from session');
    expect(stored.rows[0].n).toBeGreaterThan(0);
  });

  it('does not create a session for a visitor who never logs in', async () => {
    const before = await pool.query('select count(*)::int as n from session');
    const res = await request(app).get('/api/health');
    expect(res.headers['set-cookie']).toBeUndefined();
    const after = await pool.query('select count(*)::int as n from session');
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });
});