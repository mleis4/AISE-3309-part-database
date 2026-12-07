import crypto from 'node:crypto';
import { query, withTransaction } from '../db/pool.js';
import { conflict, invalid, notFound } from '../http/errors.js';
import { lockForWrite } from './access.js';
import { catalogueLineId, draftLineId } from './lineIds.js';

export const newBomId = () => crypto.randomBytes(10).toString('hex');
const GONE = 'That line is no longer in this BOM. Reload to see the latest version.';

/** Owned BOMs and BOMs shared with the caller, with role and line counts. */
export async function listBoms(user) {
  return query(
    `SELECT m.bom_id AS id, m.BOM_name AS name, m.revision, b.Date_created AS createdAt,
            m.updated_at AS updatedAt,
            CASE WHEN m.CustomerEmail = ? THEN 'owner' ELSE a.role END AS role,
            CASE WHEN m.CustomerEmail = ? THEN NULL
                 ELSE COALESCE(NULLIF(TRIM(CONCAT(COALESCE(o.FirstName, ''), ' ', COALESCE(o.LastName, ''))), ''), m.CustomerEmail)
            END AS ownerName,
            (SELECT COUNT(*) FROM bomline bl
              WHERE bl.CustomerEmail = m.CustomerEmail AND bl.BOM_name = m.BOM_name) AS lineCount,
            (SELECT COUNT(*) FROM a4_draft_line d WHERE d.bom_id = m.bom_id) AS draftCount,
            p.visibility
       FROM a4_bom_meta m
       JOIN bom b ON b.CustomerEmail = m.CustomerEmail AND b.BOM_name = m.BOM_name
       LEFT JOIN a4_bom_access a ON a.bom_id = m.bom_id AND a.account_id = ?
       LEFT JOIN customer o ON o.Email = m.CustomerEmail
       LEFT JOIN a4_publication p ON p.bom_id = m.bom_id
      WHERE m.CustomerEmail = ? OR a.account_id IS NOT NULL
      ORDER BY m.updated_at DESC, m.BOM_name`,
    [user.customerEmail, user.customerEmail, user.id, user.customerEmail],
  );
}

/** Insert a BOM header and its metadata on conn. Throws 409 on a duplicate name. */
export async function insertBom(conn, customerEmail, name) {
  try {
    await conn.execute('INSERT INTO bom (CustomerEmail, BOM_name, Date_created) VALUES (?, ?, CURRENT_DATE)', [customerEmail, name]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      throw conflict('duplicate_name', `You already have a BOM named "${name}". Choose another name.`, { name: 'This name is already used.' });
    }
    throw err;
  }
  const bomId = newBomId();
  await conn.execute('INSERT INTO a4_bom_meta (bom_id, CustomerEmail, BOM_name) VALUES (?, ?, ?)', [bomId, customerEmail, name]);
  return bomId;
}

export async function createBom(user, name) {
  const bomId = await withTransaction((conn) => insertBom(conn, user.customerEmail, name));
  return { bomId, revision: 1 };
}

