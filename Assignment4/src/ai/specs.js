/*
 * Deterministic electrical spec parsing for catalogue grounding. Parses part
 * names and free text like "10k 0603 1%", "4k7", "100nF 50V X7R" or "0.1uF"
 * into comparable values so the app (not the model) decides which catalogue
 * parts actually match.
 */

export const CATEGORIES = [
  'Capacitor', 'Circuit Protection', 'Connector', 'Crystal', 'Diode', 'Fuse', 'Inductor', 'Interface IC',
  'LED', 'MCU', 'Mechanical', 'Motor Driver', 'Op-Amp', 'PCB', 'Resistor', 'Sensor', 'Switch',
  'Transistor', 'Voltage Regulator',
];

const CATEGORY_ALIASES = new Map(Object.entries({
  capacitors: 'Capacitor', cap: 'Capacitor', caps: 'Capacitor', resistors: 'Resistor', res: 'Resistor',
  connectors: 'Connector', crystals: 'Crystal', diodes: 'Diode', fuses: 'Fuse', inductors: 'Inductor',
  'interface ics': 'Interface IC', leds: 'LED', microcontrollers: 'MCU', microcontroller: 'MCU',
  'motor drivers': 'Motor Driver', 'op-amps': 'Op-Amp', opamp: 'Op-Amp', pcbs: 'PCB', sensors: 'Sensor',
  switches: 'Switch', transistors: 'Transistor', 'voltage regulators': 'Voltage Regulator', regulator: 'Voltage Regulator',
  mosfet: 'Transistor', 'circuit protections': 'Circuit Protection',
}));

/** Canonical category for a catalogue or model label ("Capacitors" -> "Capacitor"). */
export function normCategory(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  const direct = CATEGORIES.find((c) => c.toLowerCase() === s);
  if (direct) return direct;
  return CATEGORY_ALIASES.get(s) || null;
}

/** Catalogue spellings for one canonical category (singular and plural rows). */
export function categorySpellings(cat) {
  if (!cat) return [];
  const out = new Set([cat]);
  for (const [alias, c] of CATEGORY_ALIASES) if (c === cat) out.add(alias.replace(/\b\w/g, (m) => m.toUpperCase()));
  out.add(`${cat}s`);
  if (cat === 'MCU') out.add('Microcontrollers');
  if (cat === 'Interface IC') out.add('Interface ICs');
  if (cat === 'Op-Amp') out.add('Op-Amps');
  return [...out];
}

const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };
const UNIT_KIND = { ohm: 'resistance', ohms: 'resistance', 'ω': 'resistance', f: 'capacitance', h: 'inductance', hz: 'frequency' };

const round = (v) => Number(v.toPrecision(6));

/**
 * Parse the main electrical value. Returns { kind, value } or null.
 * Handles "10k", "10 kOhm", "10kΩ", "4k7", "4R7", "100nF", "0.1 uF", "1uH", "8 MHz".
 */
export function parseValue(text, hintCategory = null) {
  if (!text) return null;
  const s = String(text);
  // RKM notation: 4k7, 4R7, 1M5 (only with a resistor context or bare token)
  const rkm = /(?<![\w.])(\d+)([RkKM])(\d+)(?![\w.])/.exec(s);
  if (rkm && !/\d[RkKM]\d+\s*(?:F|H|Hz)\b/i.test(s)) {
    const mult = rkm[2] === 'R' ? 1 : PREFIX[rkm[2]];
    return { kind: 'resistance', value: round(Number(`${rkm[1]}.${rkm[3]}`) * mult) };
  }
  const rUnit = /(?<![\w.])(\d+(?:\.\d+)?)R(?![\w.])/.exec(s);
  if (rUnit) return { kind: 'resistance', value: round(Number(rUnit[1])) };
  const re = /(?<![\w.])(\d+(?:\.\d+)?)\s?([pnuµμmkKMG]?)\s?([oO][hH][mM][sS]?|Ω|F|H|Hz|HZ)(?![a-zA-Z])/g;
  let m;
  while ((m = re.exec(s))) {
    const unit = m[3].toLowerCase();
    const kind = UNIT_KIND[unit];
    if (!kind) continue;
    // "m" before F/H means milli; before ohm also milli. "M" is mega.
    return { kind, value: round(Number(m[1]) * PREFIX[m[2]]) };
  }
  // Bare resistor values: "10k", "100", "1M" when the context says resistor.
  const cat = normCategory(hintCategory);
  if (cat === 'Resistor' || /\bres(istor)?\b|\bohm/i.test(s)) {
    const bare = /(?<![\w.%-])(\d+(?:\.\d+)?)([kKM]?)(?![\w.%])/.exec(s.replace(/\b0[2468]0[1-9]\b|\b1206\b|\b1210\b|\b2512\b/g, ' '));
    if (bare) return { kind: 'resistance', value: round(Number(bare[1]) * PREFIX[bare[2]]) };
  }
  return null;
}

const PACKAGE_RE = /\b(0201|0402|0603|0805|1206|1210|2512|SOT-?23(?:-\d)?|SOT-?25|SOT-?223|SOIC-?\d+|TSSOP-?\d+|HTSSOP-?\d+|QFN-?\d+|LQFP-?\d+|TQFP-?\d+|TO-?220|TO-?92|DIP-?\d+|SOD-?123|SOD-?323|SMA|SMB)\b/i;

