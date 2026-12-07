// Deterministic catalogue builder for the seed.
// Inputs: db/seed/catalogue.json (hand-checked parts, listings and projects),
//         db/seed/catalogue/curated/*.json (real IC, discrete and connector families),
//         db/seed/catalogue/projects/*.json (Marketplace project BOMs).
// Adds parametric passives that follow the manufacturers' part-number schemes
// (Yageo RC, Panasonic ERJ, Samsung CL, Murata GRM, Panasonic EEE-FK, Bourns SRN/SRR)
// and derives distributor listings (packaging, MOQ, order multiple, stock, price, lead time)
// from a hash of the part key, so every run produces identical rows.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEED_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'db', 'seed');
const CHECKED_AT = '2026-12-07';

// A3 category names are singular; the source files use readable plurals.
export const CATEGORY = {
  Resistors: 'Resistor', Capacitors: 'Capacitor', Inductors: 'Inductor', Crystals: 'Crystal', Diodes: 'Diode',
  Transistors: 'Transistor', LEDs: 'LED', 'Circuit Protection': 'Circuit Protection', Connectors: 'Connector',
  Switches: 'Switch', Relays: 'Relay', Optoelectronics: 'Optoelectronics', 'Voltage Regulators': 'Voltage Regulator',
  'Power Management': 'Power Management', Microcontrollers: 'MCU', 'Wireless Modules': 'Wireless Module',
  Sensors: 'Sensor', 'Interface ICs': 'Interface IC', Amplifiers: 'Op-Amp', 'Data Converters': 'Data Converter',
  'Logic ICs': 'Logic IC', Memory: 'Memory', 'Motor Drivers': 'Motor Driver', Displays: 'Display',
  'Audio ICs': 'Audio IC', 'Timing ICs': 'Timing IC', PCBs: 'PCB',
};
export const singular = (c) => CATEGORY[c] || c;

// ---------- deterministic helpers ----------
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const rnd = (key, salt) => hash(`${salt}|${key}`) / 0x100000000; // [0,1)
const money = (v) => Math.max(0.01, Math.round(v * 100) / 100).toFixed(2);

// ---------- parametric passives ----------
const E96 = [100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165, 169, 174, 178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280, 287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475, 487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806, 825, 845, 866, 887, 909, 931, 953, 976];
const E24 = [100, 110, 120, 130, 150, 160, 180, 200, 220, 240, 270, 300, 330, 360, 390, 430, 470, 510, 560, 620, 680, 750, 820, 910];
const MANTISSAS = [...new Set([...E96, ...E24])].sort((a, b) => a - b);

/** Resistances 10 ohm .. 1 Mohm as integer milliohm-free values (number of ohms, up to 3 significant digits). */
function resistorValues(mantissas) {
  const out = [];
  for (const exp of [-1, 0, 1, 2, 3]) for (const m of mantissas) out.push(Number((m * 10 ** exp).toPrecision(3)));
  out.push(1e6);
  return out;
}
/** Yageo RKM code: 10R, 49R9, 4K7, 49K9, 1K02, 1M. */
function rkm(v) {
  const fmt = (x, sym) => {
    const s = String(Number(x.toPrecision(3)));
    return s.includes('.') ? s.replace('.', sym) : `${s}${sym}`;
  };
  if (v < 1000) return fmt(v, 'R');
  if (v < 1e6) return fmt(v / 1000, 'K');
  return fmt(v / 1e6, 'M');
}
/** Panasonic ERJ four-character code: 1002 = 10.0 k, 49R9 = 49.9 ohm. */
function erjCode(v) {
  if (v < 100) return (v < 10 ? v.toFixed(2) : v.toFixed(1)).replace('.', 'R');
  const exp = Math.floor(Math.log10(v)) - 2;
  return `${Math.round(v / 10 ** exp)}${exp}`;
}
const ohms = (v) => (v >= 1e6 ? `${v / 1e6} MOhm` : v >= 1000 ? `${Number((v / 1000).toPrecision(3))} kOhm` : `${v} Ohm`);

const RES_SIZES = [
  { size: '0402', metric: '1005', watt: '1/16 W', base: 0.10 },
  { size: '0603', metric: '1608', watt: '1/10 W', base: 0.10 },
  { size: '0805', metric: '2012', watt: '1/8 W', base: 0.10 },
  { size: '1206', metric: '3216', watt: '1/4 W', base: 0.14 },
];

