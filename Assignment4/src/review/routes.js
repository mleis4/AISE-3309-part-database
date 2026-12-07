import { Router } from 'express';
import { requireUser } from '../auth/session.js';
import { ah, HttpError } from '../http/errors.js';
import { oneOf, revision } from '../http/validate.js';
import { runReview } from './service.js';
import { PRIORITIES } from './gemini.js';

// WP5 Gemini review: POST /api/boms/:bomId/review
export const reviewRouter = Router();

reviewRouter.post('/:bomId/review', requireUser, ah(async (req, res) => {
  const priority = oneOf(req.body, 'priority', Object.keys(PRIORITIES), { required: false, label: 'Priority' });
  try {
    res.json(await runReview(req.user, req.params.bomId, { revision: revision(req.body), priority }));
  } catch (err) {
    // 429 keeps the computed facts so the panel still shows the SQL checks.
    if (err instanceof HttpError && err.extra) {
      return res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
    }
    throw err;
  }
}));
