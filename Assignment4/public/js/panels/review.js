// Review BOM panel (WP5). Mounted by the BOM workspace page.
// ctx = { bomId, role, getWorkspace(), reload(), api(method, path, body), toast(msg, kind), escape(s) }
// Plain DOM with textContent only: no innerHTML, inline handlers or style attributes (CSP).

const PRIORITIES = [
  ['', 'No priority'],
  ['lowest_cost', 'Lowest total cost'],
  ['fewest_vendors', 'Fewest distributors'],
  ['need_soon', 'Need parts soon'],
];
const SEVERITIES = [
  ['high', 'Needs action', 'badge-bad'],
  ['medium', 'Check', 'badge-warn'],
  ['low', 'Note', 'badge-ok'],
];

/** Small element helper: el('p', { className: 'muted' }, 'text', child). */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Readable name for a line id from the current workspace. */
function lineLabel(ctx, lineId) {
  const line = (ctx.getWorkspace()?.lines || []).find((l) => l.id === lineId);
  if (!line) return 'Line';
  return line.kind === 'catalogue' ? `${line.manufacturer} ${line.mpn}` : (line.label || 'Draft line');
}

function lineLink(ctx, lineId) {
  return el('a', { href: `#line-${lineId}`, dataset: { lineId } }, lineLabel(ctx, lineId));
}

function compareButton(ctx, lineId) {
  return el('button', {
    type: 'button',
    className: 'btn btn-quiet',
    dataset: { compareLineId: lineId },
    'aria-label': `Compare offers for ${lineLabel(ctx, lineId)}`,
  }, 'Compare offers');
}

function renderFacts(ctx, facts) {
  const wrap = el('section', { className: 'stack', 'aria-label': 'Stock and price checks' },
    el('h3', {}, 'Stock and price checks'),
    el('p', { className: 'muted' }, 'Calculated by the app from current catalogue stock and prices.'));
  if (!facts?.length) {
    wrap.append(el('p', { className: 'empty' }, 'No stock or price issues found.'));
    return wrap;
  }
  for (const [severity, heading, badge] of SEVERITIES) {
    const group = facts.filter((f) => f.severity === severity);
    if (!group.length) continue;
    const list = el('ul', { className: 'stack' });
    for (const f of group) {
      list.append(el('li', { className: 'row', id: `review-fact-${f.id}` },
        el('span', { className: `badge ${badge}` }, f.id),
        el('span', {}, f.text),
        f.lineId ? lineLink(ctx, f.lineId) : null));
    }
    wrap.append(el('div', { className: 'stack' },
      el('h4', {}, `${heading} (${group.length})`),
      list));
  }
  return wrap;
}

function renderFinding(ctx, finding, factsById) {
  const cited = finding.factIds.map((id) => factsById.get(id)).filter(Boolean);
  return el('li', { className: 'finding stack' },
    el('strong', {}, finding.title),
    el('p', {}, finding.action),
    finding.lineIds.length
      ? el('div', { className: 'row' },
        ...finding.lineIds.flatMap((id) => [
          lineLink(ctx, id),
          id.startsWith('c.') ? compareButton(ctx, id) : null,
        ]))
      : null,
    cited.length
      ? el('p', { className: 'muted' }, `Based on ${cited.map((f) => f.id).join(', ')}: `, cited.map((f) => f.text).join(' '))
      : null);
}

function renderAi(ctx, result) {
  const factsById = new Map((result.facts || []).map((f) => [f.id, f]));
  const when = result.generatedAt ? new Date(result.generatedAt).toLocaleString() : '';
  const section = el('section', { className: 'stack', 'aria-label': 'AI review' },
    el('div', { className: 'row' },
      el('h3', {}, 'AI review'),
      el('span', { className: 'badge' }, 'AI-generated')),
    el('p', { className: 'muted' },
      `Written by ${result.model} from the checks below${when ? ` at ${when}` : ''}. `
      + 'Verify before ordering; prices and stock come only from the app.'),
    el('p', {}, result.summary));
  if (result.findings?.length) {
    section.append(el('ol', { className: 'stack' }, result.findings.map((f) => renderFinding(ctx, f, factsById))));
  }
  return section;
}

