// Part reviews (A3 review table): A2 /AvgStarRating in search, C1 stars 1..5,
// C6 one review per customer per part, and no reviewer emails in responses.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, query } from '../src/db/pool.js';
import { ACCOUNTS, startServer, signIn, guest } from './helpers.js';

let srv;
let demo;
let anon;
let part; // a reviewed part from the A3 data
const path = (p) => `/api/parts/${encodeURIComponent(p.manufacturer)}/${encodeURIComponent(p.mpn)}/reviews`;
const rowsFor = (p) => query(
  'SELECT StarRating, ReviewText FROM review WHERE CustomerEmail = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?',
  [ACCOUNTS.demo.email, p.manufacturer, p.mpn]);

before(async () => {
  srv = await startServer();
  anon = guest(srv.base);
  demo = await signIn(srv.base, ACCOUNTS.demo);
  const [r] = await query(
    `SELECT ManufacturerName AS manufacturer, Manufacturer_PartNum AS mpn FROM review
      WHERE ManufacturerName NOT IN (SELECT ManufacturerName FROM review WHERE CustomerEmail = ?)
      GROUP BY ManufacturerName, Manufacturer_PartNum ORDER BY COUNT(*) DESC LIMIT 1`, [ACCOUNTS.demo.email]);
  part = r;
  await query('DELETE FROM review WHERE CustomerEmail = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?',
    [ACCOUNTS.demo.email, part.manufacturer, part.mpn]);
});

after(async () => {
  await query('DELETE FROM review WHERE CustomerEmail = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?',
    [ACCOUNTS.demo.email, part.manufacturer, part.mpn]);
  await srv.close();
  await closePool();
});

describe('Part reviews', () => {
  test('search returns avgStarRating and reviewCount computed from the review table', async () => {
    const r = await demo('GET', `/api/parts?mpn=${encodeURIComponent(part.mpn)}`);
    assert.equal(r.status, 200, r.text);
    const hit = r.body.parts.find((p) => p.manufacturer === part.manufacturer && p.mpn === part.mpn);
    assert.ok(hit, 'part is in the results');
    const [exp] = await query('SELECT ROUND(AVG(StarRating), 1) AS a, COUNT(*) AS n FROM review WHERE ManufacturerName = ? AND Manufacturer_PartNum = ?',
      [part.manufacturer, part.mpn]);
    assert.equal(hit.reviewCount, Number(exp.n));
    assert.ok(hit.reviewCount > 0);
    assert.equal(hit.avgStarRating, Number(exp.a));
    assert.ok('offerCount' in hit && 'fromPrice' in hit, 'existing fields kept');
  });

  test('GET is public and never exposes reviewer emails', async () => {
    const r = await anon('GET', path(part));
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.reviews.length, Math.min(20, r.body.reviewCount));
    assert.equal(Object.values(r.body.histogram).reduce((a, b) => a + b, 0), r.body.reviewCount);
    assert.equal(r.body.mine, null);
    assert.doesNotMatch(r.text, /@/, 'no email addresses in the response');
    const emails = await query('SELECT CustomerEmail FROM review WHERE ManufacturerName = ? AND Manufacturer_PartNum = ?', [part.manufacturer, part.mpn]);
    for (const { CustomerEmail } of emails) assert.ok(!r.text.includes(CustomerEmail));
  });

  test('create then update keeps one row (C6)', async () => {
    const before = (await anon('GET', path(part))).body.reviewCount;
    let r = await demo('PUT', `${path(part)}/mine`, { stars: 4, text: '  Solid part.\nWould buy again.  ' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body.mine, { stars: 4, text: 'Solid part.\nWould buy again.' });
    assert.equal(r.body.reviewCount, before + 1);
    r = await demo('PUT', `${path(part)}/mine`, { stars: 5 });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body.mine, { stars: 5, text: null });
    assert.equal(r.body.reviewCount, before + 1);
    const rows = await rowsFor(part);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].StarRating, 5);
    assert.doesNotMatch(r.text, /@/, 'own email not echoed either');
    assert.ok(r.body.reviews.some((x) => x.mine) || r.body.reviewCount > 20);
  });

  test('stars outside 1..5 and non-integers are 422 (C1)', async () => {
    for (const stars of [0, 6, 3.5, 'x', undefined]) {
      const r = await demo('PUT', `${path(part)}/mine`, { stars, text: 'x' });
      assert.equal(r.status, 422, `stars=${stars}: ${r.text}`);
    }
    assert.equal((await rowsFor(part))[0].StarRating, 5, 'unchanged');
  });

  test('text over 2000 characters is 422; exactly 2000 is accepted', async () => {
    let r = await demo('PUT', `${path(part)}/mine`, { stars: 3, text: 'a'.repeat(2001) });
    assert.equal(r.status, 422, r.text);
    assert.equal(r.body.fields.text !== undefined, true);
    r = await demo('PUT', `${path(part)}/mine`, { stars: 3, text: 'a'.repeat(2000) });
    assert.equal(r.status, 200, r.text);
  });

  test('unknown part is 404; signed-out writes are 401', async () => {
    const ghost = { manufacturer: 'NoSuchMaker', mpn: 'NOPE-123' };
    assert.equal((await demo('PUT', `${path(ghost)}/mine`, { stars: 3 })).status, 404);
    assert.equal((await anon('GET', path(ghost))).status, 404);
    assert.equal((await demo('DELETE', `${path(ghost)}/mine`)).status, 404);
    assert.equal((await anon('PUT', `${path(part)}/mine`, { stars: 3 })).status, 401);
    assert.equal((await anon('DELETE', `${path(part)}/mine`)).status, 401);
  });

  test('delete removes the review, a second delete is 404', async () => {
    let r = await demo('DELETE', `${path(part)}/mine`);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.mine, null);
    assert.equal((await rowsFor(part)).length, 0);
    r = await demo('DELETE', `${path(part)}/mine`);
    assert.equal(r.status, 404);
  });
});