/** Full workspace for a resolved BOM: catalogue lines with selections, then draft lines. */
export async function getWorkspace(bom) {
  const [lines, drafts, pub] = await Promise.all([
    query(
      `SELECT bl.ManufacturerName, bl.Manufacturer_PartNum, bl.Quantity, p.Name, p.Category,
              s.DistributorName AS selDistributor, s.Distributor_PartNum AS selSku,
              l.UnitPrice AS selUnitPrice, l.Packaging AS selPackaging,
              COALESCE(x.currency, 'CAD') AS selCurrency, x.product_url AS selUrl,
              q.distributor AS mqDistributor, q.unit_price AS mqUnitPrice, q.currency AS mqCurrency,
              q.shipping_estimate AS mqShipping, q.product_url AS mqUrl, q.estimate_type AS mqType
         FROM bomline bl
         JOIN part p ON p.ManufacturerName = bl.ManufacturerName AND p.Manufacturer_PartNum = bl.Manufacturer_PartNum
         LEFT JOIN (bomselection s
                    JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum)
                ON s.CustomerEmail = bl.CustomerEmail AND s.BOM_name = bl.BOM_name
               AND l.ManufacturerName = bl.ManufacturerName AND l.Manufacturer_PartNum = bl.Manufacturer_PartNum
         LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
         LEFT JOIN a4_manual_quote q ON q.bom_id = ? AND q.ManufacturerName = bl.ManufacturerName
               AND q.Manufacturer_PartNum = bl.Manufacturer_PartNum
        WHERE bl.CustomerEmail = ? AND bl.BOM_name = ?
        ORDER BY p.Category, bl.ManufacturerName, bl.Manufacturer_PartNum`,
      [bom.bomId, bom.email, bom.name],
    ),
    query(
      `SELECT draft_id, label, quantity, manufacturer_hint, mpn_hint, note
         FROM a4_draft_line WHERE bom_id = ? ORDER BY draft_id`,
      [bom.bomId],
    ),
    query('SELECT visibility, token FROM a4_publication WHERE bom_id = ?', [bom.bomId]),
  ]);

  const catalogue = lines.map((r) => ({
    id: catalogueLineId(r.ManufacturerName, r.Manufacturer_PartNum),
    kind: 'catalogue',
    manufacturer: r.ManufacturerName,
    mpn: r.Manufacturer_PartNum,
    name: r.Name,
    category: r.Category,
    quantity: r.Quantity,
    selection: r.selDistributor
      ? { kind: 'catalogue', distributor: r.selDistributor, sku: r.selSku, unitPrice: r.selUnitPrice,
          currency: r.selCurrency, packaging: r.selPackaging, productUrl: r.selUrl }
      : r.mqDistributor
        ? { kind: 'manual', distributor: r.mqDistributor, unitPrice: r.mqUnitPrice, currency: r.mqCurrency,
            shippingEstimate: r.mqShipping, productUrl: r.mqUrl, estimateType: r.mqType }
        : null,
  }));
  const draftLines = drafts.map((d) => ({
    id: draftLineId(d.draft_id),
    kind: 'draft',
    label: d.label,
    quantity: d.quantity,
    manufacturerHint: d.manufacturer_hint,
    mpnHint: d.mpn_hint,
    note: d.note,
  }));

  return {
    id: bom.bomId,
    name: bom.name,
    role: bom.role,
    revision: bom.revision,
    createdAt: bom.createdAt,
    publication: pub[0]
      ? { visibility: pub[0].visibility, token: bom.role === 'owner' ? pub[0].token : undefined }
      : null,
    lines: [...catalogue, ...draftLines],
  };
}

async function requirePart(conn, manufacturer, mpn) {
  const [rows] = await conn.execute(
    'SELECT ManufacturerName, Manufacturer_PartNum, Name FROM part WHERE ManufacturerName = ? AND Manufacturer_PartNum = ?',
    [manufacturer, mpn],
  );
  if (!rows.length) throw invalid('That part is not in the catalogue.', { mpn: 'Pick a part from the catalogue search.' });
  return rows[0];
}

async function getLineQty(conn, bom, manufacturer, mpn, { lock = false } = {}) {
  const [rows] = await conn.execute(
    `SELECT Quantity FROM bomline
      WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?${lock ? ' FOR UPDATE' : ''}`,
    [bom.email, bom.name, manufacturer, mpn],
  );
  return rows[0]?.Quantity ?? null;
}

/**
 * Add a catalogue part to the BOM. An existing line for the same part is a
 * 409 unless onDuplicate is 'merge' (add quantities) or 'skip'.
 */
export async function addCatalogueLine(conn, bom, input) {
  // Use the catalogue's spelling of the key (the collation is case-insensitive).
  const part = await requirePart(conn, input.manufacturer, input.mpn);
  const { quantity, onDuplicate } = input;
  const manufacturer = part.ManufacturerName;
  const mpn = part.Manufacturer_PartNum;
  const existing = await getLineQty(conn, bom, manufacturer, mpn, { lock: true });
  if (existing !== null) {
    if (onDuplicate === 'merge') {
      const merged = existing + quantity;
      if (merged > 1_000_000) throw invalid('Merged quantity is too large.', { quantity: 'Total must be 1,000,000 or less.' });
      await conn.execute(
        `UPDATE bomline SET Quantity = ?
          WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?`,
        [merged, bom.email, bom.name, manufacturer, mpn],
      );
      return catalogueLineId(manufacturer, mpn);
    }
    if (onDuplicate === 'skip') return catalogueLineId(manufacturer, mpn);
    throw conflict('duplicate_line',
      `${manufacturer} ${mpn} is already in this BOM (quantity ${existing}). Merge the quantities or edit the existing line.`,
      { mpn: 'Already in this BOM.' });
  }
  await conn.execute(
    `INSERT INTO bomline (CustomerEmail, BOM_name, ManufacturerName, Manufacturer_PartNum, Quantity)
     VALUES (?, ?, ?, ?, ?)`,
    [bom.email, bom.name, manufacturer, mpn, quantity],
  );
  return catalogueLineId(manufacturer, mpn);
}

