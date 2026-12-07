import { HttpError } from '../http/errors.js';

/*
 * Burst limiter for the AI endpoints, in front of the durable hourly quota.
 * Sliding window per signed-in account and per client IP, kept in memory
 * (per process). On a serverless host each instance has its own window; the
 * database quota in quota.js is the hard limit across instances.
 */

export function createLimiter({ windowMs, max }) {
  const hits = new Map(); // key -> timestamps (ms)
  return {
    /** Record a hit; returns { ok, retryAfterSec }. */
    hit(key, now = Date.now()) {
      const list = (hits.get(key) || []).filter((t) => t > now - windowMs);
      if (list.length >= max) {
        hits.set(key, list);
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000)) };
      }
      list.push(now);
      hits.set(key, list);
      if (hits.size > 10_000) {
        // Drop idle keys so the map cannot grow without bound.
        for (const [k, v] of hits) if (!v.some((t) => t > now - windowMs)) hits.delete(k);
      }
      return { ok: true };
    },
    reset() { hits.clear(); },
  };
}

export const limits = {
  account: createLimiter({ windowMs: 60_000, max: 12 }),
  ip: createLimiter({ windowMs: 60_000, max: 30 }),
};

/** Express middleware; mount after requireUser so req.user is set. */
export function aiRateLimit(req, res, next) {
  const checks = [limits.ip.hit(`ip:${req.ip}`), limits.account.hit(`acct:${req.user.id}`)];
  const blocked = checks.find((c) => !c.ok);
  if (blocked) {
    res.set('Retry-After', String(blocked.retryAfterSec));
    return next(new HttpError(429, 'rate_limited', `Too many requests. Wait ${blocked.retryAfterSec} seconds and try again.`));
  }
  next();
}
