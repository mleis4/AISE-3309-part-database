// BOM workspace (/app/boms/:bomId): lines, stock audit, purchasing, import, review, sharing.
import { api, el, clear, toast, escape, requireSignIn, renderTopbar, showFieldErrors, formError, fmtInt, money, statusBadge, playEnter } from '/js/common.js?v=20261207g';
import { partCell } from '/js/part-icon.js?v=20261207g';
import { renderOffers } from '/js/offers.js?v=20261207g';

const main = document.getElementById('main');
const bomId = location.pathname.split('/').filter(Boolean).pop();
const user = await requireSignIn();
renderTopbar(user, 'boms');

let ws = null;            // latest workspace from GET /api/boms/:id
let activeTab = new URLSearchParams(location.search).get('tab') || 'lines';
const panels = {};        // mounted panel modules by tab
let pendingEnter = true;  // play entrance motion on first render and tab switches
const canEdit = () => ws && (ws.role === 'owner' || ws.role === 'editor');
const isOwner = () => ws && ws.role === 'owner';

// ---------------------------------------------------------------- data
async function load() {
  try {
    ws = await api('GET', `/api/boms/${encodeURIComponent(bomId)}`);
  } catch (err) {
    main.removeAttribute('aria-busy');
    if (err.status === 404) {
      clear(main).append(el('div', { class: 'empty' },
        el('h1', { text: 'BOM not found' }),
        el('p', { text: 'It may have been deleted, or the owner removed your access.' }),
        el('a', { class: 'btn', href: '/app', text: 'Back to My BOMs' })));
      return false;
    }
    clear(main).append(el('div', { class: 'form-error', role: 'alert', text: err.message }),
      el('button', { class: 'btn', type: 'button', text: 'Retry', onclick: () => location.reload() }));
    return false;
  }
  document.title = `${ws.name} · Part Sourcer`;
  return true;
}

async function reload() {
  if (await load()) render();
}

/** Run a BOM mutation; on a stale revision, reload and tell the user. */
async function mutate(method, path, body, okMessage) {
  try {
    const res = await api(method, path, body);
    if (okMessage) toast(okMessage, 'success');
    await reload();
    return res;
  } catch (err) {
    if (err.code === 'stale_revision') {
      toast('This BOM changed in another window or by a teammate. Showing the latest version.', 'error');
      await reload();
    } else if (err.status === 403) {
      toast(err.message, 'error');
      await reload();
    } else if (err.status === 404) {
      toast(err.message, 'error');
      await reload();
    }
    throw err;
  }
}

// The corner assistant asks to show a line on this page.
window.addEventListener('ps:go-line', (e) => panelCtx().goToLine(e.detail.lineId));

const panelCtx = () => ({
  bomId, role: ws.role, getWorkspace: () => ws, reload, api, toast, escape,
  goToLine: (lineId) => { history.replaceState(null, '', `${location.pathname}#line-${lineId}`); switchTab('lines'); },
  openSubstitutes: (lineId) => { const line = ws.lines.find((l) => l.id === lineId && l.kind === 'catalogue'); if (line) openSubstitutes(line); },
});

// ---------------------------------------------------------------- layout
function render() {
  main.removeAttribute('aria-busy');
  // The Ask tab is the same assistant, so the corner one steps aside there.
  document.body.dataset.bomTab = activeTab;
  const catalogue = ws.lines.filter((l) => l.kind === 'catalogue');
  const drafts = ws.lines.filter((l) => l.kind === 'draft');
  const roleLabel = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' }[ws.role];
  const vis = ws.publication?.visibility;

  const head = el('div', { class: 'workspace-head' },
    el('div', {},
      el('div', { class: 'breadcrumb' }, el('a', { href: '/app', text: 'My BOMs' }), ws.role === 'owner' ? '' : ' · Shared with me'),
      el('h1', { text: ws.name }),
      el('div', { class: 'chips' },
        el('span', { class: 'badge', text: `${roleLabel}` }),
        el('span', { class: 'badge', text: `${catalogue.length} part${catalogue.length === 1 ? '' : 's'}` }),
        drafts.length ? el('span', { class: 'badge badge-warn', text: `${drafts.length} to resolve` }) : null,
        vis === 'marketplace' ? el('span', { class: 'badge badge-ok', text: 'Listed in Marketplace' })
          : vis === 'link' ? el('span', { class: 'badge badge-accent', text: 'Anyone with the link' })
            : el('span', { class: 'badge', text: 'Restricted' }),
        ws.role === 'viewer' ? el('span', { class: 'muted small', text: 'You can view this BOM but not change it.' }) : null)),
    el('div', { class: 'toolbar' },
      isOwner() ? el('button', { class: 'btn btn-primary', type: 'button', text: 'Share', onclick: openShare }) : null,
      isOwner() ? el('button', { class: 'btn btn-quiet btn-danger', type: 'button', text: 'Delete BOM', onclick: confirmDeleteBom }) : null));

  const tabs = [['lines', 'Parts'], ['audit', 'Stock audit'], ['purchasing', 'Purchasing'], ['import', 'Import'], ['review', 'Review BOM'], ['assistant', 'Ask']];
  const tabBar = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'BOM sections' },
    tabs.map(([key, label]) => el('button', {
      class: 'tab', role: 'tab', type: 'button', id: `tab-${key}`, 'aria-selected': String(activeTab === key),
      'aria-controls': 'tabpanel', text: label, onclick: () => switchTab(key),
    })));
  const body = el('section', { id: 'tabpanel', role: 'tabpanel', 'aria-labelledby': `tab-${activeTab}` });
  clear(main).append(head, tabBar, body);
  renderTab(body);
  if (pendingEnter) { pendingEnter = false; playEnter(main); }
}

