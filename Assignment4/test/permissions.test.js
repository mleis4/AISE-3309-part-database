// Private collaboration and guest access (DELIVERY.md "Acceptance tests").
// Real MySQL, real Better Auth sessions. Needs a set-up database
// (npm run db:setup && npm run accounts:provision).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, query } from '../src/db/pool.js';
import { ACCOUNTS, startServer, signIn, guest, lineId, uniqueName } from './helpers.js';

const PART = ['Samsung', 'CL10A106KP8NNNC'];
const PRIVATE_KEYS = ['customeremail', 'email', 'owner', 'owneremail', 'ownername', 'bomid', 'bom_id', 'bom_name', 'accountid', 'revision', 'publication_id'];

let srv;
let anon;
let jordan;
let teammate;
let outsider;
const created = [];

/** Create a one-line BOM owned by jordan. Returns { bomId, name, revision, lineId }. */
async function newBom(prefix) {
  const name = uniqueName(prefix);
  const r = await jordan('POST', '/api/boms', { name });
  assert.equal(r.status, 201, r.text);
  created.push(r.body.bomId);
  const add = await jordan('POST', `/api/boms/${r.body.bomId}/lines`, { manufacturer: PART[0], mpn: PART[1], quantity: 15, revision: r.body.revision });
  assert.equal(add.status, 201, add.text);
  return { bomId: r.body.bomId, name, revision: add.body.revision, lineId: add.body.lineId };
}

async function grant(bomId, email, role) {
  const r = await jordan('PUT', `/api/boms/${bomId}/access`, { email, role });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.role, role);
  return r.body;
}

/** Collect every object key in a JSON value, lower-cased. */
function allKeys(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) { out.add(k.toLowerCase()); allKeys(v, out); }
  }
  return out;
}

const inMarketplace = async (token) => (await anon('GET', '/api/marketplace')).body.projects.some((p) => p.token === token);

before(async () => {
  srv = await startServer();
  anon = guest(srv.base);
  jordan = await signIn(srv.base, ACCOUNTS.jordan);
  teammate = await signIn(srv.base, ACCOUNTS.teammate);
  outsider = await signIn(srv.base, ACCOUNTS.outsider);
});

after(async () => {
  for (const id of created) await jordan('DELETE', `/api/boms/${id}`);
  await srv.close();
  await closePool();
});

