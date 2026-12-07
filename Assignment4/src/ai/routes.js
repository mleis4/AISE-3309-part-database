import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah, invalid } from '../http/errors.js';
import { str, revision } from '../http/validate.js';
import { resolveBom, assertRole } from '../boms/access.js';
import { parseLineId } from '../boms/lineIds.js';
import { replaceLine } from '../boms/service.js';
import { aiRateLimit } from './ratelimit.js';
import { getProvider } from './provider.js';
import { extractParts } from './features/smart-import.js';
import { findSubstitutes } from './features/substitutes.js';
import { askAssistant, askCatalogue } from './features/assistant.js';

/*
 * AI endpoints. Every route: signed in, burst-limited per account and IP,
 * BOM access checked server-side (editor for anything that leads to a write),
 * durable quota inside runAi. Bodies are capped by express.json (640 KB) and
 * again per feature.
 */
export const aiRouter = Router();

aiRouter.get('/ai/status', requireUser, (_req, res) => {
  res.json({ available: Boolean(getProvider()) });
});

// Smart paste import: read a messy parts list. Never writes.
aiRouter.post('/boms/:bomId/ai/extract', requireUser, aiRateLimit, ah(async (req, res) => {
  const bom = await resolveBom(req.params.bomId, req.user);
  assertRole(bom, 'editor');
  res.json(await extractParts(req.user, bom, req.body?.text));
}));

// Substitute candidates for one catalogue line. Read-only; viewers may look.
aiRouter.post('/boms/:bomId/lines/:lineId/substitutes', requireUser, aiRateLimit, ah(async (req, res) => {
  const line = parseLineId(req.params.lineId);
  if (line.kind !== 'catalogue') throw invalid('Resolve this draft line to a catalogue part first.');
  const bom = await resolveBom(req.params.bomId, req.user);
  res.json(await findSubstitutes(req.user, bom, line));
}));

// Swap a line to a chosen substitute (no AI call; plain transactional write).
aiRouter.post('/boms/:bomId/lines/:lineId/replace', requireUser, ah(async (req, res) => {
  const line = parseLineId(req.params.lineId);
  const target = {
    manufacturer: str(req.body, 'manufacturer', { max: 60, label: 'Manufacturer' }),
    mpn: str(req.body, 'mpn', { max: 60, label: 'Part number' }),
  };
  let offer = null;
  if (req.body?.offer) {
    offer = {
      distributor: str(req.body.offer, 'distributor', { max: 60, label: 'Distributor' }),
      sku: str(req.body.offer, 'sku', { max: 60, label: 'Distributor part number' }),
    };
  }
  res.json(await replaceLine(req.user, req.params.bomId, revision(req.body), line, target, offer));
}));

// Assistant chat over one BOM. Read-only tools; viewers may ask.
aiRouter.post('/boms/:bomId/assistant', requireUser, aiRateLimit, ah(async (req, res) => {
  res.json(await askAssistant(req.user, req.params.bomId, req.body));
}));

// Catalogue questions when no BOM is open. Read-only catalogue tools only.
aiRouter.post('/assistant', requireUser, aiRateLimit, ah(async (req, res) => {
  res.json(await askCatalogue(req.user, req.body));
}));