function switchTab(key) {
  activeTab = key;
  pendingEnter = true;
  const qs = new URLSearchParams(location.search);
  if (key === 'lines') qs.delete('tab'); else qs.set('tab', key);
  history.replaceState(null, '', `${location.pathname}${qs.toString() ? `?${qs}` : ''}${location.hash}`);
  render();
}

function renderTab(body) {
  if (activeTab === 'lines') return renderLines(body);
  if (activeTab === 'audit') return renderAudit(body);
  if (activeTab === 'import') return renderImport(body);
  const file = { purchasing: 'purchasing', review: 'review', assistant: 'assistant' }[activeTab];
  if (!file) { activeTab = 'lines'; return renderLines(body); }
  const box = el('div');
  body.append(box);
  import(`/js/panels/${file}.js?v=20261207g`).then((m) => { panels[file] = m.mount(box, panelCtx()); })
    .catch(() => box.append(el('div', { class: 'form-error', text: 'This section failed to load. Refresh the page.' })));
}

// ---------------------------------------------------------------- Import tab
let importMode = 'paste';
function renderImport(body) {
  const modes = [['paste', 'Paste a list'], ['csv', 'CSV file']];
  const seg = el('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Import method' },
    modes.map(([key, label]) => el('button', {
      type: 'button', role: 'tab', class: 'segmented-btn', 'aria-selected': String(importMode === key), text: label,
      onclick: () => { if (importMode !== key) { importMode = key; clear(body); renderImport(body); } },
    })));
  const pasteBox = el('div', { hidden: importMode !== 'paste' });
  const csvBox = el('div', { hidden: importMode !== 'csv' });
  body.append(seg, pasteBox, csvBox);
  const load = (file) => import(`/js/panels/${file}.js?v=20261207g`);
  Promise.all([load('smart-import'), load('import')]).then(([smart, csv]) => {
    const csvPanel = csv.mount(csvBox, panelCtx());
    panels.import = csvPanel;
    panels.smart = smart.mount(pasteBox, panelCtx(), {
      onContinue: (text) => {
        importMode = 'csv';
        pasteBox.hidden = true; csvBox.hidden = false;
        seg.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(modes[i][0] === 'csv')));
        csvPanel.loadCsv(text, 'Rows from your pasted list. Check the matches, then import.');
        csvBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    });
  }).catch(() => body.append(el('div', { class: 'form-error', text: 'This section failed to load. Refresh the page.' })));
}

// ---------------------------------------------------------------- Parts tab
function renderLines(body) {
  const catalogue = ws.lines.filter((l) => l.kind === 'catalogue');
  const drafts = ws.lines.filter((l) => l.kind === 'draft');
  if (canEdit()) body.append(addPartPanel());

  if (!ws.lines.length) {
    body.append(el('div', { class: 'empty' }, 'This BOM has no parts yet. ',
      canEdit() ? 'Search the catalogue above, or import a CSV.' : 'The owner has not added any parts.'));
    return;
  }

  body.append(el('div', { class: 'table-wrap' }, el('table', { class: 'table', id: 'lines-table' },
    el('caption', { class: 'sr-only', text: 'BOM lines' }),
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', text: 'Part' }),
      el('th', { scope: 'col', class: 'hide-sm', text: 'Category' }),
      el('th', { scope: 'col', class: 'num', text: 'Quantity' }),
      el('th', { scope: 'col', text: 'Chosen offer' }),
      el('th', { scope: 'col', class: 'actions', text: '' }))),
    el('tbody', {}, catalogue.map(lineRow), drafts.map(draftRow)))));
  highlightHash();
}

function lineRow(line) {
  const qtyCell = canEdit() ? qtyForm(line) : el('span', { text: fmtInt(line.quantity) });
  const sel = line.selection;
  const selCell = sel
    ? el('div', {}, el('strong', { text: sel.distributor }), ' ',
        sel.kind === 'manual' ? el('span', { class: 'badge', text: 'Manual quote' }) : el('span', { class: 'mono small muted', text: sel.sku }),
        el('div', { class: 'muted small', text: `${money(sel.unitPrice, sel.currency)} each` }))
    : el('span', { class: 'muted', text: 'Not chosen' });
  return el('tr', { id: `line-${line.id}` },
    partCell(line, el('div', { class: 'mpn', text: line.mpn }), el('div', { class: 'sub', text: `${line.manufacturer} · ${line.name}` })),
    el('td', { class: 'hide-sm', text: line.category }),
    el('td', { class: 'num' }, qtyCell),
    el('td', {}, selCell),
    el('td', { class: 'actions' },
      el('button', { class: 'btn btn-sm', type: 'button', text: 'Compare offers', onclick: () => openCompare(line) }),
      el('button', { class: 'btn btn-sm btn-quiet', type: 'button', text: 'Substitutes', 'aria-label': `Find substitutes for ${line.mpn}`, onclick: () => openSubstitutes(line) }),
      canEdit() ? el('button', { class: 'btn btn-sm btn-quiet btn-danger', type: 'button', text: 'Remove', 'aria-label': `Remove ${line.mpn}`, onclick: () => confirmRemove(line) }) : null));
}

