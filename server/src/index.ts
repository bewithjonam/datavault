import { createApp } from './app.js';
import { env } from './config/env.js';
import { assertDatabaseConnection, pool } from './db/pool.js';

async function main(): Promise<void> {
  try {
    await assertDatabaseConnection();
  } catch (err) {
    console.error(`Cannot connect to PostgreSQL at ${env.DATABASE_URL.replace(/\/\/.*@/, '//***@')}`);
    console.error(err instanceof Error ? err.message : err);
    console.error('Is the database running? Did you run "npm run db:create && npm run db:migrate"?');
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`API listening on http://localhost:${env.PORT}  (${env.NODE_ENV})`);
  });

  const shutdown = (signal: string) => {
    console.log(`\n${signal} received, shutting down…`);
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 5_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
