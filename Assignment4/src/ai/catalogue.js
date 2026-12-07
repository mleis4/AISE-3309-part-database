/*
 * Catalogue grounding for the AI features. Every part the AI features show
 * comes from these queries; the model can only choose among their results.
 */
import { query } from '../db/pool.js';
import { categorySpellings, parseSpecs, scoreMatch } from './specs.js';

const key = (m, p) => `${String(m).toLowerCase()}\u0000${String(p).toLowerCase()}`;
export const partKey = key;
const normMpn = (s) => String(s || '').toUpperCase().replace(/[\s\-_/.]/g, '');

/** Exact catalogue parts for these part numbers (collation is case-insensitive). */
export async function findByMpn(mpns) {
  const list = [...new Set(mpns.filter(Boolean))].slice(0, 300);
  if (!list.length) return [];
  return query(
    `SELECT ManufacturerName AS manufacturer, Manufacturer_PartNum AS mpn, Name AS name, Category AS category
       FROM part WHERE Manufacturer_PartNum IN (${list.map(() => '?').join(', ')})`,
    list,
  );
}

/** Parts whose part number matches after removing spaces, dashes and slashes. */
export async function findNearMpn(mpn) {
  const n = normMpn(mpn);
  if (n.length < 5) return [];
  const prefix = String(mpn).trim().slice(0, 4).replace(/[\\%_]/g, (c) => `\\${c}`);
  const rows = await query(
    `SELECT ManufacturerName AS manufacturer, Manufacturer_PartNum AS mpn, Name AS name, Category AS category
       FROM part WHERE Manufacturer_PartNum LIKE ? LIMIT 200`,
    [`${prefix}%`],
  );
  return rows.filter((r) => {
    const m = normMpn(r.mpn);
    return m === n || (n.length >= 8 && (m.startsWith(n) || n.startsWith(m)) && Math.abs(m.length - n.length) <= 6);
  });
}

// Category part lists are small (hundreds of rows) and change rarely.
const categoryCache = new Map();
const CACHE_MS = 5 * 60_000;

export async function partsInCategory(category) {
  const hit = categoryCache.get(category);
  if (hit && hit.at > Date.now() - CACHE_MS) return hit.rows;
  const spellings = categorySpellings(category);
  if (!spellings.length) return [];
  const rows = await query(
    `SELECT p.ManufacturerName AS manufacturer, p.Manufacturer_PartNum AS mpn, p.Name AS name, p.Category AS category,
            p.Description AS description,
            EXISTS (SELECT 1 FROM listing l
                      JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
                     WHERE l.ManufacturerName = p.ManufacturerName AND l.Manufacturer_PartNum = p.Manufacturer_PartNum
                       AND x.source_type = 'planning_estimate') AS verified
       FROM part p WHERE p.Category IN (${spellings.map(() => '?').join(', ')})`,
    spellings,
  );
  const parsed = rows.map((r) => ({ ...r, verified: Boolean(Number(r.verified)), specs: parseSpecs(`${r.name} ${r.description || ''}`, r.category) }));
  categoryCache.set(category, { at: Date.now(), rows: parsed });
  return parsed;
}

export const clearCatalogueCache = () => categoryCache.clear();

/**
 * Catalogue parts that satisfy a wanted spec, best first.
 * Returns [{ manufacturer, mpn, name, category, score, matched, differs }].
 */
const tokens = (s) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9.%]+/).filter((t) => t.length > 1 && !/^\d+$/.test(t)));
function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const t of a) if (b.has(t)) both += 1;
  return both / (a.size + b.size - both);
}

