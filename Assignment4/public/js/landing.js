// Public landing page: top bar plus a sign-in aware secondary action.
import { getMe, renderTopbar, reveal, el } from '/js/common.js?v=20261207b';

reveal(document.querySelectorAll('.features .feature, .demo, .steps-list li, .cta-band'));

// Interactive order-math demo on the landing page (illustrative suppliers).
const OFFERS = [
  { name: 'Northwind Parts', unit: 0.12, moq: 10, pack: 10, stock: 2400, ship: 8 },
  { name: 'Reel Depot', unit: 0.06, moq: 250, pack: 250, stock: 50000, ship: 0 },
  { name: 'QuickShip Electronics', unit: 0.16, moq: 1, pack: 1, stock: 35, ship: 4.99 },
];
const range = document.getElementById('demo-qty');
const out = document.getElementById('demo-qty-out');
const board = document.getElementById('demo-board');
const cad = (n) => `$${n.toFixed(2)}`;
function paintDemo() {
  const q = Number(range.value);
  out.textContent = String(q);
  range.style.setProperty('--fill', `${((q - 1) / (Number(range.max) - 1)) * 100}%`);
  const rows = OFFERS.map((o) => {
    const order = Math.max(o.moq, Math.ceil(q / o.pack) * o.pack);
    return { ...o, order, total: order * o.unit + o.ship, ok: o.stock >= order };
  });
  const ok = rows.filter((r) => r.ok);
  const best = ok.reduce((b, r) => (!b || r.total < b.total ? r : b), null);
  const max = Math.max(...rows.map((r) => r.total));
  board.replaceChildren(...rows.map((r) => {
    const row = el('div', { class: `demo-row${r === best ? ' is-best' : ''}${r.ok ? '' : ' is-short'}` },
      el('div', { class: 'demo-row-head' },
        el('strong', { text: r.name }),
        r === best ? el('span', { class: 'badge badge-ok', text: 'Best total' })
          : r.ok ? null : el('span', { class: 'badge badge-bad', text: `${(r.order - r.stock).toLocaleString('en-CA')} short` })),
      el('div', { class: 'demo-bar' }, el('span')),
      el('div', { class: 'demo-row-foot' },
        el('span', { text: `${cad(r.unit)} each · orders ${r.order.toLocaleString('en-CA')}${r.order !== q ? ` (min ${r.moq}, packs of ${r.pack})` : ''}` }),
        el('strong', { class: 'mono', text: cad(r.total) })));
    row.querySelector('.demo-bar span').style.width = `${Math.max(6, (r.total / max) * 100)}%`;
    return row;
  }));
}
if (range && board) { range.addEventListener('input', paintDemo); paintDemo(); }

const shot = document.querySelector('.hero-visual');
const img = shot?.querySelector('img');
const hideShot = () => { shot.hidden = true; document.querySelector('.hero')?.classList.add('hero-solo'); };
if (img) {
  img.addEventListener('error', hideShot);
  // The image may have failed before this module ran.
  if (img.complete && img.naturalWidth === 0) hideShot();
}

const user = await getMe();
renderTopbar(user, 'home');
if (user) {
  const cta = document.getElementById('secondary-cta');
  cta.textContent = 'Open my BOMs';
  cta.href = '/app';
}
