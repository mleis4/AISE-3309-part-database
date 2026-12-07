// Small top-down renderings of electronic parts, chosen from the catalogue
// category and the package named in the part's description. Built with DOM
// calls only (the CSP forbids inline markup and style attributes).
import { el } from '/js/common.js?v=20261207g';

const NS = 'http://www.w3.org/2000/svg';

const r = (x, y, w, h, cls, rx = 1) => ['rect', { x, y, width: w, height: h, rx, class: cls }];
const c = (cx, cy, rad, cls) => ['circle', { cx, cy, r: rad, class: cls }];
const p = (d, cls) => ['path', { d, class: cls }];

function rowPins(n, x0, x1, y, w, h) {
  const out = [];
  const step = n > 1 ? (x1 - x0) / (n - 1) : 0;
  for (let i = 0; i < n; i += 1) out.push(r(x0 + i * step - w / 2, y, w, h, 'pi-pin', 0.5));
  return out;
}
function colPins(n, y0, y1, x, w, h) {
  const out = [];
  const step = n > 1 ? (y1 - y0) / (n - 1) : 0;
  for (let i = 0; i < n; i += 1) out.push(r(x, y0 + i * step - h / 2, w, h, 'pi-pin', 0.5));
  return out;
}

const SHAPES = {
  resistor: [r(6, 14, 7, 12, 'pi-metal'), r(27, 14, 7, 12, 'pi-metal'), r(11, 14, 18, 12, 'pi-body', 0.8),
    r(15, 19, 2, 2, 'pi-mark', 0.3), r(19, 19, 2, 2, 'pi-mark', 0.3), r(23, 19, 2, 2, 'pi-mark', 0.3)],
  mlcc: [r(6, 13, 7, 14, 'pi-metal'), r(27, 13, 7, 14, 'pi-metal'), r(11, 13, 18, 14, 'pi-tan', 0.8)],
  electrolytic: [c(20, 20, 14, 'pi-metal'), p('M20 6 A14 14 0 0 1 34 20 H27 A7 7 0 0 0 20 13 Z', 'pi-body'),
    c(20, 20, 7, 'pi-lid'), p('M16 20h8M20 16v8', 'pi-line')],
  inductor: [r(7, 7, 26, 26, 'pi-body', 3), c(20, 20, 8, 'pi-metal'), c(20, 20, 4.5, 'pi-body'),
    r(14, 3, 12, 4, 'pi-pin', 0.5), r(14, 33, 12, 4, 'pi-pin', 0.5)],
  soic: [...colPins(4, 13, 28, 5, 6, 3), ...colPins(4, 13, 28, 29, 6, 3), r(10, 8, 20, 25, 'pi-body', 1.5), c(14, 12.5, 1.6, 'pi-mark')],
  qfp: [...rowPins(6, 12, 28, 3, 2, 6), ...rowPins(6, 12, 28, 31, 2, 6), ...colPins(6, 12, 28, 3, 6, 2), ...colPins(6, 12, 28, 31, 6, 2),
    r(8, 8, 24, 24, 'pi-body', 1.5), c(12.5, 12.5, 1.6, 'pi-mark')],
  qfn: [r(7, 7, 26, 26, 'pi-body', 2.5), ...rowPins(5, 13, 27, 7, 2, 3), ...rowPins(5, 13, 27, 30, 2, 3),
    ...colPins(5, 13, 27, 7, 3, 2), ...colPins(5, 13, 27, 30, 3, 2), c(11.5, 11.5, 1.4, 'pi-mark')],
  lga: [r(8, 8, 24, 24, 'pi-metal', 2.5), r(10.5, 10.5, 19, 19, 'pi-lid', 1.5), c(25, 25, 2.2, 'pi-body'), c(13.5, 13.5, 1.4, 'pi-body')],
  sot23: [r(19, 7, 3, 6, 'pi-pin', 0.5), r(11, 26, 3, 6, 'pi-pin', 0.5), r(26, 26, 3, 6, 'pi-pin', 0.5), r(9, 12, 22, 15, 'pi-body', 1.2)],
  sot25: [...rowPins(2, 13, 27, 7, 3, 6), ...rowPins(3, 12, 28, 26, 3, 6), r(9, 12, 22, 15, 'pi-body', 1.2)],
  sot26: [...rowPins(3, 12, 28, 7, 3, 6), ...rowPins(3, 12, 28, 26, 3, 6), r(9, 12, 22, 15, 'pi-body', 1.2)],
  sot223: [r(12, 4, 16, 10, 'pi-pin', 0.8), ...rowPins(3, 13, 27, 28, 3, 7), r(8, 12, 24, 17, 'pi-body', 1.2)],
  header: [r(3, 13, 34, 14, 'pi-body', 1), ...[8, 14, 20, 26, 32].flatMap((x) => [r(x - 2.6, 17.4, 5.2, 5.2, 'pi-pin', 0.4), r(x - 1.1, 18.9, 2.2, 2.2, 'pi-metal', 0.2)])],
  crystal: [r(4, 11, 32, 18, 'pi-metal', 9), r(7, 14, 26, 12, 'pi-lid', 6)],
  diode: [r(5, 15, 6, 10, 'pi-pin', 0.6), r(29, 15, 6, 10, 'pi-pin', 0.6), r(9, 13, 22, 14, 'pi-body', 1.5), r(24, 13, 3.5, 14, 'pi-mark', 0)],
  led: [r(6, 13, 7, 14, 'pi-metal'), r(27, 13, 7, 14, 'pi-metal'), r(11, 13, 18, 14, 'pi-white', 1), c(20, 20, 4.5, 'pi-lens'), r(11, 13, 3, 14, 'pi-pin', 0)],
  fuse: [r(5, 14, 8, 12, 'pi-metal'), r(27, 14, 8, 12, 'pi-metal'), r(11, 14, 18, 12, 'pi-white', 0.8), p('M13 20h14', 'pi-line-dark')],
  switch: [r(3, 8, 5, 4, 'pi-pin', 0.5), r(32, 8, 5, 4, 'pi-pin', 0.5), r(3, 28, 5, 4, 'pi-pin', 0.5), r(32, 28, 5, 4, 'pi-pin', 0.5),
    r(7, 7, 26, 26, 'pi-metal', 2), c(20, 20, 7.5, 'pi-body'), c(20, 20, 5, 'pi-dark-2')],
  mechanical: [p('M20 6 L32 13 V27 L20 34 L8 27 V13 Z', 'pi-metal'), c(20, 20, 5.5, 'pi-body')],
  pcb: [r(4, 7, 32, 26, 'pi-pcb', 2.5), p('M9 14h9l4 4h9M9 26h6l3-3h13', 'pi-trace'), c(9, 14, 1.8, 'pi-pin'), c(31, 18, 1.8, 'pi-pin'),
    c(9, 26, 1.8, 'pi-pin'), c(31, 23, 1.8, 'pi-pin')],
};

