import { query } from '../db/pool.js';

/*
 * Durable quota for the AI features, on the same usage table as the review
 * (column feature). Reserve-then-count, so concurrent requests cannot both
 * slip under the limit. Outcomes no_key, quota and stale never count.
 */

const COUNTED = "feature <> 'review' AND outcome NOT IN ('no_key', 'quota', 'stale')";

/**
 * Reserve one AI call for this account. All AI features share one hourly
 * budget per account and one daily budget for the server.
 * Returns { ok: true, usageId } or { ok: false, scope: 'account' | 'global' }.
 */
export async function reserve(accountId, bomId, feature, { perAccountPerHour, globalPerDay }) {
  const res = await query('INSERT INTO a4_review_usage (account_id, bom_id, outcome, feature) VALUES (?, ?, ?, ?)',
    [accountId, bomId, 'pending', feature]);
  const usageId = res.insertId;
  const [[mine], [all]] = await Promise.all([
    query(`SELECT COUNT(*) AS n FROM a4_review_usage
            WHERE account_id = ? AND ${COUNTED} AND created_at >= NOW() - INTERVAL 1 HOUR AND usage_id <= ?`, [accountId, usageId]),
    query(`SELECT COUNT(*) AS n FROM a4_review_usage
            WHERE ${COUNTED} AND created_at >= NOW() - INTERVAL 1 DAY AND usage_id <= ?`, [usageId]),
  ]);
  let scope = null;
  if (Number(mine.n) > perAccountPerHour) scope = 'account';
  else if (Number(all.n) > globalPerDay) scope = 'global';
  if (scope) {
    await finish(usageId, { outcome: 'quota' });
    return { ok: false, scope, usageId };
  }
  return { ok: true, usageId };
}

/** Record the outcome, provider, tokens, estimated cost and latency of one call. */
export async function finish(usageId, { outcome, provider = null, model = null, promptVersion = null, inputTokens = null, outputTokens = null, costMicros = null, latencyMs = null }) {
  await query(
    `UPDATE a4_review_usage
        SET outcome = ?, provider = ?, model = ?, prompt_version = ?, input_tokens = ?, output_tokens = ?, cost_micros = ?, latency_ms = ?
      WHERE usage_id = ?`,
    [outcome, provider, model, promptVersion, inputTokens, outputTokens, costMicros, latencyMs, usageId],
  );
}
