// Part reviews: the rating button on Parts rows and the reviews dialog.
// Review text and reviewer names are untrusted: they only ever go in via textContent (el text / text nodes).
import { api, el, clear, toast, showFieldErrors, formError } from '/js/common.js?v=20261207g';

const reviewsPath = (p) => `/api/parts/${encodeURIComponent(p.manufacturer)}/${encodeURIComponent(p.mpn)}/reviews`;
const starLabel = (avg) => `${avg} out of 5 stars`;
const plural = (n) => `${n} review${n === 1 ? '' : 's'}`;

/** Visible "★ 4.2 (12)" text, or "No reviews". */
function ratingContent(avg, count) {
  if (!count) return [el('span', { text: 'No reviews' })];
  return [el('span', { class: 'stars', 'aria-hidden': 'true', text: '★' }),
    el('span', { 'aria-hidden': 'true', text: ` ${Number(avg).toFixed(1)} (${count})` }),
    el('span', { class: 'sr-only', text: `${starLabel(Number(avg).toFixed(1))}, ${plural(count)}` })];
}

/** A button showing the part's rating; opens the reviews dialog. onChange(summary) after a save/delete. */
export function ratingButton(part, user) {
  const btn = el('button', { class: 'rating-btn', type: 'button', title: 'Show reviews' });
  const paint = () => clear(btn).append(...ratingContent(part.avgStarRating, part.reviewCount));
  paint();
  btn.addEventListener('click', () => openReviews(part, user, (data) => {
    part.avgStarRating = data.avgStarRating;
    part.reviewCount = data.reviewCount;
    paint();
  }));
  return btn;
}

function starsText(n) { return '★'.repeat(n) + '☆'.repeat(5 - n); }

function histogram(data) {
  const list = el('dl', { class: 'review-hist' });
  for (let s = 5; s >= 1; s -= 1) {
    const n = data.histogram[s] || 0;
    list.append(el('dt', { text: `${s} star${s === 1 ? '' : 's'}` }),
      el('dd', {}, el('meter', { min: 0, max: Math.max(data.reviewCount, 1), value: n, 'aria-label': `${s} stars: ${n}` }),
        el('span', { class: 'muted small', text: ` ${n}` })));
  }
  return list;
}

function reviewList(data) {
  if (!data.reviews.length) return el('p', { class: 'empty', text: 'No reviews yet. Be the first to review this part.' });
  return el('ul', { class: 'review-list' }, data.reviews.map((r) => el('li', { class: 'review-item' },
    el('div', { class: 'review-head' },
      el('span', { class: 'stars', role: 'img', 'aria-label': starLabel(r.stars), text: starsText(r.stars) }),
      el('strong', { text: r.reviewer }), r.mine ? el('span', { class: 'badge badge-accent', text: 'Your review' }) : null),
    r.text ? el('p', { class: 'review-text', text: r.text }) : null)));
}

let seq = 0;
function reviewForm(part, data, onSaved) {
  const id = `rv${++seq}`;
  const mine = data.mine;
  const radios = el('fieldset', { class: 'star-input' }, el('legend', { text: 'Your rating' }),
    [1, 2, 3, 4, 5].map((s) => el('label', { for: `${id}-s${s}` },
      el('input', { type: 'radio', name: 'stars', id: `${id}-s${s}`, value: String(s), checked: mine?.stars === s, required: true }),
      el('span', { text: ` ${s} star${s === 1 ? '' : 's'}` }))));
  const text = el('textarea', { id: `${id}-text`, name: 'text', maxlength: 2000, rows: 4, placeholder: 'What worked, what did not (optional)' });
  text.value = mine?.text || '';
  const save = el('button', { class: 'btn btn-primary', type: 'submit', text: mine ? 'Save changes' : 'Save review' });
  const del = mine ? el('button', { class: 'btn', type: 'button', text: 'Delete my review' }) : null;
  const form = el('form', { class: 'stack review-form', novalidate: true },
    el('h3', { text: mine ? 'Your review' : 'Write a review' }), radios,
    el('div', { class: 'field' }, el('label', { for: `${id}-text`, text: 'Review (optional)' }), text),
    el('div', { class: 'row' }, save, del));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const stars = Number(form.elements.stars.value);
    if (!stars) { formError(form, 'Choose a rating from 1 to 5 stars.'); return; }
    save.disabled = true;
    try {
      const next = await api('PUT', `${reviewsPath(part)}/mine`, { stars, text: text.value });
      toast(mine ? 'Review updated' : 'Review saved', 'success');
      onSaved(next);
    } catch (err) {
      save.disabled = false;
      if (err.fields) showFieldErrors(form, err); else formError(form, err.message);
    }
  });
  del?.addEventListener('click', async () => {
    del.disabled = true;
    try {
      const next = await api('DELETE', `${reviewsPath(part)}/mine`);
      toast('Review deleted', 'success');
      onSaved(next);
    } catch (err) { del.disabled = false; formError(form, err.message); }
  });
  return form;
}

/** Open the reviews dialog for a part. */
export async function openReviews(part, user, onChange) {
  const body = el('div', { class: 'stack', 'aria-live': 'polite' }, el('p', { class: 'muted', text: 'Loading reviews…' }));
  const d = el('dialog', { class: 'reviews-dialog', 'aria-labelledby': 'rv-title' },
    el('div', { class: 'dialog-body stack' }, el('h2', { id: 'rv-title', text: `Reviews: ${part.manufacturer} ${part.mpn}` }), body),
    el('div', { class: 'dialog-footer' }, el('button', { class: 'btn', type: 'button', text: 'Close', onclick: () => d.close() })));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();

  const render = (data) => {
    const summary = data.reviewCount
      ? el('p', { class: 'review-summary' },
        el('span', { class: 'stars', role: 'img', 'aria-label': starLabel(data.avgStarRating.toFixed(1)), text: starsText(Math.round(data.avgStarRating)) }),
        el('strong', { text: ` ${data.avgStarRating.toFixed(1)}` }), el('span', { class: 'muted', text: ` · ${plural(data.reviewCount)}` }))
      : el('p', { class: 'muted', text: 'No reviews' });
    clear(body).append(summary, data.reviewCount ? histogram(data) : null,
      user ? reviewForm(part, data, (next) => { render(next); onChange?.(next); }) : el('p', { class: 'muted', text: 'Sign in to write a review.' }),
      el('h3', { text: data.reviewCount > data.reviews.length ? `Top ${data.reviews.length} of ${plural(data.reviewCount)}` : 'Reviews' }),
      reviewList(data));
  };
  try { render(await api('GET', reviewsPath(part))); }
  catch (err) { clear(body).append(el('div', { class: 'form-error', role: 'alert', text: err.message })); }
}
