import { Router } from 'express';
import { requireUser, optionalUser } from '../auth/session.js';
import { ah, invalid, notFound } from '../http/errors.js';
import { int } from '../http/validate.js';
import { partExists, partReviews, upsertReview, deleteReview } from './reviews.js';

// Part reviews: /api/parts/:manufacturer/:mpn/reviews[/mine]. Keys are URL path
// segments (encodeURIComponent on the client), matching the A3 part PK.
export const reviewsRouter = Router();

const MAX_TEXT = 2000; // review.ReviewText VARCHAR(2000)

function partKey(req) {
  const manufacturer = String(req.params.manufacturer || '').trim();
  const mpn = String(req.params.mpn || '').trim();
  if (!manufacturer || !mpn || manufacturer.length > 60 || mpn.length > 60) throw notFound('Part not found.');
  return { manufacturer, mpn };
}

async function knownPart(req) {
  const key = partKey(req);
  if (!(await partExists(key.manufacturer, key.mpn))) throw notFound('Part not found.');
  return key;
}

/** Optional review text: trimmed, newlines kept, other control characters rejected, max 2000. */
function reviewText(body) {
  const raw = body?.text;
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw invalid('Review text must be text.', { text: 'Must be text.' });
  const v = raw.replace(/\r\n?/g, '\n').trim();
  if (v.length > MAX_TEXT) throw invalid('Review text is too long.', { text: `Use ${MAX_TEXT} characters or fewer.` });
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)) throw invalid('Review text contains invalid characters.', { text: 'Remove control characters.' });
  return v || null;
}

reviewsRouter.get('/parts/:manufacturer/:mpn/reviews', optionalUser, ah(async (req, res) => {
  const { manufacturer, mpn } = await knownPart(req);
  res.json(await partReviews(manufacturer, mpn, req.user?.customerEmail));
}));

reviewsRouter.put('/parts/:manufacturer/:mpn/reviews/mine', requireUser, ah(async (req, res) => {
  const stars = int(req.body, 'stars', { min: 1, max: 5, label: 'Stars' });
  const text = reviewText(req.body);
  const { manufacturer, mpn } = await knownPart(req);
  await upsertReview(req.user.customerEmail, manufacturer, mpn, stars, text);
  res.json(await partReviews(manufacturer, mpn, req.user.customerEmail));
}));

reviewsRouter.delete('/parts/:manufacturer/:mpn/reviews/mine', requireUser, ah(async (req, res) => {
  const { manufacturer, mpn } = await knownPart(req);
  const removed = await deleteReview(req.user.customerEmail, manufacturer, mpn);
  if (!removed) throw notFound('You have not reviewed this part.');
  res.json(await partReviews(manufacturer, mpn, req.user.customerEmail));
}));
