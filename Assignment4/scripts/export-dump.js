// Export DB_NAME to db/export/ep_sourcer_a4_dump.sql with mysqldump.
// Account and session data stay out of the archive: auth_*, app_account,
// a4_bom_access and a4_review_usage are exported as structure only.
// Usage: npm run db:export [-- --out path]
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outIdx = process.argv.indexOf('--out');
const out = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : path.join(here, '..', 'db', 'export', 'ep_sourcer_a4_dump.sql');
const PRIVATE_TABLES = ['auth_user', 'auth_session', 'auth_account', 'auth_verification', 'app_account', 'a4_bom_access', 'a4_review_usage'];

const common = ['-h', config.db.host, '-P', String(config.db.port), '-u', config.db.user,
  '--single-transaction', '--set-gtid-purged=OFF', '--no-tablespaces', '--skip-column-statistics',
  '--default-character-set=utf8mb4'];
if (config.db.ssl) common.push('--ssl-mode=REQUIRED');
const env = { ...process.env, MYSQL_PWD: config.db.password };

function dump(args) {
  const r = spawnSync('mysqldump', [...common, ...args], { env, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (r.error) throw new Error(`mysqldump not found on PATH (${r.error.message}). Install the MySQL client tools.`);
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
}

const db = config.db.database;
const data = dump([...PRIVATE_TABLES.map((t) => `--ignore-table=${db}.${t}`), '--routines', db]);
const structure = dump(['--no-data', db, ...PRIVATE_TABLES]);
// Views get DEFINER=`user`@`host`; strip it so any account can restore the dump.
// Views dumped from a Windows console carry cp850 session charsets, which TiDB rejects; the view text is ASCII.
const strip = (s) => s.replace(/cp850_general_ci/g, 'utf8mb4_0900_ai_ci').replace(/= cp850 \*\//g, '= utf8mb4 */').replace(/\/\*!50013 DEFINER=`[^`]*`@`[^`]*` SQL SECURITY DEFINER \*\/\n?/g, '').replace(/DEFINER=`[^`]*`@`[^`]*` ?/g, '');
const header = `-- Engineering Part Sourcer (AISE 3309 Group 6, Assignment 4) database export\n-- Source schema: ${db}. A3 tables + A4 migrations + seed catalogue and prepared projects.\n-- Account/session tables are structure only. Restore, then run npm run accounts:provision.\n\n`;
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, header + strip(data) + '\n-- Account and session tables (structure only)\n' + strip(structure));
console.log(`wrote ${path.relative(process.cwd(), out)}`);
