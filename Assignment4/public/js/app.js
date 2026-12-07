// My BOMs (/app) and Parts catalogue (/app/parts)
import { api, el, clear, toast, requireSignIn, renderTopbar, showFieldErrors, formError, fmtInt, money, playEnter } from '/js/common.js?v=20261207g';
import { partCell } from '/js/part-icon.js?v=20261207g';
import { ratingButton } from '/js/reviews.js?v=20261207g';

const main = document.getElementById('main');
const isParts = location.pathname === '/app/parts';
const user = await requireSignIn();
renderTopbar(user, isParts ? 'parts' : 'boms');
main.removeAttribute('aria-busy');
if (isParts) renderParts(); else renderBoms();

// ---------------------------------------------------------------- My BOMs
async function renderBoms() {
  document.title = 'My BOMs · Part Sourcer';
  const form = el('form', { class: 'row', novalidate: true },
    el('div', { class: 'field field-grow' },
      el('label', { for: 'new-name', class: 'sr-only', text: 'New BOM name' }),
      el('input', { id: 'new-name', name: 'name', type: 'text', maxlength: 100, required: true, placeholder: 'New BOM name, e.g. Rover drive board' })),
    el('div', { class: 'field' }, el('button', { class: 'btn btn-primary', type: 'submit', text: 'Create BOM' })));
  const owned = el('section', { 'aria-labelledby': 'owned-h' });
  const shared = el('section', { 'aria-labelledby': 'shared-h' });

  clear(main).append(
    el('div', { class: 'page-header' },
      el('div', {}, el('h1', { text: 'My BOMs' }), el('p', { text: 'Create a parts list, copy one from the Marketplace, or open a BOM a teammate shared with you.' })),
      el('a', { class: 'btn', href: '/marketplace', text: 'Browse Marketplace' })),
    el('div', { class: 'sections' },
      el('div', { class: 'panel stack' }, el('h2', { class: 'h3', text: 'New BOM' }), form),
      owned, shared));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(form, null); showFieldErrors(form, null);
    const btn = form.querySelector('button');
    const name = form.elements.name.value.trim();
    if (!name) { showFieldErrors(form, { fields: { name: 'Enter a name for the BOM.' } }); return; }
    btn.disabled = true;
    try {
      const { bomId } = await api('POST', '/api/boms', { name });
      location.href = `/app/boms/${bomId}`;
    } catch (err) {
      btn.disabled = false;
      if (err.fields) showFieldErrors(form, err); else formError(form, err.message);
    }
  });

  owned.append(el('p', { class: 'muted', text: 'Loading your BOMs…' }));
  try {
    const data = await api('GET', '/api/boms');
    clear(owned).append(el('h2', { id: 'owned-h', text: `Owned by you (${data.owned.length})` }),
      data.owned.length ? bomTable(data.owned, false)
        : el('div', { class: 'empty' }, 'You have no BOMs yet. Create one above or ', el('a', { href: '/marketplace', text: 'copy a project from the Marketplace' }), '.'));
    clear(shared).append(el('h2', { id: 'shared-h', text: `Shared with me (${data.sharedWithMe.length})` }),
      data.sharedWithMe.length ? bomTable(data.sharedWithMe, true)
        : el('div', { class: 'empty', text: 'When a teammate gives you Viewer or Editor access to a BOM, it appears here.' }));
    playEnter(main);
  } catch (err) {
    clear(owned).append(el('div', { class: 'form-error', role: 'alert', text: err.message }),
      el('button', { class: 'btn', type: 'button', text: 'Retry', onclick: renderBoms }));
  }
}

const VIS = { restricted: ['badge', 'Private'], link: ['badge badge-accent', 'Link'], marketplace: ['badge badge-ok', 'Marketplace'] };

function bomTable(rows, isShared) {
  return el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', text: 'Name' }),
      isShared ? el('th', { scope: 'col', text: 'Owner' }) : el('th', { scope: 'col', text: 'Sharing' }),
      el('th', { scope: 'col', text: 'Your role' }),
      el('th', { scope: 'col', class: 'num', text: 'Parts' }),
      el('th', { scope: 'col', class: 'hide-sm', text: 'Updated' }))),
    el('tbody', {}, rows.map((b) => el('tr', {},
      el('td', {}, el('a', { href: `/app/boms/${b.id}`, text: b.name }),
        b.draftCount ? el('span', { class: 'badge badge-warn', text: `${b.draftCount} to resolve` }) : null),
      isShared ? el('td', { text: b.ownerName || '' }) : el('td', {}, el('span', { class: VIS[b.visibility][0], text: VIS[b.visibility][1] })),
      el('td', {}, el('span', { class: 'badge', text: b.role[0].toUpperCase() + b.role.slice(1) })),
      el('td', { class: 'num', text: fmtInt(b.lineCount) }),
      el('td', { class: 'hide-sm muted', text: (b.updatedAt || '').slice(0, 16) }))))));
}

