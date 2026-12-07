// Smart paste import panel: paste any parts list, review the matched rows,
// then hand them to the CSV import preview (which re-validates server-side).
// mount(container, ctx, { onContinue(csv) }). textContent only (CSP).
import { el, clear, fmtInt } from '/js/common.js?v=20261207e';

const PLACEHOLDER = [
  'Paste a parts list from an email, schematic export or spreadsheet, for example:',
  '',
  'R1-R4   10k 0603 1%',
  'C1, C2  100nF 50V X7R 0603',
  'U1      STM32G431CBT6',
  '2x BME280',
].join('\n');

const STATUS = {
  exact: ['badge-ok', 'Matched'],
  choose: ['badge-warn', 'Choose part'],
  suggested: ['badge-accent', 'Suggested'],
  none: ['badge', 'Draft line'],
};

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function mount(container, ctx, { onContinue }) {
  const canEdit = ctx.role === 'owner' || ctx.role === 'editor';
  let result = null;
  const choices = new Map(); // row index -> { select, qty, include }

  const textarea = el('textarea', { id: 'smart-text', rows: 9, spellcheck: 'false', placeholder: PLACEHOLDER, disabled: !canEdit, maxlength: 20000, class: 'mono' });
  const readBtn = el('button', { class: 'btn btn-primary', type: 'button', text: 'Read list', disabled: !canEdit });
  const status = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const error = el('div', { class: 'form-error', role: 'alert', hidden: true });
  const out = el('div', { class: 'stack' });

  const panel = el('section', { class: 'panel stack smart-import', 'aria-labelledby': 'smart-title' },
    el('div', { class: 'panel-header' },
      el('div', {},
        el('h2', { id: 'smart-title', text: 'Paste a parts list' }),
        el('p', { class: 'muted small', text: 'Any format works. Each line is matched to the catalogue by part number or by value, package and rating. You review every row before anything is added.' }))),
    canEdit ? null : el('p', { class: 'muted', text: 'You have view-only access. Ask the owner for Editor access to import parts.' }),
    el('div', { class: 'field' }, el('label', { for: 'smart-text', class: 'sr-only', text: 'Parts list' }), textarea),
    error,
    el('div', { class: 'toolbar' }, readBtn, status),
    out);
  container.replaceChildren(panel);

  const setError = (msg) => { error.textContent = msg || ''; error.hidden = !msg; };

  readBtn.addEventListener('click', async () => {
    const text = textarea.value;
    setError('');
    if (!text.trim()) { setError('Paste a parts list first.'); textarea.focus(); return; }
    if (new Blob([text]).size > 20 * 1024) { setError('The pasted text is larger than 20 KB. Paste a shorter section.'); return; }
    readBtn.disabled = true;
    panel.setAttribute('aria-busy', 'true');
    status.textContent = 'Reading the list and checking the catalogue…';
    clear(out);
    try {
      result = await ctx.api('POST', `/api/boms/${encodeURIComponent(ctx.bomId)}/ai/extract`, { text });
      status.textContent = '';
      render();
    } catch (err) {
      status.textContent = '';
      setError(err.status === 429 ? err.message : (err.message || 'Reading the list failed. Try again.'));
    } finally {
      readBtn.disabled = !canEdit;
      panel.setAttribute('aria-busy', 'false');
    }
  });

  function render() {
    choices.clear();
    const rows = result.rows;
    if (!rows.length) {
      out.replaceChildren(el('div', { class: 'empty', text: 'No parts were found in that text. Put one part per line and try again.' }));
      return;
    }
    const counts = { exact: 0, choose: 0, suggested: 0, none: 0 };
    rows.forEach((r) => { counts[r.match.status] += 1; });

    const boards = el('input', { id: 'smart-boards', type: 'number', min: 1, max: 100000, value: result.boardCount || 1, class: 'qty-input', inputmode: 'numeric' });
    const summary = el('div', { class: 'row smart-summary' },
      el('span', { class: 'badge badge-ok', text: `${counts.exact} matched` }),
      counts.suggested + counts.choose ? el('span', { class: 'badge badge-accent', text: `${counts.suggested + counts.choose} suggested` }) : null,
      counts.none ? el('span', { class: 'badge', text: `${counts.none} draft` }) : null,
      el('span', { class: 'spacer' }),
      el('label', { for: 'smart-boards', class: 'small muted', text: 'Boards to build' }), boards);

    const tbody = el('tbody');
    rows.forEach((r, i) => tbody.append(rowView(r, i)));
    const table = el('div', { class: 'table-wrap' }, el('table', { class: 'table smart-table' },
      el('caption', { class: 'sr-only', text: 'Rows read from the pasted list' }),
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col', class: 'check-col' }, el('span', { class: 'sr-only', text: 'Include' })),
        el('th', { scope: 'col', text: 'From your list' }),
        el('th', { scope: 'col', class: 'num', text: 'Qty per board' }),
        el('th', { scope: 'col', text: 'Catalogue part' }))),
      tbody));

    const continueBtn = el('button', { class: 'btn btn-primary', type: 'button', text: 'Continue to import preview' });
    const totalNote = el('span', { class: 'muted small' });
    const updateTotal = () => {
      const n = Math.max(1, Number.parseInt(boards.value, 10) || 1);
      const included = [...choices.values()].filter((c) => c.include.checked).length;
      totalNote.textContent = `${included} row${included === 1 ? '' : 's'}${n > 1 ? `, quantities × ${fmtInt(n)} boards` : ''}`;
      continueBtn.disabled = included === 0;
    };
    boards.addEventListener('input', updateTotal);
    out.addEventListener('change', updateTotal);
    continueBtn.addEventListener('click', () => {
      const n = Number.parseInt(boards.value, 10);
      if (!Number.isInteger(n) || n < 1 || n > 100000) { setError('Boards to build must be a whole number from 1 to 100,000.'); boards.focus(); return; }
      const lines = ['quantity,manufacturer,mpn,name'];
      for (const [i, c] of choices) {
        if (!c.include.checked) continue;
        const r = rows[i];
        const qty = Number.parseInt(c.qty.value, 10);
        if (!Number.isInteger(qty) || qty < 1) { setError(`Line ${r.line}: enter a quantity of at least 1.`); c.qty.focus(); return; }
        const pick = c.select.value === 'draft' ? null : r.match.candidates[Number(c.select.value)];
        lines.push(pick
          ? [qty * n, pick.manufacturer, pick.mpn, ''].map(csvCell).join(',')
          : [qty * n, r.manufacturer || '', r.mpn || '', r.description].map(csvCell).join(','));
      }
      setError('');
      onContinue(`${lines.join('\r\n')}\r\n`);
    });

    out.replaceChildren(...[
      result.notice ? el('p', { class: 'notice', text: result.notice }) : null,
      summary, table,
      el('div', { class: 'toolbar' }, continueBtn, totalNote),
    ].filter(Boolean));
    updateTotal();
  }

  function candidateLabel(c) {
    const bits = [`${c.mpn} · ${c.manufacturer}`];
    if (c.name) bits.push(c.name);
    bits.push(c.inStock ? (c.bestUnitPrice ? `from ${c.bestUnitPrice}` : 'in stock') : c.offerCount ? 'low stock' : 'no offers');
    return bits.join(' — ');
  }

  function rowView(r, i) {
    const [badgeClass, badgeText] = STATUS[r.match.status];
    const include = el('input', { type: 'checkbox', checked: true, 'aria-label': `Include line ${r.line}` });
    const qty = el('input', { type: 'number', min: 1, max: 1000000, value: r.quantity, class: 'qty-input', 'aria-label': `Quantity per board for line ${r.line}` });
    const opts = r.match.candidates.map((c, k) => el('option', { value: String(k), text: candidateLabel(c) }));
    opts.push(el('option', { value: 'draft', text: `Keep as draft line: ${r.description}` }));
    const select = el('select', { 'aria-label': `Catalogue part for line ${r.line}` }, opts);
    select.value = r.match.status === 'none' ? 'draft' : '0';
    choices.set(i, { include, qty, select });
    const basis = r.match.status === 'suggested' && r.match.candidates[0]?.basis
      ? `Matched on ${r.match.candidates[0].basis.join(', ')}` : null;
    return el('tr', {},
      el('td', { class: 'check-col' }, include),
      el('td', { class: 'smart-source' },
        el('div', { class: 'mono small', text: r.source }),
        el('div', { class: 'row smart-meta' },
          el('span', { class: `badge ${badgeClass}`, text: badgeText }),
          r.refs ? el('span', { class: 'muted small', text: r.refs }) : null,
          basis ? el('span', { class: 'muted small', text: basis }) : null),
        r.warnings.map((w) => el('div', { class: 'small warn-text', text: w }))),
      el('td', { class: 'num' }, qty),
      el('td', {}, select));
  }

  return { unmount() { container.replaceChildren(); } };
}
