// Ask tab: chat with the sourcing assistant about this BOM.
import { el } from '/js/common.js?v=20261207g';
import { createChat } from '/js/chat-core.js?v=20261207g';

export const BOM_SUGGESTIONS = [
  'What is driving the cost of this BOM?',
  'Which lines are at risk on stock, and what can I do?',
  'Which lines still need a chosen offer?',
  'Can I cut the number of distributors I order from?',
];

export function mount(container, ctx) {
  const chat = createChat({
    id: 'ask', api: ctx.api, toast: ctx.toast,
    endpoint: `/api/boms/${encodeURIComponent(ctx.bomId)}/assistant`,
    storeKey: `ps-ask-${ctx.bomId}`,
    suggestions: BOM_SUGGESTIONS,
    placeholder: 'Ask about cost, stock, offers or substitutes…',
    thinking: 'Looking at your BOM…',
    onLine: (lineId) => ctx.goToLine(lineId),
  });
  const panel = el('section', { class: 'panel chat', 'aria-labelledby': 'ask-title' },
    el('div', { class: 'panel-header' },
      el('div', {},
        el('h2', { id: 'ask-title', text: 'Ask about this BOM' }),
        el('p', { class: 'muted small', text: 'Answers come from this BOM’s lines, live offers and stock. Click a part to jump to its line.' })),
      chat.clearBtn),
    chat.log, chat.form);
  container.replaceChildren(panel);
  return { unmount() { chat.destroy(); container.replaceChildren(); } };
}
