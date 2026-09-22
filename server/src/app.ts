import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { recordsRouter } from './routes/records.js';
import { batchesRouter } from './routes/batches.js';
import { cycleCountsRouter } from './routes/cycleCounts.js';
import { storesRouter } from './routes/stores.js';
import { tablesRouter } from './routes/tables.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { pool } from './db/pool.js';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.trustProxy) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    }),
  );
  app.use(morgan(env.isProd ? 'combined' : 'dev'));

  // Cycle-count imports are multi-MB, so that router parses its own body with a larger limit.
  app.use('/api/cycle-counts', cycleCountsRouter);
  app.use('/api/stores', storesRouter);

  app.use(express.json({ limit: env.MAX_JSON_BODY }));

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'down' });
    }
  });

  app.use('/api/records', recordsRouter);
  app.use('/api/batches', batchesRouter);
  app.use('/api/tables', tablesRouter);

  // Index page: read-only table browser (server/public)
  app.use(express.static(publicDir, { index: 'index.html' }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
