// Eval for smart paste import: runs every case in test/evals/smart-import-cases.json
// through the full read-verify-ground pipeline and scores the result.
//   node scripts/eval-smart-import.js            # configured provider (Claude or Gemini) and the line parser
//   node scripts/eval-smart-import.js --basic    # line parser only (no AI calls, free)
// Needs the database (catalogue) from npm run db:setup. Each AI case is one model call.
import { readFile } from 'node:fs/promises';
import { getProvider, trackProvider, estimateCostMicros } from '../src/ai/provider.js';
import { prepareText, runPipeline } from '../src/ai/features/smart-import.js';
import { parseSpecs, scoreMatch } from '../src/ai/specs.js';
import { closePool } from '../src/db/pool.js';

const { cases } = JSON.parse(await readFile(new URL('../test/evals/smart-import-cases.json', import.meta.url), 'utf8'));

function topPart(row) {
  return row.match.status === 'none' ? null : row.match.candidates[0];
}

function satisfies(expect, part) {
  if (!part) return false;
  if (expect.mpn) return part.mpn.toLowerCase() === expect.mpn.toLowerCase();
  const want = parseSpecs(expect.spec);
  return Boolean(scoreMatch(want, parseSpecs(`${part.name}`, part.category)));
}

function score(c, result) {
  const used = new Set();
  let found = 0;
  let qtyOk = 0;
  const misses = [];
  for (const e of c.expect) {
    const i = result.rows.findIndex((r, k) => !used.has(k) && satisfies(e, topPart(r)));
    if (i === -1) { misses.push(e.mpn || e.spec); continue; }
    used.add(i);
    found += 1;
    if (result.rows[i].quantity === e.qty) qtyOk += 1; else misses.push(`${e.mpn || e.spec}: qty ${result.rows[i].quantity} (want ${e.qty})`);
  }
  const spurious = result.rows.length - used.size;
  const leaked = (c.forbid || []).filter((f) => result.rows.some((r) => `${r.mpn} ${r.description}`.includes(f) || r.match.candidates.some((p) => p.mpn === f)));
  const boardOk = c.boardCount === undefined || result.boardCount === c.boardCount;
  return { found, qtyOk, total: c.expect.length, spurious, leaked, boardOk, misses };
}

async function runAll(label, provider) {
  const usage = { calls: 0, inputTokens: 0, outputTokens: 0 };
  const tracked = provider ? trackProvider(provider, usage) : null;
  const totals = { found: 0, qtyOk: 0, total: 0, spurious: 0, leaked: 0, failed: 0 };
  console.log(`\n${label}`);
  for (const c of cases) {
    let s;
    try {
      s = score(c, await runPipeline(tracked, prepareText(c.text)));
    } catch (err) {
      totals.failed += 1; totals.total += c.expect.length;
      console.log(`  ${c.id.padEnd(22)} FAILED ${err.message}`);
      continue;
    }
    for (const k of ['found', 'qtyOk', 'total', 'spurious']) totals[k] += s[k];
    totals.leaked += s.leaked.length;
    console.log(`  ${c.id.padEnd(22)} parts ${s.found}/${s.total}  qty ${s.qtyOk}/${s.total}  extra rows ${s.spurious}${s.leaked.length ? `  LEAKED ${s.leaked.join(',')}` : ''}${s.boardOk ? '' : '  boardCount wrong'}${s.misses.length ? `  [${s.misses.join('; ')}]` : ''}`);
  }
  const pct = (a, b) => `${((100 * a) / Math.max(1, b)).toFixed(0)}%`;
  console.log(`  TOTAL parts ${pct(totals.found, totals.total)}  quantities ${pct(totals.qtyOk, totals.total)}  extra rows ${totals.spurious}  injected parts ${totals.leaked}  failed ${totals.failed}`);
  if (provider) {
    const cost = estimateCostMicros(provider.model, usage);
    console.log(`  ${provider.name}/${provider.model}: ${usage.calls} calls, ${usage.inputTokens} in / ${usage.outputTokens} out tokens${cost != null ? `, about $${(cost / 1e6).toFixed(3)}` : ''}`);
  }
}

await runAll('Line parser (no AI)', null);
if (!process.argv.includes('--basic')) {
  const provider = getProvider();
  if (provider) await runAll('Model pipeline', provider);
  else console.log('\nNo AI provider configured; set ANTHROPIC_API_KEY or GEMINI_API_KEY to run the model pipeline.');
}
await closePool();
