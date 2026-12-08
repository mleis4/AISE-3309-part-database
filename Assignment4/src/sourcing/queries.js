import { query } from '../db/pool.js';

/*
 * Order quantity for one listing: the requested quantity raised to the
 * listing's minimum order, then rounded up to its order multiple. A3 listings
 * without an a4_listing_ext row default to minimum 1, multiple 1.
 *   order_qty = CEIL(GREATEST(req, min_order) / order_multiple) * order_multiple
 * A listing is eligible when its stock is known and covers order_qty.
 * The same expressions are used by the offer comparison and the audit.
 */
const ORDER_QTY = `CEIL(GREATEST(?, COALESCE(x.min_order, 1)) / COALESCE(x.order_multiple, 1)) * COALESCE(x.order_multiple, 1)`;

/**
 * Complex query 1: stock-aware offer comparison for one part.
 * Joins part, listing, distributor and the A4 listing details; computes the
 * order quantity, eligibility and estimated total (order qty x unit price +
 * the distributor's shipping fee) in SQL with DECIMAL arithmetic; ranks
 * eligible CAD offers by estimated total.
 */
export async function compareOffers(manufacturer, mpn, quantity) {
  return query(
    `SELECT o.*,
            CAST(o.orderQuantity * o.unitPrice AS DECIMAL(12,2))                 AS merchandise,
            CAST(o.orderQuantity * o.unitPrice + o.shippingFee AS DECIMAL(12,2)) AS estimatedTotal,
            RANK() OVER (ORDER BY o.eligible DESC, (o.currency = 'CAD') DESC,
                                  o.orderQuantity * o.unitPrice + o.shippingFee) AS offerRank
       FROM (
         SELECT l.DistributorName AS distributor, l.Distributor_PartNum AS sku, l.Packaging AS packaging,
                l.UnitPrice AS unitPrice, COALESCE(x.currency, 'CAD') AS currency,
                CASE WHEN COALESCE(x.stock_unknown, FALSE) THEN NULL ELSE l.StockQuantity END AS stock,
                COALESCE(x.min_order, 1) AS minOrder, COALESCE(x.order_multiple, 1) AS orderMultiple,
                ${ORDER_QTY} AS orderQuantity,
                CASE WHEN COALESCE(x.stock_unknown, FALSE) THEN NULL
                     WHEN l.StockQuantity >= ${ORDER_QTY} THEN 1 ELSE 0 END AS eligible,
                d.ShippingFee AS shippingFee, l.EstShipTime AS estShipDays, l.LastUpdated AS lastUpdated,
                x.product_url AS productUrl, COALESCE(x.source_type, 'a3_sample') AS source,
                x.checked_at AS checkedAt, p.Name AS partName
           FROM part p
           JOIN listing l      ON l.ManufacturerName = p.ManufacturerName
                              AND l.Manufacturer_PartNum = p.Manufacturer_PartNum
           JOIN distributor d  ON d.Name = l.DistributorName
           LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName
                                     AND x.Distributor_PartNum = l.Distributor_PartNum
          WHERE p.ManufacturerName = ? AND p.Manufacturer_PartNum = ?
       ) o
      ORDER BY offerRank, o.unitPrice, o.distributor`,
    [quantity, quantity, manufacturer, mpn],
  );
}

/**
 * Complex query 2: BOM stock audit.
 * For every line of one BOM, LEFT JOIN its listings (so lines with no offers
 * stay), group by line, and compute the best single-listing known stock, the
 * number of eligible listings at the line's order quantity, and the amount
 * short. Unknown stock is counted separately from zero. With shortageOnly the
 * HAVING clause keeps only lines that cannot be filled from one listing.
 */
