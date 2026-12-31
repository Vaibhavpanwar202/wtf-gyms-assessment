import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { loadConfig } from './config';
import { createPool, withTransaction } from './db';
import { log } from './log';

/** Applies each file in migrations/ once. The advisory lock makes concurrent runs safe. */
export async function migrate(pool: Pool) {
  const dir = path.join(__dirname, '..', 'migrations');
  await withTransaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(727001)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      const done = await db.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (done.rowCount) continue;
      await db.query(readFileSync(path.join(dir, name), 'utf8'));
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      log('info', 'migration applied', { name });
    }
  });
}

if (require.main === module) {
  const pool = createPool(loadConfig().databaseUrl);
  migrate(pool)
    .then(() => pool.end())
    .catch((err) => {
      log('error', 'migration failed', { error: err.message });
      process.exit(1);
    });
}
