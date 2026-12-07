// CSV import: parser units plus preview/import against the real MySQL schema.
// Needs a set-up database (npm run db:setup && npm run accounts:provision).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { closePool, query } from '../src/db/pool.js';
import { parseCsv, readRows, cleanCell } from '../src/boms/import.js';

const OWNER = { email: 'jordan.li1@example.com', password: 'jordan-pass-2026' };
const TEAMMATE = { email: 'teammate@partsourcer.test', password: 'team-pass-2026' };
const OUTSIDER = { email: 'outsider@partsourcer.test', password: 'outsider-pass-2026' };

let server;
let base;
const created = [];

async function signIn({ email, password }) {
  const res = await fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.baseUrl },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `sign in ${email}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return (method, path, body) => call(method, path, body, cookie);
}

async function call(method, path, body, cookie) {
  const headers = { Origin: config.baseUrl };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: json, text, headers: res.headers };
}

let owner;
let teammate;
let outsider;
let bomId;

async function workspace() {
  const r = await owner('GET', `/api/boms/${bomId}`);
  assert.equal(r.status, 200);
  return r.body;
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  owner = await signIn(OWNER);
  teammate = await signIn(TEAMMATE);
  outsider = await signIn(OUTSIDER);

  const r = await owner('POST', '/api/boms', { name: `wp2 import test ${Date.now()}` });
  assert.equal(r.status, 201);
  bomId = r.body.bomId;
  created.push(bomId);
  const add = await owner('POST', `/api/boms/${bomId}/lines`, {
    manufacturer: 'STMicroelectronics', mpn: 'STM32G431CBT6', quantity: 5, revision: r.body.revision,
  });
  assert.equal(add.status, 201);
  const share = await owner('PUT', `/api/boms/${bomId}/access`, { email: TEAMMATE.email, role: 'viewer' });
  assert.ok([200, 201].includes(share.status), `share as viewer: ${share.status} ${share.text}`);
});

after(async () => {
  for (const id of created) await owner('DELETE', `/api/boms/${id}`);
  await new Promise((resolve) => server.close(resolve));
  await closePool();
});

describe('CSV parser', () => {
  test('handles quotes, escaped quotes, CRLF and newlines inside quotes', () => {
    const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""",3\n"two\nlines",,\r\n12" ruler,b,c');
    assert.deepEqual(rows, [
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', '3'],
      ['two\nlines', '', ''],
      ['12" ruler', 'b', 'c'],
    ]);
  });

  test('rejects an unterminated quoted field with 422', () => {
    assert.throws(() => parseCsv('a,b\n"open,1'), (e) => e.status === 422);
    assert.throws(() => parseCsv('a,b\n"x"y,1'), (e) => e.status === 422);
  });

  test('maps header aliases and validates rows', () => {
    const rows = readRows('Qty,MFR,Part Number,Description\n3,TI,LM358,Op amp\n0,TI,X,\n1000001,TI,Y,\n2,,,\n4,,,Bare name\n');
    assert.equal(rows.length, 5);
    assert.deepEqual(rows[0], { row: 2, input: { manufacturer: 'TI', mpn: 'LM358', name: 'Op amp', quantity: 3 } });
    assert.match(rows[1].error, /between 1 and/);
    assert.match(rows[2].error, /whole number|between/);
    assert.match(rows[3].error, /part number|name/);
    assert.equal(rows[4].error, undefined);
  });

  test('strips control characters and enforces field lengths', () => {
    assert.equal(cleanCell('A\u0000B‮C\tD'), 'ABC D');
    const rows = readRows(`quantity,manufacturer,mpn,name\n1,${'M'.repeat(61)},X,\n1,A,B,${'n'.repeat(201)}\n`);
    assert.match(rows[0].error, /Manufacturer is longer than 60/);
    assert.match(rows[1].error, /Name is longer than 200/);
  });

  test('requires quantity and a part column, and caps rows and size', () => {
    assert.throws(() => readRows('mpn,name\nX,Y'), (e) => e.status === 422 && /quantity/.test(e.message));
    assert.throws(() => readRows('quantity,manufacturer\n1,TI'), (e) => e.status === 422);
    const many = 'quantity,name\n' + Array.from({ length: 501 }, (_, i) => `1,Part ${i}`).join('\n');
    assert.throws(() => readRows(many), (e) => e.status === 422 && /500/.test(e.message));
    assert.throws(() => readRows('quantity,name\n' + 'x'.repeat(205 * 1024)), (e) => e.status === 422 && /200 KB/.test(e.message));
  });
});

const PREVIEW_CSV = [
  'quantity,manufacturer,mpn,name',
  '10,Yageo,RC0603FR-0710KL,', // 2 matched
  '5,,LM358,', // 3 ambiguous (two manufacturers)
  '3,,,16-Pin Right-Angle Header 2.00mm', // 4 ambiguous (several parts with this name)
  '2,Acme,WP2-NO-SUCH-PART,Mystery bracket', // 5 unmatched
  'lots,TI,X,', // 6 invalid
  '4,,STM32G431CBT6,', // 7 matched, already in BOM
  '6,yageo,rc0603fr-0710kl,', // 8 matched, repeated in file (case-insensitive)
].join('\n');

describe('import preview', () => {
  test('classifies rows without writing', async () => {
    const before = await workspace();
    const r = await owner('POST', `/api/boms/${bomId}/import/preview`, { csv: PREVIEW_CSV });
    assert.equal(r.status, 200, r.text);
    const byRow = Object.fromEntries(r.body.rows.map((x) => [x.row, x]));
    assert.equal(byRow[2].status, 'matched');
    assert.deepEqual(byRow[2].match, { manufacturer: 'Yageo', mpn: 'RC0603FR-0710KL', name: byRow[2].match.name });
    assert.equal(byRow[2].duplicate, undefined);
    assert.equal(byRow[3].status, 'ambiguous');
    assert.ok(byRow[3].candidates.length >= 2 && byRow[3].candidates.length <= 5);
    assert.ok(byRow[3].candidates.every((c) => c.mpn === 'LM358'));
    assert.equal(byRow[4].status, 'ambiguous');
    assert.ok(byRow[4].candidates.length >= 2);
    assert.equal(byRow[5].status, 'unmatched');
    assert.equal(byRow[6].status, 'invalid');
    assert.match(byRow[6].message, /whole number/);
    assert.equal(byRow[7].status, 'matched');
    assert.equal(byRow[7].duplicate, true);
    assert.equal(byRow[7].existingQuantity, 5);
    assert.equal(byRow[8].status, 'matched');
    assert.equal(byRow[8].duplicate, true);
    assert.equal(byRow[8].duplicateOfRow, 2);
    assert.deepEqual(r.body.summary, { matched: 3, ambiguous: 2, unmatched: 1, invalid: 1, duplicates: 2 });
    assert.equal(r.body.revision, before.revision);
    const afterWs = await workspace();
    assert.equal(afterWs.revision, before.revision);
    assert.equal(afterWs.lines.length, before.lines.length);
  });

  test('rejects a CSV without a quantity column with field guidance', async () => {
    const r = await owner('POST', `/api/boms/${bomId}/import/preview`, { csv: 'mpn\nLM358' });
    assert.equal(r.status, 422);
    assert.ok(r.body.fields.csv);
  });
});

describe('import apply', () => {
  test('invalid rows that are not skipped cause 422 and no writes', async () => {
    const before = await workspace();
    const r = await owner('POST', `/api/boms/${bomId}/import`, { csv: PREVIEW_CSV, revision: before.revision, decisions: [] });
    assert.equal(r.status, 422);
    assert.ok(r.body.fields['row-6']);
    const afterWs = await workspace();
    assert.equal(afterWs.revision, before.revision);
    assert.equal(afterWs.lines.length, before.lines.length);
  });

  test('a failing row late in the file rolls back earlier rows (atomic)', async () => {
    const before = await workspace();
    // Row 2 inserts a new part; row 3 merges STM32 past the 1,000,000 limit and fails in the database step.
    const csv = 'quantity,manufacturer,mpn\n7,Samsung,CL10B104KB8NNNC\n999999,STMicroelectronics,STM32G431CBT6\n';
    const r = await owner('POST', `/api/boms/${bomId}/import`, {
      csv, revision: before.revision, decisions: [{ row: 3, action: 'merge' }],
    });
    assert.equal(r.status, 422, r.text);
    assert.ok(r.body.fields['row-3']);
    const afterWs = await workspace();
    assert.equal(afterWs.revision, before.revision, 'revision unchanged');
    assert.equal(afterWs.lines.length, before.lines.length, 'no partial rows');
    assert.ok(!afterWs.lines.some((l) => l.mpn === 'CL10B104KB8NNNC'));
    const [{ n }] = await query('SELECT COUNT(*) AS n FROM a4_draft_line WHERE bom_id = ?', [bomId]);
    assert.equal(Number(n), 0);
  });

  test('a chosen part that is not one of the row matches is rejected', async () => {
    const { revision } = await workspace();
    const r = await owner('POST', `/api/boms/${bomId}/import`, {
      csv: 'quantity,mpn\n5,LM358\n', revision,
      decisions: [{ row: 2, action: 'add', manufacturer: 'Yageo', mpn: 'RC0603FR-0710KL' }],
    });
    assert.equal(r.status, 422);
    assert.ok(r.body.fields['row-2']);
  });

  test('a stale revision is a 409 conflict', async () => {
    const { revision } = await workspace();
    const r = await owner('POST', `/api/boms/${bomId}/import`, { csv: 'quantity,name\n1,Widget\n', revision: revision - 1 });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'stale_revision');
  });

  test('applies decisions: add, candidate, merge, draft and skip', async () => {
    const before = await workspace();
    const preview = await owner('POST', `/api/boms/${bomId}/import/preview`, { csv: PREVIEW_CSV });
    const lm = preview.body.rows.find((x) => x.row === 3).candidates[0];
    const r = await owner('POST', `/api/boms/${bomId}/import`, {
      csv: PREVIEW_CSV,
      revision: preview.body.revision,
      decisions: [
        { row: 3, action: 'add', manufacturer: lm.manufacturer, mpn: lm.mpn },
        { row: 6, action: 'skip' },
        { row: 7, action: 'merge' },
        // row 8 repeats row 2 and defaults to skip
      ],
    });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.revision, before.revision + 1);
    assert.deepEqual(
      { added: r.body.added, merged: r.body.merged, skipped: r.body.skipped, drafts: r.body.drafts },
      { added: 2, merged: 1, skipped: 2, drafts: 2 },
    );
    const ws = await workspace();
    const find = (mpn) => ws.lines.find((l) => l.kind === 'catalogue' && l.mpn === mpn);
    assert.equal(find('RC0603FR-0710KL').quantity, 10);
    assert.equal(find('STM32G431CBT6').quantity, 9);
    assert.equal(find('LM358').manufacturer, lm.manufacturer);
    const drafts = ws.lines.filter((l) => l.kind === 'draft');
    assert.equal(drafts.length, 2);
    const mystery = drafts.find((d) => d.label === 'Mystery bracket');
    assert.equal(mystery.quantity, 2);
    assert.equal(mystery.manufacturerHint, 'Acme');
    assert.equal(mystery.mpnHint, 'WP2-NO-SUCH-PART');
    assert.ok(drafts.some((d) => d.label === '16-Pin Right-Angle Header 2.00mm' && d.quantity === 3));
  });
});

describe('import access', () => {
  test('a viewer gets 403 on preview and import', async () => {
    const { revision } = await workspace();
    const p = await teammate('POST', `/api/boms/${bomId}/import/preview`, { csv: 'quantity,name\n1,Widget\n' });
    assert.equal(p.status, 403);
    const r = await teammate('POST', `/api/boms/${bomId}/import`, { csv: 'quantity,name\n1,Widget\n', revision });
    assert.equal(r.status, 403);
    assert.equal((await workspace()).revision, revision);
  });

  test('an outsider gets 404 and a signed-out caller 401', async () => {
    const r = await outsider('POST', `/api/boms/${bomId}/import/preview`, { csv: 'quantity,name\n1,Widget\n' });
    assert.equal(r.status, 404);
    const anon = await call('POST', `/api/boms/${bomId}/import/preview`, { csv: 'quantity,name\n1,Widget\n' });
    assert.equal(anon.status, 401);
  });
});
