// Apply pending A4 migrations to DB_NAME. Usage: npm run db:migrate
import { getPool, closePool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';

const conn = await getPool().getConnection();
try {
  await runMigrations(conn);
  console.log('migrations up to date');
} finally {
  conn.release();
  await closePool();
}