function yageoResistors() {
  const parts = [];
  for (const s of RES_SIZES) {
    for (const v of resistorValues(MANTISSAS)) {
      parts.push({
        manufacturer: 'Yageo', mpn: `RC${s.size}FR-07${rkm(v)}L`, category: 'Resistor', kind: 'passive', package: s.size,
        name: `${ohms(v)} 1% ${s.watt} thick film resistor, ${s.size}`,
        description: `Yageo RC series thick film chip resistor, ${ohms(v)}, +/-1%, ${s.watt}, ${s.size} (${s.metric} metric), 100 ppm/K.`,
        datasheetUrl: 'https://yageogroup.com/content/datasheet/asset/file/PYU-RC_GROUP_51_ROHS_L', price: s.base,
      });
    }
  }
  return parts;
}

function panasonicResistors() {
  const parts = [];
  for (const v of resistorValues(E96)) {
    parts.push({
      manufacturer: 'Panasonic', mpn: `ERJ-3EKF${erjCode(v)}V`, category: 'Resistor', kind: 'passive', package: '0603',
      name: `${ohms(v)} 1% 1/10 W thick film resistor, 0603 (ERJ-3EK)`,
      description: `Panasonic ERJ-3EK anti-sulfur thick film chip resistor, ${ohms(v)}, +/-1%, 1/10 W, 0603 (1608 metric).`,
      datasheetUrl: 'https://industrial.panasonic.com/cdbs/www-data/pdf/RDA0000/AOA0000C304.pdf', price: 0.13,
    });
  }
  return parts;
}

// Capacitance helpers (farads)
const fmtCap = (pf) => (pf >= 1e6 ? `${Number((pf / 1e6).toPrecision(3))} uF` : pf >= 1000 ? `${Number((pf / 1000).toPrecision(3))} nF` : `${pf} pF`);
const DIEL = {
  C0G: { values: [1, 2.2, 4.7, 10, 15, 22, 27, 33, 47, 68, 100, 150, 220, 330, 470, 680, 1000, 2200, 4700, 10000], volts: [50] },
  X7R: { values: [100, 220, 470, 1000, 2200, 4700, 1e4, 2.2e4, 4.7e4, 1e5, 2.2e5, 4.7e5, 1e6, 2.2e6, 4.7e6, 1e7], volts: [16, 25, 50] },
  X5R: { values: [1e5, 2.2e5, 4.7e5, 1e6, 2.2e6, 4.7e6, 1e7, 2.2e7, 4.7e7, 1e8], volts: [6.3, 10, 16, 25, 50] },
};
// Largest capacitance (pF) per size, dielectric and voltage
const MAXCAP = {
  C0G: { '0402': { 50: 1000 }, '0603': { 50: 4700 }, '0805': { 50: 10000 }, '1206': { 50: 10000 } },
  X7R: { '0402': { 16: 1e5, 25: 1e5, 50: 1e4 }, '0603': { 16: 1e6, 25: 1e6, 50: 1e5 }, '0805': { 16: 4.7e6, 25: 2.2e6, 50: 1e6 }, '1206': { 16: 1e7, 25: 4.7e6, 50: 2.2e6 } },
  X5R: { '0402': { 6.3: 1e7, 10: 4.7e6, 16: 1e6, 25: 1e6, 50: 1e5 }, '0603': { 6.3: 2.2e7, 10: 1e7, 16: 4.7e6, 25: 2.2e6, 50: 1e6 }, '0805': { 6.3: 4.7e7, 10: 2.2e7, 16: 1e7, 25: 1e7, 50: 4.7e6 }, '1206': { 6.3: 1e8, 10: 4.7e7, 16: 2.2e7, 25: 2.2e7, 50: 1e7 } },
};
const MIN_SIZE_PF = { '0402': 0, '0603': 0, '0805': 1000, '1206': 10000 }; // skip tiny values in big cases
function mlccGrid(fn) {
  const out = [];
  for (const [diel, d] of Object.entries(DIEL)) {
    for (const size of ['0402', '0603', '0805', '1206']) {
      for (const v of d.volts) {
        const max = MAXCAP[diel][size][v];
        for (const pf of d.values) if (pf <= max && pf >= MIN_SIZE_PF[size]) out.push(fn({ diel, size, v, pf }));
      }
    }
  }
  return out;
}
const tolFor = (diel, pf) => (diel === 'C0G' ? (pf < 10 ? 'C' : 'J') : pf >= 2.2e7 ? 'M' : 'K');
const tolText = { C: '+/-0.25 pF', J: '+/-5%', K: '+/-10%', M: '+/-20%' };
const capPrice = (diel, size, pf) => 0.10 + (pf >= 1e7 ? 0.25 : pf >= 1e6 ? 0.08 : 0) + (size === '1206' ? 0.12 : size === '0805' ? 0.04 : 0) + (diel === 'C0G' && pf >= 1000 ? 0.06 : 0);
const metric = { '0402': '1005', '0603': '1608', '0805': '2012', '1206': '3216' };
const pfCode = (pf) => {
  if (pf < 10) return String(pf).includes('.') ? String(pf).replace('.', 'R') : `${pf}R0`;
  const e = Math.floor(Math.log10(pf) + 1e-9) - 1;
  return `${Math.round(pf / 10 ** e)}${e}`;
};

