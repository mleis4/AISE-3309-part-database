// Build the coursework archive: source, lockfile, .env.example, README, migrations,
// seed, a fresh database export and docs. Never includes .env or node_modules.
// Usage: npm run package   (exports DB_NAME first; run against a clean seeded DB)
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist');
const zipName = 'AISE3309-Assignment04_Group6.zip';
const zipPath = path.join(outDir, zipName);

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
};

if (!process.argv.includes('--no-export')) run(process.execPath, ['scripts/export-dump.js']);

const include = ['README.md', 'SETUP.md', 'package.json', 'package-lock.json', '.env.example', 'vercel.json',
  'src', 'public', 'api', 'db/migrations', 'db/seed', 'db/export', 'scripts', 'test', 'docs',
  'ARCHITECTURE.md', 'DELIVERY.md', 'WORK-PACKAGES.md', 'CONTRIBUTING.md', 'AGENTS.md'].filter((p) => existsSync(path.join(root, p)));
mkdirSync(outDir, { recursive: true });
rmSync(zipPath, { force: true });
run('zip', ['-rq', zipPath, ...include, '-x', '*.env', '*/node_modules/*', '*.DS_Store', '*.local.sql']);
console.log(`wrote dist/${zipName}`);
