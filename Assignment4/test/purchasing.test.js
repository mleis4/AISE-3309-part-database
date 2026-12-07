// Purchasing list and CSV export against the real MySQL schema.
// Needs a set-up database (npm run db:setup && npm run accounts:provision).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { closePool, query } from '../src/db/pool.js';
import { parseCsv } from '../src/boms/import.js';
import { csvCell, csvFilename, toCents, fromCents } from '../src/boms/purchasing.js';

const OWNER = { email: 'jordan.li1@example.com', password: 'jordan-pass-2026' };
const TEAMMATE = { email: 'teammate@partsourcer.test', password: 'team-pass-2026' };
const OUTSIDER = { email: 'outsider@partsourcer.test', password: 'outsider-pass-2026' };
const INJECTION = "=cmd|' /C calc'!A0";

let server;
let base;
let owner;
let teammate;
let outsider;
let bomId;
let bomName;
let revision;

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

const lineId = (manufacturer, mpn) => 'c.' + Buffer.from(JSON.stringify([manufacturer, mpn])).toString('base64url');

async function addLine(manufacturer, mpn, quantity) {
  const r = await owner('POST', `/api/boms/${bomId}/lines`, { manufacturer, mpn, quantity, revision });
  assert.equal(r.status, 201, r.text);
  revision = r.body.revision;
}

async function select(manufacturer, mpn, sel) {
  const r = await owner('PUT', `/api/boms/${bomId}/lines/${lineId(manufacturer, mpn)}/selection`, { ...sel, revision });
  assert.equal(r.status, 200, r.text);
  revision = r.body.revision;
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  owner = await signIn(OWNER);
  teammate = await signIn(TEAMMATE);
  outsider = await signIn(OUTSIDER);

  bomName = `wp2 "purchasing" test é ${Date.now()}`;
  const r = await owner('POST', '/api/boms', { name: bomName });
  assert.equal(r.status, 201, r.text);
  bomId = r.body.bomId;
  revision = r.body.revision;

  // Two LCSC lines (min/multiple 100), two DigiKey lines, three manual quotes, one unselected line.
  await addLine('Samsung', 'CL10A106KP8NNNC', 15);
  await addLine('Yageo', 'RC0603FR-0710KL', 40);
  await addLine('Texas Instruments', 'DRV8833PWPR', 5);
  await addLine('STMicroelectronics', 'STM32G431CBT6', 5);
  await addLine('Texas Instruments', 'SN65HVD230DR', 5);
  await addLine('Abracon', 'ABMM-8.000MHZ-B2-T', 5);
  await addLine('Texas Instruments', 'TPS563200DDCR', 3);
  await addLine('Infineon', 'IRLML6344TRPBF', 40);

  await select('Samsung', 'CL10A106KP8NNNC', { kind: 'catalogue', distributor: 'LCSC', sku: 'C19702' });
  await select('Yageo', 'RC0603FR-0710KL', { kind: 'catalogue', distributor: 'LCSC', sku: 'C98220' });
  await select('Texas Instruments', 'DRV8833PWPR', { kind: 'catalogue', distributor: 'DigiKey', sku: '296-29434-1-ND' });
  await select('STMicroelectronics', 'STM32G431CBT6', { kind: 'catalogue', distributor: 'DigiKey', sku: '497-19473-ND' });
  await select('Texas Instruments', 'SN65HVD230DR', { kind: 'manual', distributor: 'Campus Surplus', unitPrice: '1.15', shippingEstimate: '3.00', productUrl: 'https://example.com/sn65' });
  await select('Abracon', 'ABMM-8.000MHZ-B2-T', { kind: 'manual', distributor: 'Campus Surplus', unitPrice: '0.33', shippingEstimate: '5.00' });
  await select('Texas Instruments', 'TPS563200DDCR', { kind: 'manual', distributor: INJECTION, unitPrice: '0.10', currency: 'USD' });

  const share = await owner('PUT', `/api/boms/${bomId}/access`, { email: TEAMMATE.email, role: 'viewer' });
  assert.ok([200, 201].includes(share.status), share.text);
});