function samsungMlcc() {
  const SIZE = { '0402': '05', '0603': '10', '0805': '21', '1206': '31' };
  const D = { C0G: 'C', X7R: 'B', X5R: 'A' };
  const V = { 6.3: 'Q', 10: 'P', 16: 'O', 25: 'A', 50: 'B' };
  return mlccGrid(({ diel, size, v, pf }) => {
    const thick = size === '0402' ? '5' : size === '0603' ? '8' : size === '0805' ? (pf >= 1e6 ? 'F' : 'B') : (pf >= 1e7 ? 'H' : 'F');
    const tol = tolFor(diel, pf);
    return {
      manufacturer: 'Samsung', mpn: `CL${SIZE[size]}${D[diel]}${pfCode(pf)}${tol}${V[v]}${thick}NN${size === '0402' || size === '0603' ? 'NC' : 'NE'}`,
      category: 'Capacitor', kind: 'passive', package: size,
      name: `${fmtCap(pf)} ${v} V ${diel} ceramic capacitor, ${size}`,
      description: `Samsung Electro-Mechanics CL series MLCC, ${fmtCap(pf)}, ${tolText[tol]}, ${v} V, ${diel}, ${size} (${metric[size]} metric).`,
      datasheetUrl: null, price: capPrice(diel, size, pf),
    };
  });
}

function murataMlcc() {
  const SIZE = { '0402': '15', '0603': '18', '0805': '21', '1206': '31' };
  const D = { C0G: '5C', X7R: 'R7', X5R: 'R6' };
  const V = { 6.3: '0J', 10: '1A', 16: '1C', 25: '1E', 50: '1H' };
  return mlccGrid(({ diel, size, v, pf }) => {
    const thick = size === '0402' ? '5' : size === '0603' ? '8' : size === '0805' ? 'B' : (pf >= 1e7 ? 'C' : 'M');
    const tol = tolFor(diel, pf);
    const suffix = diel === 'C0G' ? 'A01D' : pf >= 1e6 ? 'A12D' : 'A01D';
    return {
      manufacturer: 'Murata', mpn: `GRM${SIZE[size]}${thick}${D[diel]}${V[v]}${pfCode(pf)}${tol}${suffix}`,
      category: 'Capacitor', kind: 'passive', package: size,
      name: `${fmtCap(pf)} ${v} V ${diel} ceramic capacitor, ${size} (GRM)`,
      description: `Murata GRM series MLCC, ${fmtCap(pf)}, ${tolText[tol]}, ${v} V, ${diel}, ${size} (${metric[size]} metric).`,
      datasheetUrl: 'https://www.murata.com/en-us/products/capacitor/ceramiccapacitor', price: capPrice(diel, size, pf) + 0.02,
    };
  });
}

