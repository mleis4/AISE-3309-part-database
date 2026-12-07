import { query, withTransaction } from '../db/pool.js';
import { invalid, notFound, conflict } from '../http/errors.js';
import { lockForWrite } from '../boms/access.js';

/** People with access: owner first, then named collaborators. */
export async function listAccess(bom) {
  const owner = await query(
    `SELECT u.id AS accountId, u.name, u.email
       FROM app_account a JOIN auth_user u ON u.id = a.auth_user_id
      WHERE a.customer_email = ?`,
    [bom.email],
  );
  const people = await query(
    `SELECT u.id AS accountId, u.name, u.email, x.role, x.granted_at AS grantedAt
       FROM a4_bom_access x JOIN auth_user u ON u.id = x.account_id
      WHERE x.bom_id = ? ORDER BY x.granted_at`,
    [bom.bomId],
  );
  return {
    owner: owner[0] ? { ...owner[0], role: 'owner' } : { accountId: null, name: bom.email, email: bom.email, role: 'owner' },
    people,
  };
}

/**
 * Grant or change a collaborator's role. The email must belong to an existing,
 * provisioned account (class build: no invitations to unknown addresses).
 */
export async function grantAccess(user, bomId, email, role) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, undefined, 'owner', { bump: false });
    const [accounts] = await conn.execute(
      `SELECT u.id, a.customer_email FROM auth_user u
         JOIN app_account a ON a.auth_user_id = u.id
        WHERE u.email = ?`,
      [email],
    );
    const target = accounts[0];
    if (!target) {
      throw invalid('No Part Sourcer account uses that email. Ask your teammate which email they sign in with.', { email: 'No account with this email.' });
    }
    if (target.customer_email.toLowerCase() === bom.email.toLowerCase()) {
      throw conflict('owner_access', 'You already own this BOM.', { email: 'This is the owner.' });
    }
    await conn.execute(
      `INSERT INTO a4_bom_access (bom_id, account_id, role) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE role = VALUES(role)`,
      [bom.bomId, target.id, role],
    );
    return { bomId: bom.bomId, accountId: target.id, role };
  });
}

export async function revokeAccess(user, bomId, accountId) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, undefined, 'owner', { bump: false });
    const [res] = await conn.execute('DELETE FROM a4_bom_access WHERE bom_id = ? AND account_id = ?', [bom.bomId, accountId]);
    if (!res.affectedRows) throw notFound('That person does not have access.');
    return { bomId: bom.bomId, accountId };
  });
}