after(async () => {
  if (bomId) await owner('DELETE', `/api/boms/${bomId}`);
  await new Promise((resolve) => server.close(resolve));
  await closePool();
});

describe('money helpers', () => {
  test('cents round-trip without floats', () => {
    assert.equal(fromCents(toCents('0.1') + toCents('0.2')), '0.30');
    assert.equal(fromCents(toCents('12') + toCents('0.05')), '12.05');
    assert.equal(fromCents(toCents('99999999.99') * 1000000n), '99999999990000.00');
  });
});

describe('GET /purchasing', () => {
  let data;
  before(async () => {
    const r = await owner('GET', `/api/boms/${bomId}/purchasing`);
    assert.equal(r.status, 200, r.text);
    data = r.body;
  });

  test('groups selected offers by supplier and charges shipping once per distributor', async () => {
    assert.equal(data.bomId, bomId);
    assert.equal(data.revision, revision);
    const lcsc = data.groups.find((g) => g.supplier === 'LCSC');
    const digikey = data.groups.find((g) => g.supplier === 'DigiKey');
    assert.equal(lcsc.kind, 'catalogue');
    assert.equal(lcsc.lines.length, 2);
    assert.equal(digikey.lines.length, 2);
    const fees = await query("SELECT Name, ShippingFee FROM distributor WHERE Name IN ('LCSC', 'DigiKey')");
    const fee = Object.fromEntries(fees.map((f) => [f.Name, f.ShippingFee]));
    for (const g of [lcsc, digikey]) {
      assert.equal(g.shipping, fee[g.supplier], `${g.supplier} shipping once`);
      assert.equal(g.shippingKnown, true);
      const merch = g.lines.reduce((s, l) => s + toCents(l.lineTotal), 0n);
      assert.equal(g.merchandise, fromCents(merch));
      assert.equal(g.total, fromCents(merch + toCents(fee[g.supplier])));
    }
  });

  test('rounds order quantity up to the listing minimum and multiple', () => {
    const lcsc = data.groups.find((g) => g.supplier === 'LCSC');
    const cap = lcsc.lines.find((l) => l.mpn === 'CL10A106KP8NNNC');
    assert.equal(cap.quantity, 15);
    assert.equal(cap.orderQuantity, 100);
    assert.equal(cap.sku, 'C19702');
    for (const g of data.groups) {
      for (const l of g.lines) {
        assert.equal(toCents(l.lineTotal), toCents(l.unitPrice) * BigInt(l.orderQuantity), `${l.mpn} line total`);
        assert.ok(l.orderQuantity >= l.quantity);
        assert.match(l.unitPrice, /^\d+\.\d{2}$/);
      }
    }
    const digikeyMcu = data.groups.find((g) => g.supplier === 'DigiKey').lines.find((l) => l.mpn === 'STM32G431CBT6');
    assert.equal(digikeyMcu.orderQuantity, 5);
  });

  test('manual quotes use the largest shipping estimate per supplier, or unknown', () => {
    const campus = data.groups.find((g) => g.supplier === 'Campus Surplus');
    assert.equal(campus.kind, 'manual');
    assert.equal(campus.lines.length, 2);
    assert.equal(campus.shipping, '5.00');
    assert.equal(campus.merchandise, '7.40'); // 5 x 1.15 + 5 x 0.33
    assert.equal(campus.total, '12.40');
    const usd = data.groups.find((g) => g.supplier === INJECTION);
    assert.equal(usd.currency, 'USD');
    assert.equal(usd.shipping, null);
    assert.equal(usd.shippingKnown, false);
    assert.equal(usd.total, '0.30');
  });

  test('totals are per currency and assumptions name the unknowns', () => {
    const cad = data.totals.find((t) => t.currency === 'CAD');
    const cadGroups = data.groups.filter((g) => g.currency === 'CAD');
    const sum = (k) => fromCents(cadGroups.reduce((s, g) => s + (toCents(g[k]) ?? 0n), 0n));
    assert.equal(cad.merchandise, sum('merchandise'));
    assert.equal(cad.shipping, sum('shipping'));
    assert.equal(cad.total, sum('total'));
    const usd = data.totals.find((t) => t.currency === 'USD');
    assert.equal(usd.shippingComplete, false);
    const text = data.assumptions.join('\n');
    assert.match(text, /Tax/);
    assert.match(text, /USD/);
    assert.match(text, /Shipping for .* is unknown/);
    assert.match(text, /rounded up/);
  });

  test('lists lines without a selection as unselected', () => {
    assert.deepEqual(data.unselected.map((u) => u.mpn), ['IRLML6344TRPBF']);
    assert.equal(data.unselected[0].lineId, lineId('Infineon', 'IRLML6344TRPBF'));
    assert.equal(data.unselected[0].quantity, 40);
  });

  test('a viewer can read it, an outsider gets 404 and a signed-out caller 401', async () => {
    assert.equal((await teammate('GET', `/api/boms/${bomId}/purchasing`)).status, 200);
    assert.equal((await teammate('GET', `/api/boms/${bomId}/purchasing.csv`)).status, 200);
    assert.equal((await outsider('GET', `/api/boms/${bomId}/purchasing`)).status, 404);
    assert.equal((await outsider('GET', `/api/boms/${bomId}/purchasing.csv`)).status, 404);
    assert.equal((await call('GET', `/api/boms/${bomId}/purchasing`)).status, 401);
  });
});

