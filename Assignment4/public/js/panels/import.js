// CSV import panel for the BOM workspace.
// mount(container, ctx) with ctx = { bomId, role, getWorkspace, reload, api, toast, escape }.
// Plain DOM only: text goes in through textContent, never innerHTML.

const MAX_BYTES = 200 * 1024;
const SAMPLE_CSV = [
  'quantity,manufacturer,mpn,name',
  '5,STMicroelectronics,STM32G431CBT6,',
  '10,,LM358,',
  '20,Yageo,RC0603FR-0710KL,',
  '2,,,"12 V barrel jack, panel mount"',
].join('\r\n') + '\r\n';

const STATUS_BADGE = {
  matched: ['badge-ok', 'Matched'],
  ambiguous: ['badge-warn', 'Choose part'],
  unmatched: ['badge-warn', 'Draft'],
  invalid: ['badge-bad', 'Invalid'],
};

let uid = 0;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function option(value, label, selected) {
  const o = el('option', { value, text: label });
  if (selected) o.selected = true;
  return o;
}

/** Decision choices for one previewed row: [{ value, label }] and the default value. */
function choicesFor(row) {
  if (row.status === 'invalid') return { options: [['skip', 'Skip (fix the CSV to import)']], value: 'skip' };
  if (row.status === 'unmatched') return { options: [['draft', 'Add as draft line'], ['skip', 'Skip']], value: 'draft' };
  if (row.status === 'ambiguous') {
    const opts = row.candidates.map((c, i) => [`cand:${i}`, `${c.manufacturer} ${c.mpn}${c.name ? ` (${c.name})` : ''}`]);
    return { options: [['draft', 'Keep as draft line'], ...opts, ['skip', 'Skip']], value: 'draft' };
  }
  if (row.duplicate) {
    return {
      options: [['skip', 'Skip (already listed)'], ['merge', 'Merge: add quantities'], ['draft', 'Add as draft line']],
      value: 'skip',
    };
  }
  return { options: [['add', 'Add to BOM'], ['draft', 'Add as draft line'], ['skip', 'Skip']], value: 'add' };
}

function decisionFor(row, value) {
  if (value.startsWith('cand:')) {
    const c = row.candidates[Number(value.slice(5))];
    return { row: row.row, action: 'add', manufacturer: c.manufacturer, mpn: c.mpn };
  }
  return { row: row.row, action: value };
}

function describe(row) {
  if (row.status === 'matched') {
    const parts = [`${row.match.manufacturer} ${row.match.mpn}`];
    if (row.match.name) parts.push(row.match.name);
    if (row.existingQuantity != null) parts.push(`Already in BOM (quantity ${row.existingQuantity})`);
    if (row.duplicateOfRow) parts.push(`Repeats row ${row.duplicateOfRow}`);
    return parts.join(' · ');
  }
  return row.message || '';
}