export function mount(container, ctx) {
  const canRun = ctx.role === 'owner' || ctx.role === 'editor';
  let busy = false;
  let last = null; // { result } or { error }

  const select = el('select', { id: 'review-priority', name: 'priority' },
    PRIORITIES.map(([value, label]) => el('option', { value }, label)));
  const button = el('button', { type: 'button', className: 'btn btn-primary' }, 'Review BOM');
  const status = el('div', { className: 'stack', 'aria-live': 'polite' });
  const body = el('div', { className: 'stack' });

  const panel = el('section', { className: 'panel stack', 'aria-labelledby': 'review-title' },
    el('div', { className: 'panel-header row' },
      el('h2', { id: 'review-title' }, 'Review BOM'),
      el('p', { className: 'muted' }, 'Checks stock, packaging and price, then asks the AI reviewer to point out what to fix first.')),
    el('div', { className: 'row' },
      el('label', { className: 'field', htmlFor: 'review-priority' }, 'Priority', select),
      button),
    canRun ? null : el('p', { className: 'muted' }, 'You have view-only access. An editor or the owner can run the review.'),
    status,
    body);

  function render() {
    button.disabled = !canRun || busy;
    select.disabled = !canRun || busy;
    button.textContent = busy ? 'Reviewing…' : 'Review BOM';
    status.replaceChildren();
    body.replaceChildren();
    if (busy) {
      status.append(el('p', { className: 'muted' }, 'Checking stock and prices and preparing the review. This can take up to 20 seconds.'));
      return;
    }
    if (!last) {
      body.append(el('p', { className: 'empty' }, 'Run a review to see what needs attention before buying.'));
      return;
    }
    const { result, error } = last;
    const ws = ctx.getWorkspace();
    const revision = result?.revision ?? error?.body?.revision;
    if (ws && revision !== undefined && ws.revision !== revision) {
      status.append(el('p', { className: 'badge badge-warn' }, 'The BOM changed after this review. Run it again for current results.'));
    }
    if (error) {
      status.append(el('p', { className: 'badge badge-bad' }, error.message));
    } else if (result.status === 'ok') {
      body.append(renderAi(ctx, result));
    } else {
      status.append(el('p', { className: 'badge badge-warn' }, result.message));
    }
    const facts = result?.facts || error?.body?.facts;
    const hasLines = (ws?.lines || []).length > 0;
    if (facts && hasLines) body.append(renderFacts(ctx, facts));
  }

  async function run() {
    if (!canRun || busy) return;
    const ws = ctx.getWorkspace();
    busy = true;
    render();
    try {
      const result = await ctx.api('POST', `/api/boms/${encodeURIComponent(ctx.bomId)}/review`, {
        revision: ws?.revision,
        priority: select.value || null,
      });
      last = { result };
      if (result.status !== 'ok') ctx.toast(result.message, 'warn');
    } catch (err) {
      if (err.status === 409) {
        ctx.toast('This BOM changed. Reloading the latest version; run the review again.', 'warn');
        last = { error: { message: 'This BOM changed since you opened it. Run the review again on the latest version.' } };
        try { await ctx.reload(); } catch { /* the page shows its own reload error */ }
      } else if (err.status === 429) {
        // Facts come back in the 429 body when ctx.api exposes it as err.body.
        last = { error: { message: err.message || 'AI review limit reached. Try again later.', body: err.body } };
      } else if (err.status === 403) {
        last = { error: { message: 'You have view-only access. An editor or the owner can run the review.' } };
      } else if (err.status === 401) {
        last = { error: { message: 'Your session ended. Sign in again to run the review.' } };
      } else {
        last = { error: { message: err.message || 'The review could not run. Try again.' } };
      }
    } finally {
      busy = false;
      render();
    }
  }

  button.addEventListener('click', run);
  render();
  container.replaceChildren(panel);

  return {
    /** Re-render after the workspace reloads (updates line labels and the stale-review note). */
    refresh: render,
    destroy() { button.removeEventListener('click', run); container.replaceChildren(); },
  };
}
