// The graded five against the A3 baseline case (DELIVERY.md "Graded five").
// Real MySQL, real Better Auth sessions. Needs a set-up database
// (npm run db:setup && npm run accounts:provision).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, query } from '../src/db/pool.js';
import { ACCOUNTS, startServer, signIn, guest, lineId, uniqueName } from './helpers.js';

const CHARGER = { title: 'Open Battery Charger', email: 'leila.patel143@example.com', bom: 'Battery Charger Final' };
const ROVER_TITLE = 'Rover Motor Controller';
const CAP = ['Samsung', 'CC27227-J'];
const TRANSISTOR = ['onsemi', 'TR21613-K'];

let srv;
let jordan;
let anon;
let chargerToken;
let roverToken;
const created = [];

async function marketplaceToken(title) {
  const r = await anon('GET', `/api/marketplace?q=${encodeURIComponent(title)}`);
  assert.equal(r.status, 200, r.text);
  const hit = r.body.projects.filter((p) => p.title === title);
  assert.equal(hit.length, 1, `exactly one Marketplace project titled ${title}`);
  return hit[0].token;
}

/** Copy a public project as jordan and register it for cleanup. */
async function copyAs(token, prefix = 'core') {
  const name = uniqueName(prefix);
  const r = await jordan('POST', `/api/public/projects/${token}/copy`, { name });
  assert.equal(r.status, 201, r.text);
  created.push(r.body.bomId);
  return { bomId: r.body.bomId, name, lineCount: r.body.lineCount };
}

async function workspace(bomId, client = jordan) {
  const r = await client('GET', `/api/boms/${bomId}`);
  assert.equal(r.status, 200, r.text);
  return r.body;
}

async function audit(bomId, qs = '') {
  const r = await jordan('GET', `/api/boms/${bomId}/audit${qs}`);
  assert.equal(r.status, 200, r.text);
  return r.body;
}

const auditLine = (data, [m, p]) => data.lines.find((l) => l.manufacturer === m && l.mpn === p);

before(async () => {
  srv = await startServer();
  anon = guest(srv.base);
  jordan = await signIn(srv.base, ACCOUNTS.jordan);
  chargerToken = await marketplaceToken(CHARGER.title);
  roverToken = await marketplaceToken(ROVER_TITLE);
});

after(async () => {
  for (const id of created) await jordan('DELETE', `/api/boms/${id}`);
  await srv.close();
  await closePool();
});

describe('1. Copy a shared BOM', () => {
  test('the Marketplace source is Leila Patel\'s Battery Charger Final with five lines', async () => {
    const rows = await query(
      `SELECT m.CustomerEmail, m.BOM_name FROM a4_publication p JOIN a4_bom_meta m ON m.bom_id = p.bom_id WHERE p.token = ?`,
      [chargerToken],
    );
    assert.equal(rows[0].CustomerEmail, CHARGER.email);
    assert.equal(rows[0].BOM_name, CHARGER.bom);
    const titled = await query('SELECT COUNT(DISTINCT CustomerEmail) AS n FROM sharedproject WHERE Title = ?', [CHARGER.title]);
    assert.ok(Number(titled[0].n) >= 1);
    const pub = await anon('GET', `/api/public/projects/${chargerToken}`);
    assert.equal(pub.status, 200);
    assert.equal(pub.body.lines.length, 5);
  });

  test('copy returns 201 with five lines owned by the caller and no selections', async () => {
    const copy = await copyAs(chargerToken);
    assert.equal(copy.lineCount, 5);
    const ws = await workspace(copy.bomId);
    assert.equal(ws.role, 'owner');
    assert.equal(ws.name, copy.name);
    assert.equal(ws.lines.length, 5);
    assert.ok(ws.lines.every((l) => l.kind === 'catalogue' && l.selection === null));
    const meta = await query('SELECT CustomerEmail FROM a4_bom_meta WHERE bom_id = ?', [copy.bomId]);
    assert.equal(meta[0].CustomerEmail, ACCOUNTS.jordan.email);
    const list = await jordan('GET', '/api/boms');
    const mine = list.body.owned.find((b) => b.id === copy.bomId);
    assert.equal(mine.role, 'owner');
    assert.equal(mine.lineCount, 5);
  });

  test('a duplicate name is a 409 duplicate_name and creates no second BOM', async () => {
    const copy = await copyAs(chargerToken);
    const again = await jordan('POST', `/api/public/projects/${chargerToken}/copy`, { name: copy.name });
    assert.equal(again.status, 409, again.text);
    assert.equal(again.body.code, 'duplicate_name');
    assert.ok(again.body.fields?.name);
    const rows = await query('SELECT COUNT(*) AS n FROM bom WHERE CustomerEmail = ? AND BOM_name = ?', [ACCOUNTS.jordan.email, copy.name]);
    assert.equal(Number(rows[0].n), 1);
    const metas = await query('SELECT COUNT(*) AS n FROM a4_bom_meta WHERE CustomerEmail = ? AND BOM_name = ?', [ACCOUNTS.jordan.email, copy.name]);
    assert.equal(Number(metas[0].n), 1);
    const lines = await query('SELECT COUNT(*) AS n FROM bomline WHERE CustomerEmail = ? AND BOM_name = ?', [ACCOUNTS.jordan.email, copy.name]);
    assert.equal(Number(lines[0].n), 5, 'the failed copy added no lines');
  });

  test('a bad token is 404 and a signed-out copy is 401', async () => {
    const name = uniqueName('core-bad');
    const bad = await jordan('POST', '/api/public/projects/AAAAAAAAAAAAAAAAAAAAAAAA/copy', { name });
    assert.equal(bad.status, 404, bad.text);
    const signedOut = await anon('POST', `/api/public/projects/${chargerToken}/copy`, { name });
    assert.equal(signedOut.status, 401, signedOut.text);
    const rows = await query('SELECT COUNT(*) AS n FROM bom WHERE BOM_name = ?', [name]);
    assert.equal(Number(rows[0].n), 0);
  });

  test('the copy is independent of the published snapshot', async () => {
    const before = (await anon('GET', `/api/public/projects/${chargerToken}`)).body.lines;
    const copy = await copyAs(chargerToken);
    const ws = await workspace(copy.bomId);
    const r = await jordan('PATCH', `/api/boms/${copy.bomId}/lines/${lineId(...CAP)}`, { quantity: 999, revision: ws.revision });
    assert.equal(r.status, 200, r.text);
    const after = (await anon('GET', `/api/public/projects/${chargerToken}`)).body.lines;
    assert.deepEqual(after, before);
    assert.equal(after.find((l) => l.mpn === CAP[1]).quantity, 50);
    const src = await query(
      'SELECT Quantity FROM bomline WHERE CustomerEmail = ? AND BOM_name = ? AND ManufacturerName = ? AND Manufacturer_PartNum = ?',
      [CHARGER.email, CHARGER.bom, ...CAP],
    );
    assert.equal(src[0].Quantity, 50, 'source live BOM unchanged');
  });
});

