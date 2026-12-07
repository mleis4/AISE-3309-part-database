import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah, invalid } from '../http/errors.js';
import { str, oneOf } from '../http/validate.js';
import { resolveBom, assertRole } from '../boms/access.js';
import * as share from './service.js';
import { listAccess, grantAccess, revokeAccess } from './access.js';

export const sharingRouter = Router();

// ---- owner: named collaborators -------------------------------------------
sharingRouter.get('/boms/:bomId/access', requireUser, ah(async (req, res) => {
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'owner');
  res.json(await listAccess(bom));
}));

sharingRouter.put('/boms/:bomId/access', requireUser, ah(async (req, res) => {
  const email = str(req.body, 'email', { max: 254, label: 'Email' }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid('Enter a valid email address.', { email: 'Enter a valid email.' });
  const role = oneOf(req.body, 'role', ['viewer', 'editor'], { label: 'Role' });
  res.json(await grantAccess(req.user, req.params.bomId, email, role));
}));

sharingRouter.delete('/boms/:bomId/access/:accountId', requireUser, ah(async (req, res) => {
  const accountId = String(req.params.accountId).slice(0, 36);
  res.json(await revokeAccess(req.user, req.params.bomId, accountId));
}));

// ---- owner: publication ----------------------------------------------------
sharingRouter.get('/boms/:bomId/publication', requireUser, ah(async (req, res) => {
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'owner');
  res.json({ publication: await share.getPublicationForOwner(bom.bomId), categories: share.CATEGORIES });
}));

sharingRouter.put('/boms/:bomId/publication', requireUser, ah(async (req, res) => {
  const input = {
    visibility: oneOf(req.body, 'visibility', ['link', 'marketplace'], { label: 'Link access' }),
    title: str(req.body, 'title', { max: 100, label: 'Title' }),
    description: str(req.body, 'description', { max: 1000, required: false, label: 'Description' }),
    category: oneOf(req.body, 'category', share.CATEGORIES, { label: 'Category' }),
    includeSuppliers: req.body?.includeSuppliers === true,
  };
  res.json(await share.publish(req.user, req.params.bomId, input));
}));

sharingRouter.delete('/boms/:bomId/publication', requireUser, ah(async (req, res) => {
  res.json(await share.unpublish(req.user, req.params.bomId));
}));

// ---- public ----------------------------------------------------------------
const MARKET_PAGE = 48;
sharingRouter.get('/marketplace', ah(async (req, res) => {
  const q = str(req.query, 'q', { max: 100, required: false });
  const category = req.query.category && share.CATEGORIES.includes(req.query.category) ? req.query.category : null;
  res.set('Cache-Control', 'no-store');
  const offset = Math.min(Math.max(Number.parseInt(req.query.offset, 10) || 0, 0), 5000);
  const rows = await share.listMarketplace({ q, category, offset, limit: MARKET_PAGE + 1 });
  res.json({ projects: rows.slice(0, MARKET_PAGE), hasMore: rows.length > MARKET_PAGE, offset, categories: share.CATEGORIES });
}));

sharingRouter.get('/public/projects/:token', ah(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await share.getPublicProject(req.params.token));
}));

sharingRouter.post('/public/projects/:token/copy', requireUser, ah(async (req, res) => {
  const name = str(req.body, 'name', { max: 100, label: 'BOM name' });
  res.status(201).json(await share.copyPublication(req.user, req.params.token, name));
}));
