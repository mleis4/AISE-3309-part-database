import { getPool, withTransaction } from '../db/pool.js';
import { HttpError, invalid } from '../http/errors.js';
import { lockForWrite } from './access.js';
import { addCatalogueLine } from './service.js';
import { draftLineId } from './lineIds.js';

/*
 * CSV import for a BOM. The CSV text is untrusted: it is parsed with a small
 * RFC 4180 parser, cleaned of control characters, length-checked and matched
 * against the catalogue with prepared statements. Preview and import share the
 * same parse + classify code, so the server never trusts a client's
 * classification: the import re-parses and re-classifies inside the write
 * transaction.
 */

export const MAX_CSV_BYTES = 200 * 1024;
export const MAX_ROWS = 500;
export const MAX_QUANTITY = 1_000_000;
export const FIELD_MAX = { manufacturer: 60, mpn: 60, name: 200 };
const MAX_CANDIDATES = 5;
export const ACTIONS = ['add', 'merge', 'skip', 'draft'];

// Header aliases (compared after lower-casing and collapsing space, _ and -).
const HEADER_ALIASES = {
  quantity: ['quantity', 'qty', 'quantity required', 'count'],
  manufacturer: ['manufacturer', 'mfr', 'mfg', 'manufacturer name', 'maker'],
  mpn: ['mpn', 'part number', 'partnumber', 'manufacturer part number', 'mfr part number', 'part no', 'pn'],
  name: ['name', 'description', 'part name', 'part description'],
};
const ALIAS_TO_FIELD = new Map(
  Object.entries(HEADER_ALIASES).flatMap(([field, names]) => names.map((n) => [n, field])),
);

/**
 * Parse CSV text per RFC 4180: comma separator, double-quoted fields with ""
 * escapes, CRLF, LF or CR record breaks (also inside quotes). A leading UTF-8
 * BOM is ignored. Returns an array of records, each an array of raw strings.
 * Throws a 422 for an unterminated quoted field or text after a closing quote.
 */
export function parseCsv(text) {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records = [];
  let record = [];
  let field = '';
  let i = 0;
  let quoted = false; // inside a quoted field
  let wasQuoted = false; // current field started with a quote
  let line = 1;
  const endField = () => { record.push(field); field = ''; wasQuoted = false; };
  const endRecord = () => { endField(); records.push(record); record = []; line += 1; };

  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      if (ch === '\n' || (ch === '\r' && src[i + 1] !== '\n')) line += 1;
      field += ch; i += 1; continue;
    }
    if (ch === '"') {
      if (field.length === 0 && !wasQuoted) { quoted = true; wasQuoted = true; i += 1; continue; }
      // A quote inside an unquoted field (12" ruler) is kept as text, as spreadsheets do.
      if (!wasQuoted) { field += ch; i += 1; continue; }
    }
    if (wasQuoted && ch !== ',' && ch !== '\r' && ch !== '\n') {
      throw invalid(`The CSV has text after a closing quote on line ${line}.`, { csv: `Check the quotes on line ${line}.` });
    }
    if (ch === ',') { endField(); i += 1; continue; }
    if (ch === '\r') { endRecord(); i += src[i + 1] === '\n' ? 2 : 1; continue; }
    if (ch === '\n') { endRecord(); i += 1; continue; }
    field += ch; i += 1;
  }
  if (quoted) throw invalid('The CSV ends inside a quoted field. Close the last quote.', { csv: 'A quoted field is not closed.' });
  // Final record unless the text ended with a line break.
  if (field.length > 0 || record.length > 0 || wasQuoted) endRecord();
  return records;
}

// C0/C1 control characters, zero-width and bidirectional override characters.
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

/** Strip control characters, collapse whitespace and trim. */
export function cleanCell(raw) {
  return String(raw ?? '').replace(/[\t\r\n]/g, ' ').replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim();
}

const headerKey = (h) => cleanCell(h).toLowerCase().replace(/[\s_-]+/g, ' ').trim();

/** Map header cells to { quantity, manufacturer, mpn, name } column indexes. */
export function mapHeader(cells) {
  const columns = {};
  cells.forEach((cell, idx) => {
    const field = ALIAS_TO_FIELD.get(headerKey(cell));
    if (field && columns[field] === undefined) columns[field] = idx;
  });
  if (columns.quantity === undefined) {
    throw invalid('The CSV header needs a quantity column (quantity or qty).', { csv: 'Add a quantity column to the header row.' });
  }
  if (columns.mpn === undefined && columns.name === undefined) {
    throw invalid('The CSV header needs manufacturer and mpn columns, or a name column.', { csv: 'Add mpn (part number) or name to the header row.' });
  }
  return columns;
}

