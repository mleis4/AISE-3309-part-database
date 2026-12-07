import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah, invalid } from '../http/errors.js';
import { str, int, money, url, oneOf, revision } from '../http/validate.js';
import { resolveBom, assertRole } from './access.js';
import { parseLineId } from './lineIds.js';
import * as svc from './service.js';

export const bomsRouter = Router();
bomsRouter.use(requireUser);

bomsRouter.get('/', ah(async (req, res) => {
  const rows = await svc.listBoms(req.user);
  const toSummary = (r) => ({
    id: r.id, name: r.name, role: r.role, revision: r.revision, createdAt: r.createdAt,
    updatedAt: r.updatedAt, ownerName: r.ownerName, lineCount: Number(r.lineCount),
    draftCount: Number(r.draftCount), visibility: r.visibility || 'restricted',
  });
  res.json({
    owned: rows.filter((r) => r.role === 'owner').map(toSummary),
    sharedWithMe: rows.filter((r) => r.role !== 'owner').map(toSummary),
  });
}));

bomsRouter.post('/', ah(async (req, res) => {
  const name = str(req.body, 'name', { max: 100, label: 'BOM name' });
  res.status(201).json(await svc.createBom(req.user, name));
}));

bomsRouter.get('/:bomId', ah(async (req, res) => {
  const bom = await resolveBom(req.params.bomId, req.user);
  res.json(await svc.getWorkspace(bom));
}));

bomsRouter.delete('/:bomId', ah(async (req, res) => {
  res.json(await svc.deleteBom(req.user, req.params.bomId));
}));

/** Parse the add-line body: a catalogue part or a draft (manual) row. */
function parseNewLine(body) {
  const quantity = int(body, 'quantity', { label: 'Quantity' });
  if (body?.kind === 'draft') {
    return {
      kind: 'draft',
      label: str(body, 'label', { max: 200, label: 'Description' }),
      quantity,
      manufacturerHint: str(body, 'manufacturerHint', { max: 60, required: false, label: 'Manufacturer' }),
      mpnHint: str(body, 'mpnHint', { max: 60, required: false, label: 'Part number' }),
      note: str(body, 'note', { max: 500, required: false, label: 'Note' }),
    };
  }
  return {
    kind: 'catalogue',
    manufacturer: str(body, 'manufacturer', { max: 60, label: 'Manufacturer' }),
    mpn: str(body, 'mpn', { max: 60, label: 'Part number' }),
    quantity,
    onDuplicate: oneOf(body, 'onDuplicate', ['merge', 'skip'], { required: false }),
  };
}

bomsRouter.post('/:bomId/lines', ah(async (req, res) => {
  const input = parseNewLine(req.body);
  res.status(201).json(await svc.addLine(req.user, req.params.bomId, revision(req.body), input));
}));

bomsRouter.patch('/:bomId/lines/:lineId', ah(async (req, res) => {
  const line = parseLineId(req.params.lineId);
  const changes = {
    quantity: int(req.body, 'quantity', { required: line.kind === 'catalogue' && !req.body?.resolve, label: 'Quantity' }),
  };
  if (line.kind === 'draft') {
    changes.label = str(req.body, 'label', { max: 200, required: false, label: 'Description' });
    if (req.body?.resolve) {
      changes.resolve = {
        manufacturer: str(req.body.resolve, 'manufacturer', { max: 60, label: 'Manufacturer' }),
        mpn: str(req.body.resolve, 'mpn', { max: 60, label: 'Part number' }),
      };
      changes.onDuplicate = oneOf(req.body, 'onDuplicate', ['merge', 'skip'], { required: false });
    }
  }
  res.json(await svc.updateLine(req.user, req.params.bomId, revision(req.body), line, changes));
}));

bomsRouter.delete('/:bomId/lines/:lineId', ah(async (req, res) => {
  const line = parseLineId(req.params.lineId);
  res.json(await svc.deleteLine(req.user, req.params.bomId, revision(req.query), line));
}));

bomsRouter.put('/:bomId/lines/:lineId/selection', ah(async (req, res) => {
  const line = parseLineId(req.params.lineId);
  const kind = oneOf(req.body, 'kind', ['catalogue', 'manual', 'none'], { label: 'Offer type' });
  let sel = { kind };
  if (kind === 'catalogue') {
    sel = { kind, distributor: str(req.body, 'distributor', { max: 60, label: 'Distributor' }),
      sku: str(req.body, 'sku', { max: 60, label: 'Distributor part number' }) };
  } else if (kind === 'manual') {
    const currency = str(req.body, 'currency', { max: 3, required: false, label: 'Currency' }) || 'CAD';
    if (!/^[A-Z]{3}$/.test(currency)) throw invalid('Currency must be a 3-letter code like CAD.', { currency: 'Use a code like CAD or USD.' });
    sel = {
      kind,
      distributor: str(req.body, 'distributor', { max: 60, label: 'Supplier' }),
      unitPrice: money(req.body, 'unitPrice', { label: 'Unit price' }),
      currency,
      shippingEstimate: money(req.body, 'shippingEstimate', { required: false, label: 'Shipping estimate' }),
      productUrl: url(req.body, 'productUrl', { label: 'Product link' }),
    };
  }
  res.json(await svc.setSelection(req.user, req.params.bomId, revision(req.body), line, sel));
}));

// Shared by other modules that need a read-level BOM guard.
export async function bomForRead(req) {
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'viewer');
  return bom;
}
