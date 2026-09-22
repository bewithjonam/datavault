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
  MAX_JSON_BODY: z.string().default('2mb'),
  MAX_IMPORT_BODY: z.string().default('25mb'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${issues}\n\nCopy .env.example to .env and fill in the values.`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
  isProd: parsed.data.NODE_ENV === 'production',
};