function parseQuantity(raw) {
  if (raw === '') return { error: 'Quantity is missing.' };
  if (!/^\d{1,7}$/.test(raw)) return { error: `Quantity "${raw.slice(0, 20)}" is not a whole number.` };
  const n = Number(raw);
  if (n < 1 || n > MAX_QUANTITY) return { error: `Quantity must be between 1 and ${MAX_QUANTITY.toLocaleString('en-CA')}.` };
  return { value: n };
}

/**
 * Validate the request's CSV text and turn it into row objects:
 * { row, input: { manufacturer, mpn, name, quantity }, error? }.
 * `row` is the spreadsheet row number (the header is row 1). Blank records
 * are skipped. Throws 422 for size, header or row-count problems.
 */
export function readRows(csv) {
  if (typeof csv !== 'string' || !csv.trim()) {
    throw invalid('Paste CSV text or choose a CSV file.', { csv: 'Enter CSV text with a header row.' });
  }
  if (Buffer.byteLength(csv, 'utf8') > MAX_CSV_BYTES) {
    throw invalid('The CSV is larger than 200 KB. Split it into smaller files.', { csv: 'Use a file of 200 KB or less.' });
  }
  const records = parseCsv(csv);
  const headerIdx = records.findIndex((r) => r.some((c) => cleanCell(c) !== ''));
  if (headerIdx === -1) throw invalid('The CSV is empty.', { csv: 'Enter a header row and at least one part.' });
  const columns = mapHeader(records[headerIdx]);
  const cell = (rec, field) => (columns[field] === undefined ? '' : cleanCell(rec[columns[field]] ?? ''));

  const rows = [];
  for (let r = headerIdx + 1; r < records.length; r += 1) {
    const rec = records[r];
    if (rec.every((c) => cleanCell(c) === '')) continue;
    if (rows.length >= MAX_ROWS) {
      throw invalid(`The CSV has more than ${MAX_ROWS} parts. Split it into smaller files.`, { csv: `Use ${MAX_ROWS} rows or fewer.` });
    }
    const input = {
      manufacturer: cell(rec, 'manufacturer') || null,
      mpn: cell(rec, 'mpn') || null,
      name: cell(rec, 'name') || null,
      quantity: null,
    };
    const errors = [];
    const qtyRaw = cell(rec, 'quantity');
    const qty = parseQuantity(qtyRaw);
    if (qty.error) { errors.push(qty.error); input.quantity = qtyRaw.slice(0, 20) || null; } else input.quantity = qty.value;
    for (const f of ['manufacturer', 'mpn', 'name']) {
      if (input[f] && input[f].length > FIELD_MAX[f]) {
        errors.push(`${f === 'mpn' ? 'Part number' : f[0].toUpperCase() + f.slice(1)} is longer than ${FIELD_MAX[f]} characters.`);
        input[f] = input[f].slice(0, FIELD_MAX[f]) + '…';
      }
    }
    if (!input.mpn && !input.name) errors.push('Enter a part number (mpn) or a name.');
    rows.push({ row: r + 1, input, ...(errors.length ? { error: errors.join(' ') } : {}) });
  }
  if (!rows.length) throw invalid('The CSV has a header but no parts.', { csv: 'Add at least one part row below the header.' });
  return rows;
}

// Accent- and case-insensitive key, like the utf8mb4_0900_ai_ci collation.
const norm = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const partKey = (manufacturer, mpn) => `${norm(manufacturer)}\u0000${norm(mpn)}`;
const toCandidate = (p) => ({ manufacturer: p.ManufacturerName, mpn: p.Manufacturer_PartNum, name: p.Name });

async function selectIn(runner, sql, values) {
  const out = [];
  const unique = [...new Set(values)];
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const [rows] = await runner.execute(sql.replace('(?)', `(${chunk.map(() => '?').join(', ')})`), chunk);
    out.push(...rows);
  }
  return out;
}

/**
 * Classify parsed rows against the catalogue and the BOM's current lines.
 * Adds status (matched | ambiguous | unmatched | invalid), match, candidates
 * (with allMatches kept server-side for validating a chosen candidate),
 * duplicate and existingQuantity.
 */
