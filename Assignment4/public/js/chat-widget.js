// Corner assistant on signed-in pages. Scoped to the open BOM when there is
// one; otherwise the engineer picks a BOM or asks about the parts catalogue.
// Every request goes through the same server routes, access checks and limits
// as the Ask tab.
import { el, api, toast } from '/js/common.js?v=20261207f';
import { createChat } from '/js/chat-core.js?v=20261207f';

const CATALOGUE = '';
const CATALOGUE_SUGGESTIONS = [
  'Find a 3.3 V LDO that can supply 500 mA',
  'Which distributor is cheapest for 100 × 10k 0603 resistors?',
  'Suggest an in-stock CAN transceiver',
];
const BOM_SUGGESTIONS = [
  'What is driving the cost of this BOM?',
  'Which lines are at risk on stock?',
  'Which lines still need a chosen offer?',
];
const SCOPE_KEY = 'ps-assistant-scope';

const svg = (d) => {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  for (const path of d) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', path);
    s.append(p);
  }
  return s;
};
const ICON_CHAT = ['M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12Z', 'M8.5 12h.01M12 12h.01M15.5 12h.01'];
const ICON_CLOSE = ['M6 6l12 12M18 6 6 18'];

function currentBomId() {
  const m = location.pathname.match(/^\/app\/boms\/([A-Za-z0-9_-]+)\/?$/);
  return m ? m[1] : null;
}

export async function mountAssistant() {
  if (document.getElementById('assistant-launcher')) return;
  const pageBom = currentBomId();
  let boms = [];
  let scope = pageBom || sessionStorage.getItem(SCOPE_KEY) || CATALOGUE;

  const select = el('select', { id: 'assistant-scope', class: 'assistant-scope' }, el('option', { value: CATALOGUE, text: 'Parts catalogue' }));
  const scopeLabel = el('label', { for: 'assistant-scope', class: 'sr-only', text: 'Ask about' });
  const closeBtn = el('button', { type: 'button', class: 'assistant-close', 'aria-label': 'Close assistant' }, svg(ICON_CLOSE));

  const scopeConfig = (id) => (id
    ? {
      endpoint: `/api/boms/${encodeURIComponent(id)}/assistant`, storeKey: `ps-ask-${id}`, suggestions: BOM_SUGGESTIONS,
      placeholder: 'Ask about cost, stock, offers or substitutes…', thinking: 'Looking at your BOM…',
      onLine: (lineId) => {
        if (id === currentBomId()) {
          window.dispatchEvent(new CustomEvent('ps:go-line', { detail: { lineId } }));
        } else {
          location.href = `/app/boms/${encodeURIComponent(id)}#line-${encodeURIComponent(lineId)}`;
        }
      },
    }
    : {
      endpoint: '/api/assistant', storeKey: 'ps-ask-catalogue', suggestions: CATALOGUE_SUGGESTIONS,
      placeholder: 'Ask about parts, prices or stock…', thinking: 'Searching the catalogue…', onLine: null,
    });

  const chat = createChat({ id: 'assistant', api, toast, ...scopeConfig(scope) });

  const panel = el('section', { id: 'assistant-panel', class: 'assistant-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'assistant-title', hidden: true },
    el('header', { class: 'assistant-head' },
      el('div', { class: 'assistant-title-row' },
        el('span', { class: 'assistant-mark', 'aria-hidden': 'true' }, svg(ICON_CHAT)),
        el('h2', { id: 'assistant-title', text: 'Assistant' }),
        el('span', { class: 'spacer' }),
        chat.clearBtn, closeBtn),
      el('div', { class: 'assistant-scope-row' }, el('span', { class: 'muted small', 'aria-hidden': 'true', text: 'Ask about' }), scopeLabel, select)),
    chat.log, chat.form);

  const launcher = el('button', {
    id: 'assistant-launcher', type: 'button', class: 'assistant-launcher',
    'aria-label': 'Open assistant', 'aria-expanded': 'false', 'aria-controls': 'assistant-panel',
  }, svg(ICON_CHAT));

  document.body.append(panel, launcher);

  let open = false;
  let hideTimer;
  function setOpen(next, { focus = true } = {}) {
    if (next === open) return;
    open = next;
    clearTimeout(hideTimer);
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Close assistant' : 'Open assistant');
    launcher.classList.toggle('is-open', open);
    if (open) {
      panel.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.add('is-open')));
      if (focus) setTimeout(() => chat.focus(), 60);
    } else {
      panel.classList.remove('is-open');
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      hideTimer = setTimeout(() => { panel.hidden = true; }, reduce ? 0 : 200);
      if (focus) launcher.focus();
    }
  }

  launcher.addEventListener('click', () => setOpen(!open));
  closeBtn.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open && (panel.contains(document.activeElement) || document.activeElement === launcher)) {
      e.preventDefault();
      setOpen(false);
    }
  });
  select.addEventListener('change', () => {
    scope = select.value;
    if (!pageBom) { try { sessionStorage.setItem(SCOPE_KEY, scope); } catch { /* ignore */ } }
    chat.setScope(scopeConfig(scope));
    chat.focus();
  });

  try {
    const data = await api('GET', '/api/boms');
    boms = [...data.owned, ...data.sharedWithMe];
    const group = (label, list) => (list.length
      ? el('optgroup', { label }, list.map((b) => el('option', { value: b.id, text: b.name })))
      : null);
    select.append(...[group('Your BOMs', data.owned), group('Shared with you', data.sharedWithMe)].filter(Boolean));
  } catch { /* the catalogue scope still works */ }
  if (scope && !boms.some((b) => b.id === scope)) {
    // A BOM the list does not show (deleted, or access removed): fall back.
    if (!pageBom) scope = CATALOGUE;
    else select.append(el('option', { value: pageBom, text: 'This BOM' }));
  }
  select.value = scope;
  chat.setScope(scopeConfig(scope));
}
