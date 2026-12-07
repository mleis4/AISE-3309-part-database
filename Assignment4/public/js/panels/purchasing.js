// Purchasing panel for the BOM workspace: selected offers grouped by supplier.
// mount(container, ctx) with ctx = { bomId, role, getWorkspace, reload, api, toast, escape }.
// Plain DOM only: text goes in through textContent, never innerHTML.

let uid = 0;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

/** Format a decimal string ("1234.50") with grouping, without float math. */
function money(amount, currency) {
  if (amount === null || amount === undefined) return 'Unknown';
  const [whole, frac = '00'] = String(amount).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency === 'CAD' || currency === 'USD' ? '$' : ''}${grouped}.${frac.padEnd(2, '0')} ${currency}`;
}

function safeHref(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

const qty = (n) => Number(n).toLocaleString('en-CA');

function groupTable(group, headingId) {
  const rows = group.lines.map((l) => {
    const href = l.productUrl && safeHref(l.productUrl);
    const rounded = l.orderQuantity > l.quantity;
    return el('tr', {},
      el('td', {}, el('div', { text: l.mpn }), el('div', { class: 'muted', text: l.manufacturer })),
      el('td', { text: l.name }),
      el('td', { text: l.sku || '—' }),
      el('td', { class: 'num', text: qty(l.quantity) }),
      el('td', { class: 'num' }, qty(l.orderQuantity),
        rounded ? el('span', { class: 'badge badge-warn', title: 'Rounded up to the supplier minimum or package multiple', text: 'Rounded' }) : null),
      el('td', { class: 'num', text: money(l.unitPrice, group.currency) }),
      el('td', { class: 'num', text: money(l.lineTotal, group.currency) }),
      el('td', {}, href
        ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: 'Product page' })
        : el('span', { class: 'muted', text: 'No link' })));
  });
  const footRow = (label, value, cls) => el('tr', {},
    el('th', { scope: 'row', colspan: '6', class: 'num', text: label }),
    el('td', { class: `num${cls ? ` ${cls}` : ''}`, text: value }),
    el('td'));
  return el('table', { class: 'table', 'aria-labelledby': headingId },
    el('thead', {}, el('tr', {},
      ['Part', 'Name', 'SKU', 'Need', 'Order qty', 'Unit price', 'Line total', 'Link'].map((h, i) =>
        el('th', { scope: 'col', class: i >= 3 && i <= 6 ? 'num' : null, text: h })))),
    el('tbody', {}, rows),
    el('tfoot', {},
      footRow('Merchandise', money(group.merchandise, group.currency)),
      footRow('Shipping', group.shippingKnown ? money(group.shipping, group.currency) : 'Unknown', group.shippingKnown ? null : 'muted'),
      footRow(group.shippingKnown ? 'Total' : 'Total (excluding shipping)', money(group.total, group.currency))));
}

export function mount(container, ctx) {
  const id = `pur${++uid}`;
  const csvHref = `/api/boms/${encodeURIComponent(ctx.bomId)}/purchasing.csv`;
  const refreshBtn = el('button', { type: 'button', class: 'btn btn-quiet', text: 'Refresh' });
  const csvLink = el('a', { class: 'btn', href: csvHref, download: '', text: 'Download CSV' });
  const body = el('div', { class: 'stack', 'aria-live': 'polite' });
  const panel = el('section', { class: 'panel stack', 'aria-labelledby': `${id}-title` },
    el('div', { class: 'panel-header' },
      el('h2', { id: `${id}-title`, text: 'Purchasing list' }),
      el('div', { class: 'toolbar' }, refreshBtn, csvLink)),
    body);
  container.replaceChildren(panel);

  let loadSeq = 0;

  function render(data) {
    const nodes = [];
    const hasGroups = data.groups.length > 0;
    csvLink.hidden = !hasGroups;

    if (!hasGroups && !data.unselected.length) {
      nodes.push(el('p', { class: 'empty', text: data.drafts?.length
        ? 'Only draft lines so far. Match them to catalogue parts, then choose offers to build a purchasing list.'
        : 'This BOM has no parts yet. Add parts, then choose an offer for each line.' }));
    } else if (!hasGroups) {
      nodes.push(el('p', { class: 'empty', text: 'No offers chosen yet. Use Compare offers on a line to pick a supplier, and it will appear here grouped by supplier.' }));
    }

    data.groups.forEach((g, i) => {
      const headingId = `${id}-g${i}`;
      nodes.push(el('section', { class: 'stack' },
        el('div', { class: 'row' },
          el('h3', { id: headingId, text: g.supplier }),
          el('span', { class: `badge ${g.kind === 'manual' ? 'badge-warn' : 'badge-ok'}`, text: g.kind === 'manual' ? 'Manual quote' : 'Catalogue' }),
          el('span', { class: 'muted', text: `${g.lines.length} line${g.lines.length === 1 ? '' : 's'} · ${g.currency}` })),
        groupTable(g, headingId)));
    });

    if (data.totals.length) {
      nodes.push(el('section', { class: 'stack' },
        el('h3', { id: `${id}-totals`, text: 'Totals by currency' }),
        el('table', { class: 'table', 'aria-labelledby': `${id}-totals` },
          el('thead', {}, el('tr', {}, ['Currency', 'Merchandise', 'Shipping', 'Total'].map((h, i) =>
            el('th', { scope: 'col', class: i ? 'num' : null, text: h })))),
          el('tbody', {}, data.totals.map((t) => el('tr', {},
            el('th', { scope: 'row', text: t.currency }),
            el('td', { class: 'num', text: money(t.merchandise, t.currency) }),
            el('td', { class: 'num' }, money(t.shipping, t.currency),
              t.shippingComplete === false ? el('span', { class: 'badge badge-warn', text: 'Some unknown' }) : null),
            el('td', { class: 'num', text: money(t.total, t.currency) })))))));
    }

    if (data.unselected.length) {
      nodes.push(el('section', { class: 'stack' },
        el('h3', { text: `No offer chosen (${data.unselected.length})` }),
        el('ul', {}, data.unselected.map((u) => el('li', {},
          el('strong', { text: `${u.manufacturer} ${u.mpn}` }), ` · ${u.name} · need ${qty(u.quantity)}`)))));
    }

    if (data.assumptions.length) {
      nodes.push(el('section', { class: 'stack' },
        el('h3', { text: 'Assumptions' }),
        el('ul', { class: 'muted' }, data.assumptions.map((a) => el('li', { text: a })))));
    }
    body.replaceChildren(...nodes);
  }

  async function load() {
    const seq = ++loadSeq;
    panel.setAttribute('aria-busy', 'true');
    refreshBtn.disabled = true;
    body.replaceChildren(el('p', { class: 'muted', text: 'Loading the purchasing list…' }));
    try {
      const data = await ctx.api('GET', `/api/boms/${encodeURIComponent(ctx.bomId)}/purchasing`);
      if (seq === loadSeq) render(data);
    } catch (err) {
      if (seq !== loadSeq) return;
      csvLink.hidden = true;
      const retry = el('button', { type: 'button', class: 'btn', text: 'Try again' });
      retry.addEventListener('click', load);
      body.replaceChildren(el('div', { class: 'empty stack', role: 'alert' },
        el('p', { class: 'field-error', text: err.status === 404
          ? 'This BOM is not available. It may have been deleted or your access removed.'
          : `The purchasing list could not be loaded. ${err.message || ''}`.trim() }),
        err.status === 404 ? null : retry));
    } finally {
      if (seq === loadSeq) { panel.setAttribute('aria-busy', 'false'); refreshBtn.disabled = false; }
    }
  }

  refreshBtn.addEventListener('click', load);
  load();

  return { refresh: load, unmount() { container.replaceChildren(); } };
}