function draftRow(line) {
  const hint = [line.manufacturerHint, line.mpnHint].filter(Boolean).join(' ');
  return el('tr', { id: `line-${line.id}` },
    el('td', { class: 'part-cell' }, el('div', { text: line.label }),
      el('div', { class: 'sub' }, el('span', { class: 'badge badge-warn', text: 'Not in catalogue' }), hint ? ` ${hint}` : '')),
    el('td', { class: 'hide-sm muted', text: 'Draft' }),
    el('td', { class: 'num' }, canEdit() ? qtyForm(line) : fmtInt(line.quantity)),
    el('td', { class: 'muted small', text: 'Resolve to a catalogue part to compare offers' }),
    el('td', { class: 'actions' },
      canEdit() ? el('button', { class: 'btn btn-sm', type: 'button', text: 'Resolve', onclick: () => openResolve(line) }) : null,
      canEdit() ? el('button', { class: 'btn btn-sm btn-quiet btn-danger', type: 'button', text: 'Remove', 'aria-label': `Remove ${line.label}`, onclick: () => confirmRemove(line) }) : null));
}

function qtyForm(line) {
  const id = `qty-${line.id}`;
  const form = el('form', { class: 'row', novalidate: true },
    el('div', { class: 'field' },
      el('label', { for: id, class: 'sr-only', text: `Quantity for ${line.mpn || line.label}` }),
      el('input', { id, name: 'quantity', type: 'number', min: 1, max: 1000000, step: 1, required: true, inputmode: 'numeric', class: 'qty-input', value: line.quantity })),
    el('button', { class: 'btn btn-sm', type: 'submit', text: 'Save', hidden: true }));
  const input = form.elements.quantity;
  const btn = form.querySelector('button');
  let saving = false;
  input.addEventListener('input', () => { btn.hidden = String(input.value) === String(line.quantity); showFieldErrors(form, null); });
  // Save when the field loses focus too, not only on Enter.
  input.addEventListener('change', () => { if (!saving && String(input.value).trim() !== String(line.quantity)) form.requestSubmit(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    const raw = input.value.trim();
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isInteger(n) || n < 1 || n > 1000000) {
      showFieldErrors(form, { fields: { quantity: 'Enter a whole number from 1 to 1,000,000.' } });
      input.focus();
      return;
    }
    btn.disabled = true;
    saving = true;
    try {
      await mutate('PATCH', `/api/boms/${bomId}/lines/${encodeURIComponent(line.id)}`, { quantity: n, revision: ws.revision },
        `Quantity for ${line.mpn || line.label} saved: ${fmtInt(n)}`);
    } catch (err) {
      btn.disabled = false;
      if (err.fields) showFieldErrors(form, err);
    } finally {
      saving = false;
    }
  });
  return form;
}

// Catalogue search + add, or a manual (draft) line
function addPartPanel() {
  const results = el('div', { class: 'search-results', 'aria-live': 'polite' });
  const form = el('form', { class: 'row', role: 'search' },
    el('label', { for: 'part-q', class: 'label', text: 'Add a part' }),
    el('input', { id: 'part-q', name: 'q', type: 'search', placeholder: 'Search by name, MPN or manufacturer', maxlength: 100 }),
    el('button', { class: 'btn', type: 'submit', text: 'Search' }),
    el('span', { class: 'spacer' }),
    el('button', { class: 'btn btn-quiet', type: 'button', text: 'Add manual line', onclick: openManualLine }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = form.elements.q.value.trim();
    if (!q) { clear(results); return; }
    clear(results).append(el('p', { class: 'muted', text: 'Searching…' }));
    try {
      const { parts } = await api('GET', `/api/parts?${new URLSearchParams({ q })}`);
      clear(results).append(parts.length ? searchTable(parts, (p, qty) => addPart(p, qty)) : el('p', { class: 'muted', text: `No catalogue part matches “${q}”. Use Add manual line to keep it as a draft.` }));
    } catch (err) { clear(results).append(el('div', { class: 'form-error', text: err.message })); }
  });
  return el('div', { class: 'panel stack' }, form, results);
}

function searchTable(parts, onPick, pickLabel = 'Add') {
  const inBom = new Set(ws.lines.filter((l) => l.kind === 'catalogue').map((l) => `${l.manufacturer}|${l.mpn}`));
  return el('table', { class: 'table' }, el('tbody', {}, parts.map((p) => {
    const qty = el('input', { type: 'number', min: 1, value: 1, class: 'qty-input', 'aria-label': `Quantity of ${p.mpn}` });
    const already = inBom.has(`${p.manufacturer}|${p.mpn}`);
    return el('tr', {},
      partCell(p, el('div', { class: 'mpn', text: p.mpn }), el('div', { class: 'sub', text: `${p.manufacturer} · ${p.name}` })),
      el('td', { class: 'num hide-sm' }, `${fmtInt(p.offerCount)} offers`),
      el('td', { class: 'num' }, pickLabel === 'Add' ? qty : null),
      el('td', { class: 'actions' }, already && pickLabel === 'Add'
        ? el('span', { class: 'badge', text: 'In BOM' })
        : el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: pickLabel, onclick: (e) => { e.target.disabled = true; onPick(p, qty.value).finally(() => { e.target.disabled = false; }); } })));
  })));
}

async function addPart(p, qtyValue) {
  const quantity = Number(qtyValue);
  if (!Number.isInteger(quantity) || quantity < 1) { toast('Enter a quantity of at least 1.', 'error'); return; }
  try {
    await mutate('POST', `/api/boms/${bomId}/lines`, { manufacturer: p.manufacturer, mpn: p.mpn, quantity, revision: ws.revision },
      `Added ${p.mpn} × ${fmtInt(quantity)}`);
  } catch (err) { if (err.status === 409 || err.status === 422) toast(err.message, 'error'); }
}