function electrolytics() {
  const V = { 6.3: '0J', 10: '1A', 16: '1C', 25: '1E', 35: '1V', 50: '1H' };
  const out = [];
  for (const [volts, code] of Object.entries(V)) {
    for (const uf of [10, 22, 33, 47, 100, 220, 330, 470, 1000]) {
      const cv = uf * Number(volts);
      if (cv > 12000 || (uf < 22 && Number(volts) < 16)) continue;
      const suffix = cv <= 400 ? 'R' : 'P';
      out.push({
        manufacturer: 'Panasonic', mpn: `EEE-FK${code}${pfCode(uf)}${suffix}`,
        category: 'Capacitor', kind: 'passive', package: suffix === 'R' ? '5x5.8 mm SMD can' : '8x6.2 mm SMD can',
        name: `${uf} uF ${volts} V aluminum electrolytic capacitor, SMD`,
        description: `Panasonic FK series low-ESR surface-mount aluminum electrolytic, ${uf} uF, +/-20%, ${volts} V, 105 C, 2000-5000 h.`,
        datasheetUrl: 'https://industrial.panasonic.com/cdbs/www-data/pdf/RDE0000/ABA0000C1209.pdf', price: 0.35 + cv / 20000,
      });
    }
  }
  return out;
}

function bournsInductors() {
  const VALUES = [['1R0', 1], ['1R5', 1.5], ['2R2', 2.2], ['3R3', 3.3], ['4R7', 4.7], ['6R8', 6.8], ['100', 10], ['150', 15], ['220', 22], ['330', 33], ['470', 47], ['680', 68], ['101', 100]];
  const SERIES = [
    { s: 'SRN4018', pkg: '4.0 x 4.0 x 1.8 mm', base: 0.45, imax: 4.2 },
    { s: 'SRN6045TA', pkg: '6.0 x 6.0 x 4.5 mm', base: 0.62, imax: 6.5 },
    { s: 'SRR1260', pkg: '12.5 x 12.5 x 6.0 mm', base: 1.15, imax: 12 },
    { s: 'SRP7028A', pkg: '7.3 x 6.6 x 2.8 mm', base: 0.95, imax: 14 },
  ];
  const out = [];
  for (const ser of SERIES) {
    for (const [code, uh] of VALUES) {
      if (ser.s === 'SRP7028A' && uh > 22) continue;
      const amps = (ser.imax / Math.sqrt(uh)).toFixed(1);
      out.push({
        manufacturer: 'Bourns', mpn: `${ser.s}-${code}M`, category: 'Inductor', kind: 'passive', package: ser.pkg,
        name: `${uh} uH ${amps} A shielded power inductor, ${ser.s}`,
        description: `Bourns ${ser.s} shielded SMD power inductor, ${uh} uH, +/-20%, about ${amps} A saturation current, ${ser.pkg}. For buck and boost converters.`,
        datasheetUrl: `https://www.bourns.com/docs/product-datasheets/${ser.s.toLowerCase()}.pdf`, price: ser.base + uh / 400,
      });
    }
  }
  return out;
}

// Parts promised in FORMAT.md; generated rows above must contain them, others are added here.
const ANCHORS = [
  ['Samsung', 'CL10B224KO8NNNC', '220 nF 16 V X7R ceramic capacitor, 0603', 0.10],
  ['Samsung', 'CL21A106KAYNNNE', '10 uF 25 V X5R ceramic capacitor, 0805', 0.18],
  ['Samsung', 'CL21A226MQQNNNE', '22 uF 6.3 V X5R ceramic capacitor, 0805', 0.22],
  ['Samsung', 'CL31A476MQHNNNE', '47 uF 6.3 V X5R ceramic capacitor, 1206', 0.48],
  ['Samsung', 'CL21B105KBFNNNE', '1 uF 50 V X7R ceramic capacitor, 0805', 0.16],
  ['Samsung', 'CL10A475KO8NNNC', '4.7 uF 16 V X5R ceramic capacitor, 0603', 0.14],
  ['Samsung', 'CL10A105KB8NNNC', '1 uF 50 V X5R ceramic capacitor, 0603', 0.12],
  ['Samsung', 'CL05B104KO5NNNC', '100 nF 16 V X7R ceramic capacitor, 0402', 0.10],
  ['Murata', 'BLM18PG221SN1D', '220 Ohm at 100 MHz ferrite bead, 1.4 A, 0603', 0.12],
  ['Murata', 'BLM18AG601SN1D', '600 Ohm at 100 MHz ferrite bead, 0.5 A, 0603', 0.12],
  ['Murata', 'BLM18KG121TN1D', '120 Ohm at 100 MHz ferrite bead, 3 A, 0603', 0.14],
];