describe('2. Stock audit', () => {
  test('Samsung CC27227-J needs 50, best listing 13, short 37', async () => {
    const copy = await copyAs(chargerToken);
    const data = await audit(copy.bomId);
    assert.equal(data.bomId, copy.bomId);
    assert.equal(data.shortageOnly, false);
    assert.equal(data.lines.length, 5);
    const cap = auditLine(data, CAP);
    assert.equal(cap.required, 50);
    assert.equal(cap.bestStock, 13);
    assert.equal(cap.short, 37);
    assert.equal(cap.status, 'short');
    assert.equal(cap.eligibleOffers, 0);
  });

  test('shortageOnly=true returns only the short line', async () => {
    const copy = await copyAs(chargerToken);
    const data = await audit(copy.bomId, '?shortageOnly=true');
    assert.equal(data.shortageOnly, true);
    assert.deepEqual(data.lines.map((l) => [l.manufacturer, l.mpn]), [CAP]);
    assert.equal(data.summary.short, 1);
  });

  test('a line with no listings is no_offers; Infineon IRLML6344TRPBF is short 15', async () => {
    const copy = await copyAs(roverToken, 'core-rover');
    const data = await audit(copy.bomId);
    const pcb = auditLine(data, ['JLCPCB', 'RMC-PCB-REVB']);
    assert.equal(pcb.status, 'no_offers');
    assert.equal(pcb.offerCount, 0);
    assert.equal(pcb.bestStock, null);
    assert.equal(pcb.short, pcb.required);
    const fet = auditLine(data, ['Infineon', 'IRLML6344TRPBF']);
    assert.equal(fet.required, 40);
    assert.equal(fet.bestStock, 25);
    assert.equal(fet.short, 15);
    assert.equal(fet.status, 'short');
    assert.ok(data.summary.noOffers >= 1);
    const shortOnly = await audit(copy.bomId, '?shortageOnly=true');
    const keys = shortOnly.lines.map((l) => `${l.manufacturer}|${l.mpn}`);
    assert.ok(keys.includes('JLCPCB|RMC-PCB-REVB'), 'no-offer line kept by the left join');
    assert.ok(keys.includes('Infineon|IRLML6344TRPBF'));
    assert.ok(shortOnly.lines.every((l) => l.status !== 'ok'));
  });
});

