// Shopping cart API on the A3 shoppingcart / cartline tables.
// Real MySQL, real Better Auth sessions. Uses the demo and outsider accounts
// and empties their carts before and after.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { closePool, query } from '../src/db/pool.js';
import { ACCOUNTS, startServer, signIn, guest } from './helpers.js';

let srv;
let demo;
let outsider;
let anon;
let A; // listing 1, distributor X
let B; // listing 2, same distributor X
let C; // listing 3, a different distributor

const path = (l) => `/api/cart/lines/${encodeURIComponent(l.distributor)}/${encodeURIComponent(l.sku)}`;
const add = (client, l, quantity) => client('POST', '/api/cart/lines', { distributor: l.distributor, sku: l.sku, quantity });
const findLine = (cart, l) => cart.groups.flatMap((g) => g.lines).find((x) => x.distributor === l.distributor && x.sku === l.sku);
const cents = (s) => Math.round(Number(s) * 100);

before(async () => {
  srv = await startServer();
  anon = guest(srv.base);
  demo = await signIn(srv.base, ACCOUNTS.demo);
  outsider = await signIn(srv.base, ACCOUNTS.outsider);
  const rows = await query(
    `SELECT l.DistributorName AS distributor, l.Distributor_PartNum AS sku, l.UnitPrice AS unitPrice,
            l.StockQuantity AS stock, d.ShippingFee AS shippingFee
       FROM listing l JOIN distributor d ON d.Name = l.DistributorName
       LEFT JOIN a4_listing_ext x ON x.DistributorName = l.DistributorName AND x.Distributor_PartNum = l.Distributor_PartNum
      WHERE NOT COALESCE(x.stock_unknown, FALSE)
      ORDER BY l.DistributorName, l.Distributor_PartNum`);
  const byDist = Map.groupBy(rows, (r) => r.distributor);
  const [first, second] = [...byDist.values()].filter((g) => g.length >= 2);
  [A, B] = first;
  C = second[0];
  assert.notEqual(A.distributor, C.distributor);
  for (const c of [demo, outsider]) assert.equal((await c('DELETE', '/api/cart')).status, 200);
});

after(async () => {
  for (const c of [demo, outsider]) await c('DELETE', '/api/cart');
  await srv.close();
  await closePool();
});