// ---------------------------------------------------------------- Parts
async function renderParts() {
  document.title = 'Parts · Part Sourcer';
  const params = new URLSearchParams(location.search);
  const form = el('form', { class: 'row', role: 'search' },
    el('label', { for: 'q', class: 'sr-only', text: 'Search parts' }),
    el('input', { id: 'q', name: 'q', type: 'search', value: params.get('q') || '', placeholder: 'Part name, MPN or manufacturer', maxlength: 100 }),
    el('label', { for: 'cat', class: 'sr-only', text: 'Category' }),
    el('select', { id: 'cat', name: 'category' }, el('option', { value: '', text: 'All categories' })),
    el('button', { class: 'btn btn-primary', type: 'submit', text: 'Search' }));
  const results = el('div', { 'aria-live': 'polite' });
  clear(main).append(
    el('div', { class: 'page-header' }, el('div', {}, el('h1', { text: 'Parts catalogue' }),
      el('p', { text: 'Search the catalogue and compare distributor offers at the quantity you need. Verified parts carry DigiKey and Mouser Canada links.' }))),
    el('div', { class: 'panel stack' }, form, results));

  api('GET', '/api/parts/categories').then(({ categories }) => {
    for (const c of categories) form.elements.category.append(el('option', { value: c.category, text: `${c.category} (${c.count})`, selected: c.category === params.get('category') }));
  }).catch(() => {});

  async function run() {
    const q = form.elements.q.value.trim();
    const category = form.elements.category.value;
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (category) qs.set('category', category);
    history.replaceState(null, '', `/app/parts${qs.toString() ? `?${qs}` : ''}`);
    if (!q && !category) {
      clear(results).append(el('p', { class: 'muted', text: 'Try “STM32”, “regulator” or “RC0603”.' }));
      return;
    }
    clear(results).append(el('p', { class: 'muted', text: 'Searching…' }));
    try {
      const page = await api('GET', `/api/parts?${qs}`);
      clear(results).append(partsTable(page.parts, { hasMore: page.hasMore, qs }));
    } catch (err) {
      clear(results).append(el('div', { class: 'form-error', role: 'alert', text: err.message }));
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  run();
}

function partsTable(parts, { hasMore = false, qs = null } = {}) {
  if (!parts.length) return el('div', { class: 'empty', text: 'No parts match. Check the spelling or try a part number.' });
  const detail = el('div');
  let shown = parts.length;
  const countText = (more) => `${more ? 'Showing ' : ''}${shown} part${shown === 1 ? '' : 's'}`;
  const count = el('p', { class: 'muted small', text: countText(hasMore) });
  const row = (p) => el('tr', {},
        partCell(p, el('div', { class: 'mpn', text: p.mpn }), el('div', { class: 'sub', text: `${p.manufacturer} · ${p.name}` }),
          el('div', { class: 'part-badges' }, ratingButton(p, user),
            p.verified ? el('span', { class: 'badge badge-accent', text: 'Verified listing' }) : null)),
        el('td', { class: 'hide-sm', text: p.category }),
        el('td', { class: 'num', text: fmtInt(p.offerCount) }),
        el('td', { class: 'num', text: p.fromPrice ? money(p.fromPrice) : '—' }),
        el('td', { class: 'actions' }, el('button', { class: 'btn btn-sm', type: 'button', text: 'Compare offers',
          onclick: () => showOffers(detail, p) })));
  const tbody = el('tbody', {}, parts.map(row));
  const more = el('div');
  const addMore = () => {
    const btn = el('button', { class: 'btn', type: 'button', text: 'Show more parts' });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Loading…';
      try {
        const next = new URLSearchParams(qs);
        next.set('offset', String(shown));
        const page = await api('GET', `/api/parts?${next}`);
        tbody.append(...page.parts.map(row));
        shown += page.parts.length;
        count.textContent = countText(page.hasMore);
        clear(more);
        if (page.hasMore) addMore();
      } catch {
        btn.disabled = false;
        btn.textContent = 'Show more parts';
      }
    });
    more.append(btn);
  };
  if (hasMore && qs) addMore();
  return el('div', { class: 'stack' }, count,
    el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
      el('thead', {}, el('tr', {}, el('th', { text: 'Part' }), el('th', { class: 'hide-sm', text: 'Category' }),
        el('th', { class: 'num', text: 'Offers' }), el('th', { class: 'num', text: 'From' }), el('th', { class: 'actions', text: '' }))),
      tbody)), more, detail);
}

async function showOffers(box, part) {
  const qtyForm = el('form', { class: 'row' },
    el('label', { for: 'oq', text: 'Quantity' }),
    el('input', { id: 'oq', name: 'quantity', type: 'number', min: 1, value: 10, class: 'qty-input' }),
    el('button', { class: 'btn', type: 'submit', text: 'Update' }));
  const out = el('div', { 'aria-live': 'polite' });
  clear(box).append(el('div', { class: 'panel stack' }, el('div', { class: 'row' }, el('h2', { text: `${part.manufacturer} ${part.mpn}` }), ratingButton(part, user)), qtyForm, out));
  const load = async () => {
    try {
      const data = await api('GET', `/api/offers?${new URLSearchParams({ manufacturer: part.manufacturer, mpn: part.mpn, quantity: qtyForm.elements.quantity.value })}`);
      const { renderOffers } = await import('/js/offers.js?v=20261207g');
      clear(out).append(renderOffers(data, { cart: true }));
    } catch (err) { clear(out).append(el('div', { class: 'form-error', role: 'alert', text: err.message })); }
  };
  qtyForm.addEventListener('submit', (e) => { e.preventDefault(); load(); });
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  load();
}
export { toast };