// ---------- listings ----------
const DIST = {
  DigiKey: { factor: 1.00, ship: 2, prefix: true, url: (m) => `https://www.digikey.ca/en/products/result?keywords=${encodeURIComponent(m)}` },
  Mouser: { factor: 0.98, ship: 3, url: (m) => `https://www.mouser.ca/c/?q=${encodeURIComponent(m)}` },
  LCSC: { factor: 0.55, ship: 8, url: (m) => `https://www.lcsc.com/search?q=${encodeURIComponent(m)}` },
  Farnell: { factor: 1.18, ship: 4, url: (m) => `https://uk.farnell.com/search?st=${encodeURIComponent(m)}` },
  Newark: { factor: 1.12, ship: 3, url: (m) => `https://canada.newark.com/search?st=${encodeURIComponent(m)}` },
  Arrow: { factor: 0.95, ship: 4, url: (m) => `https://www.arrow.com/en/products/search?q=${encodeURIComponent(m)}` },
  'RS Components': { factor: 1.15, ship: 4, url: (m) => `https://ca.rs-online.com/web/c/?searchTerm=${encodeURIComponent(m)}` },
  TME: { factor: 0.88, ship: 7, url: (m) => `https://www.tme.eu/en/katalog/?search=${encodeURIComponent(m)}` },
  'Future Electronics': { factor: 0.93, ship: 5, url: (m) => `https://www.futureelectronics.com/search?text=${encodeURIComponent(m)}` },
  Avnet: { factor: 0.92, ship: 6, url: (m) => `https://www.avnet.com/shop/us/search/${encodeURIComponent(m)}` },
  'Sager Electronics': { factor: 1.05, ship: 5, url: (m) => `https://www.sager.com/search?q=${encodeURIComponent(m)}` },
  'Allied Electronics': { factor: 1.10, ship: 4, url: (m) => `https://www.alliedelec.com/search/?q=${encodeURIComponent(m)}` },
};
const SECONDARY = ['LCSC', 'Farnell', 'Newark', 'Arrow', 'RS Components', 'TME', 'Future Electronics', 'Avnet', 'Sager Electronics', 'Allied Electronics'];
const MOUSER_PREFIX = {
  Yageo: '603', Samsung: '187', Murata: '81', Panasonic: '667', Bourns: '652', 'Texas Instruments': '595', STMicroelectronics: '511',
  Microchip: '579', 'Analog Devices': '584', NXP: '771', Nexperia: '771', Infineon: '726', onsemi: '863', Vishay: '78', 'Diodes Inc': '621',
  Rohm: '755', Toshiba: '757', Renesas: '968', Molex: '538', JST: '306', 'TE Connectivity': '571', Amphenol: '523', Hirose: '798',
  'Wurth Elektronik': '710', Littelfuse: '576', KEMET: '80', TDK: '810', Bosch: '262', Sensirion: '403', Espressif: '356',
  'Nordic Semiconductor': '949', Abracon: '815', 'Lite-On': '859', Kingbright: '604', Omron: '653', 'C&K': '611', 'E-Switch': '612', GCT: '640',
};
const mouserPrefix = (mfr) => MOUSER_PREFIX[mfr] || String(100 + (hash(mfr) % 900));

function packagingFor(p) {
  const pkg = `${p.package || ''} ${p.name}`;
  if (p.kind === 'passive' || p.kind === 'discrete') return 'Cut Tape';
  if (p.kind === 'connector' || p.kind === 'electromech') return /SMT|SMD|surface/i.test(pkg) && rnd(p.mpn, 'pk') < 0.5 ? 'Cut Tape' : 'Bulk';
  if (p.kind === 'module') return 'Tray';
  if (/DIP|PDIP|TO-220|TO-92/i.test(pkg)) return 'Tube';
  if (/LQFP|TQFP|BGA/i.test(pkg)) return 'Tray';
  return 'Cut Tape';
}