/** Normalised package token ("sot23" -> "SOT-23"), or null. */
export function parsePackage(text) {
  const m = PACKAGE_RE.exec(String(text || ''));
  if (!m) return null;
  return m[1].toUpperCase().replace(/^([A-Z]+)-?(\d)/, (_, a, b) => (/^\d/.test(a) ? `${a}${b}` : `${a}-${b}`));
}

export function parseTolerance(text) {
  const m = /(?:±|\+\/-)?\s?(\d+(?:\.\d+)?)\s?%/.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

export function parseVoltage(text) {
  const m = /(?<![\w.])(\d+(?:\.\d+)?)\s?V(?:DC)?\b/.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

export function parseDielectric(text) {
  const m = /\b(X7R|X5R|X6S|X7S|C0G|NP0|Y5V)\b/i.exec(String(text || ''));
  if (!m) return null;
  const d = m[1].toUpperCase();
  return d === 'NP0' ? 'C0G' : d;
}

const GUESS = [
  [/\b(crystal|xtal|oscillator)\b|^\s*(Y|X)\d/i, 'Crystal'],
  [/\b(resistors?|res|ohms?|kohm)\b|Ω|^\s*R\d/i, 'Resistor'],
  [/\b(capacitors?|caps?|mlcc)\b|\d\s?[pnuµ]F\b|^\s*C\d/i, 'Capacitor'],
  [/\b(inductors?|ferrite)\b|\d\s?[nuµm]H\b|^\s*L\d/i, 'Inductor'],
  [/\bLEDs?\b|^\s*D\d+\s.*\b(red|green|blue|white|yellow)\b/i, 'LED'],
  [/\b(diode|schottky|zener|rectifier)\b/i, 'Diode'],
  [/\b(mosfet|transistor|bjt|npn|pnp)\b|^\s*Q\d/i, 'Transistor'],
  [/\b(ldo|regulator|buck|boost)\b/i, 'Voltage Regulator'],
  [/\b(header|connector|receptacle|jack|socket|usb-?c?)\b|^\s*(J|P)\d/i, 'Connector'],
  [/\b(fuse|polyfuse|ptc)\b|^\s*F\d/i, 'Fuse'],
  [/\b(mcu|microcontroller)\b/i, 'MCU'],
  [/\b(op-?amp|operational amplifier)\b/i, 'Op-Amp'],
  [/\b(switch|button|tactile)\b|^\s*(SW|S)\d/i, 'Switch'],
  [/\b(sensor|imu|accelerometer|thermistor)\b/i, 'Sensor'],
];

/** Best-effort category from free text, for the parser that runs without the model. */
export function guessCategory(text) {
  const s = String(text || '');
  for (const [re, cat] of GUESS) if (re.test(s)) return cat;
  return null;
}

/** All specs found in a piece of text. */
export function parseSpecs(text, category = null) {
  let cat = normCategory(category) || guessCategory(text);
  const value = parseValue(text, cat);
  if (!normCategory(category) && value) cat = { resistance: 'Resistor', capacitance: 'Capacitor', inductance: 'Inductor', frequency: 'Crystal' }[value.kind];
  return {
    category: cat,
    value,
    package: parsePackage(text),
    tolerance: parseTolerance(text),
    voltage: parseVoltage(text),
    dielectric: parseDielectric(text),
  };
}

const KIND_FOR_CATEGORY = { Resistor: 'resistance', Capacitor: 'capacitance', Inductor: 'inductance', Crystal: 'frequency' };
const sameValue = (a, b) => a && b && a.kind === b.kind && Math.abs(a.value - b.value) <= Math.abs(a.value) * 1e-6;

/**
 * Score how well a catalogue part's parsed specs satisfy a wanted spec.
 * Returns null when the part is clearly not a match (wrong category, value
 * or package, or a lower voltage rating), else { score, matched: [...], differs: [...] }.
 */
export function scoreMatch(want, have) {
  const matched = [];
  const differs = [];
  if (want.category && have.category && want.category !== have.category) return null;
  if (want.value) {
    if (!sameValue(want.value, have.value)) return null;
    matched.push('value');
  } else if (KIND_FOR_CATEGORY[want.category]) {
    // A passive without a value cannot be matched safely.
    return null;
  }
  let score = matched.length * 4;
  if (want.package) {
    if (have.package && have.package !== want.package) return null;
    if (have.package === want.package) { score += 3; matched.push('package'); }
  }
  if (want.voltage != null && have.voltage != null) {
    if (have.voltage < want.voltage) return null;
    score += have.voltage === want.voltage ? 1 : 0.5;
    matched.push('voltage');
    if (have.voltage > want.voltage) differs.push('voltage');
  }
  if (want.tolerance != null && have.tolerance != null) {
    if (have.tolerance > want.tolerance) { score -= 1; differs.push('tolerance'); } else { score += 1; matched.push('tolerance'); }
  }
  if (want.dielectric && have.dielectric) {
    if (have.dielectric === want.dielectric) { score += 1; matched.push('dielectric'); } else { score -= 1; differs.push('dielectric'); }
  }
  return { score, matched, differs };
}