describe('3. Offer comparison', () => {
  test('four Yageo CC13864-K: Mouser 10.11 ranks first, Farnell 13.29 has the lower unit price', async () => {
    const r = await jordan('GET', '/api/offers?manufacturer=Yageo&mpn=CC13864-K&quantity=4');
    assert.equal(r.status, 200, r.text);
    const mouser = r.body.offers.find((o) => o.distributor === 'Mouser');
    const farnell = r.body.offers.find((o) => o.distributor === 'Farnell');
    assert.equal(mouser.estimatedTotal, '10.11');
    assert.equal(mouser.rank, 1);
    assert.equal(farnell.estimatedTotal, '13.29');
    assert.ok(farnell.rank > mouser.rank);
    assert.equal(r.body.lowestUnitPrice.distributor, 'Farnell');
    assert.equal(Number(r.body.lowestUnitPrice.unitPrice), 0.51);
    assert.equal(r.body.bestEstimate.distributor, 'Mouser');
    assert.equal(r.body.bestEstimate.estimatedTotal, '10.11');
  });

  test('packaging: LCSC rounds 15 up to 100 and loses to Mouser', async () => {
    const r = await jordan('GET', '/api/offers?manufacturer=Samsung&mpn=CL10A106KP8NNNC&quantity=15');
    assert.equal(r.status, 200, r.text);
    const lcsc = r.body.offers.find((o) => o.distributor === 'LCSC');
    const mouser = r.body.offers.find((o) => o.distributor === 'Mouser');
    assert.equal(lcsc.orderQuantity, 100);
    assert.equal(lcsc.estimatedTotal, '13.50');
    assert.equal(mouser.estimatedTotal, '12.49');
    assert.equal(r.body.bestEstimate.distributor, 'Mouser');
    for (const o of r.body.offers) assert.ok(o.orderQuantity >= 15);
  });

  test('quantity 0 is 422 and signed-out is 401', async () => {
    const r = await jordan('GET', '/api/offers?manufacturer=Yageo&mpn=CC13864-K&quantity=0');
    assert.equal(r.status, 422, r.text);
    assert.ok(r.body.fields?.quantity);
    const s = await anon('GET', '/api/offers?manufacturer=Yageo&mpn=CC13864-K&quantity=4');
    assert.equal(s.status, 401);
  });
});

describe('4. Edit a quantity', () => {
  test('0 is rejected, 12 saves with a new revision, stale and missing revisions conflict', async () => {
    const copy = await copyAs(chargerToken);
    const path = `/api/boms/${copy.bomId}/lines/${lineId(...CAP)}`;
    const ws = await workspace(copy.bomId);

    const zero = await jordan('PATCH', path, { quantity: 0, revision: ws.revision });
    assert.equal(zero.status, 422, zero.text);
    assert.ok(zero.body.fields?.quantity);
    assert.equal((await workspace(copy.bomId)).revision, ws.revision, 'rejected edit does not bump the revision');

    const ok = await jordan('PATCH', path, { quantity: 12, revision: ws.revision });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.body.revision, ws.revision + 1);
    assert.equal(ok.body.lineId, lineId(...CAP));

    const stale = await jordan('PATCH', path, { quantity: 13, revision: ws.revision });
    assert.equal(stale.status, 409, stale.text);
    assert.equal(stale.body.code, 'stale_revision');

    const missing = await jordan('PATCH', path, { quantity: 13 });
    assert.equal(missing.status, 409, missing.text);
    assert.equal(missing.body.code, 'revision_required');

    const fresh = await audit(copy.bomId);
    const cap = auditLine(fresh, CAP);
    assert.equal(cap.required, 12);
    assert.equal(cap.status, 'ok');
    assert.equal(cap.short, 0);
    const shortOnly = await audit(copy.bomId, '?shortageOnly=true');
    assert.ok(!auditLine(shortOnly, CAP), 'shortage cleared');

    const reread = await workspace(copy.bomId);
    assert.equal(reread.revision, ws.revision + 1);
    assert.equal(reread.lines.find((l) => l.mpn === CAP[1]).quantity, 12);
  });
});