describe('Private collaboration', () => {
  test('signed-out GET /api/boms is 401', async () => {
    const r = await anon('GET', '/api/boms');
    assert.equal(r.status, 401);
    assert.equal(r.body.code, 'unauthorized');
  });

  test('an outsider cannot read the live BOM (404, never 403)', async () => {
    const bom = await newBom('perm-outsider');
    for (const path of ['', '/audit', '/purchasing', '/access']) {
      const r = await outsider('GET', `/api/boms/${bom.bomId}${path}`);
      assert.equal(r.status, 404, `GET ${path}: ${r.text}`);
    }
    const write = await outsider('PATCH', `/api/boms/${bom.bomId}/lines/${bom.lineId}`, { quantity: 2, revision: bom.revision });
    assert.equal(write.status, 404);
    const list = await outsider('GET', '/api/boms');
    assert.ok(![...list.body.owned, ...list.body.sharedWithMe].some((b) => b.id === bom.bomId));
  });

  test('viewer reads but cannot save; editor saves and the owner sees it; revoke is immediate', async () => {
    const bom = await newBom('perm-collab');
    const linePath = `/api/boms/${bom.bomId}/lines/${bom.lineId}`;

    const g = await grant(bom.bomId, ACCOUNTS.teammate.email, 'viewer');
    const list = await teammate('GET', '/api/boms');
    assert.equal(list.status, 200);
    const shared = list.body.sharedWithMe.find((b) => b.id === bom.bomId);
    assert.ok(shared, 'listed under sharedWithMe');
    assert.equal(shared.role, 'viewer');
    assert.ok(!list.body.owned.some((b) => b.id === bom.bomId));

    const ws = await teammate('GET', `/api/boms/${bom.bomId}`);
    assert.equal(ws.status, 200);
    assert.equal(ws.body.role, 'viewer');
    assert.equal(ws.body.publication, null);
    assert.equal((await teammate('GET', `/api/boms/${bom.bomId}/audit`)).status, 200);
    assert.equal((await teammate('GET', `/api/boms/${bom.bomId}/purchasing`)).status, 200);

    const viewerPatch = await teammate('PATCH', linePath, { quantity: 7, revision: bom.revision });
    assert.equal(viewerPatch.status, 403, viewerPatch.text);
    const viewerAdd = await teammate('POST', `/api/boms/${bom.bomId}/lines`, { manufacturer: 'Yageo', mpn: 'RC0603FR-0710KL', quantity: 1, revision: bom.revision });
    assert.equal(viewerAdd.status, 403);
    const viewerDel = await teammate('DELETE', `${linePath}?revision=${bom.revision}`);
    assert.equal(viewerDel.status, 403);
    const viewerShare = await teammate('PUT', `/api/boms/${bom.bomId}/access`, { email: ACCOUNTS.outsider.email, role: 'viewer' });
    assert.equal(viewerShare.status, 403, viewerShare.text);
    assert.equal((await teammate('GET', `/api/boms/${bom.bomId}/access`)).status, 403);
    let owned = await jordan('GET', `/api/boms/${bom.bomId}`);
    assert.equal(owned.body.revision, bom.revision, 'refused writes left the BOM unchanged');
    assert.equal(owned.body.lines[0].quantity, 15);

    await grant(bom.bomId, ACCOUNTS.teammate.email, 'editor');
    const access = await jordan('GET', `/api/boms/${bom.bomId}/access`);
    assert.equal(access.body.people.find((p) => p.accountId === g.accountId).role, 'editor');
    const edit = await teammate('PATCH', linePath, { quantity: 7, revision: bom.revision });
    assert.equal(edit.status, 200, edit.text);
    owned = await jordan('GET', `/api/boms/${bom.bomId}`);
    assert.equal(owned.body.lines[0].quantity, 7, 'owner sees the editor change after refresh');
    assert.equal(owned.body.revision, bom.revision + 1);

    const revoke = await jordan('DELETE', `/api/boms/${bom.bomId}/access/${g.accountId}`);
    assert.equal(revoke.status, 200, revoke.text);
    assert.equal((await teammate('GET', `/api/boms/${bom.bomId}`)).status, 404);
    const late = await teammate('PATCH', linePath, { quantity: 8, revision: owned.body.revision });
    assert.equal(late.status, 404);
    const after = await teammate('GET', '/api/boms');
    assert.ok(!after.body.sharedWithMe.some((b) => b.id === bom.bomId));
  });

  test('granting an unknown email is 422 on field email', async () => {
    const bom = await newBom('perm-unknown');
    const r = await jordan('PUT', `/api/boms/${bom.bomId}/access`, { email: 'nobody-here@partsourcer.test', role: 'viewer' });
    assert.equal(r.status, 422, r.text);
    assert.ok(r.body.fields?.email);
    const bad = await jordan('PUT', `/api/boms/${bom.bomId}/access`, { email: 'not-an-email', role: 'viewer' });
    assert.equal(bad.status, 422);
    assert.ok(bad.body.fields?.email);
    const role = await jordan('PUT', `/api/boms/${bom.bomId}/access`, { email: ACCOUNTS.teammate.email, role: 'owner' });
    assert.equal(role.status, 422);
    const rows = await query('SELECT COUNT(*) AS n FROM a4_bom_access WHERE bom_id = ?', [bom.bomId]);
    assert.equal(Number(rows[0].n), 0);
  });

  test('a viewer cannot delete the BOM or publish it (403)', async () => {
    const bom = await newBom('perm-viewer-owner');
    await grant(bom.bomId, ACCOUNTS.teammate.email, 'viewer');
    const del = await teammate('DELETE', `/api/boms/${bom.bomId}`);
    assert.equal(del.status, 403, del.text);
    const pub = await teammate('PUT', `/api/boms/${bom.bomId}/publication`, { visibility: 'link', title: bom.name, category: 'Other' });
    assert.equal(pub.status, 403, pub.text);
    const unpub = await teammate('DELETE', `/api/boms/${bom.bomId}/publication`);
    assert.equal(unpub.status, 403);
    assert.equal((await jordan('GET', `/api/boms/${bom.bomId}`)).status, 200, 'BOM still exists');
    const rows = await query('SELECT COUNT(*) AS n FROM a4_publication WHERE bom_id = ?', [bom.bomId]);
    assert.equal(Number(rows[0].n), 0, 'not published');
  });

  test('an editor also cannot delete the BOM or publish it (owner only)', async () => {
    const bom = await newBom('perm-editor-owner');
    await grant(bom.bomId, ACCOUNTS.teammate.email, 'editor');
    assert.equal((await teammate('DELETE', `/api/boms/${bom.bomId}`)).status, 403);
    const pub = await teammate('PUT', `/api/boms/${bom.bomId}/publication`, { visibility: 'link', title: bom.name, category: 'Other' });
    assert.equal(pub.status, 403);
  });
});

