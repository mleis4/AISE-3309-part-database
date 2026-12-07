// Load the source-verified catalogue and prepared Marketplace projects.
// Idempotent: parts and listings are upserted; existing seed projects are kept.
// Usage: npm run db:seed
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTransaction, closePool } from '../src/db/pool.js';
import { insertBom } from '../src/boms/service.js';
import { publishSnapshot } from '../src/sharing/service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cat = JSON.parse(await readFile(path.join(here, '..', 'db', 'seed', 'catalogue.json'), 'utf8'));
export const SEED_OWNER = 'projects@partsourcer.test';

await withTransaction(async (conn) => {
  await conn.execute(
    `INSERT IGNORE INTO customer (Email, Username, FirstName, LastName)
     VALUES (?, 'partsourcer_projects', 'Part Sourcer', 'Projects')`,
    [SEED_OWNER],
  );

  for (const p of cat.parts) {
    await conn.execute(
      `INSERT INTO part (ManufacturerName, Manufacturer_PartNum, Name, Description, Category, Datasheet_link)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Name = VALUES(Name), Description = VALUES(Description),
                               Category = VALUES(Category), Datasheet_link = VALUES(Datasheet_link)`,
      [p.manufacturer, p.mpn, p.name, p.description ?? null, p.category, p.datasheetUrl ?? null],
    );
  }

  for (const l of cat.listings) {
    await conn.execute(
      `INSERT INTO listing (DistributorName, Distributor_PartNum, ManufacturerName, Manufacturer_PartNum,
                            Packaging, UnitPrice, StockQuantity, EstShipTime, LastUpdated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE Packaging = VALUES(Packaging), UnitPrice = VALUES(UnitPrice),
                               StockQuantity = VALUES(StockQuantity), EstShipTime = VALUES(EstShipTime),
                               LastUpdated = VALUES(LastUpdated)`,
      [l.distributor, l.sku, l.manufacturer, l.mpn, l.packaging, l.unitPrice, l.stock, l.estShipDays,
        `${l.checkedAt} 12:00:00`],
    );
    await conn.execute(
      `INSERT INTO a4_listing_ext (DistributorName, Distributor_PartNum, product_url, currency, source_type,
                                   min_order, order_multiple, stock_unknown, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, FALSE, ?)
       ON DUPLICATE KEY UPDATE product_url = VALUES(product_url), currency = VALUES(currency),
                               source_type = VALUES(source_type), min_order = VALUES(min_order),
                               order_multiple = VALUES(order_multiple), checked_at = VALUES(checked_at)`,
      [l.distributor, l.sku, l.productUrl, cat.currency || 'CAD', l.sourceType || 'planning_estimate',
        l.minOrder || 1, l.orderMultiple || 1, l.checkedAt],
    );
  }

  for (const proj of cat.projects) {
    const [existing] = await conn.execute(
      'SELECT bom_id FROM a4_bom_meta WHERE CustomerEmail = ? AND BOM_name = ?', [SEED_OWNER, proj.bomName]);
    if (existing.length) continue;
    const bomId = await insertBom(conn, SEED_OWNER, proj.bomName);
    for (const line of proj.lines) {
      await conn.execute(
        `INSERT INTO bomline (CustomerEmail, BOM_name, ManufacturerName, Manufacturer_PartNum, Quantity)
         VALUES (?, ?, ?, ?, ?)`,
        [SEED_OWNER, proj.bomName, line.manufacturer, line.mpn, line.quantity],
      );
    }
    await publishSnapshot(conn, { bomId, email: SEED_OWNER, name: proj.bomName }, {
      visibility: 'marketplace', title: proj.title, description: proj.description, category: proj.category,
    });
  }

  // A3 fallback case from DELIVERY.md: Leila Patel's "Open Battery Charger" (5 lines)
  const [leila] = await conn.execute(
    `SELECT m.bom_id FROM a4_bom_meta m LEFT JOIN a4_publication p ON p.bom_id = m.bom_id
      WHERE m.CustomerEmail = 'leila.patel143@example.com' AND m.BOM_name = 'Battery Charger Final' AND p.bom_id IS NULL`);
  if (leila.length) {
    await publishSnapshot(conn, { bomId: leila[0].bom_id, email: 'leila.patel143@example.com', name: 'Battery Charger Final' }, {
      visibility: 'marketplace', title: 'Open Battery Charger', category: 'Power',
      description: 'Five-part charger board from the Assignment 3 sample data. Copy it to try the stock audit and offer comparison.',
    });
  }
});

console.log(`seeded ${cat.parts.length} parts, ${cat.listings.length} listings, ${cat.projects.length} projects`);
await closePool();
