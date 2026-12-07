// Deterministic sample activity for the seed: shopper customer rows and part reviews.
// Shoppers are A3 customer rows only (no Better Auth account), so they cannot sign in.
// Reviews go on the A4 catalogue parts only; A3 sample parts keep their original reviews.
// C1 (StarRating 1..5) and C6 (one review per customer per part, the review PK) hold by construction.

function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const rnd = (key, salt) => hash(`${salt}|${key}`) / 0x100000000;
const pick = (arr, key, salt) => arr[Math.floor(rnd(key, salt) * arr.length)];

const FIRST = ['Maya', 'Noah', 'Priya', 'Lucas', 'Amara', 'Ethan', 'Sofia', 'Omar', 'Hana', 'Diego', 'Zoe', 'Ravi', 'Chloe', 'Mateo',
  'Aiden', 'Leah', 'Kenji', 'Nadia', 'Felix', 'Ines', 'Samir', 'Grace', 'Tomas', 'Yara', 'Owen', 'Mei', 'Jonah', 'Aaliyah', 'Viktor',
  'Elena', 'Arjun', 'Freya', 'Kofi', 'Lina', 'Marcus', 'Sana', 'Theo', 'Rosa', 'Ibrahim', 'Clara', 'Daniel', 'Anika', 'Hugo', 'Fatima',
  'Isaac', 'Jade', 'Mohammed', 'Nora', 'Pablo', 'Quinn', 'Rahul', 'Selin', 'Tariq', 'Uma', 'Wei', 'Xavier', 'Yusuf', 'Zara', 'Ben', 'Ada'];
const LAST = ['Okafor', 'Tremblay', 'Nguyen', 'Silva', 'Kowalski', 'Haddad', 'Sato', 'Murphy', 'Patel', 'Rossi', 'Andersen', 'Kim',
  'Garcia', 'Dubois', 'Mensah', 'Ivanova', 'Chen', 'Khan', 'Lambert', 'Novak', 'Osei', 'Fischer', 'Moreau', 'Singh', 'Larsen', 'Ahmed',
  'Bianchi', 'Castillo', 'Duarte', 'Eriksen', 'Fontaine', 'Gagnon', 'Hoang', 'Iyer', 'Jensen', 'Kaur', 'Leblanc', 'Mori', 'Nakamura',
  "O'Brien", 'Pereira', 'Quispe', 'Reyes', 'Schmidt', 'Tanaka', 'Usman', 'Vargas', 'Walsh', 'Yilmaz', 'Zhou'];

