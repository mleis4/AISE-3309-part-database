import { getPool } from '../db/pool.js';
import { forbidden, notFound, conflict } from '../http/errors.js';

const RANK = { viewer: 1, editor: 2, owner: 3 };

/**
 * Look up a BOM by opaque id and the caller's role on it.
 * Returns { bomId, email, name, revision, role } or throws 404 when the BOM
 * does not exist or the caller has no access (never reveal existence).
 */
export async function resolveBom(bomId, user, runner = getPool(), { lock = false } = {}) {
  if (typeof bomId !== 'string' || !/^[a-f0-9]{8,32}$/.test(bomId)) throw notFound('BOM not found.');
  const [rows] = await runner.execute(
    `SELECT m.bom_id, m.CustomerEmail, m.BOM_name, m.revision, b.Date_created,
            a.role AS granted_role
       FROM a4_bom_meta m
       JOIN bom b ON b.CustomerEmail = m.CustomerEmail AND b.BOM_name = m.BOM_name
       LEFT JOIN a4_bom_access a ON a.bom_id = m.bom_id AND a.account_id = ?
      WHERE m.bom_id = ?${lock ? ' FOR UPDATE' : ''}`,
    [user.id, bomId],
  );
  const row = rows[0];
  if (!row) throw notFound('BOM not found.');
  const role = row.CustomerEmail.toLowerCase() === user.customerEmail.toLowerCase() ? 'owner' : row.granted_role;
  if (!role) throw notFound('BOM not found.');
  return {
    bomId: row.bom_id,
    email: row.CustomerEmail,
    name: row.BOM_name,
    revision: row.revision,
    createdAt: row.Date_created,
    role,
  };
}

export function hasRole(bom, minRole) {
  return RANK[bom.role] >= RANK[minRole];
}

export function assertRole(bom, minRole) {
  if (!hasRole(bom, minRole)) {
    throw forbidden(minRole === 'owner'
      ? 'Only the BOM owner can do this.'
      : 'You have view-only access to this BOM.');
  }
}

/**
 * Inside a transaction: lock the BOM row, recheck the caller's role, check the
 * expected revision and bump it. Throws 403/404/409. Returns the BOM with the
 * new revision (unless bump is false).
 */
export async function lockForWrite(conn, bomId, user, expectedRevision, minRole = 'editor', { bump = true } = {}) {
  const bom = await resolveBom(bomId, user, conn, { lock: true });
  assertRole(bom, minRole);
  if (expectedRevision !== undefined) {
    if (!Number.isInteger(expectedRevision)) {
      throw conflict('revision_required', 'Reload the BOM and try again.', { revision: 'Send the current revision number.' });
    }
    if (expectedRevision !== bom.revision) {
      throw conflict('stale_revision', 'Someone else changed this BOM. Reload to see the latest version, then try again.');
    }
  }
  // Access and publication changes lock the row but leave the content revision alone.
  if (!bump) return bom;
  await conn.execute('UPDATE a4_bom_meta SET revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE bom_id = ?', [bom.bomId]);
  return { ...bom, revision: bom.revision + 1 };
}
