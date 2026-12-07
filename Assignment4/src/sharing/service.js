import crypto from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { conflict, notFound } from '../http/errors.js';
import { lockForWrite } from '../boms/access.js';
import { insertBom } from '../boms/service.js';

export const CATEGORIES = ['Robotics', 'Power', 'Sensors', 'Audio', 'IoT', 'Tools', 'Other'];
const newToken = () => crypto.randomBytes(18).toString('base64url');

/**
 * Publish (or republish) a BOM snapshot on conn. bom = { bomId, email, name }.
 * Upserts the A3 sharedproject row (title/description), the publication
 * record (keeps its token on republish) and replaces the snapshot rows with
 * the current catalogue lines and, when chosen, the selected supplier link.
 * C5: a BOM with no catalogue lines cannot be published.
 */
export async function publishSnapshot(conn, bom, { visibility, title, description, category, includeSuppliers = false }) {
  const [lines] = await conn.execute(
    `SELECT bl.ManufacturerName, bl.Manufacturer_PartNum, p.Name, bl.Quantity,
            s.DistributorName AS supplier, x.product_url AS supplierUrl
       FROM bomline bl
       JOIN part p ON p.ManufacturerName = bl.ManufacturerName AND p.Manufacturer_PartNum = bl.Manufacturer_PartNum
       LEFT JOIN (bomselection s
                  JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum)
              ON s.CustomerEmail = bl.CustomerEmail AND s.BOM_name = bl.BOM_name
             AND l.ManufacturerName = bl.ManufacturerName AND l.Manufacturer_PartNum = bl.Manufacturer_PartNum
       LEFT JOIN a4_listing_ext x ON x.DistributorName = s.DistributorName AND x.Distributor_PartNum = s.Distributor_PartNum
      WHERE bl.CustomerEmail = ? AND bl.BOM_name = ?
      ORDER BY p.Category, bl.ManufacturerName, bl.Manufacturer_PartNum`,
    [bom.email, bom.name],
  );
  if (!lines.length) {
    throw conflict('empty_bom', 'Add at least one catalogue part before publishing this BOM.');
  }

  try {
    await conn.execute(
      `INSERT INTO sharedproject (CustomerEmail, BOM_name, Title, Description, Date_shared)
       VALUES (?, ?, ?, ?, CURRENT_DATE)
       ON DUPLICATE KEY UPDATE Title = VALUES(Title), Description = VALUES(Description), Date_shared = CURRENT_DATE`,
      [bom.email, bom.name, title, description],
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      throw conflict('duplicate_title', `You already published another project titled "${title}". Choose a different title.`, { title: 'Already used by another of your projects.' });
    }
    throw err;
  }

  const [existing] = await conn.execute('SELECT publication_id, token FROM a4_publication WHERE bom_id = ? FOR UPDATE', [bom.bomId]);
  let publicationId;
  let token;
  if (existing.length) {
    ({ publication_id: publicationId, token } = existing[0]);
    await conn.execute(
      'UPDATE a4_publication SET visibility = ?, category = ?, published_at = CURRENT_TIMESTAMP WHERE publication_id = ?',
      [visibility, category, publicationId],
    );
    await conn.execute('DELETE FROM a4_publication_line WHERE publication_id = ?', [publicationId]);
  } else {
    token = newToken();
    const [res] = await conn.execute(
      'INSERT INTO a4_publication (bom_id, token, visibility, category) VALUES (?, ?, ?, ?)',
      [bom.bomId, token, visibility, category],
    );
    publicationId = res.insertId;
  }

  let position = 0;
  for (const l of lines) {
    await conn.execute(
      `INSERT INTO a4_publication_line (publication_id, position, ManufacturerName, Manufacturer_PartNum,
                                        part_name, quantity, supplier_name, supplier_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [publicationId, position++, l.ManufacturerName, l.Manufacturer_PartNum, l.Name, l.Quantity,
        includeSuppliers ? l.supplier : null, includeSuppliers ? l.supplierUrl : null],
    );
  }
  return { token, visibility, partCount: lines.length };
}

export async function publish(user, bomId, input) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, undefined, 'owner', { bump: false });
    const result = await publishSnapshot(conn, bom, input);
    return { bomId: bom.bomId, revision: bom.revision, ...result };
  });
}

/** Return to Restricted: revoke the guest token immediately and drop the shared listing. */
export async function unpublish(user, bomId) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, undefined, 'owner', { bump: false });
    await conn.execute('DELETE FROM a4_publication WHERE bom_id = ?', [bom.bomId]);
    await conn.execute('DELETE FROM sharedproject WHERE CustomerEmail = ? AND BOM_name = ?', [bom.email, bom.name]);
    return { bomId: bom.bomId, revision: bom.revision, visibility: 'restricted' };
  });
}

export async function getPublicationForOwner(bomId) {
  const rows = await query(
    `SELECT p.token, p.visibility, p.category, p.published_at AS publishedAt, s.Title AS title, s.Description AS description,
            (SELECT COUNT(*) FROM a4_publication_line pl WHERE pl.publication_id = p.publication_id) AS partCount,
            (SELECT COUNT(*) FROM a4_publication_line pl WHERE pl.publication_id = p.publication_id AND pl.supplier_name IS NOT NULL) AS supplierCount
       FROM a4_publication p
       JOIN a4_bom_meta m ON m.bom_id = p.bom_id
       JOIN sharedproject s ON s.CustomerEmail = m.CustomerEmail AND s.BOM_name = m.BOM_name
      WHERE p.bom_id = ?`,
    [bomId],
  );
  const r = rows[0];
  return r ? { ...r, partCount: Number(r.partCount), includeSuppliers: Number(r.supplierCount) > 0 } : null;
}

/** Marketplace: bounded list of snapshots listed publicly, with title search and category filter. */
export async function listMarketplace({ q, category, limit = 48, offset = 0 }) {
  const where = ["p.visibility = 'marketplace'"];
  const params = [];
  if (category) { where.push('p.category = ?'); params.push(category); }
  if (q) {
    where.push('(s.Title LIKE ? OR s.Description LIKE ?)');
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like, like);
  }
  const rows = await query(
    `SELECT p.token, s.Title AS title, s.Description AS description, p.category, p.published_at AS publishedAt,
            COUNT(pl.Manufacturer_PartNum) AS partCount, COALESCE(SUM(pl.quantity), 0) AS unitCount
       FROM a4_publication p
       JOIN a4_bom_meta m ON m.bom_id = p.bom_id
       JOIN sharedproject s ON s.CustomerEmail = m.CustomerEmail AND s.BOM_name = m.BOM_name
       LEFT JOIN a4_publication_line pl ON pl.publication_id = p.publication_id
      WHERE ${where.join(' AND ')}
      GROUP BY p.publication_id, p.token, s.Title, s.Description, p.category, p.published_at
      ORDER BY p.published_at DESC, s.Title, p.publication_id
      LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    params,
  );
  return rows.map((r) => ({ ...r, partCount: Number(r.partCount), unitCount: Number(r.unitCount) }));
}

/** Read-only public projection of a snapshot. Only publishable fields. */
export async function getPublicProject(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{16,40}$/.test(token)) throw notFound('This link is no longer available.');
  const rows = await query(
    `SELECT p.publication_id, p.token, p.visibility, p.category, p.published_at AS publishedAt,
            s.Title AS title, s.Description AS description
       FROM a4_publication p
       JOIN a4_bom_meta m ON m.bom_id = p.bom_id
       JOIN sharedproject s ON s.CustomerEmail = m.CustomerEmail AND s.BOM_name = m.BOM_name
      WHERE p.token = ?`,
    [token],
  );
  const pub = rows[0];
  if (!pub) throw notFound('This link is no longer available. The owner may have made the project private.');
  const lines = await query(
    `SELECT ManufacturerName AS manufacturer, Manufacturer_PartNum AS mpn, part_name AS name, quantity,
            supplier_name AS supplier, supplier_url AS supplierUrl
       FROM a4_publication_line WHERE publication_id = ? ORDER BY position`,
    [pub.publication_id],
  );
  return {
    token: pub.token, title: pub.title, description: pub.description, category: pub.category,
    visibility: pub.visibility, publishedAt: pub.publishedAt, partCount: lines.length, lines,
  };
}

/**
 * Copy a current publication into a new private BOM owned by the caller.
 * One transaction: lock the publication, insert the header (409 on a duplicate
 * name) and copy the snapshot lines. Supplier choices are left for the new
 * owner. Any failure rolls back header and lines together.
 */
export async function copyPublication(user, token, name) {
  return withTransaction(async (conn) => {
    const [pubs] = await conn.execute('SELECT publication_id FROM a4_publication WHERE token = ? FOR UPDATE', [token]);
    if (!pubs.length) throw notFound('This link is no longer available. The owner may have made the project private.');
    const bomId = await insertBom(conn, user.customerEmail, name);
    const [res] = await conn.execute(
      `INSERT INTO bomline (CustomerEmail, BOM_name, ManufacturerName, Manufacturer_PartNum, Quantity)
       SELECT ?, ?, ManufacturerName, Manufacturer_PartNum, quantity
         FROM a4_publication_line WHERE publication_id = ?`,
      [user.customerEmail, name, pubs[0].publication_id],
    );
    return { bomId, revision: 1, lineCount: res.affectedRows };
  });
}
