import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth.js';
import { query } from '../db/pool.js';
import { unauthorized } from '../http/errors.js';

/**
 * Resolve the signed-in user from the Better Auth session cookie and map it to
 * the A3 customer. Sets req.user = { id, email, name, customerEmail } or null.
 */
export async function loadUser(req) {
  if (req.user !== undefined) return req.user;
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session?.user) { req.user = null; return null; }
  const rows = await query('SELECT customer_email FROM app_account WHERE auth_user_id = ?', [session.user.id]);
  if (!rows.length) { req.user = null; return null; } // account not provisioned for the app
  req.user = {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    customerEmail: rows[0].customer_email,
  };
  return req.user;
}

/** Express middleware: 401 unless signed in with a provisioned account. */
export async function requireUser(req, _res, next) {
  try {
    const user = await loadUser(req);
    if (!user) throw unauthorized();
    next();
  } catch (err) { next(err); }
}

/** Express middleware: attach req.user when present, never fail. */
export async function optionalUser(req, _res, next) {
  try { await loadUser(req); next(); } catch (err) { next(err); }
}