export function mount(container, ctx) {
  const canEdit = ctx.role === 'owner' || ctx.role === 'editor';
  const id = `imp${++uid}`;
  let csvText = '';
  let preview = null; // last preview response for csvText
  let busy = false;
  const selects = new Map(); // row number -> <select>

  const textarea = el('textarea', {
    id: `${id}-csv`, rows: 8, spellcheck: 'false', disabled: !canEdit,
    placeholder: 'quantity,manufacturer,mpn,name\n5,STMicroelectronics,STM32G431CBT6,',
    'aria-describedby': `${id}-help`,
  });
  const fileInput = el('input', { id: `${id}-file`, type: 'file', accept: '.csv,text/csv,text/plain', disabled: !canEdit });
  const csvError = el('p', { class: 'field-error', role: 'alert', hidden: true });
  const previewBtn = el('button', { type: 'button', class: 'btn', disabled: !canEdit, text: 'Preview' });
  const importBtn = el('button', { type: 'button', class: 'btn btn-primary', disabled: true, text: 'Import' });
  const status = el('p', { class: 'muted', 'aria-live': 'polite' });
  const results = el('div', { class: 'stack' });

  const sampleUrl = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: 'text/csv' }));
  const sampleLink = el('a', { class: 'btn btn-quiet', href: sampleUrl, download: 'bom-import-sample.csv', text: 'Download sample CSV' });

  const panel = el('section', { class: 'panel stack', 'aria-labelledby': `${id}-title` },
    el('div', { class: 'panel-header' },
      el('h2', { id: `${id}-title`, text: 'Import parts from CSV' }),
      sampleLink),
    canEdit ? null : el('p', { class: 'muted', text: 'You have view-only access. Ask the owner for Editor access to import parts.' }),
    el('p', { id: `${id}-help`, class: 'muted', text: 'Header row required: quantity plus manufacturer and mpn, or a name. Up to 500 rows and 200 KB. Nothing is saved until you confirm the import.' }),
    el('div', { class: 'field' }, el('label', { for: `${id}-csv`, text: 'CSV text' }), textarea),
    el('div', { class: 'field' }, el('label', { for: `${id}-file`, text: 'Or choose a CSV file' }), fileInput),
    csvError,
    el('div', { class: 'toolbar' }, previewBtn, importBtn),
    status,
    results);
  container.replaceChildren(panel);

  function showCsvError(msg) {
    csvError.textContent = msg || '';
    csvError.hidden = !msg;
  }

  function clearPreview() {
    preview = null;
    selects.clear();
    results.replaceChildren();
    updateImportButton();
  }

  function decisions() {
    if (!preview) return [];
    return preview.rows.map((r) => decisionFor(r, selects.get(r.row)?.value || 'skip'));
  }

  function updateImportButton() {
    const n = decisions().filter((d) => d.action !== 'skip').length;
    importBtn.textContent = preview ? `Import ${n} row${n === 1 ? '' : 's'}` : 'Import';
    importBtn.disabled = !canEdit || busy || !preview || n === 0;
    previewBtn.disabled = !canEdit || busy;
  }

  function setBusy(on, message) {
    busy = on;
    status.textContent = message || '';
    panel.setAttribute('aria-busy', on ? 'true' : 'false');
    updateImportButton();
  }

  textarea.addEventListener('input', () => {
    csvText = textarea.value;
    showCsvError('');
    if (preview) { clearPreview(); status.textContent = 'The CSV changed. Preview it again before importing.'; }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) {
      showCsvError(`${file.name} is larger than 200 KB. Split it into smaller files.`);
      fileInput.value = '';
      return;
    }
    try {
      textarea.value = await file.text();
      csvText = textarea.value;
      showCsvError('');
      clearPreview();
      status.textContent = `Loaded ${file.name}. Select Preview to check the rows.`;
    } catch {
      showCsvError('That file could not be read as text.');
    }
  });

  function renderPreview() {
    selects.clear();
    const { rows, summary } = preview;
    const badges = el('div', { class: 'row' },
      el('span', { class: 'badge badge-ok', text: `${summary.matched} matched` }),
      el('span', { class: 'badge badge-warn', text: `${summary.ambiguous} to choose` }),
      el('span', { class: 'badge badge-warn', text: `${summary.unmatched} unmatched` }),
      el('span', { class: `badge ${summary.invalid ? 'badge-bad' : 'badge-ok'}`, text: `${summary.invalid} invalid` }),
      summary.duplicates ? el('span', { class: 'badge badge-warn', text: `${summary.duplicates} duplicate` }) : null);

    const tbody = el('tbody');
    for (const r of rows) {
      const [badgeClass, badgeText] = STATUS_BADGE[r.status];
      const { options, value } = choicesFor(r);
      const select = el('select', { 'aria-label': `Decision for row ${r.row}`, disabled: r.status === 'invalid' || !canEdit },
        options.map(([v, label]) => option(v, label, v === value)));
      select.addEventListener('change', updateImportButton);
      selects.set(r.row, select);
      tbody.append(el('tr', { 'data-row': String(r.row) },
        el('td', { class: 'num', text: String(r.row) }),
        el('td', {}, el('span', { class: `badge ${badgeClass}`, text: badgeText }),
          r.duplicate ? el('span', { class: 'badge badge-warn', text: 'Duplicate' }) : null),
        el('td', { text: r.input.manufacturer || '' }),
        el('td', { text: r.input.mpn || '' }),
        el('td', { text: r.input.name || '' }),
        el('td', { class: 'num', text: r.input.quantity == null ? '' : String(r.input.quantity) }),
        el('td', { class: r.status === 'invalid' ? 'field-error' : 'muted', text: describe(r) }),
        el('td', {}, select)));
    }
    const table = el('table', { class: 'table' },
      el('caption', { class: 'muted', text: `${rows.length} row${rows.length === 1 ? '' : 's'} checked against the catalogue. Choose what to do with each row.` }),
      el('thead', {}, el('tr', {},
        ['Row', 'Status', 'Manufacturer', 'MPN', 'Name', 'Qty', 'Match', 'Decision'].map((h, i) =>
          el('th', { scope: 'col', class: i === 0 || i === 5 ? 'num' : null, text: h })))),
      tbody);
    results.replaceChildren(badges, table);
    updateImportButton();
  }

  function markRowErrors(fields) {
    for (const [key, msg] of Object.entries(fields || {})) {
      const m = /^row-(\d+)$/.exec(key);
      if (!m) continue;
      const tr = results.querySelector(`tr[data-row="${m[1]}"]`);
      const cell = tr?.children[6];
      if (cell) { cell.className = 'field-error'; cell.textContent = msg; }
    }
  }

  previewBtn.addEventListener('click', async () => {
    csvText = textarea.value;
    showCsvError('');
    if (!csvText.trim()) { showCsvError('Paste CSV text or choose a file first.'); textarea.focus(); return; }
    if (new Blob([csvText]).size > MAX_BYTES) { showCsvError('The CSV is larger than 200 KB. Split it into smaller files.'); return; }
    clearPreview();
    setBusy(true, 'Checking rows against the catalogue…');
    try {
      preview = await ctx.api('POST', `/api/boms/${encodeURIComponent(ctx.bomId)}/import/preview`, { csv: csvText });
      setBusy(false, '');
      renderPreview();
    } catch (err) {
      setBusy(false, '');
      if (err.status === 422) showCsvError(err.fields?.csv ? `${err.message} ${err.fields.csv}` : err.message);
      else showCsvError(err.message || 'The preview failed. Try again.');
    }
  });

  importBtn.addEventListener('click', async () => {
    if (!preview) return;
    const body = { csv: csvText, revision: preview.revision, decisions: decisions() };
    setBusy(true, 'Importing…');
    try {
      const res = await ctx.api('POST', `/api/boms/${encodeURIComponent(ctx.bomId)}/import`, body);
      setBusy(false, '');
      const parts = [`${res.added} added`];
      if (res.merged) parts.push(`${res.merged} merged`);
      if (res.drafts) parts.push(`${res.drafts} draft line${res.drafts === 1 ? '' : 's'}`);
      if (res.skipped) parts.push(`${res.skipped} skipped`);
      ctx.toast(`Import complete: ${parts.join(', ')}.`, 'success');
      textarea.value = '';
      csvText = '';
      fileInput.value = '';
      clearPreview();
      status.textContent = `Last import: ${parts.join(', ')}.`;
      await ctx.reload();
    } catch (err) {
      setBusy(false, '');
      if (err.status === 409) {
        clearPreview();
        showCsvError('This BOM changed since your preview. Select Preview again to check the rows against the latest version.');
      } else if (err.status === 422) {
        showCsvError(err.message);
        markRowErrors(err.fields);
      } else if (err.status === 403) {
        showCsvError(err.message || 'You have view-only access to this BOM.');
      } else {
        showCsvError(err.message || 'The import failed. Nothing was saved. Try again.');
      }
      ctx.toast('Nothing was imported.', 'error');
    }
  });

  return {
    /** Load CSV produced elsewhere (smart paste) and preview it right away. */
    loadCsv(text, message) {
      textarea.value = text;
      csvText = text;
      fileInput.value = '';
      showCsvError('');
      clearPreview();
      if (message) status.textContent = message;
      previewBtn.click();
    },
    unmount() { URL.revokeObjectURL(sampleUrl); container.replaceChildren(); },
  };
}