function stockFor(p, dist, salt) {
  const r = rnd(`${p.manufacturer}|${p.mpn}|${dist}`, salt);
  if (r < 0.05) return 0; // out of stock somewhere
  const scale = p.kind === 'passive' ? 400000 : p.kind === 'discrete' ? 60000 : p.kind === 'connector' ? 8000 : p.kind === 'module' ? 900 : 6000;
  return Math.max(1, Math.round(scale * Math.exp(4 * (r - 0.6))));
}

export function buildListings(p, usedSkus) {
  const key = `${p.manufacturer}|${p.mpn}`;
  const out = [];
  const take = (dist, sku) => {
    let s = sku.slice(0, 60);
    const used = usedSkus.get(dist) || usedSkus.set(dist, new Set()).get(dist);
    for (let i = 2; used.has(s.toUpperCase()); i++) s = `${sku.slice(0, 57)}-${i}`;
    used.add(s.toUpperCase());
    return s;
  };
  const add = (dist, sku, packaging, priceMul, minOrder, orderMultiple, stockSalt = 's') => {
    const d = DIST[dist];
    out.push({
      distributor: dist, sku: take(dist, sku), manufacturer: p.manufacturer, mpn: p.mpn, packaging,
      unitPrice: money(p.price * d.factor * priceMul * (0.92 + 0.16 * rnd(key, dist))),
      stock: stockFor(p, dist, stockSalt), estShipDays: d.ship + Math.floor(rnd(key, `${dist}ship`) * 3),
      productUrl: d.url(p.mpn), minOrder, orderMultiple,
    });
  };
  const pack = packagingFor(p);
  const passive = p.kind === 'passive';
  const reelQty = passive ? (/0402|0603/.test(p.package) ? 10000 : 5000) : p.kind === 'discrete' ? 3000 : 2500;

  // DigiKey and Mouser carry nearly everything
  if (rnd(key, 'dk') < 0.93) {
    add('DigiKey', `${p.mpn}${pack === 'Cut Tape' ? 'CT' : ''}-ND`, pack, 1, 1, 1);
    if (pack === 'Cut Tape' && (passive || p.kind === 'discrete' || rnd(key, 'dkr') < 0.35)) {
      add('DigiKey', `${p.mpn}TR-ND`, 'Tape & Reel', passive ? 0.12 : 0.55, reelQty, reelQty, 'r');
    }
  }
  if (rnd(key, 'mo') < 0.9) add('Mouser', `${mouserPrefix(p.manufacturer)}-${p.mpn}`, pack, 1, 1, 1);
  // One or two secondary distributors
  const n = rnd(key, 'n') < 0.55 ? 1 : 2;
  const start = Math.floor(rnd(key, 'sec') * SECONDARY.length);
  for (let i = 0; i < n; i++) {
    const dist = SECONDARY[(start + i * 3) % SECONDARY.length];
    if (dist === 'LCSC') {
      const lc = `C${100000 + (hash(`lcsc|${key}`) % 2900000)}`;
      add('LCSC', lc, pack === 'Bulk' ? 'Bulk' : 'Cut Tape', 1, passive ? 100 : p.kind === 'discrete' ? 20 : 1, passive ? 100 : p.kind === 'discrete' ? 20 : 1);
    } else if (dist === 'Farnell') add(dist, String(1000000 + (hash(`fa|${key}`) % 3999999)), pack, 1, passive ? 10 : 1, passive ? 5 : 1);
    else if (dist === 'Newark') add(dist, `${10 + (hash(`nw|${key}`) % 89)}AC${String(hash(`nw2|${key}`) % 10000).padStart(4, '0')}`, pack, 1, passive ? 10 : 1, passive ? 5 : 1);
    else if (dist === 'RS Components') add(dist, `${100 + (hash(`rs|${key}`) % 900)}-${String(hash(`rs2|${key}`) % 10000).padStart(4, '0')}`, pack, 1, passive ? 50 : 1, passive ? 50 : 1);
    else add(dist, p.mpn, pack, 1, passive ? 100 : 1, 1);
  }
  return out;
}

// ---------- assembly ----------
async function readJsonDir(dir) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json')).sort();
  return Promise.all(files.map(async (f) => ({ file: f, data: JSON.parse(await readFile(path.join(dir, f), 'utf8')) })));
}

