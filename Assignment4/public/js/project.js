// Public read-only snapshot at /p/:token, with the Copy BOM flow.
import { api, el, clear, toast, getMe, renderTopbar, showFieldErrors, formError, fmtInt, icon } from '/js/common.js?v=20261207g';
import { partCell } from '/js/part-icon.js?v=20261207g';

const root = document.getElementById('project-root');
const dialog = document.getElementById('copy-dialog');
const form = document.getElementById('copy-form');
const nameInput = document.getElementById('copy-name');
const submitBtn = document.getElementById('copy-submit');

const token = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
const projectPath = `/p/${encodeURIComponent(token)}`;
const wantsCopy = new URLSearchParams(location.search).get('copy') === '1';

let user = null;
let project = null;
let pending = false;

/** Send a guest to sign in, returning to this project with the copy dialog requested. */
function goToSignIn() {
  location.assign(`/sign-in?next=${encodeURIComponent(`${projectPath}?copy=1`)}`);
}

/** Drop ?copy=1 so a reload or back navigation does not reopen the dialog. */
function clearCopyParam() {
  const p = new URLSearchParams(location.search);
  if (!p.has('copy')) return;
  p.delete('copy');
  const qs = p.toString();
  history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
}

function safeHttpUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function formatDate(value) {
  // MySQL DATETIME arrives as "YYYY-MM-DD HH:MM:SS" with no zone; show the calendar date as stored.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
}

function renderUnavailable(message) {
  document.title = 'Link unavailable · Part Sourcer';
  clear(root).append(el('section', { class: 'empty notice-page' },
    el('h1', { text: 'This link is no longer available.' }),
    el('p', { text: message || 'The owner may have made the project private.' }),
    el('a', { class: 'btn btn-primary', href: '/marketplace', text: 'Browse Marketplace' })));
}

function renderLoadError(err) {
  clear(root).append(el('div', { class: 'empty empty-error', role: 'alert' },
    el('p', { text: err.status === 0 ? err.message : 'This project could not be loaded. Try again in a moment.' }),
    el('button', { type: 'button', class: 'btn', text: 'Retry', onclick: load })));
}

function partsTable(lines) {
  if (!lines.length) return el('div', { class: 'empty', text: 'This snapshot has no parts.' });
  const hasSuppliers = lines.some((l) => l.supplier);
  const rows = lines.map((l) => {
    const href = l.supplierUrl ? safeHttpUrl(l.supplierUrl) : null;
    const supplier = !l.supplier
      ? el('span', { class: 'muted', text: '—' })
      : href
        ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: l.supplier },
          el('span', { class: 'sr-only', text: ' (opens in a new tab)' }))
        : el('span', { text: l.supplier });
    return el('tr', {},
      partCell(l,
        el('div', { class: 'mpn', text: l.mpn }),
        el('div', { class: 'sub', text: [l.manufacturer, l.name].filter(Boolean).join(' · ') })),
      el('td', { class: 'num', text: fmtInt(l.quantity) }),
      hasSuppliers ? el('td', { class: 'hide-sm' }, supplier) : null);
  });
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'table' },
      el('caption', { class: 'sr-only', text: 'Parts in this published project' }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', text: 'Part' }),
        el('th', { scope: 'col', class: 'num', text: 'Qty' }),
        hasSuppliers ? el('th', { scope: 'col', class: 'hide-sm', text: 'Supplier' }) : null)),
      el('tbody', {}, rows)));
}

const COVERS = { Robotics: 'robotics', Power: 'power', Sensors: 'sensors', Audio: 'audio', IoT: 'iot', Tools: 'tools' };
const coverSrc = (category) => `/img/market/${COVERS[category] || 'other'}.svg?v=20261207g`;

