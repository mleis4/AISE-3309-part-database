// Shared chat conversation used by the BOM Ask tab and the corner assistant.
// Answers arrive as segments (text and line references); line references
// render as buttons. textContent only; history lives in sessionStorage.
import { el, clear } from '/js/common.js?v=20261207f';

export const MAX_QUESTION = 1000;

function load(key) {
  try { return JSON.parse(sessionStorage.getItem(key) || '[]').slice(-20); } catch { return []; }
}
function save(key, messages, source) {
  try { sessionStorage.setItem(key, JSON.stringify(messages.slice(-20))); } catch { /* storage full or disabled */ }
  // Keep other chats on the page (Ask tab, corner assistant) on the same conversation in step.
  window.dispatchEvent(new CustomEvent('ps:chat-sync', { detail: { key, source } }));
}

/**
 * opts: { id, api, toast, endpoint, storeKey, suggestions, onLine(lineId), placeholder, thinking }
 * Returns { log, form, clearBtn, setScope({ endpoint, storeKey, suggestions, placeholder, thinking }), focus() }
 */
export function createChat(opts) {
  let scope = { ...opts };
  let messages = load(scope.storeKey);
  let busy = false;

  const log = el('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const input = el('textarea', { id: `${opts.id}-input`, rows: 2, maxlength: MAX_QUESTION, placeholder: scope.placeholder, class: 'chat-input' });
  const send = el('button', { class: 'btn btn-primary', type: 'submit', text: 'Ask' });
  const clearBtn = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', text: 'New conversation' });
  const counter = el('span', { class: 'muted small chat-counter' });
  const form = el('form', { class: 'chat-form', novalidate: true },
    el('label', { for: `${opts.id}-input`, class: 'sr-only', text: 'Question' }), input,
    el('div', { class: 'row chat-form-foot' }, counter, el('span', { class: 'spacer' }), send));

  function answerBody(m) {
    const body = el('div', { class: 'chat-text' });
    let para = el('p');
    const flush = () => { if (para.childNodes.length) body.append(para); para = el('p'); };
    for (const seg of m.segments || [{ type: 'text', text: m.text }]) {
      if (seg.type === 'line') {
        para.append(el('button', { type: 'button', class: 'line-chip', text: seg.label, title: 'Show this line', onclick: () => scope.onLine?.(seg.lineId) }));
        continue;
      }
      String(seg.text).split('\n').forEach((part, i) => {
        if (i > 0) flush();
        if (!para.childNodes.length && part.startsWith('- ')) { para.classList.add('chat-bullet'); part = part.slice(2); }
        if (part) para.append(document.createTextNode(part));
      });
    }
    flush();
    return body;
  }

  function render() {
    clear(log);
    if (!messages.length && scope.suggestions?.length) {
      log.append(el('div', { class: 'chat-empty' },
        el('p', { class: 'muted small', text: 'Try one of these:' }),
        el('div', { class: 'chat-suggestions' }, scope.suggestions.map((q) => el('button', {
          type: 'button', class: 'suggestion', text: q, onclick: () => ask(q),
        })))));
    }
    for (const m of messages) {
      if (m.role === 'user') {
        log.append(el('div', { class: 'msg msg-user' }, el('div', { class: 'bubble', text: m.text })));
      } else {
        log.append(el('div', { class: `msg msg-assistant${m.error ? ' is-error' : ''}` },
          el('div', { class: 'bubble' },
            answerBody(m),
            m.steps?.length ? el('details', { class: 'chat-steps' },
              el('summary', { text: `Checked ${m.steps.length} source${m.steps.length === 1 ? '' : 's'}` }),
              el('ul', {}, m.steps.map((s) => el('li', { text: s })))) : null)));
      }
    }
    if (busy) {
      log.append(el('div', { class: 'msg msg-assistant' }, el('div', { class: 'bubble thinking' },
        el('span', { class: 'dots', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')), scope.thinking || 'Thinking…')));
    }
    clearBtn.hidden = !messages.length;
    log.scrollTop = log.scrollHeight;
  }

  async function ask(question) {
    const q = question.trim();
    if (!q || busy) return;
    if (q.length > MAX_QUESTION) { opts.toast?.(`Keep questions under ${MAX_QUESTION} characters.`, 'error'); return; }
    const key = scope.storeKey;
    const endpoint = scope.endpoint;
    const history = messages.filter((m) => !m.error).slice(-10).map((m) => ({ role: m.role, text: m.text }));
    messages.push({ role: 'user', text: q });
    busy = true; send.disabled = true; input.value = ''; updateCounter();
    render();
    let reply;
    try {
      const res = await opts.api('POST', endpoint, { question: q, history });
      reply = res.status === 'ok'
        ? { role: 'assistant', text: res.segments.map((s) => (s.type === 'line' ? s.label : s.text)).join(''), segments: res.segments, steps: res.steps }
        : { role: 'assistant', text: res.message, error: true };
    } catch (err) {
      reply = { role: 'assistant', text: err.message || 'Something went wrong. Try again.', error: true };
    }
    busy = false; send.disabled = false;
    if (key === scope.storeKey) { messages.push(reply); save(key, messages, opts.id); render(); input.focus(); } else {
      // The scope changed while waiting: file the answer under the conversation it belongs to.
      const old = load(key); old.push({ role: 'user', text: q }, reply); save(key, old, opts.id);
    }
  }

  function updateCounter() {
    const n = input.value.length;
    counter.textContent = n > MAX_QUESTION * 0.8 ? `${n} / ${MAX_QUESTION}` : '';
  }

  input.addEventListener('input', updateCounter);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); ask(input.value); });
  clearBtn.addEventListener('click', () => { messages = []; save(scope.storeKey, messages, opts.id); render(); input.focus(); });

  const listening = new AbortController();
  window.addEventListener('ps:chat-sync', (e) => {
    if (e.detail?.source !== opts.id && e.detail?.key === scope.storeKey && !busy) { messages = load(scope.storeKey); render(); }
  }, { signal: listening.signal });

  render();
  return {
    log, form, clearBtn,
    setScope(next) {
      scope = { ...scope, ...next };
      input.placeholder = scope.placeholder || '';
      messages = load(scope.storeKey);
      if (busy) { busy = false; send.disabled = false; }
      render();
    },
    focus() { input.focus(); },
    destroy() { listening.abort(); },
  };
}