export async function addLine(user, bomId, expectedRevision, input) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, expectedRevision);
    let lineId;
    if (input.kind === 'draft') {
      const [res] = await conn.execute(
        `INSERT INTO a4_draft_line (bom_id, label, quantity, manufacturer_hint, mpn_hint, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [bom.bomId, input.label, input.quantity, input.manufacturerHint ?? null, input.mpnHint ?? null, input.note ?? null],
      );
      lineId = draftLineId(res.insertId);
    } else {
      lineId = await addCatalogueLine(conn, bom, input);
    }
    return { bomId: bom.bomId, revision: bom.revision, lineId };
  });
}

/** Change a catalogue line's quantity, a draft line's quantity/label, or resolve a draft. */
export async function updateLine(user, bomId, expectedRevision, line, changes) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, expectedRevision);
    if (line.kind === 'catalogue') {
      if (changes.quantity == null) throw invalid('Quantity is required.', { quantity: 'Enter a quantity.' });
      const [res] = await conn.execute(
        `UPDATE bomline SET Quantity = ?
          WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?`,
        [changes.quantity, bom.email, bom.name, line.manufacturer, line.mpn],
      );
      if (res.affectedRows === 0) throw notFound(GONE);
      return { bomId: bom.bomId, revision: bom.revision, lineId: catalogueLineId(line.manufacturer, line.mpn) };
    }

    const [drafts] = await conn.execute(
      'SELECT draft_id, label, quantity FROM a4_draft_line WHERE draft_id = ? AND bom_id = ? FOR UPDATE',
      [line.draftId, bom.bomId],
    );
    const draft = drafts[0];
    if (!draft) throw notFound(GONE);

    if (changes.resolve) {
      // Move the draft into bomline atomically; explicit merge/skip for an existing part.
      const lineId = await addCatalogueLine(conn, bom, {
        manufacturer: changes.resolve.manufacturer,
        mpn: changes.resolve.mpn,
        quantity: changes.quantity ?? draft.quantity,
        onDuplicate: changes.onDuplicate,
      });
      await conn.execute('DELETE FROM a4_draft_line WHERE draft_id = ?', [draft.draft_id]);
      return { bomId: bom.bomId, revision: bom.revision, lineId };
    }
    await conn.execute(
      'UPDATE a4_draft_line SET quantity = ?, label = ? WHERE draft_id = ?',
      [changes.quantity ?? draft.quantity, changes.label ?? draft.label, draft.draft_id],
    );
    return { bomId: bom.bomId, revision: bom.revision, lineId: draftLineId(draft.draft_id) };
  });
}

/** Delete the selected listing and manual quote for one part of a BOM (C3 cleanup). */
export async function clearSelection(conn, bom, manufacturer, mpn) {
  await conn.execute(
    `DELETE s FROM bomselection s
       JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum
      WHERE s.CustomerEmail = ? AND s.BOM_name = ?
        AND l.ManufacturerName = ? AND l.Manufacturer_PartNum = ?`,
    [bom.email, bom.name, manufacturer, mpn],
  );
  await conn.execute(
    'DELETE FROM a4_manual_quote WHERE bom_id = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?',
    [bom.bomId, manufacturer, mpn],
  );
}

/**
 * Delete a line and, for a catalogue line, its selected listing or manual quote
 * in the same transaction (A3 rule C3). A published BOM keeps at least one
 * catalogue line (C5).
 */
export async function deleteLine(user, bomId, expectedRevision, line) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, expectedRevision);
    if (line.kind === 'draft') {
      const [res] = await conn.execute('DELETE FROM a4_draft_line WHERE draft_id = ? AND bom_id = ?', [line.draftId, bom.bomId]);
      if (res.affectedRows === 0) throw notFound(GONE);
      return { bomId: bom.bomId, revision: bom.revision };
    }

    const [[{ n: lineCount }]] = await conn.execute(
      'SELECT COUNT(*) AS n FROM bomline WHERE CustomerEmail = ? AND BOM_name = ?',
      [bom.email, bom.name],
    );
    if (lineCount <= 1) {
      const [shared] = await conn.execute(
        'SELECT 1 FROM sharedproject WHERE CustomerEmail = ? AND BOM_name = ?',
        [bom.email, bom.name],
      );
      if (shared.length) {
        throw conflict('published_needs_line',
          'This BOM is published, so it must keep at least one part. Unpublish it first, then remove the last line.');
      }
    }

    await clearSelection(conn, bom, line.manufacturer, line.mpn);
    const [res] = await conn.execute(
      `DELETE FROM bomline
        WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?`,
      [bom.email, bom.name, line.manufacturer, line.mpn],
    );
    if (res.affectedRows === 0) throw notFound(GONE);
    return { bomId: bom.bomId, revision: bom.revision };
  });
}

/**
 * Save the chosen offer for a catalogue line: a catalogue listing of that exact
 * part, a manual planning quote, or none. The previous choice is cleared in the
 * same transaction so a line never has two sources (A3 rule C3).
 */
export async function setSelection(user, bomId, expectedRevision, line, sel) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, expectedRevision);
    if (line.kind !== 'catalogue') throw invalid('Resolve this line to a catalogue part before choosing an offer.');
    const qty = await getLineQty(conn, bom, line.manufacturer, line.mpn, { lock: true });
    if (qty === null) throw notFound(GONE);

    await clearSelection(conn, bom, line.manufacturer, line.mpn);
    if (sel.kind === 'catalogue') {
      const [listing] = await conn.execute(
        `SELECT 1 FROM listing WHERE DistributorName = ? AND Distributor_PartNum = ?
            AND ManufacturerName = ? AND Manufacturer_PartNum = ?`,
        [sel.distributor, sel.sku, line.manufacturer, line.mpn],
      );
      if (!listing.length) throw invalid('That offer is not a listing for this part.', { sku: 'Choose an offer from Compare offers.' });
      await conn.execute(
        'INSERT INTO bomselection (CustomerEmail, BOM_name, DistributorName, Distributor_PartNum) VALUES (?, ?, ?, ?)',
        [bom.email, bom.name, sel.distributor, sel.sku],
      );
    } else if (sel.kind === 'manual') {
      await conn.execute(
        `INSERT INTO a4_manual_quote (bom_id, ManufacturerName, Manufacturer_PartNum, distributor, unit_price,
                                      currency, shipping_estimate, product_url, estimate_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planning_estimate')`,
        [bom.bomId, line.manufacturer, line.mpn, sel.distributor, sel.unitPrice, sel.currency,
          sel.shippingEstimate ?? null, sel.productUrl ?? null],
      );
    }
    return { bomId: bom.bomId, revision: bom.revision, lineId: catalogueLineId(line.manufacturer, line.mpn) };
  });
}

