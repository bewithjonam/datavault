/**
 * Minimal forward-only SQL migration runner.
 * Applies every ../migrations/NNN_*.sql file not yet recorded in schema_migrations,
 * in filename order, each inside its own transaction.
 *
 * Used two ways:
 *   - automatically at server startup (AUTO_MIGRATE=true, the default)
 *   - as a CLI:  npm run migrate  (dev, tsx)  /  npm run migrate:prod  (compiled)
 */
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool, withTransaction } from './pool.js';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');

// Arbitrary constant; all instances of this app use the same key so only one migrates at a time.
const ADVISORY_LOCK_KEY = 7_248_113_901;

export interface MigrationResult {
  applied: string[];
  skipped: number;
}

export async function runMigrations(log: (msg: string) => void = console.log): Promise<MigrationResult> {
  const client = await pool.connect();
  try {
    // Block until any other instance finishes migrating.
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const appliedSet = new Set(
      (await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name),
    );

    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    const applied: string[] = [];
    let skipped = 0;

    for (const file of files) {
      if (appliedSet.has(file)) {
        skipped += 1;
        continue;
      }
      const sql = await readFile(join(migrationsDir, file), 'utf8');
      await withTransaction(async (tx) => {
        await tx.query(sql);
        await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      });
      log(`migration applied: ${file}`);
      applied.push(file);
    }

    log(
      applied.length === 0
        ? `migrations: database is up to date (${skipped} already applied)`
        : `migrations: applied ${applied.length}, ${skipped} already applied`,
    );
    return { applied, skipped };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

// CLI entry point: `node dist/db/migrate.js` or `tsx src/db/migrate.ts`
const isCli = process.argv[1] !== undefined && /migrate\.(ts|js)$/.test(process.argv[1]);
if (isCli) {
  runMigrations()
    .catch((err) => {
      console.error('Migration failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