// ---------------------------------------------------------------- dialogs
function dialog(title, bodyNodes, footerNodes) {
  const d = el('dialog', { 'aria-labelledby': 'dlg-title' },
    el('div', { class: 'dialog-body stack' }, el('h2', { id: 'dlg-title', text: title }), bodyNodes),
    el('div', { class: 'dialog-footer' }, footerNodes, el('button', { class: 'btn', type: 'button', text: 'Close', onclick: () => d.close() })));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

function confirmRemove(line) {
  const label = line.kind === 'catalogue' ? `${line.manufacturer} ${line.mpn}` : line.label;
  const btn = el('button', { class: 'btn btn-primary', type: 'button', text: 'Remove line' });
  const d = dialog(`Remove ${label}?`, [
    el('p', { text: line.kind === 'catalogue'
      ? 'The line and its chosen offer are removed from this BOM. The part stays in the catalogue and other BOMs are not affected.'
      : 'This draft line is removed from the BOM.' }),
  ], btn);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await mutate('DELETE', `/api/boms/${bomId}/lines/${encodeURIComponent(line.id)}?revision=${ws.revision}`, undefined, `Removed ${label}`);
      d.close();
    } catch (err) {
      btn.disabled = false;
      if (err.status === 409 && err.code !== 'stale_revision') { d.querySelector('.dialog-body').append(el('div', { class: 'form-error', role: 'alert', text: err.message })); }
      else d.close();
    }
  });
}

function confirmDeleteBom() {
  const btn = el('button', { class: 'btn btn-destructive', type: 'button', text: 'Delete BOM' });
  const d = dialog(`Delete “${ws.name}”?`, [el('p', { text: 'This deletes the BOM, its lines, chosen offers, collaborator access and any public link. This cannot be undone.' })], btn);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try { await api('DELETE', `/api/boms/${bomId}`); location.href = '/app'; }
    catch (err) { btn.disabled = false; toast(err.message, 'error'); d.close(); }
  });
}

function openManualLine() {
  const form = el('form', { novalidate: true, id: 'manual-form' },
    el('p', { class: 'muted', text: 'Keep a part that is not in the catalogue yet as a draft line. You can resolve it to a catalogue part later.' }),
    el('div', { class: 'field' }, el('label', { for: 'm-label', text: 'Description' }), el('input', { id: 'm-label', name: 'label', type: 'text', maxlength: 200, required: true, placeholder: 'e.g. 12 V barrel jack, panel mount' })),
    el('div', { class: 'row' },
      el('div', { class: 'field' }, el('label', { for: 'm-qty', text: 'Quantity' }), el('input', { id: 'm-qty', name: 'quantity', type: 'number', min: 1, value: 1, class: 'qty-input' })),
      el('div', { class: 'field' }, el('label', { for: 'm-mfr', text: 'Manufacturer (optional)' }), el('input', { id: 'm-mfr', name: 'manufacturerHint', type: 'text', maxlength: 60 })),
      el('div', { class: 'field' }, el('label', { for: 'm-mpn', text: 'Part number (optional)' }), el('input', { id: 'm-mpn', name: 'mpnHint', type: 'text', maxlength: 60 }))));
  const btn = el('button', { class: 'btn btn-primary', type: 'submit', form: 'manual-form', text: 'Add draft line' });
  const d = dialog('Add manual line', form, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFieldErrors(form, null); formError(form, null);
    const f = form.elements;
    btn.disabled = true;
    try {
      await mutate('POST', `/api/boms/${bomId}/lines`, {
        kind: 'draft', label: f.label.value, quantity: f.quantity.value,
        manufacturerHint: f.manufacturerHint.value || null, mpnHint: f.mpnHint.value || null, revision: ws.revision,
      }, 'Draft line added');
      d.close();
    } catch (err) {
      btn.disabled = false;
      if (err.fields) showFieldErrors(form, err); else formError(form, err.message);
    }
  });
}

function openResolve(line) {
  const results = el('div', { class: 'search-results', 'aria-live': 'polite' });
  const form = el('form', { class: 'row', role: 'search' },
    el('label', { for: 'r-q', class: 'sr-only', text: 'Search the catalogue' }),
    el('input', { id: 'r-q', name: 'q', type: 'search', value: line.mpnHint || line.label.slice(0, 100) }),
    el('button', { class: 'btn', type: 'submit', text: 'Search' }));
  const d = dialog(`Resolve “${line.label}”`, [el('p', { class: 'muted', text: `Pick the catalogue part for this line (quantity ${fmtInt(line.quantity)}). If the part is already in the BOM the quantities are merged.` }), form, results]);
  const search = async () => {
    clear(results).append(el('p', { class: 'muted', text: 'Searching…' }));
    try {
      const { parts } = await api('GET', `/api/parts?${new URLSearchParams({ q: form.elements.q.value.trim() })}`);
      clear(results).append(parts.length ? searchTable(parts, async (p) => {
        try {
          await mutate('PATCH', `/api/boms/${bomId}/lines/${encodeURIComponent(line.id)}`,
            { resolve: { manufacturer: p.manufacturer, mpn: p.mpn }, onDuplicate: 'merge', revision: ws.revision },
            `Resolved to ${p.manufacturer} ${p.mpn}`);
          d.close();
        } catch (err) { results.prepend(el('div', { class: 'form-error', text: err.message })); }
      }, 'Use this part') : el('p', { class: 'muted', text: 'No match. Try a shorter search.' }));
    } catch (err) { clear(results).append(el('div', { class: 'form-error', text: err.message })); }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); search(); });
  if (form.elements.q.value.trim()) search();
}

