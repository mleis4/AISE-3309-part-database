import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah } from '../http/errors.js';
import { revision } from '../http/validate.js';
import { resolveBom, assertRole } from './access.js';
import { previewImport, applyImport } from './import.js';

// WP2 CSV import. Both routes need Editor or owner; preview never writes.
export const importRouter = Router();

importRouter.post('/:bomId/import/preview', requireUser, ah(async (req, res) => {
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'editor');
  res.json(await previewImport(bom, req.body?.csv));
}));

importRouter.post('/:bomId/import', requireUser, ah(async (req, res) => {
  // Role is checked before parsing so a viewer gets 403, then rechecked under the row lock.
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'editor');
  res.json(await applyImport(req.user, bom.bomId, revision(req.body), req.body?.csv, req.body?.decisions));
}));