describe('cart API', () => {
  test('signed-out callers get 401', async () => {
    assert.equal((await anon('GET', '/api/cart')).status, 401);
    assert.equal((await add(anon, A, 1)).status, 401);
  });

  test('empty cart has zero totals', async () => {
    const r = await demo('GET', '/api/cart');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body.groups, []);
    assert.equal(r.body.totals.totalPrice, '0.00');
  });

  test('add creates the cart and the line; adding again merges the quantity', async () => {
    let r = await add(demo, A, 3);
    assert.equal(r.status, 201, r.text);
    assert.equal(r.body.quantity, 3);
    assert.equal(r.body.merged, false);
    const hdr = await query('SELECT Date_created FROM shoppingcart WHERE CustomerEmail = ?', [ACCOUNTS.demo.email]);
    assert.equal(hdr.length, 1);
    r = await add(demo, A, 4);
    assert.equal(r.status, 201, r.text);
    assert.equal(r.body.quantity, 7);
    assert.equal(r.body.merged, true);
    const rows = await query('SELECT Quantity FROM cartline WHERE CustomerEmail = ? AND DistributorName = ? AND Distributor_PartNum = ?',
      [ACCOUNTS.demo.email, A.distributor, A.sku]);
    assert.equal(rows[0].Quantity, 7);
  });

  test('invalid quantities are 422', async () => {
    for (const q of [0, -1, 1.5, 'abc', '', null, 1_000_001]) {
      const r = await add(demo, A, q);
      assert.equal(r.status, 422, `quantity ${JSON.stringify(q)}: ${r.text}`);
      assert.ok(r.body.fields?.quantity);
    }
    assert.equal((await demo('PATCH', path(A), { quantity: 0 })).status, 422);
    // Merging past the per-line maximum is rejected and leaves the line unchanged
    assert.equal((await add(demo, A, 1_000_000)).status, 422);
    assert.equal(findLine((await demo('GET', '/api/cart')).body, A).quantity, 7);
  });

  test('unknown listing is 404 and no line is written', async () => {
    const r = await add(demo, { distributor: A.distributor, sku: 'NO-SUCH-SKU' }, 1);
    assert.equal(r.status, 404, r.text);
    assert.equal((await add(demo, { distributor: 'No Such Distributor', sku: A.sku }, 1)).status, 404);
    assert.equal((await demo('PATCH', path({ distributor: A.distributor, sku: 'NO-SUCH-SKU' }), { quantity: 2 })).status, 404);
  });

  test('update sets the quantity', async () => {
    const r = await demo('PATCH', path(A), { quantity: 5 });
    assert.equal(r.status, 200, r.text);
    assert.equal(findLine((await demo('GET', '/api/cart')).body, A).quantity, 5);
  });

  test('totals: line subtotal, per-distributor shipping once, grand total', async () => {
    assert.equal((await add(demo, B, 2)).status, 201);
    assert.equal((await add(demo, C, 1)).status, 201);
    const cart = (await demo('GET', '/api/cart')).body;
    assert.equal(cart.groups.length, 2);
    const gx = cart.groups.find((g) => g.distributor === A.distributor);
    const gy = cart.groups.find((g) => g.distributor === C.distributor);
    assert.equal(gx.lines.length, 2);
    assert.equal(cents(findLine(cart, A).subtotal), 5 * cents(A.unitPrice));
    assert.equal(cents(findLine(cart, B).subtotal), 2 * cents(B.unitPrice));
    const xSub = 5 * cents(A.unitPrice) + 2 * cents(B.unitPrice);
    assert.equal(cents(gx.subtotal), xSub);
    assert.equal(gx.shippingPrice, A.shippingFee);
    assert.equal(cents(gx.totalPrice), xSub + cents(A.shippingFee));
    assert.equal(cents(gy.totalPrice), cents(C.unitPrice) + cents(C.shippingFee));
    assert.equal(cents(cart.totals.subtotal), xSub + cents(C.unitPrice));
    assert.equal(cents(cart.totals.shippingPrice), cents(A.shippingFee) + cents(C.shippingFee));
    assert.equal(cents(cart.totals.totalPrice), cents(gx.totalPrice) + cents(gy.totalPrice));
    assert.equal(cart.totals.lineCount, 3);
    assert.match(cart.totals.totalPrice, /^\d+\.\d{2}$/, 'money is an exact decimal string');
    assert.equal((await demo('GET', '/api/cart/count')).body.lineCount, 3);
  });

  test('stock warning when quantity exceeds stock', async () => {
    const over = Math.min(A.stock + 1, 1_000_000);
    assert.equal((await demo('PATCH', path(A), { quantity: over })).status, 200);
    let line = findLine((await demo('GET', '/api/cart')).body, A);
    assert.ok(line.stockWarning, 'warns when quantity > stock');
    assert.equal((await demo('PATCH', path(A), { quantity: 1 })).status, 200);
    line = findLine((await demo('GET', '/api/cart')).body, A);
    assert.equal(line.stockWarning, null);
  });

  test('isolation: another user cannot see or change the cart', async () => {
    const theirs = (await outsider('GET', '/api/cart')).body;
    assert.deepEqual(theirs.groups, []);
    assert.equal((await outsider('PATCH', path(A), { quantity: 9 })).status, 404);
    assert.equal((await outsider('DELETE', path(A))).status, 404);
    assert.equal((await outsider('DELETE', '/api/cart')).status, 200);
    // An email in the body is ignored: the line goes to the outsider's own cart
    const r = await outsider('POST', '/api/cart/lines', { distributor: C.distributor, sku: C.sku, quantity: 2, customerEmail: ACCOUNTS.demo.email });
    assert.equal(r.status, 201, r.text);
    const mine = (await demo('GET', '/api/cart')).body;
    assert.equal(mine.totals.lineCount, 3);
    assert.equal(findLine(mine, A).quantity, 1);
    assert.equal(findLine(mine, C).quantity, 1);
    assert.equal(findLine((await outsider('GET', '/api/cart')).body, C).quantity, 2);
  });

  test('remove deletes one line; removing again is 404', async () => {
    let r = await demo('DELETE', path(B));
    assert.equal(r.status, 200, r.text);
    assert.equal(findLine((await demo('GET', '/api/cart')).body, B), undefined);
    r = await demo('DELETE', path(B));
    assert.equal(r.status, 404);
  });

  test('empty cart removes every line but keeps the header', async () => {
    const r = await demo('DELETE', '/api/cart');
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.removed, 2);
    const cart = (await demo('GET', '/api/cart')).body;
    assert.deepEqual(cart.groups, []);
    assert.equal(cart.totals.totalPrice, '0.00');
    assert.ok(cart.createdAt);
  });
});