describe('5. Remove a line', () => {
  test('removing onsemi TR21613-K cleans its selection and keeps the part and the source', async () => {
    const copy = await copyAs(chargerToken);
    const id = lineId(...TRANSISTOR);
    let ws = await workspace(copy.bomId);
    const qty = ws.lines.find((l) => l.id === id).quantity;

    const offers = await jordan('GET', `/api/offers?manufacturer=${TRANSISTOR[0]}&mpn=${TRANSISTOR[1]}&quantity=${qty}`);
    assert.equal(offers.status, 200, offers.text);
    assert.ok(offers.body.offers.length > 0, 'TR21613-K has at least one offer');
    const offer = offers.body.offers[0];
    const sel = await jordan('PUT', `/api/boms/${copy.bomId}/lines/${id}/selection`,
      { kind: 'catalogue', distributor: offer.distributor, sku: offer.sku, revision: ws.revision });
    assert.equal(sel.status, 200, sel.text);
    ws = await workspace(copy.bomId);
    assert.equal(ws.lines.find((l) => l.id === id).selection.sku, offer.sku);

    const selectionRows = () => query(
      `SELECT s.Distributor_PartNum FROM bomselection s
         JOIN listing l ON l.DistributorName = s.DistributorName AND l.Distributor_PartNum = s.Distributor_PartNum
        WHERE s.CustomerEmail = ? AND s.BOM_name = ? AND l.ManufacturerName = ? AND l.Manufacturer_PartNum = ?`,
      [ACCOUNTS.jordan.email, copy.name, ...TRANSISTOR],
    );
    assert.equal((await selectionRows()).length, 1);

    const del = await jordan('DELETE', `/api/boms/${copy.bomId}/lines/${id}?revision=${ws.revision}`);
    assert.equal(del.status, 200, del.text);
    assert.equal(del.body.revision, ws.revision + 1);

    const after = await workspace(copy.bomId);
    assert.equal(after.lines.length, 4);
    assert.ok(!after.lines.some((l) => l.id === id));
    assert.equal((await selectionRows()).length, 0, 'selection removed with the line');
    const part = await query('SELECT 1 FROM part WHERE ManufacturerName = ? AND Manufacturer_PartNum = ?', TRANSISTOR);
    assert.equal(part.length, 1, 'catalogue part preserved');
    const pub = await anon('GET', `/api/public/projects/${chargerToken}`);
    assert.equal(pub.body.lines.length, 5, 'shared snapshot still has five lines');
    const src = await query('SELECT COUNT(*) AS n FROM bomline WHERE CustomerEmail = ? AND BOM_name = ?', [CHARGER.email, CHARGER.bom]);
    assert.equal(Number(src[0].n), 5, 'source live BOM still has five lines');

    const gone = await jordan('DELETE', `/api/boms/${copy.bomId}/lines/${id}?revision=${after.revision}`);
    assert.equal(gone.status, 404, 'deleting it again is 404');
  });

  test('a delete without a revision is 409 revision_required', async () => {
    const copy = await copyAs(chargerToken);
    const r = await jordan('DELETE', `/api/boms/${copy.bomId}/lines/${lineId(...TRANSISTOR)}`);
    assert.equal(r.status, 409, r.text);
    assert.equal(r.body.code, 'revision_required');
    assert.equal((await workspace(copy.bomId)).lines.length, 5);
  });
});

describe('C5: a published BOM keeps at least one line', () => {
  test('publishing an empty BOM is 409 empty_bom', async () => {
    const name = uniqueName('core-empty');
    const r = await jordan('POST', '/api/boms', { name });
    assert.equal(r.status, 201, r.text);
    created.push(r.body.bomId);
    const pub = await jordan('PUT', `/api/boms/${r.body.bomId}/publication`, { visibility: 'link', title: name, category: 'Other' });
    assert.equal(pub.status, 409, pub.text);
    assert.equal(pub.body.code, 'empty_bom');
    const rows = await query('SELECT COUNT(*) AS n FROM a4_publication WHERE bom_id = ?', [r.body.bomId]);
    assert.equal(Number(rows[0].n), 0);
  });

  test('the last line of a published BOM cannot be deleted until it is unpublished', async () => {
    const name = uniqueName('core-c5');
    const r = await jordan('POST', '/api/boms', { name });
    assert.equal(r.status, 201, r.text);
    const bomId = r.body.bomId;
    created.push(bomId);
    const add = await jordan('POST', `/api/boms/${bomId}/lines`, { manufacturer: CAP[0], mpn: CAP[1], quantity: 3, revision: r.body.revision });
    assert.equal(add.status, 201, add.text);

    const pub = await jordan('PUT', `/api/boms/${bomId}/publication`, { visibility: 'link', title: name, category: 'Other' });
    assert.equal(pub.status, 200, pub.text);
    assert.equal(pub.body.partCount, 1);

    const blocked = await jordan('DELETE', `/api/boms/${bomId}/lines/${add.body.lineId}?revision=${add.body.revision}`);
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.body.code, 'published_needs_line');
    const ws = await workspace(bomId);
    assert.equal(ws.lines.length, 1);
    assert.equal(ws.revision, add.body.revision, 'blocked delete rolled back the revision bump');

    const un = await jordan('DELETE', `/api/boms/${bomId}/publication`);
    assert.equal(un.status, 200, un.text);
    const del = await jordan('DELETE', `/api/boms/${bomId}/lines/${add.body.lineId}?revision=${ws.revision}`);
    assert.equal(del.status, 200, del.text);
    assert.equal((await workspace(bomId)).lines.length, 0);
  });
});