describe('Guest access', () => {
  test('link-only snapshot is public, private-free and kept out of the gallery; revoke kills the link', async () => {
    const bom = await newBom('perm-guest');
    const title = `Guest snapshot ${Date.now()}`;
    const pub = await jordan('PUT', `/api/boms/${bom.bomId}/publication`, { visibility: 'link', title, category: 'Other', description: 'Test snapshot' });
    assert.equal(pub.status, 200, pub.text);
    const { token } = pub.body;
    assert.match(token, /^[A-Za-z0-9_-]{16,40}$/);

    const view = await anon('GET', `/api/public/projects/${token}`);
    assert.equal(view.status, 200, view.text);
    assert.equal(view.body.title, title);
    assert.equal(view.body.visibility, 'link');
    assert.equal(view.body.lines.length, 1);
    assert.equal(view.body.lines[0].mpn, PART[1]);
    const keys = allKeys(view.body);
    for (const k of PRIVATE_KEYS) assert.ok(!keys.has(k), `public projection has no ${k} field`);
    assert.ok(!view.text.includes(ACCOUNTS.jordan.email), 'owner email not in the response');
    assert.ok(!view.text.includes(bom.name), 'private BOM name not in the response');
    assert.ok(!view.text.includes(bom.bomId), 'private BOM id not in the response');

    assert.equal(await inMarketplace(token), false, 'link-only stays out of the gallery');
    const switched = await jordan('PUT', `/api/boms/${bom.bomId}/publication`, { visibility: 'marketplace', title, category: 'Other' });
    assert.equal(switched.status, 200, switched.text);
    assert.equal(switched.body.token, token, 'republish keeps the token');
    assert.equal(await inMarketplace(token), true);
    const listed = (await anon('GET', '/api/marketplace')).body.projects.find((p) => p.token === token);
    const gKeys = allKeys(listed);
    for (const k of PRIVATE_KEYS) assert.ok(!gKeys.has(k), `marketplace card has no ${k} field`);

    const revoke = await jordan('DELETE', `/api/boms/${bom.bomId}/publication`);
    assert.equal(revoke.status, 200, revoke.text);
    assert.equal(revoke.body.visibility, 'restricted');
    assert.equal((await anon('GET', `/api/public/projects/${token}`)).status, 404);
    assert.equal(await inMarketplace(token), false);
    const copy = await jordan('POST', `/api/public/projects/${token}/copy`, { name: uniqueName('perm-revoked-copy') });
    assert.equal(copy.status, 404, 'revoked link cannot be copied');
  });

  test('the snapshot is stable while the live BOM changes', async () => {
    const bom = await newBom('perm-snapshot');
    const pub = await jordan('PUT', `/api/boms/${bom.bomId}/publication`, { visibility: 'link', title: `Snap ${bom.name}`, category: 'Other' });
    assert.equal(pub.status, 200, pub.text);
    const edit = await jordan('PATCH', `/api/boms/${bom.bomId}/lines/${lineId(...PART)}`, { quantity: 99, revision: bom.revision });
    assert.equal(edit.status, 200, edit.text);
    const view = await anon('GET', `/api/public/projects/${pub.body.token}`);
    assert.equal(view.body.lines[0].quantity, 15);
  });

  test('the owner workspace shows the token but a viewer does not get it', async () => {
    const bom = await newBom('perm-token');
    const pub = await jordan('PUT', `/api/boms/${bom.bomId}/publication`, { visibility: 'link', title: `Tok ${bom.name}`, category: 'Other' });
    assert.equal(pub.status, 200, pub.text);
    await grant(bom.bomId, ACCOUNTS.teammate.email, 'viewer');
    const own = await jordan('GET', `/api/boms/${bom.bomId}`);
    assert.equal(own.body.publication.token, pub.body.token);
    const view = await teammate('GET', `/api/boms/${bom.bomId}`);
    assert.equal(view.body.publication.visibility, 'link');
    assert.equal(view.body.publication.token, undefined);
  });
});

describe('Expired session', () => {
  test('an expired auth_session is treated as signed out', async () => {
    // A separate sign-in, so the shared outsider session above stays valid.
    const expiring = await signIn(srv.base, ACCOUNTS.outsider);
    assert.ok(expiring.sessionToken, 'session token cookie present');
    const me = await expiring('GET', '/api/me');
    assert.equal(me.body.user.email, ACCOUNTS.outsider.email);
    assert.equal((await expiring('GET', '/api/boms')).status, 200);

    const res = await query("UPDATE auth_session SET expiresAt = '2020-01-01 00:00:00' WHERE token = ?", [expiring.sessionToken]);
    assert.equal(res.affectedRows, 1);

    const meAfter = await expiring('GET', '/api/me');
    assert.equal(meAfter.status, 200);
    assert.equal(meAfter.body.user, null);
    const boms = await expiring('GET', '/api/boms');
    assert.equal(boms.status, 401, boms.text);
    assert.equal((await outsider('GET', '/api/boms')).status, 200, 'other sessions are unaffected');
  });
});
