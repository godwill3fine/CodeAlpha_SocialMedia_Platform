import express, { type Router } from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { apiNotFound, errorHandler } from './http/error-handler.js';
import { originCheck } from './http/origin-check.js';
import { sessionMiddleware } from './http/session.js';
import { apiRouter } from './routes/index.js';

interface AppOptions {
  /** Extra routes mounted under /api. Used by tests; production passes nothing. */
    extraRoutes?: Router;
}

export function createApp(options: AppOptions = {}) {
    const app = express();

  // Behind a reverse proxy in production, so secure cookies and client IPs work.
    if (config.NODE_ENV === 'production') app.set('trust proxy', 1);

    app.use(helmet());
    app.use(express.json({ limit: '100kb' }));

    app.use('/api', originCheck);
    app.use('/api', sessionMiddleware);
    app.use('/api', apiRouter);
    if (options.extraRoutes) app.use('/api', options.extraRoutes);

  // These two must stay last: unknown /api routes, then the error formatter.
    app.use('/api', apiNotFound);
    app.use(errorHandler);

    return app;
}