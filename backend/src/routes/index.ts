import { Router } from 'express';
import { pool } from '../db/index.js';
import { authRouter } from './auth.js';
import { commentsRouter } from './comments.js';
import { conversationsRouter } from './conversations.js';
import { meRouter } from './me.js';
import { photosRouter } from './photos.js';
import { postsRouter } from './posts.js';
import { usersRouter } from './users.js';

export const apiRouter = Router();

/** Liveness: the process is up. Does not touch the database. */
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

/** Readiness: the database answers. */
apiRouter.get('/ready', async (_req, res) => {
  await pool.query('select 1');
  res.json({ status: 'ready' });
});

apiRouter.use('/auth', authRouter);
apiRouter.use('/me', meRouter);
apiRouter.use('/posts', postsRouter);
apiRouter.use('/comments', commentsRouter);
apiRouter.use('/users', usersRouter);
apiRouter.use('/conversations', conversationsRouter);
apiRouter.use('/photos', photosRouter);
