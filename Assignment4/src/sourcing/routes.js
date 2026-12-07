import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah, invalid } from '../http/errors.js';
import { str, int } from '../http/validate.js';
import { bomForRead } from '../boms/routes.js';
import { compareOffers, stockAudit, searchParts, listCategories } from './queries.js';

export const sourcingRouter = Router();
const PAGE = 25;

const toOffer = (o) => ({
  distributor: o.distributor, sku: o.sku, packaging: o.packaging, unitPrice: o.unitPrice, currency: o.currency,
  stock: o.stock === null ? null : Number(o.stock), minOrder: Number(o.minOrder), orderMultiple: Number(o.orderMultiple),
  orderQuantity: Number(o.orderQuantity), eligible: o.eligible === null ? null : Boolean(Number(o.eligible)),
  shippingFee: o.shippingFee, merchandise: o.merchandise, estimatedTotal: o.estimatedTotal,
  estShipDays: o.estShipDays, productUrl: o.productUrl, source: o.source, checkedAt: o.checkedAt,
  rank: Number(o.offerRank),
});

sourcingRouter.get('/parts', requireUser, ah(async (req, res) => {
  const q = str(req.query, 'q', { max: 100, required: false });
  const mpn = str(req.query, 'mpn', { max: 60, required: false });
  const category = str(req.query, 'category', { max: 50, required: false });
  if (!q && !mpn && !category) throw invalid('Enter a search term, part number or category.', { q: 'Type a part name or number.' });
  const offset = req.query.offset === undefined ? 0 : int(req.query, 'offset', { label: 'Offset', min: 0, max: 20000 });
  const rows = await searchParts({ q, mpn, category, limit: PAGE + 1, offset });
  res.json({ parts: rows.slice(0, PAGE), hasMore: rows.length > PAGE, offset });
}));

sourcingRouter.get('/parts/categories', requireUser, ah(async (_req, res) => {
  res.json({ categories: await listCategories() });
}));

sourcingRouter.get('/offers', requireUser, ah(async (req, res) => {
  const manufacturer = str(req.query, 'manufacturer', { max: 60, label: 'Manufacturer' });
  const mpn = str(req.query, 'mpn', { max: 60, label: 'Part number' });
  const quantity = int(req.query, 'quantity', { label: 'Quantity' });
  const rows = await compareOffers(manufacturer, mpn, quantity);
  const offers = rows.map(toOffer);
  const best = offers.find((o) => o.eligible && o.currency === 'CAD') || null;
  const lowestUnit = offers.filter((o) => o.eligible).sort((a, b) => Number(a.unitPrice) - Number(b.unitPrice))[0] || null;
  res.json({
    manufacturer, mpn, quantity, offers,
    bestEstimate: best && { distributor: best.distributor, sku: best.sku, estimatedTotal: best.estimatedTotal },
    lowestUnitPrice: lowestUnit && { distributor: lowestUnit.distributor, sku: lowestUnit.sku, unitPrice: lowestUnit.unitPrice },
  });
}));

sourcingRouter.get('/boms/:bomId/audit', requireUser, ah(async (req, res) => {
  const bom = await bomForRead(req);
  const shortageOnly = req.query.shortageOnly === 'true' || req.query.shortageOnly === '1';
  const rows = await stockAudit(bom.email, bom.name, { shortageOnly });
  const lines = rows.map((r) => {
    const required = Number(r.required);
    const offerCount = Number(r.offerCount);
    const eligibleOffers = Number(r.eligibleOffers);
    const bestStock = r.bestStock === null ? null : Number(r.bestStock);
    const unknown = Number(r.unknownStockOffers);
    let status = 'ok';
    let short = 0;
    if (offerCount === 0) { status = 'no_offers'; short = required; }
    else if (eligibleOffers === 0 && unknown > 0 && (bestStock === null || bestStock < required)) status = 'confirm_stock';
    else if (eligibleOffers === 0) { status = 'short'; short = Math.max(required - (bestStock ?? 0), 0); }
    return {
      manufacturer: r.manufacturer, mpn: r.mpn, name: r.name, category: r.category, required,
      offerCount, eligibleOffers, bestStock, unknownStockOffers: unknown, short, status,
      lowestUnitPrice: r.lowestUnitPrice,
    };
  });
  res.json({
    bomId: bom.bomId, revision: bom.revision, shortageOnly, lines,
    summary: {
      lines: lines.length,
      short: lines.filter((l) => l.status === 'short').length,
      noOffers: lines.filter((l) => l.status === 'no_offers').length,
      confirmStock: lines.filter((l) => l.status === 'confirm_stock').length,
    },
  });
}));