async function openCompare(line) {
  const out = el('div', { 'aria-live': 'polite' }, el('p', { class: 'muted', text: 'Loading offers…' }));
  const manual = canEdit() ? manualQuoteForm(line) : null;
  const clearBtn = canEdit() && line.selection
    ? el('button', { class: 'btn btn-quiet', type: 'button', text: 'Clear choice' }) : null;
  const d = dialog(`Compare offers · ${line.manufacturer} ${line.mpn}`, [
    el('p', { class: 'muted', text: `${line.name}. Quantity needed: ${fmtInt(line.quantity)}.` }),
    out,
    manual ? el('details', {}, el('summary', { text: 'Save a manual planning quote instead' }), manual) : null,
  ], clearBtn);
  clearBtn?.addEventListener('click', async () => {
    try { await mutate('PUT', selPath(line), { kind: 'none', revision: ws.revision }, 'Choice cleared'); d.close(); }
    catch (err) { toast(err.message, 'error'); }
  });
  manual?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFieldErrors(manual, null); formError(manual, null);
    const f = manual.elements;
    try {
      await mutate('PUT', selPath(line), {
        kind: 'manual', distributor: f.distributor.value, unitPrice: f.unitPrice.value.trim(), currency: f.currency.value,
        shippingEstimate: f.shippingEstimate.value.trim() || null, productUrl: f.productUrl.value.trim() || null, revision: ws.revision,
      }, 'Manual quote saved');
      d.close();
    } catch (err) { if (err.fields) showFieldErrors(manual, err); else formError(manual, err.message); }
  });
  try {
    const data = await api('GET', `/api/offers?${new URLSearchParams({ manufacturer: line.manufacturer, mpn: line.mpn, quantity: line.quantity })}`);
    const selected = line.selection?.kind === 'catalogue' ? line.selection : null;
    clear(out).append(renderOffers(data, {
      selected,
      cart: true,
      onChoose: canEdit() ? async (o) => {
        try {
          await mutate('PUT', selPath(line), { kind: 'catalogue', distributor: o.distributor, sku: o.sku, revision: ws.revision },
            `Chose ${o.distributor} for ${line.mpn}`);
          d.close();
        } catch (err) { toast(err.message, 'error'); }
      } : null,
    }));
  } catch (err) { clear(out).append(el('div', { class: 'form-error', text: err.message })); }
}

