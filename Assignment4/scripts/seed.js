// Load the catalogue and the Marketplace projects.
// Additive and idempotent: rows that already exist (A3 data, earlier runs, anything
// added through the app) are never overwritten or deleted, and a second run inserts nothing new.
// The hand-checked parts in db/seed/catalogue.json are upserted as before.
// Usage: npm run db:seed
import { closePool, withTransaction } from '../src/db/pool.js';
import { insertBom } from '../src/boms/service.js';
import { publishSnapshot } from '../src/sharing/service.js';
import { buildCatalogue } from './lib/catalogue.js';
import { shoppers, buildReviews } from './lib/activity.js';

export const SEED_OWNER = 'projects@partsourcer.test';
const BATCH = 400;
const started = Date.now();

async function insertBatches(conn, head, tail, rows, cols) {
  let affected = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const placeholders = chunk.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ');
    const [res] = await conn.query(`${head} VALUES ${placeholders} ${tail}`, chunk.flat());
    affected += res.affectedRows;
  }
  return affected;
}

// Spread publication dates over the year so the newest hand-written projects stay on top.
function publishedDate(slug) {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const day = new Date(Date.UTC(2026, 0, 12) + (h % 320) * 86400000);
  return day.toISOString().slice(0, 10);
}

const counts = await withTransaction(async (conn) => {
  const [partRows] = await conn.query('SELECT ManufacturerName AS m, Manufacturer_PartNum AS n FROM part');
  const existingKeys = new Set(partRows.map((r) => `${r.m}|${r.n}`.toUpperCase()));
  const [skuRows] = await conn.query('SELECT DistributorName AS d, Distributor_PartNum AS s FROM listing');
  const existingSkus = new Map();
  for (const r of skuRows) (existingSkus.get(r.d) || existingSkus.set(r.d, new Set()).get(r.d)).add(r.s);

  const cat = await buildCatalogue({ existingKeys, existingSkus });
  if (cat.missing.length) console.warn(`skipped ${cat.missing.length} project lines with unknown parts`);

  await conn.execute(
    `INSERT IGNORE INTO customer (Email, Username, FirstName, LastName)
     VALUES (?, 'partsourcer_projects', 'Part Sourcer', 'Projects')`,
    [SEED_OWNER],
  );

  // 1. Hand-checked parts and their verified listings (upsert, as in earlier releases)
  for (const p of cat.baseParts) {
    await conn.execute(
      `INSERT INTO part (ManufacturerName, Manufacturer_PartNum, Name, Description, Category, Datasheet_link)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Name = VALUES(Name), Description = VALUES(Description),
                               Category = VALUES(Category), Datasheet_link = VALUES(Datasheet_link)`,
      [p.manufacturer, p.mpn, p.name, p.description ?? null, p.category, p.datasheetUrl ?? null],
    );
  }
  for (const l of cat.baseListings) {
    await conn.execute(
      `INSERT INTO listing (DistributorName, Distributor_PartNum, ManufacturerName, Manufacturer_PartNum,
                            Packaging, UnitPrice, StockQuantity, EstShipTime, LastUpdated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Packaging = VALUES(Packaging), UnitPrice = VALUES(UnitPrice),
                               StockQuantity = VALUES(StockQuantity), EstShipTime = VALUES(EstShipTime),
                               LastUpdated = VALUES(LastUpdated)`,
      [l.distributor, l.sku, l.manufacturer, l.mpn, l.packaging, l.unitPrice, l.stock, l.estShipDays, `${l.checkedAt} 12:00:00`],
    );
    await conn.execute(
      `INSERT INTO a4_listing_ext (DistributorName, Distributor_PartNum, product_url, currency, source_type,
                                   min_order, order_multiple, stock_unknown, checked_at)
       VALUES (?, ?, ?, 'CAD', ?, ?, ?, FALSE, ?)
       ON DUPLICATE KEY UPDATE product_url = VALUES(product_url), source_type = VALUES(source_type),
                               min_order = VALUES(min_order), order_multiple = VALUES(order_multiple), checked_at = VALUES(checked_at)`,
      [l.distributor, l.sku, l.productUrl, l.sourceType || 'planning_estimate', l.minOrder || 1, l.orderMultiple || 1, l.checkedAt],
    );
  }

  // 2. Catalogue parts that are not in the database yet, with their distributor listings
  const parts = await insertBatches(conn,
    'INSERT INTO part (ManufacturerName, Manufacturer_PartNum, Name, Description, Category, Datasheet_link)', '',
    cat.parts.map((p) => [p.manufacturer, p.mpn, p.name, p.description, p.category, p.datasheetUrl]), [1, 2, 3, 4, 5, 6]);
  const stamp = `${cat.checkedAt} 12:00:00`;
  const listings = await insertBatches(conn,
    `INSERT INTO listing (DistributorName, Distributor_PartNum, ManufacturerName, Manufacturer_PartNum,
                          Packaging, UnitPrice, StockQuantity, EstShipTime, LastUpdated)`, '',
    cat.listings.map((l) => [l.distributor, l.sku, l.manufacturer, l.mpn, l.packaging, l.unitPrice, l.stock, l.estShipDays, stamp]),
    [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  await insertBatches(conn,
    `INSERT INTO a4_listing_ext (DistributorName, Distributor_PartNum, product_url, currency, source_type,
                                 min_order, order_multiple, stock_unknown, checked_at)`, '',
    cat.listings.map((l) => [l.distributor, l.sku, l.productUrl, 'CAD', 'catalogue', l.minOrder, l.orderMultiple, false, cat.checkedAt]),
    [1, 2, 3, 4, 5, 6, 7, 8, 9]);

  // 3. Marketplace projects (hand-written first, then the project library); existing ones are kept
  let projects = 0;
  const all = [...cat.baseProjects.map((p) => ({ ...p, keepDate: true })), ...cat.projects];
  for (const proj of all) {
    const [existing] = await conn.execute(
      'SELECT bom_id FROM a4_bom_meta WHERE CustomerEmail = ? AND BOM_name = ?', [SEED_OWNER, proj.bomName]);
    if (existing.length) continue;
    const [titleTaken] = await conn.execute(
      'SELECT 1 FROM sharedproject WHERE CustomerEmail = ? AND Title = ?', [SEED_OWNER, proj.title]);
    if (titleTaken.length) continue;
    const bomId = await insertBom(conn, SEED_OWNER, proj.bomName);
    await insertBatches(conn,
      'INSERT INTO bomline (CustomerEmail, BOM_name, ManufacturerName, Manufacturer_PartNum, Quantity)', '',
      proj.lines.map((l) => [SEED_OWNER, proj.bomName, l.manufacturer, l.mpn, l.quantity]), [1, 2, 3, 4, 5]);
    await publishSnapshot(conn, { bomId, email: SEED_OWNER, name: proj.bomName }, {
      visibility: 'marketplace', title: proj.title, description: proj.description, category: proj.category,
    });
    if (!proj.keepDate) {
      const day = publishedDate(proj.slug || proj.title);
      await conn.execute('UPDATE bom SET Date_created = ? WHERE CustomerEmail = ? AND BOM_name = ?', [day, SEED_OWNER, proj.bomName]);
      await conn.execute('UPDATE sharedproject SET Date_shared = ? WHERE CustomerEmail = ? AND BOM_name = ?', [day, SEED_OWNER, proj.bomName]);
      await conn.execute(`UPDATE a4_publication SET published_at = ? WHERE bom_id = ?`, [`${day} 15:00:00`, bomId]);
    }
    projects += 1;
  }

  // A3 fallback case from DELIVERY.md: Leila Patel's "Open Battery Charger" (5 lines)
  const [leila] = await conn.execute(
    `SELECT m.bom_id FROM a4_bom_meta m LEFT JOIN a4_publication p ON p.bom_id = m.bom_id
      WHERE m.CustomerEmail = 'leila.patel143@example.com' AND m.BOM_name = 'Battery Charger Final' AND p.bom_id IS NULL`);
  if (leila.length) {
    await publishSnapshot(conn, { bomId: leila[0].bom_id, email: 'leila.patel143@example.com', name: 'Battery Charger Final' }, {
      visibility: 'marketplace', title: 'Open Battery Charger', category: 'Power',
      description: 'Five-part charger board: three capacitors, a current-limit resistor and a switching transistor.',
    });
  }
  // 4. Sample shoppers (customer rows without sign-in) and their reviews of catalogue parts
  const [taken] = await conn.query('SELECT Email AS e, Username AS u FROM customer');
  const emails = new Set(taken.map((r) => r.e.toLowerCase()));
  const usernames = new Set(taken.map((r) => r.u.toLowerCase()));
  const pool = shoppers();
  const reviewers = pool.filter((s) => emails.has(s.email) || !usernames.has(s.username));
  const shopperCount = await insertBatches(conn, 'INSERT INTO customer (Email, Username, FirstName, LastName)', '',
    reviewers.filter((s) => !emails.has(s.email)).map((s) => [s.email, s.username, s.first, s.last]), [1, 2, 3, 4]);
  const [catalogueParts] = await conn.query(
    `SELECT p.ManufacturerName AS manufacturer, p.Manufacturer_PartNum AS mpn, p.Category AS category,
            EXISTS (SELECT 1 FROM bomline b WHERE b.CustomerEmail = ? AND b.ManufacturerName = p.ManufacturerName
                       AND b.Manufacturer_PartNum = p.Manufacturer_PartNum) AS popular
       FROM part p
      WHERE EXISTS (SELECT 1 FROM listing l
                      JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
                     WHERE l.ManufacturerName = p.ManufacturerName AND l.Manufacturer_PartNum = p.Manufacturer_PartNum
                       AND x.source_type IN ('catalogue', 'planning_estimate'))
      ORDER BY p.ManufacturerName, p.Manufacturer_PartNum`, [SEED_OWNER]);
  const [haveReviews] = await conn.query(
    `SELECT CustomerEmail AS e, ManufacturerName AS m, Manufacturer_PartNum AS n FROM review WHERE CustomerEmail LIKE '%@example.org'`);
  const reviewed = new Set(haveReviews.map((r) => `${r.e}|${r.m}|${r.n}`.toLowerCase()));
  const newReviews = buildReviews(catalogueParts.map((p) => ({ ...p, popular: Boolean(Number(p.popular)) })), reviewers)
    .filter((r) => !reviewed.has(`${r.email}|${r.manufacturer}|${r.mpn}`.toLowerCase()));
  const reviews = await insertBatches(conn,
    'INSERT INTO review (CustomerEmail, ManufacturerName, Manufacturer_PartNum, ReviewText, StarRating)', '',
    newReviews.map((r) => [r.email, r.manufacturer, r.mpn, r.text, r.stars]), [1, 2, 3, 4, 5]);

  return { parts, listings, projects, shoppers: shopperCount, reviews };
});

console.log(`seeded ${counts.parts} new parts, ${counts.listings} new listings, ${counts.projects} new projects, ${counts.shoppers} sample shoppers, ${counts.reviews} reviews in ${((Date.now() - started) / 1000).toFixed(1)} s`);
await closePool();
