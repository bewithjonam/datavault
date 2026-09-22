import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load ./server/.env first, then fall back to the repo-root .env.
// Variables already present in process.env always win.
loadDotenv({ path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '..', '.env')] });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url({ message: 'DATABASE_URL must be a valid postgres:// URL' }),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  MAX_JSON_BODY: z.string().default('25mb'),
  MAX_IMPORT_BODY: z.string().default('50mb'),
  /**
   * auto  = SSL on unless the host is localhost/127.0.0.1 (default)
   * true  = always SSL, false = never SSL
   */
  DATABASE_SSL: z.enum(['auto', 'true', 'false']).default('auto'),
  /** PEM-encoded CA certificate (DigitalOcean: the "CA certificate" download / ${db.CA_CERT}). */
  DATABASE_CA_CERT: z.string().optional(),
  /**
   * Verify the server certificate. Defaults to true when DATABASE_CA_CERT is set, false otherwise
   * (managed providers sign with a private CA that Node does not trust out of the box).
   */
  DATABASE_SSL_REJECT_UNAUTHORIZED: z.enum(['true', 'false']).optional(),
  /** Set to true behind a TLS-terminating proxy / load balancer (DigitalOcean App Platform, Heroku, nginx). */
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  /** Apply pending SQL migrations when the server starts (default true). */
  AUTO_MIGRATE: z.enum(['true', 'false']).default('true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues}\n\nCopy .env.example to .env and fill in the values.`);
  process.exit(1);
}

const dbHost = (() => {
  try {
    return new URL(parsed.data.DATABASE_URL).hostname;
  } catch {
    return '';
  }
})();
const isLocalDb = ['localhost', '127.0.0.1', '::1', ''].includes(dbHost);

const sslEnabled =
  parsed.data.DATABASE_SSL === 'true' ? true : parsed.data.DATABASE_SSL === 'false' ? false : !isLocalDb;

// Some providers hand out a CA cert with literal "\n" sequences instead of real newlines.
const caCert = parsed.data.DATABASE_CA_CERT?.replace(/\\n/g, '\n').trim() || undefined;

export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  isProd: parsed.data.NODE_ENV === 'production',
  trustProxy: parsed.data.TRUST_PROXY === 'true',
  autoMigrate: parsed.data.AUTO_MIGRATE === 'true',
  db: {
    host: dbHost,
    ssl: sslEnabled,
    caCert,
    rejectUnauthorized:
      parsed.data.DATABASE_SSL_REJECT_UNAUTHORIZED !== undefined
        ? parsed.data.DATABASE_SSL_REJECT_UNAUTHORIZED === 'true'
        : caCert !== undefined,
  },
};