export async function stockAudit(email, bomName, { shortageOnly = false } = {}) {
  return query(
    `SELECT bl.ManufacturerName AS manufacturer, bl.Manufacturer_PartNum AS mpn, p.Name AS name,
            p.Category AS category, bl.Quantity AS required,
            COUNT(l.Distributor_PartNum) AS offerCount,
            MAX(CASE WHEN COALESCE(x.stock_unknown, FALSE) THEN NULL ELSE l.StockQuantity END) AS bestStock,
            SUM(CASE WHEN l.Distributor_PartNum IS NOT NULL AND NOT COALESCE(x.stock_unknown, FALSE)
                      AND l.StockQuantity >= CEIL(GREATEST(bl.Quantity, COALESCE(x.min_order, 1))
                                                  / COALESCE(x.order_multiple, 1)) * COALESCE(x.order_multiple, 1)
                     THEN 1 ELSE 0 END) AS eligibleOffers,
            SUM(CASE WHEN COALESCE(x.stock_unknown, FALSE) THEN 1 ELSE 0 END) AS unknownStockOffers,
            MIN(l.UnitPrice) AS lowestUnitPrice
       FROM bomline bl
       JOIN part p ON p.ManufacturerName = bl.ManufacturerName AND p.Manufacturer_PartNum = bl.Manufacturer_PartNum
       LEFT JOIN listing l ON l.ManufacturerName = bl.ManufacturerName
                          AND l.Manufacturer_PartNum = bl.Manufacturer_PartNum
       LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName
                                 AND x.Distributor_PartNum = l.Distributor_PartNum
      WHERE bl.CustomerEmail = ? AND bl.BOM_name = ?
      GROUP BY bl.ManufacturerName, bl.Manufacturer_PartNum, p.Name, p.Category, bl.Quantity
     ${shortageOnly ? 'HAVING eligibleOffers = 0' : ''}
      ORDER BY eligibleOffers = 0 DESC, bl.ManufacturerName, bl.Manufacturer_PartNum`,
    [email, bomName],
  );
}

/** Catalogue search by text (name/MPN/manufacturer), exact MPN and category. */
export async function searchParts({ q, mpn, category, limit = 25, offset = 0 }) {
  const where = [];
  const params = [];
  if (mpn) { where.push('p.Manufacturer_PartNum = ?'); params.push(mpn); }
  if (category) { where.push('p.Category = ?'); params.push(category); }
  if (q) {
    where.push('(p.Name LIKE ? OR p.Manufacturer_PartNum LIKE ? OR p.ManufacturerName LIKE ?)');
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like, like, like);
  }
  // Rank and page first, then add the review summary (A2 /AvgStarRating) for the page's rows only.
  const rows = await query(
    `SELECT pg.*,
            (SELECT ROUND(AVG(r.StarRating), 1) FROM review r
              WHERE r.ManufacturerName = pg.manufacturer AND r.Manufacturer_PartNum = pg.mpn) AS avgStarRating,
            (SELECT COUNT(*) FROM review r
              WHERE r.ManufacturerName = pg.manufacturer AND r.Manufacturer_PartNum = pg.mpn) AS reviewCount
       FROM (
         SELECT p.ManufacturerName AS manufacturer, p.Manufacturer_PartNum AS mpn, p.Name AS name,
                p.Category AS category, p.Datasheet_link AS datasheetUrl,
                COUNT(l.Distributor_PartNum) AS offerCount, MIN(l.UnitPrice) AS fromPrice,
                MAX(CASE WHEN x.source_type = 'planning_estimate' THEN 1 ELSE 0 END) AS verified,
                (p.Manufacturer_PartNum = ?) AS exactMpn
           FROM part p
           LEFT JOIN listing l ON l.ManufacturerName = p.ManufacturerName AND l.Manufacturer_PartNum = p.Manufacturer_PartNum
           LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          GROUP BY p.ManufacturerName, p.Manufacturer_PartNum, p.Name, p.Category, p.Datasheet_link
          ORDER BY verified DESC, exactMpn DESC, p.Name, p.ManufacturerName, p.Manufacturer_PartNum
          LIMIT ${Number(limit)} OFFSET ${Number(offset)}
       ) pg
      ORDER BY pg.verified DESC, pg.exactMpn DESC, pg.name, pg.manufacturer, pg.mpn`,
    [q || mpn || '', ...params],
  );
  return rows.map(({ exactMpn, ...r }) => ({
    ...r, offerCount: Number(r.offerCount), verified: Boolean(Number(r.verified)),
    // A2 derived attribute /AvgStarRating, one decimal, null without reviews
    avgStarRating: r.avgStarRating === null ? null : Number(r.avgStarRating), reviewCount: Number(r.reviewCount),
  }));
}

export async function listCategories() {
  const rows = await query('SELECT Category AS category, COUNT(*) AS n FROM part GROUP BY Category ORDER BY Category');
  return rows.map((r) => ({ category: r.category, count: Number(r.n) }));
}
