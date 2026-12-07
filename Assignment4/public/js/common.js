// Shared browser helpers: API calls, DOM building, top bar, toasts.
// Text always goes in through textContent; no innerHTML with data.

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || `Request failed (${status}).`);
    this.status = status;
    this.code = body?.code;
    this.fields = body?.fields;
    this.body = body;
  }
}

/** JSON API call. Throws ApiError with status, code, fields and the parsed body. */
export async function api(method, path, body) {
  const opts = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError(0, { code: 'network', message: 'Could not reach the server. Check your connection and try again.' });
  }
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError(res.status, data || { message: `Request failed (${res.status}).` });
  return data;
}

/** Build an element: el('a', { href, class, text, dataset: {...} }, ...children) */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

let toastBox;
export function toast(message, kind = 'info') {
  if (!toastBox) { toastBox = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = el('div', { class: `toast toast-${kind}`, text: message });
  toastBox.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 4000);
}

export function money(value, currency = 'CAD') {
  if (value === null || value === undefined) return '—';
  return `${Number(value).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}
export const fmtInt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-CA'));

export async function getMe() {
  try { return (await api('GET', '/api/me')).user; } catch { return null; }
}

/** Redirect to sign-in (returning here afterwards) when signed out. */
export async function requireSignIn() {
  const user = await getMe();
  if (!user) {
    location.replace(`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new Error('redirecting');
  }
  return user;
}

export async function signOut() {
  try { await api('POST', '/api/auth/sign-out', {}); } catch { /* already signed out */ }
  location.href = '/';
}

/** Render the top navigation into #topbar. active: 'boms' | 'parts' | 'marketplace' | 'home' */
export function renderTopbar(user, active) {
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const link = (href, label, key) => el('a', { href, text: label, 'aria-current': active === key ? 'page' : null });
  const nav = user
    ? [link('/app', 'My BOMs', 'boms'), link('/app/parts', 'Parts', 'parts'), link('/marketplace', 'Marketplace', 'marketplace')]
    : [link('/marketplace', 'Browse Marketplace', 'marketplace')];
  const right = user
    ? [el('span', { class: 'user-chip', text: user.name || user.email, title: user.email }),
        el('button', { class: 'btn btn-quiet btn-sm', type: 'button', text: 'Sign out', onclick: signOut })]
    : [el('a', { class: 'btn btn-primary btn-sm', href: `/sign-in?next=${encodeURIComponent(location.pathname)}`, text: 'Sign in' })];
  clear(bar).append(el('div', { class: 'topbar-inner' },
    el('a', { class: 'brand', href: user ? '/app' : '/' }, el('span', { class: 'brand-mark', text: 'PS', 'aria-hidden': 'true' }), 'Part Sourcer'),
    el('nav', { class: 'nav', 'aria-label': 'Main' }, nav),
    el('div', { class: 'nav-right' }, right)));
}

/** Show field errors from an ApiError on a form whose inputs have name attributes. */
export function showFieldErrors(form, err) {
  form.querySelectorAll('.field-error').forEach((n) => n.remove());
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  for (const [name, msg] of Object.entries(err?.fields || {})) {
    const input = form.querySelector(`[name="${CSS.escape(name)}"]`);
    if (!input) continue;
    input.setAttribute('aria-invalid', 'true');
    const id = `${input.id || name}-error`;
    input.setAttribute('aria-describedby', id);
    input.closest('.field')?.append(el('div', { class: 'field-error', id, text: msg }));
  }
}

export function formError(form, message) {
  let box = form.querySelector('.form-error');
  if (!message) { box?.remove(); return; }
  if (!box) { box = el('div', { class: 'form-error', role: 'alert' }); form.prepend(box); }
  box.textContent = message;
}

export const statusBadge = (status, short) => {
  switch (status) {
    case 'ok': return el('span', { class: 'badge badge-ok', text: 'In stock' });
    case 'short': return el('span', { class: 'badge badge-bad', text: short > 0 ? `${fmtInt(short)} short` : 'Pack exceeds stock' });
    case 'no_offers': return el('span', { class: 'badge badge-bad', text: 'No offers' });
    case 'confirm_stock': return el('span', { class: 'badge badge-warn', text: 'Confirm stock' });
    default: return el('span', { class: 'badge', text: status });
  }
};
