/** Shared text hygiene for untrusted input and model output. */

/** Strip control and bidi characters, collapse whitespace, cap length. */
export function cleanLine(value, max) {
  if (typeof value !== 'string') return '';
  const s = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Plain text for display: no markup, links or control characters. */
export function plainText(value, max) {
  if (typeof value !== 'string') return '';
  const s = value
    .replace(/<\/?[a-zA-Z][^<>]*>/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/`+/g, '');
  return cleanLine(s, max);
}

// JSON with <, > and & escaped so user text cannot close a delimiting tag.
export const safeJson = (value) => JSON.stringify(value).replace(/[<>&]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Expand reference designators "R1-R4, R7 C2" into a count (0 when none). */
export function countRefs(refs) {
  if (typeof refs !== 'string' || !refs.trim()) return 0;
  let n = 0;
  for (const tok of refs.split(/[\s,;]+/).filter(Boolean)) {
    const range = /^([A-Z]{1,3})(\d{1,4})\s*[-–]\s*(?:\1)?(\d{1,4})$/i.exec(tok);
    if (range) {
      const a = Number(range[2]); const b = Number(range[3]);
      if (b >= a && b - a < 1000) { n += b - a + 1; continue; }
    }
    if (/^[A-Z]{1,3}\d{1,4}$/i.test(tok)) n += 1;
  }
  return n;
}

// Money-like amounts ("12.49", "$5", "1,234.50") in model text must appear in
// the facts it was given. Plain integers are counts and are not checked.
const AMOUNT = /(?<![\w.,])(\$\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*\.\d+)(?![\d])/g;
const amountsIn = (text) => (String(text).match(AMOUNT) || []).map((a) => Number(a.replace(/[$,\s]/g, '')).toFixed(2));

export function amountsGrounded(text, factText) {
  const known = new Set(amountsIn(factText));
  return amountsIn(text).every((a) => known.has(a));
}
