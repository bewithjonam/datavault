import { createApp } from './app.js';
import { env } from './config/env.js';
import { assertDatabaseConnection, pool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';

async function main(): Promise<void> {
  try {
    await assertDatabaseConnection();
  } catch (err) {
    console.error(`Cannot connect to PostgreSQL at ${env.DATABASE_URL.replace(/\/\/.*@/, '//***@')}`);
    console.error(err instanceof Error ? err.message : err);
    console.error(`SSL: ${env.db.ssl ? `on (verify=${env.db.rejectUnauthorized}, ca=${env.db.caCert ? 'set' : 'none'})` : 'off'}`);
    const msg = err instanceof Error ? err.message : String(err);
    if (/no encryption|SSL (?:off|required)/i.test(msg)) {
      console.error('Hint: the server requires SSL. Set DATABASE_SSL=true.');
    } else if (/self.signed|certificate|CERT_/i.test(msg)) {
      console.error('Hint: certificate not trusted. Set DATABASE_CA_CERT to the provider CA (PEM), or DATABASE_SSL_REJECT_UNAUTHORIZED=false.');
    } else if (/does not support SSL/i.test(msg)) {
      console.error('Hint: the server does not speak SSL. Set DATABASE_SSL=false.');
    } else {
      console.error('Is the database running? Did you run "npm run db:create && npm run db:migrate"?');
    }
    process.exit(1);
  }

  if (env.autoMigrate) {
    try {
      await runMigrations();
    } catch (err) {
      console.error('Migration failed:', err instanceof Error ? err.message : err);
      console.error('Fix the migration or start with AUTO_MIGRATE=false to skip.');
      process.exit(1);
    }
  } else {
    console.log('migrations: skipped (AUTO_MIGRATE=false)');
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`API listening on http://localhost:${env.PORT}  (${env.NODE_ENV})`);
    console.log(`Table browser:     http://localhost:${env.PORT}/`);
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