// Substitutes: catalogue candidates ranked for this line, with one-click swap.
async function openSubstitutes(line) {
  const out = el('div', { class: 'stack', 'aria-live': 'polite' },
    el('div', { class: 'thinking' }, el('span', { class: 'dots', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')), 'Checking approved alternatives, specs and live stock…'));
  const d = dialog(`Substitutes for ${line.mpn}`, [
    el('p', { class: 'muted', text: `${line.manufacturer} · ${line.name}. Quantity needed: ${fmtInt(line.quantity)}.` }),
    out,
  ]);
  let data;
  try {
    data = await api('POST', `/api/boms/${bomId}/lines/${encodeURIComponent(line.id)}/substitutes`, {});
  } catch (err) { clear(out).append(el('div', { class: 'form-error', role: 'alert', text: err.message })); return; }

  const head = el('div', { class: 'sub-original' },
    el('div', { class: 'small muted', text: 'Current part' }),
    el('div', {}, data.line.facts.join(' ')));
  if (!data.candidates.length) {
    clear(out).append(head, el('div', { class: 'empty', text: 'No catalogue part matches this one closely enough to suggest. Try Compare offers or a manual quote.' }));
    return;
  }
  const cards = data.candidates.map((c) => substituteCard(c, line, d));
  const recommended = cards.filter((_, i) => data.candidates[i].recommended);
  const others = cards.filter((_, i) => !data.candidates[i].recommended);
  clear(out).append(
    head,
    data.summary ? el('p', { class: 'sub-summary', text: data.summary }) : null,
    recommended.length ? el('div', { class: 'stack sub-list' }, recommended) : null,
    others.length ? el('details', { class: 'sub-more', open: !recommended.length },
      el('summary', { text: `${others.length} other candidate${others.length === 1 ? '' : 's'}` }),
      el('div', { class: 'stack sub-list' }, others)) : null);
}

function substituteCard(c, line, d) {
  const s = c.stats;
  const stock = s.eligibleOffers
    ? el('span', { class: 'badge badge-ok', text: `In stock for ${fmtInt(line.quantity)}` })
    : s.offerCount ? el('span', { class: 'badge badge-warn', text: 'Short' }) : el('span', { class: 'badge badge-bad', text: 'No offers' });
  const price = s.bestTotal ? el('div', { class: 'sub-price' },
    el('strong', { text: money(s.bestTotal, 'CAD') }), el('span', { class: 'muted small', text: ` at ${s.bestDistributor}` })) : null;
  const withOffer = s.bestSku ? el('input', { type: 'checkbox', checked: true, id: `so-${c.id}` }) : null;
  const swap = canEdit() ? el('button', { class: `btn btn-sm ${c.recommended ? 'btn-primary' : ''}`, type: 'button', text: 'Swap to this part' }) : null;
  swap?.addEventListener('click', async () => {
    swap.disabled = true;
    const body = { manufacturer: c.manufacturer, mpn: c.mpn, revision: ws.revision };
    if (withOffer?.checked) body.offer = { distributor: s.bestDistributor, sku: s.bestSku };
    try {
      const res = await mutate('POST', `/api/boms/${bomId}/lines/${encodeURIComponent(line.id)}/replace`, body,
        `Swapped ${line.mpn} for ${c.mpn}${res0(body)}`);
      d.close();
      if (res?.lineId) location.hash = `line-${res.lineId}`;
      highlightHash();
    } catch (err) { swap.disabled = false; toast(err.message, 'error'); }
  });
  return el('article', { class: `sub-card${c.recommended ? ' is-recommended' : ''}` },
    el('div', { class: 'sub-card-head' },
      el('div', {}, el('div', { class: 'mpn', text: c.mpn }), el('div', { class: 'sub', text: `${c.manufacturer} · ${c.name}` })),
      price),
    el('div', { class: 'row chips' },
      c.recommended ? el('span', { class: 'badge badge-accent', text: 'Recommended' }) : null,
      c.approved ? el('span', { class: 'badge badge-ok', text: 'Approved alternative' }) : null,
      stock,
      c.inBom ? el('span', { class: 'badge', text: 'Already in BOM' }) : null),
    c.reason ? el('p', { class: 'sub-reason', text: c.reason }) : null,
    c.caveat ? el('p', { class: 'sub-caveat small', text: c.caveat }) : null,
    el('ul', { class: 'sub-facts small muted' }, c.facts.map((f) => el('li', { text: f }))),
    swap ? el('div', { class: 'row sub-actions' }, swap,
      withOffer ? el('label', { class: 'small muted row', for: `so-${c.id}` }, withOffer, `Choose the ${s.bestDistributor} offer too`) : null) : null);
}
const res0 = (body) => (body.offer ? ` and chose ${body.offer.distributor}` : '');

const selPath = (line) => `/api/boms/${bomId}/lines/${encodeURIComponent(line.id)}/selection`;

function manualQuoteForm(line) {
  const m = line.selection?.kind === 'manual' ? line.selection : {};
  return el('form', { novalidate: true, class: 'stack' },
    el('div', { class: 'row' },
      el('div', { class: 'field' }, el('label', { for: 'mq-d', text: 'Supplier' }), el('input', { id: 'mq-d', name: 'distributor', type: 'text', maxlength: 60, required: true, value: m.distributor || '' })),
      el('div', { class: 'field' }, el('label', { for: 'mq-p', text: 'Unit price' }), el('input', { id: 'mq-p', name: 'unitPrice', type: 'text', inputmode: 'decimal', placeholder: '0.00', value: m.unitPrice || '' })),
      el('div', { class: 'field' }, el('label', { for: 'mq-c', text: 'Currency' }),
        el('select', { id: 'mq-c', name: 'currency' }, ['CAD', 'USD', 'EUR'].map((c) => el('option', { value: c, text: c, selected: (m.currency || 'CAD') === c })))),
      el('div', { class: 'field' }, el('label', { for: 'mq-s', text: 'Shipping (optional)' }), el('input', { id: 'mq-s', name: 'shippingEstimate', type: 'text', inputmode: 'decimal', value: m.shippingEstimate || '' }))),
    el('div', { class: 'field' }, el('label', { for: 'mq-u', text: 'Product link (optional)' }), el('input', { id: 'mq-u', name: 'productUrl', type: 'url', placeholder: 'https://', value: m.productUrl || '' })),
    el('button', { class: 'btn btn-primary', type: 'submit', text: 'Save manual quote' }));
}

// ---------------------------------------------------------------- Stock audit tab
async function renderAudit(body) {
  const shortOnly = new URLSearchParams(location.search).get('short') === '1';
  const toggle = el('input', { type: 'checkbox', id: 'short-only', checked: shortOnly });
  const out = el('div', { 'aria-live': 'polite' }, el('p', { class: 'muted', text: 'Running stock audit…' }));
  body.append(el('div', { class: 'panel stack' },
    el('div', { class: 'panel-header' },
      el('div', {}, el('h2', { text: 'Stock audit' }),
        el('p', { class: 'muted small', text: 'For each line: can one distributor listing cover the order quantity (after minimum order and package multiple)?' })),
      el('label', { class: 'row', for: 'short-only' }, toggle, 'Show shortages only')),
    out));
  toggle.addEventListener('change', () => {
    const qs = new URLSearchParams(location.search);
    if (toggle.checked) qs.set('short', '1'); else qs.delete('short');
    history.replaceState(null, '', `${location.pathname}?${qs}`);
    clear(body); renderAudit(body);
  });
  try {
    const data = await api('GET', `/api/boms/${bomId}/audit${shortOnly ? '?shortageOnly=true' : ''}`);
    const s = data.summary;
    const stats = el('div', { class: 'stats' },
      stat(shortOnly ? 'Lines with issues' : 'Lines checked', s.lines),
      stat('Short', s.short), stat('No offers', s.noOffers), stat('Confirm stock', s.confirmStock));
    if (!data.lines.length) {
      clear(out).append(stats, el('div', { class: 'empty', text: shortOnly ? 'No shortages. Every line can be filled from a single listing.' : 'This BOM has no catalogue lines to audit.' }));
      return;
    }
    clear(out).append(stats, el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
      el('caption', { class: 'sr-only', text: 'Stock audit results' }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', text: 'Part' }), el('th', { scope: 'col', text: 'Status' }),
        el('th', { scope: 'col', class: 'num', text: 'Required' }), el('th', { scope: 'col', class: 'num', text: 'Best single stock' }),
        el('th', { scope: 'col', class: 'num', text: 'Eligible offers' }), el('th', { scope: 'col', class: 'num', text: 'Short' }),
        el('th', { scope: 'col', class: 'actions', text: '' }))),
      el('tbody', {}, data.lines.map((l) => el('tr', {},
        partCell(l, el('div', { class: 'mpn', text: l.mpn }), el('div', { class: 'sub', text: `${l.manufacturer} · ${l.name}` })),
        el('td', {}, statusBadge(l.status, l.short)),
        el('td', { class: 'num', text: fmtInt(l.required) }),
        el('td', { class: 'num', text: l.bestStock === null ? '—' : fmtInt(l.bestStock) }),
        el('td', { class: 'num', text: `${fmtInt(l.eligibleOffers)} of ${fmtInt(l.offerCount)}` }),
        el('td', { class: 'num', text: l.short ? fmtInt(l.short) : '—' }),
        el('td', { class: 'actions' },
          l.status === 'short' || l.status === 'no_offers'
            ? el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Find substitutes',
              onclick: () => { const line = auditLine(l); if (line) openSubstitutes(line); } }) : null,
          el('button', { class: 'btn btn-sm', type: 'button', text: 'Compare offers',
            onclick: () => { const line = auditLine(l); if (line) openCompare(line); } }))))))));
  } catch (err) { clear(out).append(el('div', { class: 'form-error', role: 'alert', text: err.message })); }
}

