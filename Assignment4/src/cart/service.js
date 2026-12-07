// Shopping cart on the A3 shoppingcart / cartline tables (no A4 migration).
// Every function takes the signed-in user's customer email from the session.
// Money is computed in SQL as DECIMAL and returned as strings, matching the
// A2 derived attributes /Subtotal, /ShippingPrice and /TotalPrice.
import { query, withTransaction } from '../db/pool.js';
import { invalid, notFound } from '../http/errors.js';

export const MAX_QTY = 1_000_000;
const NO_LINE = 'That item is not in your cart. Reload to see the latest cart.';

/** Cart lines with part info and the line subtotal, grouped by distributor. */
export async function getCart(email) {
  const [lines, groups, totals, header] = await Promise.all([
    query(
      `SELECT c.DistributorName AS distributor, c.Distributor_PartNum AS sku, c.Quantity AS quantity,
              l.ManufacturerName AS manufacturer, l.Manufacturer_PartNum AS mpn, p.Name AS partName,
              l.Packaging AS packaging, l.UnitPrice AS unitPrice, l.StockQuantity AS stock,
              l.EstShipTime AS estShipDays, COALESCE(x.currency, 'CAD') AS currency,
              COALESCE(x.stock_unknown, FALSE) AS stockUnknown, x.product_url AS productUrl,
              CAST(c.Quantity * l.UnitPrice AS DECIMAL(14,2)) AS subtotal
         FROM cartline c
         JOIN listing l ON l.DistributorName = c.DistributorName AND l.Distributor_PartNum = c.Distributor_PartNum
         JOIN part p ON p.ManufacturerName = l.ManufacturerName AND p.Manufacturer_PartNum = l.Manufacturer_PartNum
         LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
        WHERE c.CustomerEmail = ?
        ORDER BY c.DistributorName, l.ManufacturerName, l.Manufacturer_PartNum, c.Distributor_PartNum`,
      [email],
    ),
    query(
      `SELECT c.DistributorName AS distributor, d.Website AS website,
              COUNT(*) AS lineCount, SUM(c.Quantity) AS units,
              CAST(SUM(c.Quantity * l.UnitPrice) AS DECIMAL(14,2))                 AS subtotal,
              d.ShippingFee                                                        AS shippingPrice,
              CAST(SUM(c.Quantity * l.UnitPrice) + d.ShippingFee AS DECIMAL(14,2)) AS totalPrice
         FROM cartline c
         JOIN listing l ON l.DistributorName = c.DistributorName AND l.Distributor_PartNum = c.Distributor_PartNum
         JOIN distributor d ON d.Name = c.DistributorName
        WHERE c.CustomerEmail = ?
        GROUP BY c.DistributorName, d.Website, d.ShippingFee
        ORDER BY c.DistributorName`,
      [email],
    ),
    query(
      `SELECT COUNT(*) AS distributorCount,
              COALESCE(SUM(g.lineCount), 0) AS lineCount, COALESCE(SUM(g.units), 0) AS units,
              CAST(COALESCE(SUM(g.subtotal), 0) AS DECIMAL(14,2))      AS subtotal,
              CAST(COALESCE(SUM(g.shippingPrice), 0) AS DECIMAL(14,2)) AS shippingPrice,
              CAST(COALESCE(SUM(g.subtotal + g.shippingPrice), 0) AS DECIMAL(14,2)) AS totalPrice
         FROM (SELECT COUNT(*) AS lineCount, SUM(c.Quantity) AS units,
                      SUM(c.Quantity * l.UnitPrice) AS subtotal, d.ShippingFee AS shippingPrice
                 FROM cartline c
                 JOIN listing l ON l.DistributorName = c.DistributorName AND l.Distributor_PartNum = c.Distributor_PartNum
                 JOIN distributor d ON d.Name = c.DistributorName
                WHERE c.CustomerEmail = ?
                GROUP BY c.DistributorName, d.ShippingFee) g`,
      [email],
    ),
    query('SELECT Date_created AS createdAt FROM shoppingcart WHERE CustomerEmail = ?', [email]),
  ]);

  const toLine = (r) => {
    const stockUnknown = Boolean(Number(r.stockUnknown));
    const short = !stockUnknown && r.quantity > r.stock;
    return {
      distributor: r.distributor, sku: r.sku, manufacturer: r.manufacturer, mpn: r.mpn,
      partName: r.partName, packaging: r.packaging, unitPrice: r.unitPrice, currency: r.currency,
      quantity: r.quantity, stock: stockUnknown ? null : r.stock, estShipDays: r.estShipDays,
      productUrl: r.productUrl || null, subtotal: r.subtotal,
      stockWarning: short ? `Only ${r.stock} in stock at ${r.distributor}; you have ${r.quantity} in your cart.` : null,
    };
  };
  const t = totals[0];
  return {
    createdAt: header[0]?.createdAt || null,
    groups: groups.map((g) => ({
      distributor: g.distributor, website: g.website || null,
      lineCount: Number(g.lineCount), units: Number(g.units),
      subtotal: g.subtotal, shippingPrice: g.shippingPrice, totalPrice: g.totalPrice,
      lines: lines.filter((l) => l.distributor === g.distributor).map(toLine),
    })),
    totals: {
      distributorCount: Number(t.distributorCount), lineCount: Number(t.lineCount), units: Number(t.units),
      subtotal: t.subtotal, shippingPrice: t.shippingPrice, totalPrice: t.totalPrice,
    },
  };
}

