import pg from 'pg';
import type { ConnectionOptions } from 'node:tls';
import { env } from '../config/env.js';

/**
 * Build the SSL settings explicitly instead of relying on `?sslmode=` in the URL.
 * pg-connection-string turns `sslmode=require` into full certificate verification,
 * which fails against managed providers (DigitalOcean, Heroku, Render, ...) whose
 * certificates are signed by a private CA.
 */
function buildSsl(): ConnectionOptions | false {
  if (!env.db.ssl) return false;
  const ssl: ConnectionOptions = { rejectUnauthorized: env.db.rejectUnauthorized };
  if (env.db.caCert) ssl.ca = env.db.caCert;
  return ssl;
}

/** Remove ssl-related query params so they cannot override the explicit `ssl` option. */
function stripSslParams(url: string): string {
  try {
    const u = new URL(url);
    for (const key of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) u.searchParams.delete(key);
    return u.toString();
  } catch {
    return url;
  }
}

export const sslConfig = buildSsl();

if (sslConfig && !sslConfig.ca && !sslConfig.rejectUnauthorized) {
  // eslint-disable-next-line no-console
  console.warn(
    `Connecting to ${env.db.host} over SSL without certificate verification. ` +
      'Set DATABASE_CA_CERT to the provider CA certificate to enable verification.',
  );
}

export const pool = new pg.Pool({
  connectionString: stripSslParams(env.DATABASE_URL),
  ssl: sslConfig,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('Unexpected PostgreSQL pool error', err);
});

/** Run `fn` inside a transaction; rolls back on any thrown error. */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function assertDatabaseConnection(): Promise<void> {
  await pool.query('SELECT 1');
}
