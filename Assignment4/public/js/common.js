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
  const life = kind === 'error' ? 7000 : 4000;
  const glyph = { error: 'alert', success: 'check' }[kind] || 'info';
  const t = el('div', { class: `toast toast-${kind}` }, icon(glyph), el('span', { text: message }));
  toastBox.append(t);
  setTimeout(() => {
    if (reducedMotion()) { t.remove(); return; }
    t.classList.add('is-leaving');
    t.addEventListener('animationend', () => t.remove(), { once: true });
  }, life);
}

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const ICONS = {
  check: 'M20 6 9 17l-5-5',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  info: 'M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
  sun: 'M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4 7 17M17 7l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8',
  layers: 'm12 2 10 5-10 5L2 7l10-5ZM2 17l10 5 10-5M2 12l10 5 10-5',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  store: 'M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  cpu: 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM9 9h6v6H9z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  scale: 'M12 3v18M5 7h14M5 7l-3 7a4 4 0 0 0 6 0L5 7ZM19 7l-3 7a4 4 0 0 0 6 0l-3-7ZM8 21h8',
  gauge: 'M12 14l4-4M3.3 19a10 10 0 1 1 17.4 0',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  clock: 'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
  cart: 'M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6M10 21h.01M17 21h.01',
};
/** Inline SVG icon (stroke style). Decorative unless a label is given. */
export function icon(name, label) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'icon');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name] || ICONS.info);
  svg.append(path);
  return svg;
}

export function brandMark() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); svg.append(n); return n; };
  add('rect', { x: 6.5, y: 6.5, width: 11, height: 11, rx: 2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 });
  add('rect', { x: 10, y: 10, width: 4, height: 4, rx: .8, fill: 'currentColor' });
  const pins = (cls, d) => add('path', { class: `pin ${cls}`, d, stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round' });
  pins('pin-l', 'M3.5 9.5h3M3.5 14.5h3');
  pins('pin-r', 'M17.5 9.5h3M17.5 14.5h3');
  pins('pin-t', 'M9.5 3.5v3M14.5 3.5v3');
  pins('pin-b', 'M9.5 17.5v3M14.5 17.5v3');
  return svg;
}

/** Fade/slide elements in as they scroll into view. */
export function reveal(nodes) {
  const list = [...nodes];
  if (reducedMotion() || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
  }, { threshold: 0.12 });
  list.forEach((n, i) => { n.classList.add('reveal'); n.style.setProperty('--i', String(i % 6)); io.observe(n); });
}

/** Play entrance motion on a container once (for re-rendered views). */
export function playEnter(node) {
  if (reducedMotion() || !node) return;
  node.classList.remove('enter');
  void node.offsetWidth;
  node.classList.add('enter');
  clearTimeout(node._enterTimer);
  node._enterTimer = setTimeout(() => node.classList.remove('enter'), 900);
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

function themeToggle() {
  const btn = el('button', { class: 'theme-toggle', type: 'button' });
  const paint = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.title = btn.getAttribute('aria-label');
    clear(btn).append(icon(dark ? 'sun' : 'moon'));
  };
  btn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('ps-theme', next); } catch { /* storage blocked */ }
    paint();
  });
  paint();
  return btn;
}

const initials = (s) => String(s || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/** Render the top navigation into #topbar. active: 'boms' | 'parts' | 'marketplace' | 'home' */
export function renderTopbar(user, active) {
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const link = (href, label, key, ic) => el('a', { href, 'aria-current': active === key ? 'page' : null }, icon(ic), label);
  const nav = user
    ? [link('/app', 'My BOMs', 'boms', 'layers'), link('/app/parts', 'Parts', 'parts', 'cpu'), link('/marketplace', 'Marketplace', 'marketplace', 'store'),
        link('/app/cart', 'Cart', 'cart', 'cart')]
    : [link('/marketplace', 'Browse Marketplace', 'marketplace', 'store')];
  const right = user
    ? [themeToggle(),
        el('span', { class: 'user-chip', title: user.email }, el('span', { class: 'avatar', 'aria-hidden': 'true', text: initials(user.name || user.email) }), el('span', { class: 'user-name', text: user.name || user.email })),
        el('button', { class: 'btn btn-quiet btn-sm', type: 'button', text: 'Sign out', onclick: signOut })]
    : [themeToggle(), el('a', { class: 'btn btn-primary btn-sm', href: `/sign-in?next=${encodeURIComponent(location.pathname)}`, text: 'Sign in' })];
  clear(bar).append(el('div', { class: 'topbar-inner' },
    el('a', { class: 'brand', href: user ? '/app' : '/' }, el('span', { class: 'brand-mark' }, brandMark()), 'Part Sourcer'),
    el('nav', { class: 'nav', 'aria-label': 'Main' }, nav),
    el('div', { class: 'nav-right' }, right)));
  if (user) refreshCartBadge();
  if (user && !document.body.dataset.noAssistant) {
    import('/js/chat-widget.js?v=20261207g').then((m) => m.mountAssistant()).catch(() => { /* optional */ });
  }
  if (!bar.dataset.scrollWatch) {
    bar.dataset.scrollWatch = '1';
    const onScroll = () => bar.classList.toggle('is-scrolled', window.scrollY > 4);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }
}

/** Update the top bar Cart link's line-count badge (best effort). */
export async function refreshCartBadge(count) {
  const linkEl = document.querySelector('#topbar a[href="/app/cart"]');
  if (!linkEl) return;
  if (count === undefined) {
    try { count = (await api('GET', '/api/cart/count')).lineCount; } catch { return; }
  }
  linkEl.querySelector('.nav-count')?.remove();
  linkEl.removeAttribute('aria-label');
  if (count > 0) {
    linkEl.append(el('span', { class: 'nav-count', 'aria-hidden': 'true', text: count > 99 ? '99+' : String(count) }));
    linkEl.setAttribute('aria-label', `Cart, ${count} ${count === 1 ? 'item' : 'items'}`);
  }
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
