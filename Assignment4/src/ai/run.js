/*
 * runAi: the one entry point every AI feature goes through.
 *   1. a provider must be configured
 *   2. the durable per-account and global quota is reserved
 *   3. work(provider) runs with a tracked provider (schema checks, usage)
 *   4. outcome, tokens, estimated cost and latency are recorded
 * Returns { ok: true, value, meta } or { ok: false, reason } where reason is
 * not_configured | quota_account | quota_global | provider_error |
 * invalid_output | refused. Features decide how to degrade for each reason.
 */
import { config } from '../config.js';
import { AiError } from './errors.js';
import { getProvider, trackProvider, estimateCostMicros } from './provider.js';
import * as quota from './quota.js';

export const runDeps = {
  limits: () => ({ perAccountPerHour: config.gemini.aiPerAccountPerHour, globalPerDay: config.gemini.aiGlobalPerDay }),
  log: (...args) => console.warn(...args),
  now: () => Date.now(),
};

export async function runAi({ user, bomId, feature, promptVersion }, work) {
  const provider = getProvider();
  if (!provider) return { ok: false, reason: 'not_configured' };

  const reservation = await quota.reserve(user.id, bomId, feature, runDeps.limits());
  if (!reservation.ok) return { ok: false, reason: `quota_${reservation.scope}` };

  const usage = { calls: 0, inputTokens: 0, outputTokens: 0 };
  const started = runDeps.now();
  const record = async (outcome) => {
    try {
      await quota.finish(reservation.usageId, {
        outcome,
        provider: provider.name,
        model: provider.model,
        promptVersion,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costMicros: estimateCostMicros(provider.model, usage),
        latencyMs: runDeps.now() - started,
      });
    } catch (err) {
      runDeps.log(`[ai] could not record ${feature} usage: ${err.message}`);
    }
  };

  try {
    const value = await work(trackProvider(provider, usage));
    await record('ok');
    return { ok: true, value, meta: { provider: provider.name, model: provider.model, ...usage } };
  } catch (err) {
    if (!(err instanceof AiError)) {
      await record('provider_error');
      throw err;
    }
    // Status and reason only: never the prompt, the user's text or a key.
    runDeps.log(`[ai] ${feature} ${err.outcome}: ${err.message}`);
    await record(err.outcome);
    return { ok: false, reason: err.outcome };
  }
}
