import { invalid } from './errors.js';

/** Trimmed non-empty string up to max chars, or throw 422 naming the field. */
export function str(body, field, { max = 100, required = true, label = field } = {}) {
  const raw = body?.[field];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw invalid(`${label} is required.`, { [field]: `Enter ${label.toLowerCase()}.` });
    return null;
  }
  if (typeof raw !== 'string') throw invalid(`${label} must be text.`, { [field]: 'Must be text.' });
  const v = raw.trim().replace(/\s+/g, ' ');
  if (!v && required) throw invalid(`${label} is required.`, { [field]: `Enter ${label.toLowerCase()}.` });
  if (v.length > max) throw invalid(`${label} is too long.`, { [field]: `Use ${max} characters or fewer.` });
  // Reject control characters (kept out of names that are echoed into CSV and HTML)
  if (/[\u0000-\u001f\u007f]/.test(v)) throw invalid(`${label} contains invalid characters.`, { [field]: 'Remove control characters.' });
  return v || null;
}

/** Whole number in [min, max] (accepts numeric strings), or throw 422. */
export function int(body, field, { min = 1, max = 1_000_000, required = true, label = field } = {}) {
  const raw = body?.[field];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw invalid(`${label} is required.`, { [field]: `Enter ${label.toLowerCase()}.` });
    return null;
  }
  const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && /^\s*-?\d+\s*$/.test(raw) ? Number(raw) : NaN);
  if (!Number.isInteger(n)) throw invalid(`${label} must be a whole number.`, { [field]: 'Enter a whole number.' });
  if (n < min || n > max) {
    throw invalid(`${label} must be between ${min} and ${max}.`, { [field]: `Enter a number from ${min} to ${max}.` });
  }
  return n;
}

/** Non-negative money amount as a decimal string with at most 2 decimals. */
export function money(body, field, { required = true, label = field, max = 99_999_999.99 } = {}) {
  const raw = body?.[field];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw invalid(`${label} is required.`, { [field]: `Enter ${label.toLowerCase()}.` });
    return null;
  }
  const s = String(raw).trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s) || Number(s) > max) {
    throw invalid(`${label} must be an amount like 12.50.`, { [field]: 'Enter an amount with up to 2 decimals.' });
  }
  return s;
}

/** http(s) URL or null. */
export function url(body, field, { required = false, label = field } = {}) {
  const v = str(body, field, { max: 2048, required, label });
  if (v === null) return null;
  let u;
  try { u = new URL(v); } catch { u = null; }
  if (!u || !['http:', 'https:'].includes(u.protocol)) {
    throw invalid(`${label} must be an http or https link.`, { [field]: 'Enter a full https:// link.' });
  }
  return u.toString();
}

export function oneOf(body, field, values, { required = true, label = field } = {}) {
  const v = body?.[field];
  if (v === undefined || v === null || v === '') {
    if (required) throw invalid(`${label} is required.`, { [field]: `Choose ${label.toLowerCase()}.` });
    return null;
  }
  if (!values.includes(v)) throw invalid(`${label} is not valid.`, { [field]: `Choose one of: ${values.join(', ')}.` });
  return v;
}

/** Expected BOM revision from body or query. */
export function revision(source) {
  const raw = source?.revision;
  const n = typeof raw === 'number' ? raw : Number.parseInt(raw, 10);
  return Number.isInteger(n) ? n : NaN;
}
