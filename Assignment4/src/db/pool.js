import mysql from 'mysql2/promise';
import { config } from '../config.js';

let pool;

const isLoopback = (host) => ['127.0.0.1', 'localhost', '::1'].includes(host);

/** Shared connection pool. On Vercel each function instance keeps a small pool. */
export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      connectionLimit: config.db.connectionLimit,
      waitForConnections: true,
      maxIdle: config.db.connectionLimit,
      idleTimeout: 60_000,
      enableKeepAlive: true,
      timezone: 'Z',
      dateStrings: true,
      decimalNumbers: false, // keep DECIMAL as strings for exact money
      // MySQL 8 caching_sha2_password over plain TCP needs the server key. Only
      // allowed for loopback connections; hosted databases use TLS instead.
      allowPublicKeyRetrieval: !config.db.ssl && isLoopback(config.db.host),
      ssl: config.db.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
    });
  }
  return pool;
}

/** Run a prepared statement on the pool and return rows. */
export async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

/**
 * Run fn(conn) inside one transaction on one connection.
 * Commits on success, rolls back on any thrown error, always releases.
 */
export async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch { /* connection may be gone */ }
    throw err;
  } finally {
    conn.release();
  }
}

export async function closePool() {
  if (pool) { await pool.end(); pool = undefined; }
}
