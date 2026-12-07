import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'db', 'migrations');

/** Split a migration file into statements. Files contain no procedures or triggers. */
export function splitSql(sql) {
  const withoutComments = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return withoutComments
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Apply every db/migrations/NNN_*.sql not yet recorded in a4_schema_migrations. */
export async function runMigrations(conn, { log = console.log } = {}) {
  await conn.query(`CREATE TABLE IF NOT EXISTS a4_schema_migrations (
    name VARCHAR(100) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const [appliedRows] = await conn.query('SELECT name FROM a4_schema_migrations');
  const applied = new Set(appliedRows.map((r) => r.name));
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const statements = splitSql(await readFile(path.join(MIGRATIONS_DIR, file), 'utf8'));
    log(`applying ${file} (${statements.length} statements)`);
    // MySQL DDL auto-commits, so a failed migration stops here and is not recorded.
    for (const stmt of statements) await conn.query(stmt);
    await conn.query('INSERT INTO a4_schema_migrations (name) VALUES (?)', [file]);
  }
}