describe('GET /purchasing.csv', () => {
  test('escapes formula-like cells and quotes per RFC 4180', () => {
    for (const lead of ['=', '+', '-', '@', '\t', '\r']) {
      const cell = csvCell(`${lead}1`);
      const unquoted = cell.startsWith('"') ? cell.slice(1) : cell;
      assert.equal(unquoted.slice(0, 2), `'${lead}`, JSON.stringify(lead));
    }
    assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
    assert.equal(csvCell('a,"b"'), '"a,""b"""');
    assert.equal(csvCell('line\nbreak'), '"line\nbreak"');
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(42), '42');
  });

  test('builds an ASCII attachment filename', () => {
    const name = csvFilename('Rover "Motor" é/../x');
    assert.match(name, /^[A-Za-z0-9._-]+-purchasing\.csv$/);
    assert.ok(!name.includes('..') && name.startsWith('Rover-Motor-e-'));
    assert.equal(csvFilename('"""'), 'bom-purchasing.csv');
  });

  test('exports the same rows, quantities and links as the JSON, safely', async () => {
    const json = (await owner('GET', `/api/boms/${bomId}/purchasing`)).body;
    const r = await owner('GET', `/api/boms/${bomId}/purchasing.csv`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/csv/);
    assert.match(r.headers.get('content-disposition'), /^attachment; filename="[A-Za-z0-9._-]+\.csv"$/);
    assert.ok(!/[^\x20-\x7e]/.test(r.headers.get('content-disposition')));

    const records = parseCsv(r.text).filter((rec) => rec.some((c) => c !== ''));
    const [header, ...rows] = records;
    assert.deepEqual(header, ['Supplier', 'SKU', 'Manufacturer', 'MPN', 'Name', 'Order quantity', 'Unit price', 'Line total', 'Currency', 'Product URL']);
    const expected = json.groups.flatMap((g) => g.lines.map((l) => [
      g.supplier.startsWith('=') ? `'${g.supplier}` : g.supplier,
      l.sku ?? '', l.manufacturer, l.mpn, l.name, String(l.orderQuantity), l.unitPrice, l.lineTotal, g.currency, l.productUrl ?? '',
    ]));
    assert.deepEqual(rows, expected);
    const injected = rows.find((row) => row[1] === '' && row[3] === 'TPS563200DDCR');
    assert.equal(injected[0], `'${INJECTION}`);
    assert.ok(!rows.some((row) => row.some((c) => /^[=+\-@\t\r]/.test(c))), 'no cell starts with a formula character');
  });
});
