import { stockAudit, compareOffers } from '../sourcing/queries.js';
import { catalogueLineId } from '../boms/lineIds.js';

/*
 * Deterministic review facts. Everything here comes from SQL (the stock audit
 * and the per-line offer comparison) and plain arithmetic in integer cents.
 * Fact text is written by this code, never by the model; the model may only
 * point at these facts by id.
 */

export const MAX_FACT_LINES = 200; // catalogue lines analysed per review
const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

/** "12.34" -> 1234. DECIMAL values arrive as strings from mysql2. */
export function toCents(value) {
  if (value === null || value === undefined || value === '') return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,}))?$/.exec(String(value).trim());
  if (!m) return null;
  const frac = ((m[3] || '') + '00').slice(0, 2);
  const cents = Number(m[2]) * 100 + Number(frac);
  return m[1] ? -cents : cents;
}

export const fmtMoney = (cents, currency = 'CAD') => `${(cents / 100).toFixed(2)} ${currency}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Same status rules as GET /api/boms/:bomId/audit. */
export function classifyAudit(row) {
  const required = Number(row.required);
  const offerCount = Number(row.offerCount);
  const eligibleOffers = Number(row.eligibleOffers);
  const bestStock = row.bestStock === null || row.bestStock === undefined ? null : Number(row.bestStock);
  const unknown = Number(row.unknownStockOffers || 0);
  let status = 'ok';
  let short = 0;
  if (offerCount === 0) { status = 'no_offers'; short = required; }
  else if (eligibleOffers === 0 && unknown > 0 && (bestStock === null || bestStock < required)) status = 'confirm_stock';
  else if (eligibleOffers === 0) { status = 'short'; short = Math.max(required - (bestStock ?? 0), 0); }
  return { required, offerCount, eligibleOffers, bestStock, unknownStockOffers: unknown, status, short };
}

/** Normalise one compareOffers row. */
export function normaliseOffer(o) {
  return {
    distributor: o.distributor,
    sku: o.sku,
    currency: o.currency || 'CAD',
    unitCents: toCents(o.unitPrice),
    shippingCents: toCents(o.shippingFee) ?? 0,
    totalCents: toCents(o.estimatedTotal),
    orderQuantity: Number(o.orderQuantity),
    minOrder: Number(o.minOrder ?? 1),
    orderMultiple: Number(o.orderMultiple ?? 1),
    stock: o.stock === null || o.stock === undefined ? null : Number(o.stock),
    eligible: o.eligible === null || o.eligible === undefined ? null : Boolean(Number(o.eligible)),
    estShipDays: o.estShipDays === null || o.estShipDays === undefined ? null : Number(o.estShipDays),
  };
}

const partLabel = (line) => `${line.manufacturer} ${line.mpn}`;

function orderReason(offer, { inline = false } = {}) {
  const parts = [];
  if (offer.minOrder > 1) parts.push(`minimum order ${offer.minOrder}`);
  if (offer.orderMultiple > 1) parts.push(`order multiple ${offer.orderMultiple}`);
  if (!parts.length) return '';
  return inline ? `, set by ${parts.join(' and ')}` : ` (${parts.join(', ')})`;
}

/**
 * Pure fact builder, so it can be tested without a database.
 * input = {
 *   lines:   workspace lines (catalogue and draft) in workspace order,
 *   audit:   stockAudit rows,
 *   offers:  Map lineId -> compareOffers rows for that line's quantity,
 *   truncatedFrom: total catalogue line count when only part was analysed,
 * }
 * Returns { facts, lineFacts } where lineFacts maps lineId -> per-line summary.
 */
export function deriveFacts({ lines, audit, offers, truncatedFrom = null }) {
  const raw = []; // { lineIndex, kind, severity, lineId, text }
  const auditById = new Map(audit.map((r) => [catalogueLineId(r.manufacturer, r.mpn), r]));
  const catalogue = lines.filter((l) => l.kind === 'catalogue');
  const drafts = lines.filter((l) => l.kind === 'draft');
  const lineSummaries = [];
  const bestDistributors = new Map(); // distributor -> number of lines where it is the best estimate
  const coverage = new Map(); // distributor -> number of lines it can fill (eligible CAD offer)
  let pricedLines = 0;
  let slowest = null; // { line, offer }

  catalogue.forEach((line, lineIndex) => {
    const add = (kind, severity, text) => raw.push({ lineIndex, kind, severity, lineId: line.id, text });
    const row = auditById.get(line.id);
    if (!row) return; // not analysed (beyond the cap)
    const a = classifyAudit(row);
    const label = partLabel(line);
    const qty = Number(line.quantity);
    const all = (offers.get(line.id) || []).map(normaliseOffer);
    const eligible = all.filter((o) => o.eligible === true && o.currency === 'CAD' && o.totalCents !== null);
    const best = eligible[0] || null; // compareOffers ranks eligible CAD offers by estimated total
    const lowestUnit = [...eligible].sort((x, y) => x.unitCents - y.unitCents || x.totalCents - y.totalCents)[0] || null;
    const sel = line.selection;

    if (a.status === 'no_offers') {
      add('no_offers', 'high', `${label}: no distributor offers are listed for this part (need ${qty}). Get a quote or choose a substitute.`);
    } else if (a.status === 'short') {
      add('shortage', 'high', `${label}: need ${qty}, the largest single-listing stock is ${a.bestStock ?? 0}, so ${a.short} short from any one distributor.`);
    } else if (a.status === 'confirm_stock') {
      add('confirm_stock', 'medium', `${label}: no listing with known stock covers ${qty}; ${plural(a.unknownStockOffers, 'listing')} ${a.unknownStockOffers === 1 ? 'has' : 'have'} unknown stock to confirm with the distributor.`);
    }

    if (best) {
      pricedLines += 1;
      bestDistributors.set(best.distributor, (bestDistributors.get(best.distributor) || 0) + 1);
      if (best.orderQuantity > qty) {
        add('order_above_need', 'low', `${label}: the best estimate (${best.distributor}) orders ${best.orderQuantity} for a need of ${qty}${orderReason(best)}, ${best.orderQuantity - qty} extra.`);
      }
      if (best.estShipDays !== null && (!slowest || best.estShipDays > slowest.offer.estShipDays)) {
        slowest = { line, offer: best };
      }
    }
    for (const d of new Set(eligible.map((o) => o.distributor))) coverage.set(d, (coverage.get(d) || 0) + 1);

    if (best && lowestUnit && lowestUnit.distributor !== best.distributor && lowestUnit.unitCents < best.unitCents) {
      const why = [];
      if (lowestUnit.orderQuantity > qty) why.push(`order quantity ${lowestUnit.orderQuantity} for a need of ${qty}${orderReason(lowestUnit, { inline: true })}`);
      if (lowestUnit.shippingCents > best.shippingCents) why.push(`shipping ${fmtMoney(lowestUnit.shippingCents, lowestUnit.currency)} vs ${fmtMoney(best.shippingCents, best.currency)}`);
      add('unit_vs_total', why.some((w) => w.startsWith('order')) ? 'medium' : 'low',
        `${label}: the lowest unit price is ${lowestUnit.distributor} at ${fmtMoney(lowestUnit.unitCents, lowestUnit.currency)}, `
        + `but the lowest estimated total is ${best.distributor} at ${fmtMoney(best.totalCents, best.currency)} `
        + `(${lowestUnit.distributor} totals ${fmtMoney(lowestUnit.totalCents, lowestUnit.currency)}${why.length ? `: ${why.join('; ')}` : ''}).`);
    }

    let selectedExtraCents = null;
    if (sel?.kind === 'catalogue') {
      const chosen = all.find((o) => o.distributor === sel.distributor && o.sku === sel.sku);
      if (chosen && chosen.eligible === false) {
        add('selected_short', 'high', `${label}: the selected ${chosen.distributor} offer lists ${chosen.stock ?? 0} in stock, below its order quantity of ${chosen.orderQuantity}.`);
      } else if (chosen && chosen.eligible === null) {
        add('selected_unknown_stock', 'medium', `${label}: the selected ${chosen.distributor} offer has unknown stock; confirm availability before ordering.`);
      }
      if (chosen && best && chosen.totalCents !== null && chosen.currency === best.currency) {
        selectedExtraCents = chosen.totalCents - best.totalCents;
        if (selectedExtraCents > 0 && !(chosen.distributor === best.distributor && chosen.sku === best.sku)) {
          add('selected_above_best', selectedExtraCents >= 500 ? 'medium' : 'low',
            `${label}: the selected ${chosen.distributor} offer is estimated at ${fmtMoney(chosen.totalCents, chosen.currency)}, `
            + `${fmtMoney(selectedExtraCents, chosen.currency)} more than the best estimate (${best.distributor}, ${fmtMoney(best.totalCents, best.currency)}).`);
        }
      }
      if (chosen && chosen.eligible !== false && chosen.orderQuantity > qty && !(best && chosen.distributor === best.distributor && chosen.sku === best.sku)) {
        add('order_above_need', 'low', `${label}: the selected ${chosen.distributor} offer orders ${chosen.orderQuantity} for a need of ${qty}${orderReason(chosen)}, ${chosen.orderQuantity - qty} extra.`);
      }
    } else if (sel?.kind === 'manual') {
      add('manual_quote', 'low', `${label}: the selection is a manual planning estimate from ${sel.distributor}; its price and stock are not checked by the catalogue.`);
    }

    lineSummaries.push({
      lineId: line.id,
      manufacturer: line.manufacturer,
      mpn: line.mpn,
      quantity: qty,
      status: a.status,
      short: a.short,
      eligibleOffers: a.eligibleOffers,
      bestEstimate: best && { distributor: best.distributor, total: fmtMoney(best.totalCents, best.currency) },
      selected: Boolean(sel),
      selectedExtra: selectedExtraCents !== null && selectedExtraCents > 0 ? fmtMoney(selectedExtraCents) : null,
    });
  });

  // BOM-level facts (lineIndex Infinity keeps them after per-line facts of equal severity).
  const bom = (kind, severity, text, lineId = null) => raw.push({ lineIndex: Infinity, kind, severity, lineId, text });

  const selectedLines = catalogue.filter((l) => l.selection);
  const suppliers = new Set(selectedLines.map((l) => l.selection.distributor));
  const unselected = catalogue.length - selectedLines.length;
  if (catalogue.length) {
    if (unselected > 0) {
      bom('unselected', 'medium', catalogue.length === 1
        ? 'The only catalogue line has no selected offer yet.'
        : unselected === catalogue.length
        ? `None of the ${plural(catalogue.length, 'catalogue line')} has a selected offer yet.`
        : `${unselected} of ${plural(catalogue.length, 'catalogue line')} ${unselected === 1 ? 'has' : 'have'} no selected offer yet.`);
    }
    if (suppliers.size) {
      bom('suppliers', 'low', `Current selections use ${plural(suppliers.size, 'distributor')} (${[...suppliers].sort().join(', ')}); shipping is charged once per distributor.`);
    }
    if (bestDistributors.size) {
      bom('best_suppliers', 'low', `The best estimates for ${plural(pricedLines, 'priced line')} use ${plural(bestDistributors.size, 'distributor')} (${[...bestDistributors.keys()].sort().join(', ')}).`);
    }
    const top = [...coverage.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
    if (top && pricedLines > 1) {
      bom('coverage', 'low', `${top[0]} has an in-stock offer for ${top[1]} of ${pricedLines} priced lines.`);
    }
    if (slowest) {
      bom('ship_estimate', 'low', `The longest listed shipping estimate among best estimates is ${slowest.offer.estShipDays} days (${partLabel(slowest.line)} from ${slowest.offer.distributor}); this is a listing estimate, not a promised delivery date.`, slowest.line.id);
    }
  }
  if (drafts.length) {
    bom('drafts', 'medium', `${plural(drafts.length, 'draft line')} ${drafts.length === 1 ? 'is' : 'are'} not matched to a catalogue part, so ${drafts.length === 1 ? 'it has' : 'they have'} no stock or price check.`);
    drafts.slice(0, 20).forEach((d) => {
      bom('draft_unresolved', 'medium', `Draft line ${d.id} (quantity ${Number(d.quantity)}) needs a catalogue part before it can be priced.`, d.id);
    });
  }
  if (truncatedFrom) {
    bom('truncated', 'low', `Only the first ${MAX_FACT_LINES} of ${truncatedFrom} catalogue lines were checked in this review.`);
  }

  raw.sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] || x.lineIndex - y.lineIndex);
  const facts = raw.map((f, i) => ({ id: `F${i + 1}`, lineId: f.lineId, kind: f.kind, severity: f.severity, text: f.text }));
  return { facts, lines: lineSummaries };
}

/** Load workspace-derived data from SQL and build the facts for one BOM. */
export async function collectFacts(bom, workspace, deps = { stockAudit, compareOffers }) {
  const audit = await deps.stockAudit(bom.email, bom.name);
  const catalogue = workspace.lines.filter((l) => l.kind === 'catalogue');
  const analysed = catalogue.slice(0, MAX_FACT_LINES);
  const analysedIds = new Set(analysed.map((l) => l.id));
  const offers = new Map();
  // Pool size bounds real concurrency; each call is one indexed query.
  await Promise.all(analysed.map(async (l) => {
    offers.set(l.id, await deps.compareOffers(l.manufacturer, l.mpn, Number(l.quantity)));
  }));
  const lines = workspace.lines.filter((l) => l.kind === 'draft' || analysedIds.has(l.id));
  return deriveFacts({
    lines,
    audit: audit.filter((r) => analysedIds.has(catalogueLineId(r.manufacturer, r.mpn))),
    offers,
    truncatedFrom: catalogue.length > MAX_FACT_LINES ? catalogue.length : null,
  });
}
