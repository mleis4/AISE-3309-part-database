// Shopping cart (/app/cart): the signed-in user's A3 cart, grouped by distributor.
// Totals come from the API (computed in SQL as DECIMAL); the page never sums money.
import { api, el, clear, toast, requireSignIn, renderTopbar, refreshCartBadge, money, fmtInt, playEnter } from '/js/common.js?v=20261207g';

const MAX_QTY = 1_000_000;
const main = document.getElementById('main');
const user = await requireSignIn();
renderTopbar(user, 'cart');
main.removeAttribute('aria-busy');

const safeHref = (u) => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.href : null; } catch { return null; } };
const linePath = (l) => `/api/cart/lines/${encodeURIComponent(l.distributor)}/${encodeURIComponent(l.sku)}`;

/** Parse a quantity input. Returns { value } or { error }. */
function parseQty(raw) {
  const s = String(raw).trim();
  if (!s) return { error: 'Enter a quantity.' };
  if (!/^\d+$/.test(s)) return { error: 'Enter a whole number.' };
  const n = Number(s);
  if (n < 1 || n > MAX_QTY) return { error: `Enter a number from 1 to ${fmtInt(MAX_QTY)}.` };
  return { value: n };
}

async function load() {
  let cart;
  try {
    cart = await api('GET', '/api/cart');
  } catch (err) {
    clear(main).append(el('div', { class: 'form-error', role: 'alert', text: err.message }),
      el('button', { class: 'btn', type: 'button', text: 'Retry', onclick: load }));
    return;
  }
  render(cart);
}

function render(cart) {
  document.title = 'Cart · Part Sourcer';
  refreshCartBadge(cart.totals.lineCount);
  const header = el('div', { class: 'page-header' },
    el('div', {}, el('h1', { text: 'Cart' }),
      el('p', { text: 'Listings you plan to order, grouped by distributor. Each distributor charges its shipping fee once.' })),
    cart.groups.length ? el('button', { class: 'btn btn-danger', type: 'button', text: 'Empty cart', onclick: confirmEmpty }) : null);

  if (!cart.groups.length) {
    clear(main).append(header, el('div', { class: 'empty' },
      el('p', { text: 'Your cart is empty.' }),
      'Open ', el('a', { href: '/app/parts', text: 'Parts' }), ', choose a part and use “Add to cart” on an offer.'));
    return;
  }

  const t = cart.totals;
  clear(main).append(header,
    el('div', { class: 'sections' },
      cart.groups.map(groupSection),
      el('section', { class: 'panel cart-grand', 'aria-label': 'Cart total' },
        el('div', { class: 'cart-sum' },
          el('div', {}, el('span', { text: `Items (${fmtInt(t.lineCount)} ${t.lineCount === 1 ? 'line' : 'lines'}, ${fmtInt(t.units)} units)` }), el('span', { class: 'num', text: money(t.subtotal) })),
          el('div', {}, el('span', { text: `Shipping (${t.distributorCount} ${t.distributorCount === 1 ? 'distributor' : 'distributors'})` }), el('span', { class: 'num', text: money(t.shippingPrice) })),
          el('div', { class: 'cart-total' }, el('span', { text: 'Grand total' }), el('span', { class: 'num', 'data-testid': 'grand-total', text: money(t.totalPrice) })))),
      el('p', { class: 'muted small', text: 'Line subtotal = quantity × unit price. Distributor total = subtotals + its shipping fee. Tax and duties are not included.' })));
  playEnter(main);
}

