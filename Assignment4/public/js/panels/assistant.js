// Ask tab: chat with the sourcing assistant about this BOM.
// The assistant reads the BOM through the app's own queries; line citations
// come back as structured segments and render as buttons. textContent only.
import { el, clear } from '/js/common.js?v=20261207e';

const SUGGESTIONS = [
  'What is driving the cost of this BOM?',
  'Which lines are at risk on stock, and what can I do?',
  'Which lines still need a chosen offer?',
  'Can I cut the number of distributors I order from?',
];
const MAX_QUESTION = 1000;
const storeKey = (bomId) => `ps-ask-${bomId}`;

function load(bomId) {
  try { return JSON.parse(sessionStorage.getItem(storeKey(bomId)) || '[]').slice(-20); } catch { return []; }
}
function save(bomId, messages) {
  try { sessionStorage.setItem(storeKey(bomId), JSON.stringify(messages.slice(-20))); } catch { /* storage full or disabled */ }
}

export function mount(container, ctx) {
  let messages = load(ctx.bomId); // { role, text, segments?, steps?, error? }
  let busy = false;

  const log = el('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const input = el('textarea', { id: 'ask-input', rows: 2, maxlength: MAX_QUESTION, placeholder: 'Ask about cost, stock, offers or substitutes…', class: 'chat-input' });
  const send = el('button', { class: 'btn btn-primary', type: 'submit', text: 'Ask' });
  const clearBtn = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', text: 'New conversation' });
  const counter = el('span', { class: 'muted small chat-counter' });
  const form = el('form', { class: 'chat-form', novalidate: true },
    el('label', { for: 'ask-input', class: 'sr-only', text: 'Question' }), input,
    el('div', { class: 'row chat-form-foot' }, counter, el('span', { class: 'spacer' }), send));

  const panel = el('section', { class: 'panel chat', 'aria-labelledby': 'ask-title' },
    el('div', { class: 'panel-header' },
      el('div', {},
        el('h2', { id: 'ask-title', text: 'Ask about this BOM' }),
        el('p', { class: 'muted small', text: 'Answers come from this BOM’s lines, live offers and stock. Click a part to jump to its line.' })),
      clearBtn),
    log, form);
  container.replaceChildren(panel);

  function lineButton(seg) {
    return el('button', { type: 'button', class: 'line-chip', text: seg.label, title: 'Show this line', onclick: () => ctx.goToLine(seg.lineId) });
  }

  function answerBody(m) {
    const body = el('div', { class: 'chat-text' });
    // Segments are text and line references; text keeps its line breaks.
    let para = el('p');
    const flush = () => { if (para.childNodes.length) body.append(para); para = el('p'); };
    for (const seg of m.segments || [{ type: 'text', text: m.text }]) {
      if (seg.type === 'line') { para.append(lineButton(seg)); continue; }
      const parts = String(seg.text).split('\n');
      parts.forEach((part, i) => {
        if (i > 0) {
          flush();
          if (part.startsWith('- ')) { para.classList.add('chat-bullet'); part = part.slice(2); }
        } else if (!para.childNodes.length && part.startsWith('- ')) { para.classList.add('chat-bullet'); part = part.slice(2); }
        if (part) para.append(document.createTextNode(part));
      });
    }
    flush();
    return body;
  }

  function render() {
    clear(log);
    if (!messages.length) {
      log.append(el('div', { class: 'chat-empty' },
        el('p', { class: 'muted', text: 'Try one of these:' }),
        el('div', { class: 'chat-suggestions' }, SUGGESTIONS.map((q) => el('button', {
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
        el('span', { class: 'dots', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')), 'Looking at your BOM…')));
    }
    clearBtn.hidden = !messages.length;
    log.scrollTop = log.scrollHeight;
  }

  async function ask(question) {
    const q = question.trim();
    if (!q || busy) return;
    if (q.length > MAX_QUESTION) { ctx.toast(`Keep questions under ${MAX_QUESTION} characters.`, 'error'); return; }
    const history = messages.filter((m) => !m.error).slice(-10).map((m) => ({ role: m.role, text: m.text }));
    messages.push({ role: 'user', text: q });
    busy = true; send.disabled = true; input.value = ''; updateCounter();
    render();
    try {
      const res = await ctx.api('POST', `/api/boms/${encodeURIComponent(ctx.bomId)}/assistant`, { question: q, history });
      if (res.status === 'ok') {
        const text = res.segments.map((s) => (s.type === 'line' ? s.label : s.text)).join('');
        messages.push({ role: 'assistant', text, segments: res.segments, steps: res.steps });
      } else {
        messages.push({ role: 'assistant', text: res.message, error: true });
      }
    } catch (err) {
      messages.push({ role: 'assistant', text: err.message || 'Something went wrong. Try again.', error: true });
    } finally {
      busy = false; send.disabled = false;
      save(ctx.bomId, messages);
      render();
      input.focus();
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
  clearBtn.addEventListener('click', () => { messages = []; save(ctx.bomId, messages); render(); input.focus(); });

  render();
  return { unmount() { container.replaceChildren(); } };
}