const auditLine = (l) => ws.lines.find((x) => x.kind === 'catalogue' && x.manufacturer === l.manufacturer && x.mpn === l.mpn);

const stat = (label, value) => el('div', { class: 'stat' }, el('div', { class: 'stat-value', text: fmtInt(value) }), el('div', { class: 'stat-label', text: label }));

// ---------------------------------------------------------------- Share dialog (owner)
async function openShare() {
  const people = el('div', { 'aria-live': 'polite' }, el('p', { class: 'muted', text: 'Loading…' }));
  const link = el('div', { 'aria-live': 'polite' });
  const grant = el('form', { class: 'row', novalidate: true },
    el('div', { class: 'field' }, el('label', { for: 'g-email', text: 'Teammate email' }),
      el('input', { id: 'g-email', name: 'email', type: 'email', required: true, autocomplete: 'off', placeholder: 'name@example.com' })),
    el('div', { class: 'field' }, el('label', { for: 'g-role', text: 'Role' }),
      el('select', { id: 'g-role', name: 'role' }, el('option', { value: 'viewer', text: 'Viewer' }), el('option', { value: 'editor', text: 'Editor' }))),
    el('div', { class: 'field' }, el('span', { class: 'label', 'aria-hidden': 'true', text: ' ' }), el('button', { class: 'btn btn-primary', type: 'submit', text: 'Give access' })));
  dialog(`Share “${ws.name}”`, [
    el('section', { class: 'stack' }, el('h3', { text: 'People with access' }),
      el('p', { class: 'muted small', text: 'Teammates need a Part Sourcer account. Viewers can read the live BOM; Editors can change lines, quantities and chosen offers. Only you can share or publish.' }),
      grant, people),
    el('hr'),
    el('section', { class: 'stack' }, el('h3', { text: 'Link access' }), link),
  ]);

  const workspaceUrl = `${location.origin}/app/boms/${bomId}`;
  async function loadPeople() {
    try {
      const data = await api('GET', `/api/boms/${bomId}/access`);
      clear(people).append(el('table', { class: 'table' }, el('tbody', {},
        el('tr', {}, el('td', {}, el('strong', { text: data.owner.name }), el('div', { class: 'muted small', text: data.owner.email })), el('td', { text: 'Owner' }), el('td')),
        data.people.map((p) => {
          const sel = el('select', { 'aria-label': `Role for ${p.email}` }, el('option', { value: 'viewer', text: 'Viewer', selected: p.role === 'viewer' }), el('option', { value: 'editor', text: 'Editor', selected: p.role === 'editor' }));
          sel.addEventListener('change', async () => {
            try { await api('PUT', `/api/boms/${bomId}/access`, { email: p.email, role: sel.value }); toast(`${p.name} is now ${sel.value === 'editor' ? 'an Editor' : 'a Viewer'}`, 'success'); }
            catch (err) { toast(err.message, 'error'); loadPeople(); }
          });
          return el('tr', {}, el('td', {}, el('strong', { text: p.name }), el('div', { class: 'muted small', text: p.email })), el('td', {}, sel),
            el('td', { class: 'actions' }, el('button', { class: 'btn btn-sm btn-quiet btn-danger', type: 'button', text: 'Remove', onclick: async () => {
              try { await api('DELETE', `/api/boms/${bomId}/access/${encodeURIComponent(p.accountId)}`); toast(`Removed ${p.name}'s access`, 'success'); loadPeople(); }
              catch (err) { toast(err.message, 'error'); }
            } })));
        }))),
      el('div', { class: 'row' }, el('input', { type: 'text', readonly: true, value: workspaceUrl, 'aria-label': 'Workspace link', class: 'mono' }),
        el('button', { class: 'btn btn-sm', type: 'button', text: 'Copy workspace link', onclick: () => copyText(workspaceUrl) })),
      el('p', { class: 'muted small', text: 'Send this link in your team chat. Only people listed above can open it.' }));
    } catch (err) { clear(people).append(el('div', { class: 'form-error', text: err.message })); }
  }
  grant.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFieldErrors(grant, null); formError(grant, null);
    const email = grant.elements.email.value.trim();
    try {
      await api('PUT', `/api/boms/${bomId}/access`, { email, role: grant.elements.role.value });
      toast(`Shared with ${email}`, 'success');
      grant.reset();
      loadPeople();
    } catch (err) { if (err.fields) showFieldErrors(grant, err); else formError(grant, err.message); }
  });

  async function loadLink() {
    let data;
    try { data = await api('GET', `/api/boms/${bomId}/publication`); }
    catch (err) { clear(link).append(el('div', { class: 'form-error', text: err.message })); return; }
    const pub = data.publication;
    const current = pub ? pub.visibility : 'restricted';
    const form = el('form', { novalidate: true, class: 'stack' },
      el('fieldset', { class: 'stack' }, el('legend', { class: 'sr-only', text: 'Who can open the published snapshot' }),
        radio('visibility', 'restricted', 'Restricted', 'Only you and the people above. No public link.', current),
        radio('visibility', 'link', 'Anyone with the link', 'Guests can open a read-only snapshot without signing in.', current),
        radio('visibility', 'marketplace', 'List in Marketplace', 'The snapshot is also discoverable in the Marketplace gallery.', current)),
      el('div', { class: 'stack', id: 'pub-fields' },
        el('div', { class: 'field' }, el('label', { for: 'p-title', text: 'Title' }), el('input', { id: 'p-title', name: 'title', type: 'text', maxlength: 100, value: pub?.title || ws.name })),
        el('div', { class: 'field' }, el('label', { for: 'p-desc', text: 'Short description' }), el('textarea', { id: 'p-desc', name: 'description', maxlength: 1000, rows: 3, text: pub?.description || '' })),
        el('div', { class: 'field' }, el('label', { for: 'p-cat', text: 'Category' }),
          el('select', { id: 'p-cat', name: 'category' }, data.categories.map((c) => el('option', { value: c, text: c, selected: (pub?.category || 'Other') === c })))),
        el('label', { class: 'row' }, el('input', { type: 'checkbox', name: 'includeSuppliers', checked: Boolean(pub?.includeSuppliers) }), 'Include chosen supplier links in the public snapshot'),
        el('p', { class: 'muted small', text: 'The public snapshot shows title, description, category, part numbers and quantities. Edits to the live BOM appear publicly only when you click Update snapshot.' })),
      pub ? el('div', { class: 'row' }, el('input', { type: 'text', readonly: true, class: 'mono', value: `${location.origin}/p/${pub.token}`, 'aria-label': 'Public link' }),
        el('button', { class: 'btn btn-sm', type: 'button', text: 'Copy public link', onclick: () => copyText(`${location.origin}/p/${pub.token}`) }),
        el('a', { class: 'btn btn-sm btn-quiet', href: `/p/${pub.token}`, target: '_blank', rel: 'noopener', text: 'Open' })) : null,
      pub ? el('p', { class: 'muted small', text: `Snapshot of ${pub.partCount} parts, published ${String(pub.publishedAt).slice(0, 16)}.` }) : null,
      el('div', { class: 'row' }, el('button', { class: 'btn btn-primary', type: 'submit', text: pub ? 'Update snapshot' : 'Save link access' })));
    const fields = form.querySelector('#pub-fields');
    const sync = () => { fields.hidden = form.elements.visibility.value === 'restricted'; };
    form.addEventListener('change', sync); sync();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showFieldErrors(form, null); formError(form, null);
      const f = form.elements;
      try {
        if (f.visibility.value === 'restricted') {
          if (pub) { await api('DELETE', `/api/boms/${bomId}/publication`); toast('Link access is now Restricted. The old public link no longer works.', 'success'); }
        } else {
          await api('PUT', `/api/boms/${bomId}/publication`, {
            visibility: f.visibility.value, title: f.title.value, description: f.description.value,
            category: f.category.value, includeSuppliers: f.includeSuppliers.checked,
          });
          toast(f.visibility.value === 'marketplace' ? 'Published to the Marketplace' : 'Public link is ready', 'success');
        }
        await reload();
        loadLink();
      } catch (err) { if (err.fields) showFieldErrors(form, err); else formError(form, err.message); }
    });
    clear(link).append(form);
  }
  loadPeople();
  loadLink();
}

