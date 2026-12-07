// Offer comparison table shared by the Parts page and the BOM workspace.
import { el, money, fmtInt, api, toast, refreshCartBadge } from '/js/common.js?v=20261207g';

const safeUrl = (u) => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.href : null; } catch { return null; } };

/**
 * data = GET /api/offers response. opts.onChoose(offer) adds a Choose button;
 * opts.selected = { distributor, sku } marks the saved choice.
 * opts.cart = true adds an "Add to cart" button (pass it only on signed-in pages).
 */
export function renderOffers(data, opts = {}) {
  const { offers, bestEstimate, lowestUnitPrice, quantity } = data;
  if (!offers.length) {
    return el('div', { class: 'empty', text: 'No distributor lists this part. Save a manual planning quote if you have one from a supplier.' });
  }
  const isBest = (o) => bestEstimate && o.distributor === bestEstimate.distributor && o.sku === bestEstimate.sku;
  const isLowUnit = (o) => lowestUnitPrice && o.distributor === lowestUnitPrice.distributor && o.sku === lowestUnitPrice.sku;
  const isSel = (o) => opts.selected && o.distributor === opts.selected.distributor && o.sku === opts.selected.sku;

  const note = [];
  if (bestEstimate && lowestUnitPrice && !isBest(offers.find(isLowUnit) || {})) {
    note.push(el('p', { class: 'small' },
      `Lowest unit price is ${lowestUnitPrice.distributor} at ${money(lowestUnitPrice.unitPrice)}, but `,
      el('strong', { text: `${bestEstimate.distributor} has the lowest estimated total (${money(bestEstimate.estimatedTotal)})` }),
      ' once order quantity and shipping are included.'));
  }

  const hasActions = Boolean(opts.onChoose || opts.cart);
  const rows = offers.map((o) => {
    const url = safeUrl(o.productUrl);
    const orderNote = o.orderQuantity > quantity ? `order ${fmtInt(o.orderQuantity)}` : null;
    let stockCell;
    if (o.stock === null) stockCell = el('span', { class: 'badge badge-warn', text: 'Confirm stock' });
    else if (!o.eligible) stockCell = el('span', {}, fmtInt(o.stock), ' ', el('span', { class: 'badge badge-bad', text: `${fmtInt(o.orderQuantity - o.stock)} short` }));
    else stockCell = fmtInt(o.stock);
    return el('tr', { class: [isBest(o) ? 'best' : '', o.eligible === false ? 'ineligible' : ''].join(' ').trim() || null },
      el('td', {},
        el('div', {}, el('strong', { text: o.distributor }), ' ',
          isBest(o) ? el('span', { class: 'badge badge-ok', text: 'Best estimate' }) : null, ' ',
          isLowUnit(o) && !isBest(o) ? el('span', { class: 'badge', text: 'Lowest unit price' }) : null, ' ',
          isSel(o) ? el('span', { class: 'badge badge-accent', text: 'Chosen' }) : null),
        el('div', { class: 'sub muted small' },
          el('span', { class: 'mono', text: o.sku }), ` · ${o.packaging}`,
          o.minOrder > 1 || o.orderMultiple > 1 ? ` · min ${o.minOrder}, multiple ${o.orderMultiple}` : '',
          url ? [' · ', el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Product page' })] : null)),
      el('td', { class: 'num', text: money(o.unitPrice, o.currency) }),
      el('td', { class: 'num' }, fmtInt(o.orderQuantity), orderNote && o.orderQuantity !== quantity ? el('div', { class: 'muted small', text: `need ${fmtInt(quantity)}` }) : null),
      el('td', { class: 'num' }, stockCell),
      el('td', { class: 'num hide-sm', text: money(o.shippingFee) }),
      el('td', { class: 'num hide-sm', text: o.estShipDays == null ? '—' : `${o.estShipDays} ${Number(o.estShipDays) === 1 ? 'day' : 'days'}` }),
      el('td', { class: 'num' }, el('strong', { text: money(o.estimatedTotal, o.currency) })),
      hasActions ? el('td', { class: 'actions' }, opts.onChoose ? el('button', {
        class: isBest(o) ? 'btn btn-sm btn-primary' : 'btn btn-sm', type: 'button',
        text: isSel(o) ? 'Chosen' : 'Choose', disabled: isSel(o),
        'aria-label': `Choose ${o.distributor} ${o.sku}`, onclick: () => opts.onChoose(o),
      }) : null, opts.cart ? [' ', el('button', {
        class: 'btn btn-sm', type: 'button', text: 'Add to cart',
        'aria-label': `Add ${fmtInt(o.orderQuantity)} of ${o.distributor} ${o.sku} to cart`,
        onclick: (e) => addToCart(o, e.currentTarget),
      })] : null) : null);
  });

  return el('div', { class: 'stack' }, note,
    el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
      el('caption', { class: 'sr-only', text: `Offers for quantity ${quantity}, ranked by estimated total` }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', text: 'Distributor' }), el('th', { scope: 'col', class: 'num', text: 'Unit price' }),
        el('th', { scope: 'col', class: 'num', text: 'Order qty' }), el('th', { scope: 'col', class: 'num', text: 'Stock' }),
        el('th', { scope: 'col', class: 'num hide-sm', text: 'Shipping' }), el('th', { scope: 'col', class: 'num hide-sm', text: 'Ships in' }), el('th', { scope: 'col', class: 'num', text: 'Est. total' }),
        hasActions ? el('th', { scope: 'col', class: 'actions', text: '' }) : null)),
      el('tbody', {}, rows))),
    el('p', { class: 'muted small', text: 'Estimated total = order quantity × unit price + the distributor’s shipping fee. Order quantity is raised to the minimum order and package multiple. Tax and duties are not included.' }));
}

/** POST one offer to the signed-in user's cart at its order quantity. */
async function addToCart(o, btn) {
  btn.disabled = true;
  try {
    const r = await api('POST', '/api/cart/lines', { distributor: o.distributor, sku: o.sku, quantity: o.orderQuantity });
    toast(r.merged ? `Cart now has ${fmtInt(r.quantity)} of ${o.sku} from ${o.distributor}` : `Added ${fmtInt(r.quantity)} of ${o.sku} from ${o.distributor} to your cart`, 'success');
    refreshCartBadge();
  } catch (err) {
    toast(err.message, 'error');
  } finally { btn.disabled = false; }
}