const CATEGORY = [
  [/^resistor/, 'resistor'], [/^capacitor/, 'capacitor'], [/^inductor/, 'inductor'], [/^crystal/, 'crystal'],
  [/^led/, 'led'], [/^diode/, 'diode'], [/^(fuse|circuit protection)/, 'fuse'], [/^connector/, 'header'],
  [/^switch/, 'switch'], [/^mechanical/, 'mechanical'], [/^pcb/, 'pcb'], [/^transistor/, 'transistor'],
  [/^voltage regulator/, 'regulator'], [/^(mcu|microcontroller)/, 'mcu'], [/^sensor/, 'sensor'],
  [/^(op-amp|interface|motor driver)/, 'ic'],
];
const GUESS = [
  [/\bresistor|\bohm\b|kohm|\bk?Ω/i, 'resistor'], [/capacitor|\b\d+(\.\d+)?\s*[unp]F\b/i, 'capacitor'],
  [/inductor|ferrite|\b\d+(\.\d+)?\s*[uµn]H\b/i, 'inductor'], [/crystal|oscillator|\bMHz\b/i, 'crystal'],
  [/\bLED\b/i, 'led'], [/diode|schottky|\bTVS\b|rectifier/i, 'diode'], [/\bfuse|polyfuse|PTC\b/i, 'fuse'],
  [/header|connector|socket|terminal|\bJST\b|USB-?C|receptacle/i, 'header'], [/switch|button/i, 'switch'],
  [/standoff|screw|spacer|heatsink/i, 'mechanical'], [/\bPCB\b|circuit board/i, 'pcb'],
  [/regulator|\bLDO\b|buck|boost/i, 'regulator'], [/microcontroller|\bMCU\b|STM32|ATmega|ESP32|RP2040/i, 'mcu'],
  [/sensor|\bIMU\b|accelerometer|gyroscope|magnetometer|barometer/i, 'sensor'],
  [/MOSFET|transistor|\bBJT\b|N-ch|P-ch/i, 'transistor'],
  [/op-?amp|amplifier|transceiver|driver|\bIC\b|comparator|ADC|DAC/i, 'ic'],
];

