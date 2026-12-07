import { notFound } from '../http/errors.js';

// Stable string ids for BOM rows. Catalogue lines are identified by the
// composite part key, so the id encodes it; draft lines use their own key.
export function catalogueLineId(manufacturer, mpn) {
  return 'c.' + Buffer.from(JSON.stringify([manufacturer, mpn])).toString('base64url');
}

export function draftLineId(draftId) {
  return `d.${draftId}`;
}

/** Parse a line id into { kind: 'catalogue', manufacturer, mpn } or { kind: 'draft', draftId }. */
export function parseLineId(id) {
  if (typeof id === 'string' && id.startsWith('c.')) {
    try {
      const arr = JSON.parse(Buffer.from(id.slice(2), 'base64url').toString('utf8'));
      if (Array.isArray(arr) && arr.length === 2 && arr.every((v) => typeof v === 'string' && v.length <= 60)) {
        return { kind: 'catalogue', manufacturer: arr[0], mpn: arr[1] };
      }
    } catch { /* fall through */ }
  }
  if (typeof id === 'string' && /^d\.\d{1,10}$/.test(id)) {
    return { kind: 'draft', draftId: Number(id.slice(2)) };
  }
  throw notFound('Line not found.');
}