/** 359 shopper rows: { email, username, first, last }. */
export function shoppers(count = 359) { // prime, so any step visits distinct reviewers
  const out = [];
  for (let i = 0; i < count; i++) {
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length];
    const n = 100 + (hash(`shopper|${i}`) % 900);
    const slug = `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '');
    out.push({ email: `${slug}${n}@example.org`, username: `${first[0]}${last.replace(/[^A-Za-z]/g, '')}${n}`.toLowerCase().slice(0, 30), first, last });
  }
  return out;
}

const GROUP = {
  Resistor: 'passive', Capacitor: 'passive', Inductor: 'passive',
  Diode: 'discrete', Transistor: 'discrete', 'Circuit Protection': 'discrete', LED: 'discrete', Optoelectronics: 'discrete',
  Connector: 'mech', Switch: 'mech', Relay: 'mech', Crystal: 'discrete',
  'Wireless Module': 'module', Display: 'module', Sensor: 'sensor',
};
const groupOf = (category) => GROUP[category] || 'ic';

const TEXT = {
  passive: {
    pos: ['Values measured well inside tolerance on every one I checked.', 'Reels arrive well packed and the markings are consistent.',
      'Solders cleanly with paste and a hot plate, no tombstoning.', 'My default part for this value now.', 'Cheap, accurate and always in stock.',
      'Checked a dozen on the LCR meter, all within spec.', 'Exactly what the datasheet says, no surprises.'],
    mid: ['Does the job. Tolerance is fine for general use.', 'Okay part, but buy the reel only if you really need that many.',
      'Fine for prototypes. The 0402 size is fiddly to hand solder.', 'Works, though derating at voltage is more than I expected.'],
    neg: ['Capacitance dropped a lot with DC bias, check the curves first.', 'Two of the batch were out of tolerance.',
      'Cut tape arrived crushed and half the parts were loose.'],
  },
  discrete: {
    pos: ['Switches cleanly and runs cool at my load current.', 'Clear markings and consistent parameters across the batch.',
      'Drop-in part for this footprint, used it on several boards.', 'Low leakage and matches the datasheet curves.',
      'Bright, even colour and survived reflow without issues.', 'Reliable and cheap. I keep a strip of these in the lab.'],
    mid: ['Works, but runs warmer than I hoped near the rated current.', 'Fine part. The package is small for hand soldering.',
      'Does what it says. Datasheet thermal numbers are optimistic.', 'Good enough for hobby builds.'],
    neg: ['Failed after a short overload, add margin.', 'Parameters varied more between parts than expected.',
      'Got the wrong marking code on a couple, check before you place them.'],
  },
  mech: {
    pos: ['Solid retention and a satisfying click when mated.', 'Pins line up perfectly with the footprint from the datasheet.',
      'Feels robust, survived a lot of plug cycles in testing.', 'Good tactile feel and consistent actuation force.',
      'Housings and crimps fit together exactly as they should.', 'Holds up well in a vibrating robot chassis.'],
    mid: ['Fine, but you need the right crimp tool to get good results.', 'Works, though the plastic feels a bit thin.',
      'Okay part. Check the mating connector part number carefully.', 'Does the job. Bounce needs filtering in firmware.'],
    neg: ['Latch broke after a few insertions.', 'Footprint in my library was wrong for this variant, double check the drawing.',
      'Contacts got loose quickly in a moving assembly.'],
  },
  ic: {
    pos: ['Easy to bring up, the reference design worked first time.', 'Great datasheet and plenty of application notes.',
      'Runs cool and the performance matches the spec tables.', 'Solid part with a good toolchain and examples.',
      'Used it in three projects now without a single failure.', 'Low noise and stable once the layout follows the guidelines.',
      'Pin compatible with the part I was replacing, saved a respin.'],
    mid: ['Works well, but the exposed pad makes hand soldering hard.', 'Good part, though stock comes and goes at some distributors.',
      'Fine once configured. The register map takes some reading.', 'Does the job. Quiescent current is higher than I wanted.'],
    neg: ['Very sensitive to layout, my first board oscillated.', 'Lead time was long and stock disappeared mid-project.',
      'Errata bit me hard, read them before you design it in.'],
  },
  sensor: {
    pos: ['Readings track my reference instrument closely.', 'Simple I2C setup and the library support is good.',
      'Low noise and fast response, great for logging.', 'Calibrated out of the box, minimal offset.',
      'Tiny package but well worth it for the accuracy.'],
    mid: ['Accurate enough, but self-heating skews temperature a little.', 'Works, though the LGA package needs a stencil.',
      'Good once you add the recommended filtering.', 'Fine sensor. Drift over weeks is noticeable.'],
    neg: ['Readings drifted badly after reflow, needed a long recovery.', 'Lots of noise unless the supply is very clean.',
      'Hard to solder by hand and one died during rework.'],
  },
  module: {
    pos: ['Certified module saved us a lot of RF work.', 'Range was better than expected with the onboard antenna.',
      'Plug and play with the vendor SDK.', 'Crisp display and simple to drive.', 'Reliable connection in a crowded 2.4 GHz lab.'],
    mid: ['Works, but antenna placement matters a lot.', 'Good module, though the current draw during transmit is high.',
      'Fine, but documentation for low-power modes is thin.'],
    neg: ['Kept dropping the connection until I reworked the ground plane.', 'One unit arrived with a damaged antenna pad.'],
  },
};

/** Rating near the part's quality, clamped to 1..5 (C1). */
function stars(quality, key) {
  const r = rnd(key, 'stars');
  const noise = r < 0.08 ? -2 : r < 0.22 ? -1 : r > 0.86 ? 1 : 0;
  return Math.max(1, Math.min(5, Math.round(quality + noise)));
}

function reviewText(part, star, key) {
  if (rnd(key, 'blank') < 0.18) return null; // rating only
  const bank = TEXT[groupOf(part.category)];
  const tone = star >= 4 ? 'pos' : star === 3 ? 'mid' : 'neg';
  const first = pick(bank[tone], key, 't1');
  if (rnd(key, 'len') < 0.45) return first;
  let second = pick(bank[tone], key, 't2');
  if (second === first) second = bank[tone][(bank[tone].indexOf(first) + 1) % bank[tone].length];
  return `${first} ${second}`;
}

/**
 * Reviews for the given catalogue parts.
 * parts: [{ manufacturer, mpn, category, popular }]; reviewers: shopper rows.
 * Parts used in Marketplace projects get the most reviews; passives the fewest.
 */
export function buildReviews(parts, reviewers) {
  const out = [];
  for (const p of parts) {
    const key = `${p.manufacturer}|${p.mpn}`;
    const group = groupOf(p.category);
    let n = 0;
    if (p.popular) n = 5 + Math.floor(rnd(key, 'n') * 20);
    else if (group !== 'passive' && rnd(key, 'has') < 0.35) n = 1 + Math.floor(rnd(key, 'n') * 7);
    else if (group === 'passive' && rnd(key, 'has') < 0.08) n = 1 + Math.floor(rnd(key, 'n') * 4);
    if (!n) continue;
    const quality = 3.3 + 1.6 * rnd(key, 'q');
    const start = Math.floor(rnd(key, 'start') * reviewers.length);
    const step = 1 + Math.floor(rnd(key, 'step') * 40);
    const used = new Set();
    for (let i = 0; i < n && i < reviewers.length; i++) {
      const who = reviewers[(start + i * step) % reviewers.length];
      if (used.has(who.email)) continue; // C6: one review per customer per part
      used.add(who.email);
      const rkey = `${key}|${who.email}`;
      const s = stars(quality, rkey);
      out.push({ email: who.email, manufacturer: p.manufacturer, mpn: p.mpn, stars: s, text: reviewText(p, s, rkey) });
    }
  }
  return out;
}