export async function classifyRows(runner, bom, rows) {
  const valid = rows.filter((r) => !r.error);
  const mpns = valid.filter((r) => r.input.mpn).map((r) => r.input.mpn);
  const names = valid.filter((r) => r.input.name).map((r) => r.input.name);
  const [byMpnRows, byNameRows, [lines]] = await Promise.all([
    mpns.length
      ? selectIn(runner, 'SELECT ManufacturerName, Manufacturer_PartNum, Name FROM part WHERE Manufacturer_PartNum IN (?) ORDER BY ManufacturerName', mpns)
      : [],
    names.length
      ? selectIn(runner, 'SELECT ManufacturerName, Manufacturer_PartNum, Name FROM part WHERE Name IN (?) ORDER BY ManufacturerName, Manufacturer_PartNum', names)
      : [],
    runner.execute('SELECT ManufacturerName, Manufacturer_PartNum, Quantity FROM bomline WHERE CustomerEmail = ? AND BOM_name = ?', [bom.email, bom.name]),
  ]);
  const group = (list, keyFn) => list.reduce((m, p) => {
    const k = keyFn(p);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p);
    return m;
  }, new Map());
  const byMpn = group(byMpnRows, (p) => norm(p.Manufacturer_PartNum));
  const byName = group(byNameRows, (p) => norm(p.Name));
  const inBom = new Map(lines.map((l) => [partKey(l.ManufacturerName, l.Manufacturer_PartNum), l.Quantity]));
  const seenInFile = new Map();

  return rows.map((r) => {
    if (r.error) return { row: r.row, status: 'invalid', input: r.input, message: r.error };
    const { manufacturer, mpn, name } = r.input;
    let matches = [];
    let message;
    if (mpn) {
      const all = byMpn.get(norm(mpn)) || [];
      matches = manufacturer ? all.filter((p) => norm(p.ManufacturerName) === norm(manufacturer)) : all;
      if (manufacturer && !matches.length && all.length) {
        matches = all;
        message = `No ${manufacturer} part has this part number. Choose the catalogue part or keep it as a draft.`;
      }
    }
    if (!matches.length && name && !mpn) matches = byName.get(norm(name)) || [];

    const out = { row: r.row, input: r.input };
    if (matches.length === 1 && !message) {
      const p = matches[0];
      out.status = 'matched';
      out.match = toCandidate(p);
      const key = partKey(p.ManufacturerName, p.Manufacturer_PartNum);
      if (inBom.has(key)) { out.duplicate = true; out.existingQuantity = inBom.get(key); }
      if (seenInFile.has(key)) { out.duplicate = true; out.duplicateOfRow = seenInFile.get(key); } else seenInFile.set(key, r.row);
    } else if (matches.length >= 1) {
      out.status = 'ambiguous';
      out.candidates = matches.slice(0, MAX_CANDIDATES).map(toCandidate);
      out.message = message || (mpn
        ? `${matches.length} manufacturers make this part number. Choose one or keep it as a draft.`
        : `${matches.length} catalogue parts have this name. Choose one or keep it as a draft.`);
      Object.defineProperty(out, 'allMatches', { value: matches.map(toCandidate), enumerable: false });
    } else {
      out.status = 'unmatched';
      out.message = 'No catalogue part matches. It will be added as a draft line.';
    }
    return out;
  });
}

export function summarize(rows) {
  const summary = { matched: 0, ambiguous: 0, unmatched: 0, invalid: 0, duplicates: 0 };
  for (const r of rows) {
    summary[r.status] += 1;
    if (r.duplicate) summary.duplicates += 1;
  }
  return summary;
}

/** Preview: parse and classify, no writes. */
export async function previewImport(bom, csv) {
  const rows = await classifyRows(getPool(), bom, readRows(csv));
  return { rows, summary: summarize(rows), revision: bom.revision };
}

/** Validate the decisions array shape. Returns Map(row -> decision). */
export function parseDecisions(raw) {
  if (raw === undefined || raw === null) return new Map();
  if (!Array.isArray(raw)) throw invalid('Decisions must be a list.', { decisions: 'Send a list of row decisions.' });
  if (raw.length > MAX_ROWS) throw invalid(`Send at most ${MAX_ROWS} decisions.`, { decisions: 'Too many decisions.' });
  const map = new Map();
  for (const d of raw) {
    const row = d?.row;
    if (!Number.isInteger(row) || row < 2 || row > 1_000_000) throw invalid('Each decision needs a row number.', { decisions: 'Each decision needs a valid row.' });
    if (!ACTIONS.includes(d.action)) throw invalid(`Row ${row}: choose add, merge, skip or draft.`, { [`row-${row}`]: 'Choose add, merge, skip or draft.' });
    if (map.has(row)) throw invalid(`Row ${row} has more than one decision.`, { [`row-${row}`]: 'Send one decision per row.' });
    const dec = { action: d.action };
    for (const f of ['manufacturer', 'mpn']) {
      const v = d[f];
      if (v === undefined || v === null || v === '') continue;
      if (typeof v !== 'string' || v.length > FIELD_MAX[f] || /[\u0000-\u001f\u007f]/.test(v)) {
        throw invalid(`Row ${row}: the chosen ${f === 'mpn' ? 'part number' : 'manufacturer'} is not valid.`, { [`row-${row}`]: 'Choose a part from the candidates.' });
      }
      dec[f] = v.trim();
    }
    if (Boolean(dec.manufacturer) !== Boolean(dec.mpn)) {
      throw invalid(`Row ${row}: choose both the manufacturer and the part number.`, { [`row-${row}`]: 'Choose a part from the candidates.' });
    }
    map.set(row, dec);
  }
  return map;
}