function groupSection(g) {
  const site = safeHref(g.website);
  return el('section', { class: 'panel stack', 'aria-label': `${g.distributor} items` },
    el('div', { class: 'cart-group-head' },
      el('h2', { class: 'h3', text: g.distributor }),
      site ? el('a', { href: site, target: '_blank', rel: 'noopener noreferrer', class: 'small', text: 'Distributor website' }) : null),
    el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
      el('caption', { class: 'sr-only', text: `Cart items from ${g.distributor}` }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', text: 'Part' }), el('th', { scope: 'col', text: 'SKU' }),
        el('th', { scope: 'col', class: 'hide-sm', text: 'Packaging' }), el('th', { scope: 'col', class: 'num', text: 'Unit price' }),
        el('th', { scope: 'col', class: 'num', text: 'Quantity' }), el('th', { scope: 'col', class: 'num', text: 'Subtotal' }),
        el('th', { scope: 'col', class: 'actions', text: '' }))),
      el('tbody', {}, g.lines.map(lineRow)))),
    el('div', { class: 'cart-sum' },
      el('div', {}, el('span', { text: 'Subtotal' }), el('span', { class: 'num', text: money(g.subtotal) })),
      el('div', {}, el('span', { text: 'Shipping' }), el('span', { class: 'num', text: money(g.shippingPrice) })),
      el('div', { class: 'cart-total' }, el('span', { text: `${g.distributor} total` }), el('span', { class: 'num', text: money(g.totalPrice) }))));
}

let rowSeq = 0;
function lineRow(l) {
  const id = `qty-${++rowSeq}`;
  const url = safeHref(l.productUrl);
  const input = el('input', { id, name: 'quantity', type: 'text', inputmode: 'numeric', class: 'qty-input', value: String(l.quantity), 'aria-label': `Quantity of ${l.mpn} from ${l.distributor}` });
  const cell = el('td', { class: 'num cart-qty' }, input);
  const showError = (msg) => {
    cell.querySelector('.field-error')?.remove();
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    if (msg) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `${id}-error`);
      cell.append(el('div', { class: 'field-error', id: `${id}-error`, role: 'alert', text: msg }));
    }
  };
  let saving = false;
  const save = async () => {
    if (saving) return;
    const p = parseQty(input.value);
    if (p.error) { showError(p.error); return; }
    showError(null);
    if (p.value === l.quantity) return;
    saving = true;
    try {
      await api('PATCH', linePath(l), { quantity: p.value });
      l.quantity = p.value;
      toast(`${l.mpn} quantity set to ${fmtInt(p.value)}`, 'success');
      await load();
    } catch (err) {
      showError(err.fields?.quantity || err.message);
    } finally { saving = false; }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  input.addEventListener('blur', save);

  return el('tr', {},
    el('td', {},
      el('div', {}, el('strong', { text: `${l.manufacturer} ${l.mpn}` })),
      el('div', { class: 'sub muted small' }, l.partName,
        url ? [' · ', el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Product page' })] : null),
      l.stockWarning ? el('div', {}, el('span', { class: 'badge badge-warn', text: l.stockWarning })) : null),
    el('td', { class: 'mono', text: l.sku }),
    el('td', { class: 'hide-sm', text: l.packaging }),
    el('td', { class: 'num', text: money(l.unitPrice, l.currency) }),
    cell,
    el('td', { class: 'num' }, el('strong', { text: money(l.subtotal, l.currency) })),
    el('td', { class: 'actions' }, el('button', {
      class: 'btn btn-sm btn-danger', type: 'button', text: 'Remove', 'aria-label': `Remove ${l.mpn} from ${l.distributor}`,
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          await api('DELETE', linePath(l));
          toast(`Removed ${l.mpn}`, 'success');
        } catch (err) { toast(err.message, 'error'); }
        await load();
      },
    })));
}

function confirmEmpty() {
  const yes = el('button', { class: 'btn btn-primary', type: 'button', text: 'Empty cart' });
  const d = el('dialog', { 'aria-labelledby': 'empty-title' },
    el('div', { class: 'dialog-body stack' },
      el('h2', { id: 'empty-title', text: 'Empty your cart?' }),
      el('p', { text: 'This removes every item from your cart. It cannot be undone.' })),
    el('div', { class: 'dialog-footer' }, yes, el('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => d.close() })));
  d.addEventListener('close', () => d.remove());
  yes.addEventListener('click', async () => {
    yes.disabled = true;
    try {
      await api('DELETE', '/api/cart');
      toast('Cart emptied', 'success');
      d.close();
      await load();
    } catch (err) { yes.disabled = false; toast(err.message, 'error'); }
  });
  document.body.append(d);
  d.showModal();
}

load();
