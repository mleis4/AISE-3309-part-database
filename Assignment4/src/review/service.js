import { config } from '../config.js';
import { resolveBom, assertRole } from '../boms/access.js';
import { getWorkspace } from '../boms/service.js';
import { conflict, HttpError } from '../http/errors.js';
import { collectFacts } from './facts.js';
import { buildRequest, callGemini, validateOutput, selectModelInput, ProviderError } from './gemini.js';
import * as quota from './quota.js';

export const MESSAGES = {
  unavailable: 'AI review is unavailable right now. The stock and price checks below are still current. Try again in a minute.',
  noKey: 'AI review is not configured on this server.',
  empty: 'Add parts to this BOM before running a review.',
  quotaAccount: (n) => `You have used ${n} AI reviews in the last hour. The stock and price checks below are still current; try the AI review again later.`,
  quotaGlobal: 'The server has reached its daily AI review limit. The stock and price checks below are still current; try again tomorrow.',
};

/**
 * Overridable dependencies. Tests swap fetch and the Gemini settings; the
 * defaults read the environment through config.
 */
export const reviewDeps = {
  fetch: (...args) => globalThis.fetch(...args),
  gemini: () => config.gemini,
  now: () => new Date(),
  log: (...args) => console.warn(...args),
};

const staleRevision = () => conflict('stale_revision', 'This BOM changed since you opened it. Reload to see the latest version, then run the review again.');

/** Record the final outcome; a failed bookkeeping write never hides the review. */
async function settle(usageId, outcome) {
  try { await quota.setOutcome(usageId, outcome); } catch (err) { reviewDeps.log(`[review] could not record outcome ${outcome}: ${err.message}`); }
}

async function currentRevision(bomId, user) {
  return (await resolveBom(bomId, user)).revision;
}

/**
 * Run one review for a signed-in user. Throws HttpError for 403/404/409/429;
 * otherwise returns the response body (status ok or unavailable).
 */
export async function runReview(user, bomId, { revision, priority }) {
  const bom = await resolveBom(bomId, user);
  assertRole(bom, 'editor');
  if (!Number.isInteger(revision)) {
    throw conflict('revision_required', 'Reload the BOM and try again.', { revision: 'Send the current revision number.' });
  }
  if (revision !== bom.revision) throw staleRevision();

  const workspace = await getWorkspace(bom);
  const { facts } = await collectFacts(bom, workspace);
  // The facts must describe the revision the user is looking at.
  if ((await currentRevision(bomId, user)) !== bom.revision) throw staleRevision();

  const base = { facts, revision: bom.revision };
  const unavailable = (message) => ({ status: 'unavailable', message, ...base });

  if (!workspace.lines.length) return unavailable(MESSAGES.empty);

  const gemini = reviewDeps.gemini();
  if (!gemini.apiKey) {
    await quota.recordUsage(user.id, bom.bomId, 'no_key');
    return unavailable(MESSAGES.noKey);
  }

  const reservation = await quota.reserve(user.id, bom.bomId, gemini);
  if (!reservation.ok) {
    const message = reservation.scope === 'account' ? MESSAGES.quotaAccount(gemini.perAccountPerHour) : MESSAGES.quotaGlobal;
    const err = new HttpError(429, 'quota', message);
    err.extra = { facts, revision: bom.revision };
    throw err;
  }

  const input = selectModelInput({ facts, workspaceLines: workspace.lines });
  let result;
  try {
    const output = await callGemini({
      apiKey: gemini.apiKey,
      model: gemini.model,
      timeoutMs: gemini.timeoutMs,
      fetchImpl: reviewDeps.fetch,
      body: buildRequest({ facts: input.facts, lines: input.lines, priority }),
    });
    result = validateOutput(output, { facts: input.facts, lineIds: input.lines.map((l) => l.id) });
  } catch (err) {
    if (!(err instanceof ProviderError)) {
      await settle(reservation.usageId, 'provider_error');
      throw err;
    }
    reviewDeps.log(`[review] ${err.outcome}: ${err.message}`);
    await settle(reservation.usageId, err.outcome);
    return unavailable(MESSAGES.unavailable);
  }

  // A teammate may have edited the BOM while the model was running; the
  // discarded result does not count against the user's quota.
  if ((await currentRevision(bomId, user)) !== bom.revision) {
    await settle(reservation.usageId, 'stale');
    throw staleRevision();
  }
  await settle(reservation.usageId, 'ok');

  return {
    status: 'ok',
    model: gemini.model,
    summary: result.summary,
    findings: result.findings,
    ...base,
    generatedAt: reviewDeps.now().toISOString(),
  };
}