const clip = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Build the full seed set. existingKeys: Set of "mfr|mpn" already in the A3 dump (left untouched). */
export async function buildCatalogue({ existingKeys = new Set(), existingSkus = new Map() } = {}) {
  const base = JSON.parse(await readFile(path.join(SEED_DIR, 'catalogue.json'), 'utf8'));
  const curated = await readJsonDir(path.join(SEED_DIR, 'catalogue', 'curated'));
  const projectFiles = await readJsonDir(path.join(SEED_DIR, 'catalogue', 'projects'));

  const parts = new Map();
  const add = (p, source) => {
    const k = `${p.manufacturer}|${p.mpn}`.toUpperCase();
    if (parts.has(k) || existingKeys.has(k)) return;
    if (!p.mpn || p.mpn.length > 60 || !p.name || !p.manufacturer || p.manufacturer.length > 60) return;
    parts.set(k, {
      manufacturer: p.manufacturer, mpn: p.mpn, name: clip(p.name, 100), category: singular(p.category),
      description: clip(p.description || null, 1000), datasheetUrl: p.datasheetUrl || null,
      package: p.package || '', price: Number(p.price) > 0 ? Number(p.price) : 1, kind: p.kind || 'ic', source,
    });
  };
  // Hand-checked parts first (they keep their own listings), then the rest
  for (const p of base.parts) add({ ...p, price: 1 }, 'checked');
  for (const p of [...yageoResistors(), ...panasonicResistors(), ...samsungMlcc(), ...murataMlcc(), ...electrolytics(), ...bournsInductors()]) add(p, 'parametric');
  for (const [manufacturer, mpn, name, price] of ANCHORS) {
    add({ manufacturer, mpn, name, price, kind: 'passive', category: name.includes('ferrite') ? 'Inductor' : 'Capacitor', package: name.split(', ').pop(),
      description: `${manufacturer} ${name.replace(/,.*/, '')}, ${name.split(', ').pop()} package.` }, 'parametric');
  }
  for (const { data } of curated) for (const p of data.parts) add(p, 'curated');
  for (const { data } of projectFiles) for (const p of data.parts || []) add(p, 'curated');

  const usedSkus = new Map();
  for (const [d, set] of existingSkus) usedSkus.set(d, new Set([...set].map((s) => s.toUpperCase())));
  for (const l of base.listings) (usedSkus.get(l.distributor) || usedSkus.set(l.distributor, new Set()).get(l.distributor)).add(l.sku.toUpperCase());

  const generated = [...parts.values()].filter((p) => p.source !== 'checked');
  const listings = [];
  for (const p of generated) listings.push(...buildListings(p, usedSkus));
  // ak_Listing_1: one listing per (distributor, part, packaging)
  const seen = new Set();
  const uniqueListings = listings.filter((l) => {
    const k = `${l.distributor}|${l.manufacturer}|${l.mpn}|${l.packaging}`.toUpperCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Marketplace projects: drop lines whose part is unknown (reported), keep order
  const allKeys = new Set([...parts.keys(), ...existingKeys]);
  const projects = [];
  const missing = [];
  for (const { data } of projectFiles) {
    for (const proj of data.projects) {
      const lines = [];
      const dup = new Set();
      for (const l of proj.lines) {
        const k = `${l.manufacturer}|${l.mpn}`.toUpperCase();
        if (!allKeys.has(k)) { missing.push(`${proj.title}: ${l.manufacturer} ${l.mpn}`); continue; }
        if (dup.has(k)) continue;
        dup.add(k);
        const canon = parts.get(k);
        lines.push({ manufacturer: canon ? canon.manufacturer : l.manufacturer, mpn: canon ? canon.mpn : l.mpn, quantity: l.quantity });
      }
      if (lines.length) projects.push({ ...proj, title: clip(proj.title, 100), bomName: clip(proj.bomName, 100), lines });
    }
  }

  return {
    checkedAt: CHECKED_AT,
    baseParts: base.parts.map((p) => ({ ...p, category: singular(p.category) })),
    baseListings: base.listings,
    baseProjects: base.projects,
    parts: generated,
    listings: uniqueListings,
    projects,
    missing,
  };
}
