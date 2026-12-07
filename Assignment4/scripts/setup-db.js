// Create a fresh local database: restore the A3 dump, apply A4 migrations, seed.
// Usage: npm run db:setup -- --fresh      (drops and recreates DB_NAME)
//        npm run db:setup -- --dump path  (restore a different dump, e.g. the A4 export)
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const fresh = args.includes('--fresh');
const dumpIdx = args.indexOf('--dump');
const dumpPath = dumpIdx >= 0 ? path.resolve(args[dumpIdx + 1] || '.') : path.join(here, '..', '..', 'Assignment3', 'DUMP', 'ep_sourcer_dump.sql');
if (dumpIdx >= 0 && !args[dumpIdx + 1]) {
  console.error('--dump needs a file, e.g. npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql');
  process.exit(1);
}
if (!existsSync(dumpPath)) {
  console.error(`Dump not found: ${dumpPath}\nFrom the ZIP, use: npm run db:setup -- --fresh --dump db/export/ep_sourcer_a4_dump.sql`);
  process.exit(1);
}
const name = config.db.database;

if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('DB_NAME may contain only letters, digits and _');

const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(config.db.host);
const admin = await mysql.createConnection({
  host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password,
  multipleStatements: true,
  allowPublicKeyRetrieval: !config.db.ssl && isLoopback,
  ssl: config.db.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
});
try {
  const [[exists]] = await admin.query('SELECT COUNT(*) AS n FROM information_schema.schemata WHERE schema_name = ?', [name]);
  if (exists.n && !fresh) {
    console.error(`Database ${name} already exists. Re-run with --fresh to drop and recreate it.`);
    process.exit(1);
  }
  await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);
  await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  await admin.query(`USE \`${name}\``);
  console.log(`restoring ${path.relative(process.cwd(), dumpPath)} into ${name}`);
  await admin.query(await readFile(dumpPath, 'utf8'));
} finally {
  await admin.end();
}

// Migrations and seed run through the normal app pool.
await import('./migrate.js');
if (!args.includes('--no-seed')) await import('./seed.js');