/**
 * Work out what to do with each classified row. Returns a plan of
 * { row, kind: 'catalogue' | 'draft' | 'skip', ... } or throws 422 listing
 * every row that cannot be applied.
 */
export function planImport(rows, decisions) {
  const known = new Set(rows.map((r) => r.row));
  const problems = {};
  for (const row of decisions.keys()) if (!known.has(row)) problems[`row-${row}`] = 'This row is not in the CSV.';
  const plan = [];
  for (const r of rows) {
    const dec = decisions.get(r.row);
    const action = dec?.action;
    if (action === 'skip') { plan.push({ row: r.row, kind: 'skip' }); continue; }
    if (r.status === 'invalid') { problems[`row-${r.row}`] = `${r.message} Fix the row or skip it.`; continue; }
    if (action === 'draft') { plan.push({ row: r.row, kind: 'draft', input: r.input }); continue; }
    const onDuplicate = action === 'merge' ? 'merge' : 'skip';
    if (dec?.manufacturer) {
      // An explicit catalogue choice must be one of this row's own matches.
      const options = r.status === 'matched' ? [r.match] : (r.allMatches || []);
      const chosen = options.find((c) => partKey(c.manufacturer, c.mpn) === partKey(dec.manufacturer, dec.mpn));
      if (!chosen) { problems[`row-${r.row}`] = 'The chosen part is not a catalogue match for this row. Preview again.'; continue; }
      plan.push({ row: r.row, kind: 'catalogue', manufacturer: chosen.manufacturer, mpn: chosen.mpn, quantity: r.input.quantity, onDuplicate });
      continue;
    }
    if (r.status === 'matched') {
      plan.push({ row: r.row, kind: 'catalogue', manufacturer: r.match.manufacturer, mpn: r.match.mpn, quantity: r.input.quantity, onDuplicate });
      continue;
    }
    // Unmatched rows and ambiguous rows without a chosen candidate become drafts.
    plan.push({ row: r.row, kind: 'draft', input: r.input, ambiguous: r.status === 'ambiguous' });
  }
  const bad = Object.keys(problems);
  if (bad.length) {
    const list = bad.map((k) => k.slice(4)).sort((a, b) => a - b).join(', ');
    throw invalid(`Nothing was imported. Fix or skip row${bad.length > 1 ? 's' : ''} ${list}.`, problems);
  }
  return plan;
}

const draftLabel = ({ name, manufacturer, mpn }) => (name || [manufacturer, mpn].filter(Boolean).join(' ')).slice(0, 200);

/**
 * Apply a confirmed import atomically: lock the BOM at the expected revision,
 * re-parse and re-classify, then write every row or none.
 */
export async function applyImport(user, bomId, expectedRevision, csv, rawDecisions) {
  const parsed = readRows(csv);
  const decisions = parseDecisions(rawDecisions);
  return withTransaction(async (conn) => {
    const bom = await lockForWrite(conn, bomId, user, expectedRevision);
    const rows = await classifyRows(conn, bom, parsed);
    const plan = planImport(rows, decisions);
    const result = { bomId: bom.bomId, revision: bom.revision, added: 0, merged: 0, skipped: 0, drafts: 0, lineIds: [] };
    for (const step of plan) {
      if (step.kind === 'skip') { result.skipped += 1; continue; }
      if (step.kind === 'draft') {
        const { input } = step;
        const note = `Imported from CSV row ${step.row}${step.ambiguous ? ' (several catalogue parts match)' : ''}.`;
        const [res] = await conn.execute(
          `INSERT INTO a4_draft_line (bom_id, label, quantity, manufacturer_hint, mpn_hint, note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [bom.bomId, draftLabel(input), input.quantity, input.manufacturer, input.mpn, note],
        );
        result.drafts += 1;
        result.lineIds.push(draftLineId(res.insertId));
        continue;
      }
      const [existing] = await conn.execute(
        `SELECT Quantity FROM bomline
          WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ? FOR UPDATE`,
        [bom.email, bom.name, step.manufacturer, step.mpn],
      );
      try {
        const lineId = await addCatalogueLine(conn, bom, step);
        if (!existing.length) { result.added += 1; result.lineIds.push(lineId); } else if (step.onDuplicate === 'merge') result.merged += 1;
        else result.skipped += 1;
      } catch (err) {
        if (err instanceof HttpError) {
          throw invalid(`Nothing was imported. Row ${step.row}: ${err.message}`, { [`row-${step.row}`]: err.message });
        }
        throw err;
      }
    }
    if (result.added + result.merged + result.drafts === 0) {
      throw invalid('Nothing to import: every row is skipped or already in this BOM.', { decisions: 'Choose add, merge or draft for at least one row.' });
    }
    return result;
  });
}
