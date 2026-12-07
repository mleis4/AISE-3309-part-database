import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah } from '../http/errors.js';
import { resolveBom, assertRole } from './access.js';
import { getPurchasing, purchasingCsv, csvFilename } from './purchasing.js';

// WP2 purchasing: grouped supplier list and its CSV export. Viewer or higher.
export const purchasingRouter = Router();

async function readable(req) {
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'viewer');
  return bom;
}

purchasingRouter.get('/:bomId/purchasing', requireUser, ah(async (req, res) => {
  res.json(await getPurchasing(await readable(req)));
}));

purchasingRouter.get('/:bomId/purchasing.csv', requireUser, ah(async (req, res) => {
  const bom = await readable(req);
  const csv = purchasingCsv(await getPurchasing(bom));
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${csvFilename(bom.name)}"`,
  });
  res.send(csv);
}));
