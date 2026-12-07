import { query } from '../db/pool.js';
import { catalogueLineId, draftLineId } from './lineIds.js';

/*
 * Grouped purchasing list. Order quantities and line totals are computed in
 * SQL (integer x DECIMAL(10,2) cast to DECIMAL(14,2)); subtotals and totals are
 * summed in JS as BigInt cents parsed from those decimal strings, so no money
 * value ever passes through a binary float.
 */

// Same packaging rule as src/sourcing/queries.js (A3 listings default to 1/1).
const ORDER_QTY = `CEIL(GREATEST(bl.Quantity, COALESCE(x.min_order, 1)) / COALESCE(x.order_multiple, 1)) * COALESCE(x.order_multiple, 1)`;

/** Decimal string ("12.3", "4", "0.05") -> BigInt cents. Null stays null. */
export function toCents(value) {
  if (value === null || value === undefined) return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  if (!m) throw new Error(`Not a money amount: ${value}`);
  const cents = BigInt(m[2]) * 100n + BigInt((m[3] || '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}

/** BigInt cents -> "1234.50". */
export function fromCents(cents) {
  if (cents === null || cents === undefined) return null;
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  return `${neg ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

async function loadRows(bom) {
  return Promise.all([
    // Lines with a selected catalogue listing of that exact part.
    query(
      `SELECT bl.ManufacturerName AS manufacturer, bl.Manufacturer_PartNum AS mpn, p.Name AS name,
              bl.Quantity AS quantity, l.DistributorName AS supplier, l.Distributor_PartNum AS sku,
              l.Packaging AS packaging, l.UnitPrice AS unitPrice, COALESCE(x.currency, 'CAD') AS currency,
              x.product_url AS productUrl, COALESCE(x.source_type, 'a3_sample') AS source,
              d.ShippingFee AS shippingFee,
              COALESCE(x.min_order, 1) AS minOrder, COALESCE(x.order_multiple, 1) AS orderMultiple,
              ${ORDER_QTY} AS orderQuantity,
              CAST(${ORDER_QTY} * l.UnitPrice AS DECIMAL(14,2)) AS lineTotal
         FROM bomline bl
         JOIN part p ON p.ManufacturerName = bl.ManufacturerName AND p.Manufacturer_PartNum = bl.Manufacturer_PartNum
         JOIN bomselection s ON s.CustomerEmail = bl.CustomerEmail AND s.BOM_name = bl.BOM_name
         JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum
                       AND l.ManufacturerName = bl.ManufacturerName AND l.Manufacturer_PartNum = bl.Manufacturer_PartNum
         JOIN distributor d ON d.Name = l.DistributorName
         LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
        WHERE bl.CustomerEmail = ? AND bl.BOM_name = ?
        ORDER BY l.DistributorName, bl.ManufacturerName, bl.Manufacturer_PartNum`,
      [bom.email, bom.name],
    ),
    // Lines with a saved manual planning quote (and no catalogue selection).
    // No minimum or multiple is recorded for a quote, so order quantity = BOM quantity.
    query(
      `SELECT bl.ManufacturerName AS manufacturer, bl.Manufacturer_PartNum AS mpn, p.Name AS name,
              bl.Quantity AS quantity, q.distributor AS supplier, NULL AS sku, q.unit_price AS unitPrice,
              q.currency AS currency, q.product_url AS productUrl, q.estimate_type AS source,
              q.shipping_estimate AS shippingEstimate, bl.Quantity AS orderQuantity,
              CAST(bl.Quantity * q.unit_price AS DECIMAL(14,2)) AS lineTotal
         FROM bomline bl
         JOIN part p ON p.ManufacturerName = bl.ManufacturerName AND p.Manufacturer_PartNum = bl.Manufacturer_PartNum
         JOIN a4_manual_quote q ON q.bom_id = ? AND q.ManufacturerName = bl.ManufacturerName
                               AND q.Manufacturer_PartNum = bl.Manufacturer_PartNum
        WHERE bl.CustomerEmail = ? AND bl.BOM_name = ?
          AND NOT EXISTS (
                SELECT 1 FROM bomselection s
                  JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum
                 WHERE s.CustomerEmail = bl.CustomerEmail AND s.BOM_name = bl.BOM_name
                   AND l.ManufacturerName = bl.ManufacturerName AND l.Manufacturer_PartNum = bl.Manufacturer_PartNum)
        ORDER BY q.distributor, bl.ManufacturerName, bl.Manufacturer_PartNum`,
      [bom.bomId, bom.email, bom.name],
    ),
    // Catalogue lines with neither choice.
    query(
      `SELECT bl.ManufacturerName AS manufacturer, bl.Manufacturer_PartNum AS mpn, p.Name AS name, bl.Quantity AS quantity
         FROM bomline bl
         JOIN part p ON p.ManufacturerName = bl.ManufacturerName AND p.Manufacturer_PartNum = bl.Manufacturer_PartNum
        WHERE bl.CustomerEmail = ? AND bl.BOM_name = ?
          AND NOT EXISTS (
                SELECT 1 FROM bomselection s
                  JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum
                 WHERE s.CustomerEmail = bl.CustomerEmail AND s.BOM_name = bl.BOM_name
                   AND l.ManufacturerName = bl.ManufacturerName AND l.Manufacturer_PartNum = bl.Manufacturer_PartNum)
          AND NOT EXISTS (
                SELECT 1 FROM a4_manual_quote q
                 WHERE q.bom_id = ? AND q.ManufacturerName = bl.ManufacturerName
                   AND q.Manufacturer_PartNum = bl.Manufacturer_PartNum)
        ORDER BY bl.ManufacturerName, bl.Manufacturer_PartNum`,
      [bom.email, bom.name, bom.bomId],
    ),
    query('SELECT draft_id, label, quantity FROM a4_draft_line WHERE bom_id = ? ORDER BY draft_id', [bom.bomId]),
  ]);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Purchasing list for a resolved BOM (caller has checked Viewer or higher). */
export async function getPurchasing(bom) {
  const [catalogueRows, manualRows, unselectedRows, draftRows] = await loadRows(bom);

  const groups = new Map();
  const addLine = (kind, r) => {
    const key = `${kind}\u0000${r.supplier}\u0000${r.currency}`;
    if (!groups.has(key)) {
      groups.set(key, { supplier: r.supplier, kind, currency: r.currency, lines: [], shippingCents: null, merchCents: 0n });
    }
    const g = groups.get(key);
    g.merchCents += toCents(r.lineTotal);
    if (kind === 'catalogue') g.shippingCents = toCents(r.shippingFee);
    else if (r.shippingEstimate !== null) {
      // Manual quotes: one shipment per supplier, so use the largest estimate given.
      const est = toCents(r.shippingEstimate);
      if (g.shippingCents === null || est > g.shippingCents) g.shippingCents = est;
    }
    g.lines.push({
      lineId: catalogueLineId(r.manufacturer, r.mpn),
      manufacturer: r.manufacturer,
      mpn: r.mpn,
      name: r.name,
      quantity: Number(r.quantity),
      orderQuantity: Number(r.orderQuantity),
      sku: r.sku,
      unitPrice: fromCents(toCents(r.unitPrice)),
      lineTotal: fromCents(toCents(r.lineTotal)),
      productUrl: r.productUrl ?? null,
      source: r.source,
      ...(kind === 'catalogue' ? { packaging: r.packaging, minOrder: Number(r.minOrder), orderMultiple: Number(r.orderMultiple) } : {}),
    });
  };
  catalogueRows.forEach((r) => addLine('catalogue', r));
  manualRows.forEach((r) => addLine('manual', r));

  // Shipping is charged once per distributor order. A catalogue distributor
  // whose listings use two currencies is split into two groups; only the first
  // carries the shipping fee.
  const shippingCharged = new Set();
  const outGroups = [...groups.values()]
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'catalogue' ? -1 : 1)
      || a.supplier.localeCompare(b.supplier) || a.currency.localeCompare(b.currency))
    .map((g) => {
      const supplierKey = `${g.kind}\u0000${g.supplier}`;
      let shipping = g.shippingCents;
      if (shipping !== null && shippingCharged.has(supplierKey)) shipping = 0n;
      if (shipping !== null) shippingCharged.add(supplierKey);
      return {
        supplier: g.supplier,
        kind: g.kind,
        currency: g.currency,
        shipping: fromCents(shipping),
        shippingKnown: shipping !== null,
        merchandise: fromCents(g.merchCents),
        total: fromCents(g.merchCents + (shipping ?? 0n)),
        lines: g.lines,
        _merch: g.merchCents,
        _ship: shipping,
      };
    });

  const totalsMap = new Map();
  for (const g of outGroups) {
    if (!totalsMap.has(g.currency)) totalsMap.set(g.currency, { merch: 0n, ship: 0n, complete: true });
    const t = totalsMap.get(g.currency);
    t.merch += g._merch;
    if (g._ship === null) t.complete = false; else t.ship += g._ship;
    delete g._merch;
    delete g._ship;
  }
  const totals = [...totalsMap.entries()]
    .sort(([a], [b]) => (a === 'CAD' ? -1 : b === 'CAD' ? 1 : a.localeCompare(b)))
    .map(([currency, t]) => ({
      currency,
      merchandise: fromCents(t.merch),
      shipping: fromCents(t.ship),
      total: fromCents(t.merch + t.ship),
      shippingComplete: t.complete,
    }));

  const unselected = unselectedRows.map((r) => ({
    lineId: catalogueLineId(r.manufacturer, r.mpn),
    manufacturer: r.manufacturer, mpn: r.mpn, name: r.name, quantity: Number(r.quantity),
  }));
  const drafts = draftRows.map((d) => ({ lineId: draftLineId(d.draft_id), label: d.label, quantity: Number(d.quantity) }));

  const assumptions = ['Tax, duties and customs fees are not included.'];
  for (const g of outGroups) {
    if (!g.shippingKnown) assumptions.push(`Shipping for ${g.supplier} is unknown and is not included in its total.`);
  }
  const foreign = totals.map((t) => t.currency).filter((c) => c !== 'CAD');
  if (foreign.length) {
    assumptions.push(`Amounts in ${foreign.join(', ')} are not converted to CAD; totals are kept separate per currency.`);
  }
  const rounded = outGroups.flatMap((g) => g.lines).filter((l) => l.orderQuantity > l.quantity).length;
  if (rounded) {
    assumptions.push(`${plural(rounded, 'line is', 'lines are')} rounded up to the supplier's minimum order or package multiple.`);
  }
  if (outGroups.some((g) => g.kind === 'manual')) {
    assumptions.push('Manual quotes are planning estimates; their order quantity is the BOM quantity because no minimum or multiple is recorded.');
  }
  const bothKinds = new Set(outGroups.filter((g) => g.kind === 'manual').map((g) => g.supplier)
    .filter((s) => outGroups.some((g) => g.kind === 'catalogue' && g.supplier === s)));
  for (const s of bothKinds) {
    assumptions.push(`${s} appears as a catalogue order and a manual quote; shipping is counted for each.`);
  }
  if (outGroups.some((g) => g.kind === 'catalogue')) {
    assumptions.push('Catalogue prices and shipping fees are saved planning estimates; confirm them on the supplier site before ordering.');
  }
  if (unselected.length) {
    assumptions.push(`${plural(unselected.length, 'line has', 'lines have')} no selected offer and ${unselected.length === 1 ? 'is' : 'are'} not costed.`);
  }
  if (drafts.length) {
    assumptions.push(`${plural(drafts.length, 'draft line is', 'draft lines are')} not matched to a catalogue part and ${drafts.length === 1 ? 'is' : 'are'} not costed.`);
  }

  return { bomId: bom.bomId, revision: bom.revision, groups: outGroups, unselected, drafts, totals, assumptions };
}

/** One spreadsheet cell: neutralise formula starts, then quote per RFC 4180. */
export function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_HEADER = ['Supplier', 'SKU', 'Manufacturer', 'MPN', 'Name', 'Order quantity', 'Unit price', 'Line total', 'Currency', 'Product URL'];

/** CSV text (CRLF records, UTF-8 BOM for spreadsheet apps) of the purchasing rows. */
export function purchasingCsv(purchasing) {
  const records = [CSV_HEADER];
  for (const g of purchasing.groups) {
    for (const l of g.lines) {
      records.push([g.supplier, l.sku, l.manufacturer, l.mpn, l.name, l.orderQuantity, l.unitPrice, l.lineTotal, g.currency, l.productUrl]);
    }
  }
  return `﻿${records.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** ASCII-only, header-safe download filename for a BOM name. */
export function csvFilename(bomName) {
  const base = String(bomName ?? '')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 60) || 'bom';
  return `${base}-purchasing.csv`;
}