function renderProject() {
  document.title = `${project.title} · Part Sourcer`;
  const published = formatDate(project.publishedAt);
  const units = project.lines.reduce((sum, l) => sum + Number(l.quantity || 0), 0);
  const copyBtn = el('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'copy-open', onclick: startCopy }, icon('copy'), 'Copy BOM');
  clear(root).append(
    el('nav', { class: 'breadcrumb', 'aria-label': 'Breadcrumb' }, el('a', { href: '/marketplace', text: 'Marketplace' }), ' / ', project.title),
    el('div', { class: 'project-cover rise' }, el('img', { src: coverSrc(project.category), alt: '', width: 640, height: 320 })),
    el('div', { class: 'workspace-head project-head' },
      el('div', { class: 'project-intro' },
        el('div', { class: 'row project-tags' },
          el('span', { class: 'badge badge-accent', text: project.category })),
        el('h1', { text: project.title }),
        project.description ? el('p', { class: 'project-desc', text: project.description }) : null,
        el('p', { class: 'small muted', text: published ? `Read-only snapshot published ${published}` : 'Read-only snapshot' })),
      el('div', { class: 'project-actions' },
        copyBtn,
        el('p', { class: 'small muted', text: user ? 'Makes a private BOM you own.' : 'Sign in first to make a private copy.' }))),
    el('div', { class: 'stats project-stats' },
      el('div', { class: 'stat' }, el('div', { class: 'stat-value', text: fmtInt(project.partCount) }), el('div', { class: 'stat-label', text: project.partCount === 1 ? 'Part' : 'Parts' })),
      el('div', { class: 'stat' }, el('div', { class: 'stat-value', text: fmtInt(units) }), el('div', { class: 'stat-label', text: 'Total units' }))),
    el('h2', { class: 'section-title', text: 'Parts' }),
    partsTable(project.lines));
}

function startCopy() {
  if (!user) { goToSignIn(); return; }
  openDialog();
}

function openDialog() {
  formError(form, null);
  showFieldErrors(form, {});
  nameInput.value = (project.title || '').slice(0, 100);
  if (!dialog.open) dialog.showModal();
  nameInput.focus();
  nameInput.select();
}

function setPending(on) {
  pending = on;
  submitBtn.disabled = on;
  submitBtn.textContent = on ? 'Copying…' : 'Copy BOM';
}

async function submitCopy(event) {
  event.preventDefault();
  if (pending) return;
  formError(form, null);
  const name = nameInput.value.trim();
  if (!name) { showFieldErrors(form, { fields: { name: 'Enter a name for your copy.' } }); nameInput.focus(); return; }
  if (name.length > 100) { showFieldErrors(form, { fields: { name: 'Use 100 characters or fewer.' } }); nameInput.focus(); return; }
  showFieldErrors(form, {});

  setPending(true);
  try {
    const res = await api('POST', `/api/public/projects/${encodeURIComponent(token)}/copy`, { name });
    toast(`Copied ${fmtInt(res.lineCount)} ${res.lineCount === 1 ? 'part' : 'parts'}`, 'success');
    location.href = `/app/boms/${encodeURIComponent(res.bomId)}`;
  } catch (err) {
    setPending(false);
    if (err.status === 409) {
      showFieldErrors(form, { fields: { name: err.message } });
      nameInput.focus();
      nameInput.select();
    } else if (err.status === 422) {
      if (err.fields && Object.keys(err.fields).length) showFieldErrors(form, err);
      else formError(form, err.message);
      nameInput.focus();
    } else if (err.status === 404) {
      dialog.close();
      renderUnavailable(err.message.replace(/^This link is no longer available\.\s*/, ''));
    } else if (err.status === 401) {
      goToSignIn();
    } else {
      formError(form, err.status === 0 ? err.message : 'The copy could not be made. Try again in a moment.');
    }
  }
}

async function load() {
  clear(root).append(el('p', { class: 'muted', text: 'Loading project…' }));
  try {
    project = await api('GET', `/api/public/projects/${encodeURIComponent(token)}`);
  } catch (err) {
    clearCopyParam();
    if (err.status === 404) renderUnavailable();
    else renderLoadError(err);
    return;
  }
  renderProject();
  if (wantsCopy) {
    clearCopyParam();
    if (user) openDialog();
  }
}

form.addEventListener('submit', submitCopy);
document.getElementById('copy-cancel').addEventListener('click', () => { if (!pending) dialog.close(); });
dialog.addEventListener('cancel', (event) => { if (pending) event.preventDefault(); });
dialog.addEventListener('close', () => document.getElementById('copy-open')?.focus());

user = await getMe();
renderTopbar(user, 'marketplace');
await load();