export async function specCandidates(want, { limit = 5, exclude = [], nameHint = '' } = {}) {
  if (!want.category) return [];
  const skip = new Set(exclude.map((p) => key(p.manufacturer, p.mpn)));
  const parts = await partsInCategory(want.category);
  const hint = tokens(nameHint);
  const scored = [];
  for (const p of parts) {
    if (skip.has(key(p.manufacturer, p.mpn))) continue;
    const s = scoreMatch(want, p.specs);
    if (!s) continue;
    // Name overlap separates same-package parts that have no electrical value (MCUs, sensors).
    const score = s.score + (hint.size ? 2 * similarity(hint, tokens(p.name)) : 0);
    scored.push({ manufacturer: p.manufacturer, mpn: p.mpn, name: p.name, category: p.category, specs: p.specs, ...s, score, verified: p.verified });
  }
  // Equal matches: parts with checked distributor listings first, then by part number
  scored.sort((a, b) => b.score - a.score || b.verified - a.verified || a.mpn.localeCompare(b.mpn));
  return scored.slice(0, limit);
}

/**
 * Offer summary per part at a quantity, with the same order-quantity rule as
 * the offer comparison: order = ceil(max(qty, min_order) / multiple) * multiple.
 * Returns Map(partKey -> { offerCount, eligibleOffers, bestStock, bestTotal, bestUnitPrice, bestDistributor, bestSku, fastestShipDays }).
 */
export async function offerStats(parts, quantity) {
  const list = parts.slice(0, 200);
  const out = new Map();
  if (!list.length) return out;
  const tuples = list.map(() => '(?, ?)').join(', ');
  const rows = await query(
    `SELECT o.manufacturer, o.mpn, o.distributor, o.sku, o.unitPrice, o.stock, o.eligible, o.shipDays,
            CAST(o.orderQty * o.unitPrice + o.shippingFee AS DECIMAL(12,2)) AS total
       FROM (
         SELECT l.ManufacturerName AS manufacturer, l.Manufacturer_PartNum AS mpn, l.DistributorName AS distributor, l.Distributor_PartNum AS sku,
                l.UnitPrice AS unitPrice, l.EstShipTime AS shipDays, d.ShippingFee AS shippingFee,
                CASE WHEN COALESCE(x.stock_unknown, FALSE) THEN NULL ELSE l.StockQuantity END AS stock,
                CEIL(GREATEST(?, COALESCE(x.min_order, 1)) / COALESCE(x.order_multiple, 1)) * COALESCE(x.order_multiple, 1) AS orderQty,
                CASE WHEN COALESCE(x.stock_unknown, FALSE) THEN 0
                     WHEN l.StockQuantity >= CEIL(GREATEST(?, COALESCE(x.min_order, 1)) / COALESCE(x.order_multiple, 1)) * COALESCE(x.order_multiple, 1)
                     THEN 1 ELSE 0 END AS eligible
           FROM listing l
           JOIN distributor d ON d.Name = l.DistributorName
           LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
          WHERE (l.ManufacturerName, l.Manufacturer_PartNum) IN (${tuples})
            AND COALESCE(x.currency, 'CAD') = 'CAD'
       ) o`,
    [quantity, quantity, ...list.flatMap((p) => [p.manufacturer, p.mpn])],
  );
  for (const p of list) out.set(key(p.manufacturer, p.mpn), { offerCount: 0, eligibleOffers: 0, bestStock: null, bestTotal: null, bestUnitPrice: null, bestDistributor: null, bestSku: null, fastestShipDays: null });
  for (const r of rows) {
    const s = out.get(key(r.manufacturer, r.mpn));
    if (!s) continue;
    s.offerCount += 1;
    if (r.stock !== null && (s.bestStock === null || Number(r.stock) > s.bestStock)) s.bestStock = Number(r.stock);
    if (Number(r.eligible) === 1) {
      s.eligibleOffers += 1;
      if (s.bestTotal === null || Number(r.total) < Number(s.bestTotal)) {
        s.bestTotal = String(r.total);
        s.bestUnitPrice = String(r.unitPrice);
        s.bestDistributor = r.distributor;
        s.bestSku = r.sku;
      }
      if (s.fastestShipDays === null || Number(r.shipDays) < s.fastestShipDays) s.fastestShipDays = Number(r.shipDays);
    }
  }
  return out;
}