/** Add quantity of one listing, creating the cart header if missing. Returns the new line quantity. */
export async function addLine(email, distributor, sku, quantity) {
  return withTransaction(async (conn) => {
    const [found] = await conn.execute(
      'SELECT 1 FROM listing WHERE DistributorName = ? AND Distributor_PartNum = ?', [distributor, sku]);
    if (!found.length) throw notFound(`No listing ${sku} from ${distributor}.`);
    await conn.execute('INSERT IGNORE INTO shoppingcart (CustomerEmail, Date_created) VALUES (?, CURDATE())', [email]);
    // Lock the cart header so concurrent adds to the same cart serialise.
    await conn.execute('SELECT CustomerEmail FROM shoppingcart WHERE CustomerEmail = ? FOR UPDATE', [email]);
    const [cur] = await conn.execute(
      'SELECT Quantity FROM cartline WHERE CustomerEmail = ? AND DistributorName = ? AND Distributor_PartNum = ?',
      [email, distributor, sku]);
    const next = (cur[0]?.Quantity || 0) + quantity;
    if (next > MAX_QTY) {
      throw invalid(`That would make ${next} in your cart; the most for one line is ${MAX_QTY}.`, { quantity: `Enter a number up to ${MAX_QTY - (cur[0]?.Quantity || 0)}.` });
    }
    await conn.execute(
      `INSERT INTO cartline (CustomerEmail, DistributorName, Distributor_PartNum, Quantity) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Quantity = Quantity + VALUES(Quantity)`,
      [email, distributor, sku, quantity]);
    return { distributor, sku, quantity: next, merged: Boolean(cur.length) };
  });
}

export async function setQuantity(email, distributor, sku, quantity) {
  const r = await query(
    'UPDATE cartline SET Quantity = ? WHERE CustomerEmail = ? AND DistributorName = ? AND Distributor_PartNum = ?',
    [quantity, email, distributor, sku]);
  if (!r.affectedRows) throw notFound(NO_LINE);
  return { distributor, sku, quantity };
}

export async function removeLine(email, distributor, sku) {
  const r = await query(
    'DELETE FROM cartline WHERE CustomerEmail = ? AND DistributorName = ? AND Distributor_PartNum = ?',
    [email, distributor, sku]);
  if (!r.affectedRows) throw notFound(NO_LINE);
  return { removed: true };
}

/** Empty the cart. The shoppingcart header row is kept (it records Date_created). */
export async function emptyCart(email) {
  const r = await query('DELETE FROM cartline WHERE CustomerEmail = ?', [email]);
  return { removed: r.affectedRows };
}

/** Number of lines, for the top bar badge. */
export async function countLines(email) {
  const r = await query('SELECT COUNT(*) AS n FROM cartline WHERE CustomerEmail = ?', [email]);
  return Number(r[0].n);
}
