import mysql from 'mysql2/promise';
import { config } from '../config.js';

let pool;

const isLoopback = (host) => ['127.0.0.1', 'localhost', '::1'].includes(host);

function poolOptions(overrides = {}) {
  return {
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
      ...overrides,
  };
}

/** Shared connection pool for app queries. On Vercel each function instance keeps a small pool. */
export function getPool() {
  if (!pool) pool = mysql.createPool(poolOptions());
  return pool;
}

let authPool;
/**
 * Separate pool for Better Auth. It must get real Date objects for TIMESTAMP
 * columns: with dateStrings the session expiry check compares a string to a
 * Date (always false), so expired sessions were accepted.
 */
export function getAuthPool() {
  if (!authPool) authPool = mysql.createPool(poolOptions({ dateStrings: false, connectionLimit: Math.max(2, Math.ceil(config.db.connectionLimit / 2)) }));
  return authPool;
}

/** Run a prepared statement on the pool and return rows. */
export async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

/**
 * Run fn(conn) inside one transaction on one connection.
 * Commits on success, rolls back on any thrown error. The connection is
 * released, or destroyed if the rollback itself failed.
 */
export async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  let result;
  try {
    await conn.beginTransaction();
    result = await fn(conn);
    await conn.commit();
  } catch (err) {
    try {
      await conn.rollback();
      conn.release();
    } catch {
      conn.destroy(); // never return a broken connection to the pool
    }
    throw err;
  }
  conn.release();
  return result;
}

export async function closePool() {
  if (pool) { await pool.end(); pool = undefined; }
  if (authPool) { await authPool.end(); authPool = undefined; }
}
