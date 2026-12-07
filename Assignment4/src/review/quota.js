import { query } from '../db/pool.js';

/*
 * Server-enforced review quota on a4_review_usage. A request reserves a
 * 'pending' row first and then counts, so two concurrent requests cannot both
 * slip under the limit. Rows with outcome no_key, quota or stale never count.
 */

// 'stale': the BOM changed during the call and the result was discarded.
const COUNTED = "feature = 'review' AND outcome NOT IN ('no_key', 'quota', 'stale')";

export async function recordUsage(accountId, bomId, outcome) {
  const res = await query('INSERT INTO a4_review_usage (account_id, bom_id, outcome) VALUES (?, ?, ?)', [accountId, bomId, outcome]);
  return res.insertId;
}

export async function setOutcome(usageId, outcome) {
  await query('UPDATE a4_review_usage SET outcome = ? WHERE usage_id = ?', [outcome, usageId]);
}

/**
 * Reserve one review for this account. Returns { ok: true, usageId } or
 * { ok: false, scope: 'account' | 'global', usageId } after marking the
 * reservation as 'quota'.
 */
export async function reserve(accountId, bomId, { perAccountPerHour, globalPerDay }) {
  const usageId = await recordUsage(accountId, bomId, 'pending');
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
    await setOutcome(usageId, 'quota');
    return { ok: false, scope, usageId };
  }
  return { ok: true, usageId };
}
