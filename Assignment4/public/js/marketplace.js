// Public Marketplace: title search and category filter over published snapshots.
import { api, el, clear, getMe, renderTopbar, fmtInt, icon } from '/js/common.js?v=20261207f';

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
const coverSrc = (category) => `/img/market/${COVERS[category] || 'other'}.svg?v=20261207f`;

function card(project, { featured = false, index = 0 } = {}) {
  const parts = `${fmtInt(project.partCount)} ${project.partCount === 1 ? 'part' : 'parts'}`;
  const node = el('a', { class: `card market-card rise${featured ? ' market-featured' : ''}`, href: `/p/${encodeURIComponent(project.token)}` },
    el('div', { class: 'market-cover' },
      el('img', { src: coverSrc(project.category), alt: '', width: 640, height: 320, loading: 'lazy' }),
      el('span', { class: 'badge', text: project.category })),
    el('div', { class: 'market-card-body' },
      el('h2', { class: 'market-card-title', text: project.title }),
      project.description ? el('p', { class: 'clamp-3', text: project.description }) : el('p', { class: 'muted', text: 'No description.' }),
      el('div', { class: 'card-meta' },
        el('span', { class: 'meta-item' }, icon('cpu'), parts),
        el('span', { class: 'meta-item' }, icon('box'), `${fmtInt(project.unitCount)} units`),
        el('span', { class: 'open-hint', 'aria-hidden': 'true' }, 'View', icon('arrow')))));
  node.style.setProperty('--i', String(Math.min(index, 8)));
  // Same-category projects share one illustration; shift its hue per project.
  const h = [...String(project.token)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const img = node.querySelector('.market-cover img');
  img.style.filter = `hue-rotate(${(h % 50) - 25}deg) saturate(${1 + (h % 3) * 0.08})`;
  if (h % 2 && project.category !== 'Tools') img.style.scale = '-1 1';
  return node;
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
    let n = data.projects.length;
    const filtered = describeFilters();
    const setStatus = (more) => {
      statusEl.textContent = `${more ? 'Showing ' : ''}${n} ${n === 1 ? 'project' : 'projects'}${filtered ? ` matching ${filtered}` : ''}`;
    };
    setStatus(data.hasMore);
    const showFeatured = !state.q && !state.category && n > 2;
    const grid = el('div', { class: 'grid market-grid' },
      data.projects.map((p, i) => card(p, { featured: showFeatured && i === 0, index: i })));
    const more = el('div', { class: 'market-more' });
    const addMoreButton = () => {
      const btn = el('button', { type: 'button', class: 'btn', text: 'Show more projects' });
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Loading…';
        try {
          const next = await api('GET', `/api/marketplace?${new URLSearchParams([...p, ['offset', String(n)]])}`);
          if (seq !== requestSeq) return;
          grid.append(...next.projects.map((proj, i) => card(proj, { index: n + i })));
          n += next.projects.length;
          setStatus(next.hasMore);
          clear(more);
          if (next.hasMore) addMoreButton();
        } catch {
          btn.disabled = false;
          btn.textContent = 'Show more projects';
        }
      });
      more.append(btn);
    };
    if (data.hasMore) addMoreButton();
    clear(results).append(grid, more);
  } catch (err) {
    if (seq !== requestSeq) return;
    results.removeAttribute('aria-busy');
    renderError(err);
  }
}

renderChips();
load();