function kindOf(category, text) {
  const cat = String(category || '').trim().toLowerCase();
  for (const [re, kind] of CATEGORY) if (re.test(cat)) return kind;
  for (const [re, kind] of GUESS) if (re.test(text)) return kind;
  return 'ic';
}

function shapeFor(kind, text) {
  const pkg = text.toUpperCase();
  const has = (re) => re.test(pkg);
  switch (kind) {
    case 'capacitor': return has(/ELECTROLYTIC|ALUMINUM|ALUMINIUM|RADIAL/) ? 'electrolytic' : 'mlcc';
    case 'transistor': if (has(/SOT-?23-6|SOT-?26/)) return 'sot26'; return has(/SOT-?223|DPAK|TO-?252/) ? 'sot223' : 'sot23';
    case 'regulator':
      if (has(/SOT-?2[356]\b|SOT-?23-5|SC-?70/)) return has(/SOT-?26|SOT-?23-6/) ? 'sot26' : has(/SOT-?25|SOT-?23-5/) ? 'sot25' : 'sot23';
      return has(/QFN|DFN|SON\b/) ? 'qfn' : 'sot223';
    case 'mcu': return has(/QFN|UFQFPN|WLCSP|BGA/) ? 'qfn' : 'qfp';
    case 'sensor': return has(/SOIC|TSSOP|MSOP/) ? 'soic' : 'lga';
    case 'ic': return has(/QFN|DFN|WSON|VSON/) ? 'qfn' : has(/QFP/) ? 'qfp' : has(/SOT-?2[356]|SC-?70/) ? 'sot25' : 'soic';
    default: return SHAPES[kind] ? kind : 'soic';
  }
}

const LABEL = {
  resistor: 'Resistor', capacitor: 'Capacitor', inductor: 'Inductor', crystal: 'Crystal', led: 'LED', diode: 'Diode',
  fuse: 'Fuse', header: 'Connector', switch: 'Switch', mechanical: 'Mechanical part', pcb: 'Circuit board',
  transistor: 'Transistor', regulator: 'Voltage regulator', mcu: 'Microcontroller', sensor: 'Sensor', ic: 'Integrated circuit',
};

const cache = new Map();

/** A small rendering of the part; decorative (the row already names it). */
export function partIcon(part = {}) {
  const text = [part.name, part.description, part.mpn].filter(Boolean).join(' ');
  const kind = kindOf(part.category, text);
  const shape = shapeFor(kind, text);
  let svg = cache.get(shape);
  if (!svg) {
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 40 40');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (const [tag, attrs] of SHAPES[shape]) {
      const node = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      svg.append(node);
    }
    cache.set(shape, svg);
  }
  return el('span', { class: `part-icon pi-${shape}`, title: LABEL[kind] }, svg.cloneNode(true));
}

/** A table cell with the part rendering beside the part's text. */
export function partCell(part, ...children) {
  return el('td', { class: 'part-cell' },
    el('div', { class: 'part-cell-in' }, partIcon(part), el('div', { class: 'part-text' }, ...children)));
}