function radio(name, value, label, hint, current) {
  const id = `${name}-${value}`;
  return el('label', { class: 'row', for: id }, el('input', { type: 'radio', id, name, value, checked: current === value }),
    el('span', {}, el('strong', { text: label }), el('span', { class: 'muted small', text: ` ${hint}` })));
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Link copied', 'success'); }
  catch { toast('Copy failed. Select the link and copy it manually.', 'error'); }
}

// ---------------------------------------------------------------- deep links from the review panel
function highlightHash() {
  if (!location.hash.startsWith('#line-')) return;
  const row = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!row) return;
  document.querySelectorAll('tr.is-target').forEach((r) => r.classList.remove('is-target'));
  row.classList.add('is-target');
  row.scrollIntoView({ block: 'center' });
}

document.addEventListener('click', (e) => {
  const cmp = e.target.closest('[data-compare-line-id]');
  if (cmp && ws) {
    const line = ws.lines.find((l) => l.id === cmp.dataset.compareLineId);
    if (line?.kind === 'catalogue') { e.preventDefault(); openCompare(line); }
    return;
  }
  const a = e.target.closest('a[data-line-id]');
  if (a && ws) {
    e.preventDefault();
    history.replaceState(null, '', `${location.pathname}#line-${a.dataset.lineId}`);
    if (activeTab !== 'lines') switchTab('lines'); else highlightHash();
  }
});
window.addEventListener('hashchange', highlightHash);

if (await load()) render();