/**
 * Swap a catalogue line to a substitute part, keeping its quantity. The old
 * line's chosen offer is cleared in the same transaction (A3 rule C3). If the
 * substitute is already in the BOM the quantities are merged. When offer is
 * given ({ distributor, sku }) it must be a listing of the substitute and is
 * saved as the new line's chosen offer.
 */
export async function replaceLine(user, bomId, expectedRevision, line, target, offer = null) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, expectedRevision);
    if (line.kind !== 'catalogue') throw invalid('Only catalogue lines can be swapped to a substitute.');
    const qty = await getLineQty(conn, bom, line.manufacturer, line.mpn, { lock: true });
    if (qty === null) throw notFound(GONE);
    const part = await requirePart(conn, target.manufacturer, target.mpn);
    if (part.ManufacturerName.toLowerCase() === line.manufacturer.toLowerCase()
        && part.Manufacturer_PartNum.toLowerCase() === line.mpn.toLowerCase()) {
      throw invalid('Choose a different part than the current one.');
    }
    await clearSelection(conn, bom, line.manufacturer, line.mpn);
    await conn.execute(
      `DELETE FROM bomline
        WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?`,
      [bom.email, bom.name, line.manufacturer, line.mpn],
    );
    const existing = await getLineQty(conn, bom, part.ManufacturerName, part.Manufacturer_PartNum, { lock: true });
    const lineId = await addCatalogueLine(conn, bom, {
      manufacturer: part.ManufacturerName, mpn: part.Manufacturer_PartNum, quantity: qty, onDuplicate: 'merge',
    });
    let offerSaved = false;
    if (offer && existing === null) {
      const [listing] = await conn.execute(
        `SELECT 1 FROM listing WHERE DistributorName = ? AND Distributor_PartNum = ?
            AND ManufacturerName = ? AND Manufacturer_PartNum = ?`,
        [offer.distributor, offer.sku, part.ManufacturerName, part.Manufacturer_PartNum],
      );
      if (!listing.length) throw invalid('That offer is not a listing for the substitute part.');
      await conn.execute(
        'INSERT INTO bomselection (CustomerEmail, BOM_name, DistributorName, Distributor_PartNum) VALUES (?, ?, ?, ?)',
        [bom.email, bom.name, offer.distributor, offer.sku],
      );
      offerSaved = true;
    }
    return { bomId: bom.bomId, revision: bom.revision, lineId, merged: existing !== null, offerSaved };
  });
}

/** Delete a whole BOM (owner only). Lines, selections, access and publication cascade. */
export async function deleteBom(user, bomId) {
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, undefined, 'owner');
    await conn.execute('DELETE FROM bom WHERE CustomerEmail = ? AND BOM_name = ?', [bom.email, bom.name]);
    return { bomId: bom.bomId };
  });
}
