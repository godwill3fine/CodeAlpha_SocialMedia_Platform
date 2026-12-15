import { Router } from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

// The limiter is switched off when NODE_ENV is "test". Switch it on for this file only,
// before the modules that read the config are imported.
process.env.NODE_ENV = 'development';
const { authRateLimiter } = await import('../src/http/rate-limit.js');
const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db/index.js');

const routes = Router();
routes.post('/test/limited', authRateLimiter, (_req, res) => {
  res.json({ ok: true });
});
const app = createApp({ extraRoutes: routes });

afterAll(async () => {
  await pool.end();
});

describe('auth rate limiter', () => {
  it('allows 10 attempts, then answers 429 in the standard error shape', async () => {
    for (let attempt = 1; attempt <= 10; attempt++) {
      const res = await request(app).post('/api/test/limited');
      expect(res.status, `attempt ${attempt}`).toBe(200);
    }
    const blocked = await request(app).post('/api/test/limited');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('rate_limited');
  });
});