// Public Marketplace: title search and category filter over published snapshots.
import { api, el, clear, getMe, renderTopbar, fmtInt, icon, spotlight, countUp } from '/js/common.js?v=20261207b';

const form = document.getElementById('market-filters');
const input = document.getElementById('market-q');
const chipBox = document.getElementById('market-categories');
const statusEl = document.getElementById('market-status');
const results = document.getElementById('market-results');

const params = new URLSearchParams(location.search);
const state = { q: (params.get('q') || '').slice(0, 100), category: params.get('category') || '' };
let categories = [];
let requestSeq = 0;
let debounceTimer;

input.value = state.q;
getMe().then((user) => renderTopbar(user, 'marketplace'));

input.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => setFilters({ q: input.value.trim() }), 250);
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  setFilters({ q: input.value.trim() }, { force: true });
});

function setFilters(change, { force = false } = {}) {
  const nextState = { ...state, ...change };
  if (!force && nextState.q === state.q && nextState.category === state.category) return;
  Object.assign(state, nextState);
  syncUrl();
  renderChips();
  load();
}

function syncUrl() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.category) p.set('category', state.category);
  const qs = p.toString();
  history.replaceState(null, '', qs ? `/marketplace?${qs}` : '/marketplace');
}

function renderChips() {
  const chip = (value, label) => el('button', {
    type: 'button',
    class: 'chip',
    'aria-pressed': String(state.category === value),
    text: label,
    onclick: () => setFilters({ category: value }),
  });
  clear(chipBox).append(chip('', 'All'), ...categories.map((c) => chip(c, c)));
}

const COVERS = { Robotics: 'robotics', Power: 'power', Sensors: 'sensors', Audio: 'audio', IoT: 'iot', Tools: 'tools' };
const coverSrc = (category) => `/img/market/${COVERS[category] || 'other'}.svg`;

function card(project, { featured = false, index = 0 } = {}) {
  const parts = `${fmtInt(project.partCount)} ${project.partCount === 1 ? 'part' : 'parts'}`;
  const node = el('a', { class: `card market-card rise${featured ? ' market-featured' : ''}`, href: `/p/${encodeURIComponent(project.token)}` },
    el('div', { class: 'market-cover' },
      el('img', { src: coverSrc(project.category), alt: '', width: 640, height: 320, loading: 'lazy' }),
      el('span', { class: 'badge', text: project.category })),
    el('div', { class: 'market-card-body' },
      featured ? el('span', { class: 'feat-label' }, icon('sparkle'), 'Featured') : null,
      el('h2', { class: 'market-card-title', text: project.title }),
      project.description ? el('p', { class: 'clamp-3', text: project.description }) : el('p', { class: 'muted', text: 'No description.' }),
      el('div', { class: 'card-meta' },
        el('span', { class: 'meta-item' }, icon('cpu'), parts),
        el('span', { class: 'meta-item' }, icon('box'), `${fmtInt(project.unitCount)} units`),
        el('span', { class: 'open-hint', 'aria-hidden': 'true' }, 'View', icon('arrow')))));
  node.style.setProperty('--i', String(Math.min(index, 8)));
  // Vary repeated category art a little per project so cards don't look identical.
  const h = [...String(project.token)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const img = node.querySelector('.market-cover img');
  img.style.filter = `hue-rotate(${(h % 50) - 25}deg) saturate(${1 + (h % 3) * 0.08})`;
  if (h % 2 && project.category !== 'Tools') img.style.scale = '-1 1';
  return spotlight(node);
}

function renderHeroStats(projects) {
  const box = document.getElementById('market-hero-stats');
  if (!box || box.childElementCount) return;
  const stat = (value, label) => {
    const v = el('strong');
    countUp(v, value);
    return el('div', {}, v, el('span', { text: label }));
  };
  box.append(stat(projects.length, projects.length === 1 ? 'Project' : 'Projects'),
    stat(projects.reduce((n, p) => n + Number(p.partCount || 0), 0), 'Parts listed'),
    stat(categories.length, 'Categories'));
}

function describeFilters() {
  if (state.q && state.category) return `“${state.q}” in ${state.category}`;
  if (state.q) return `“${state.q}”`;
  if (state.category) return `the ${state.category} category`;
  return '';
}

function renderLoading() {
  results.setAttribute('aria-busy', 'true');
  statusEl.textContent = 'Loading projects…';
  clear(results).append(el('div', { class: 'grid market-grid', 'aria-hidden': 'true' },
    Array.from({ length: 6 }, () => el('div', { class: 'card skeleton-card' }))));
}

function renderEmpty() {
  const filtered = describeFilters();
  statusEl.textContent = 'No projects found.';
  clear(results).append(el('div', { class: 'empty' },
    el('p', { text: filtered ? `No projects match ${filtered}.` : 'No projects are listed in the Marketplace yet.' }),
    filtered ? el('button', {
      type: 'button',
      class: 'btn',
      text: 'Clear filters',
      onclick: () => { input.value = ''; setFilters({ q: '', category: '' }); input.focus(); },
    }) : null));
}

function renderError(err) {
  statusEl.textContent = 'Could not load projects.';
  clear(results).append(el('div', { class: 'empty empty-error', role: 'alert' },
    el('p', { text: err.status === 0 ? err.message : 'The Marketplace could not be loaded. Try again in a moment.' }),
    el('button', { type: 'button', class: 'btn', text: 'Retry', onclick: load })));
}

async function load() {
  const seq = ++requestSeq;
  renderLoading();
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.category) p.set('category', state.category);
  try {
    const data = await api('GET', `/api/marketplace?${p}`);
    if (seq !== requestSeq) return; // a newer request superseded this one
    if (!categories.length) {
      categories = data.categories || [];
      if (state.category && !categories.includes(state.category)) { state.category = ''; syncUrl(); }
      renderChips();
    }
    results.removeAttribute('aria-busy');
    if (!data.projects.length) { renderEmpty(); return; }
    const n = data.projects.length;
    const filtered = describeFilters();
    statusEl.textContent = `${n} ${n === 1 ? 'project' : 'projects'}${filtered ? ` matching ${filtered}` : ''}`;
    if (!state.q && !state.category) renderHeroStats(data.projects);
    const showFeatured = !state.q && !state.category && n > 2;
    clear(results).append(el('div', { class: 'grid market-grid' },
      data.projects.map((p, i) => card(p, { featured: showFeatured && i === 0, index: i }))));
  } catch (err) {
    if (seq !== requestSeq) return;
    results.removeAttribute('aria-busy');
    renderError(err);
  }
}

renderChips();
load();
