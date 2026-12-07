// Unit tests for the AI layer: no database, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecs, scoreMatch, normCategory } from '../src/ai/specs.js';
import { validate, assertValid } from '../src/ai/schema.js';
import { countRefs, amountsGrounded, plainText } from '../src/ai/text.js';
import { AiError } from '../src/ai/errors.js';
import { createLimiter } from '../src/ai/ratelimit.js';
import { createGeminiProvider } from '../src/ai/providers/gemini.js';
import { createAnthropicProvider, toAnthropicSchema } from '../src/ai/providers/anthropic.js';
import { createMockProvider } from '../src/ai/providers/mock.js';
import { trackProvider, estimateCostMicros } from '../src/ai/provider.js';
import { basicExtract, prepareText, verifyRows, PROMPT as IMPORT_PROMPT } from '../src/ai/features/smart-import.js';
import { validatePicks, compareSpecs } from '../src/ai/features/substitutes.js';
import { parseChat, toSegments, runTool } from '../src/ai/features/assistant.js';

test('spec parser reads values, packages and ratings in common notations', () => {
  const r = parseSpecs('R1-R4 4k7 0603 1%');
  assert.equal(r.category, 'Resistor');
  assert.deepEqual(r.value, { kind: 'resistance', value: 4700 });
  assert.equal(r.package, '0603');
  assert.equal(r.tolerance, 1);
  const c = parseSpecs('0.1 uF 50V X7R cap 0603');
  assert.equal(c.category, 'Capacitor');
  assert.equal(c.value.value, 1e-7);
  assert.equal(c.voltage, 50);
  assert.equal(c.dielectric, 'X7R');
  assert.equal(parseSpecs('10 kOhm 1% thick film resistor, 0603').value.value, 10000);
  assert.equal(parseSpecs('8 MHz crystal, 18 pF').category, 'Crystal');
  assert.equal(parseSpecs('220R').value.value, 220);
  assert.equal(parseSpecs('sot23 mosfet').package, 'SOT-23');
  assert.equal(normCategory('Capacitors'), 'Capacitor');
});

test('spec scoring rejects wrong value, package or a lower voltage rating', () => {
  const want = parseSpecs('100nF 50V X7R 0603');
  assert.ok(scoreMatch(want, parseSpecs('100 nF 50 V X7R ceramic capacitor, 0603')));
  assert.equal(scoreMatch(want, parseSpecs('100nF 16V X7R capacitor 0603')), null, 'lower voltage rating');
  assert.equal(scoreMatch(want, parseSpecs('100nF 50V X7R capacitor 0805')), null, 'wrong package');
  assert.equal(scoreMatch(want, parseSpecs('10nF 50V X7R capacitor 0603')), null, 'wrong value');
  const higher = scoreMatch(want, parseSpecs('100nF 100V X7R capacitor 0603'));
  assert.ok(higher && higher.differs.includes('voltage'));
  assert.equal(scoreMatch(parseSpecs('resistor 0603'), parseSpecs('10k resistor 0603')), null, 'passive without a value');
});

test('schema validator enforces types, enums, anyOf, limits and closed objects', () => {
  const schema = {
    type: 'object',
    properties: {
      rows: { type: 'array', maxItems: 2, items: { type: 'object', properties: { q: { type: ['integer', 'null'], minimum: 1 }, c: { anyOf: [{ type: 'string', enum: ['A'] }, { type: 'null' }] } }, required: ['q'] } },
    },
    required: ['rows'],
    additionalProperties: false,
  };
  assert.deepEqual(validate(schema, { rows: [{ q: 1, c: 'A' }, { q: null, c: null }] }), []);
  assert.ok(validate(schema, { rows: [{ q: 0 }] }).length, 'minimum');
  assert.ok(validate(schema, { rows: [{ q: 1, c: 'B' }] }).length, 'anyOf enum');
  assert.ok(validate(schema, { rows: [{ q: 1 }, { q: 2 }, { q: 3 }] }).length, 'maxItems');
  assert.ok(validate(schema, { rows: [], extra: 1 }).length, 'additionalProperties');
  assert.ok(validate(schema, { rows: [{}] }).length, 'required');
  assert.throws(() => assertValid(schema, {}), (e) => e instanceof AiError && e.outcome === 'invalid_output');
});

test('Claude schema conversion strips unsupported keywords and closes objects', () => {
  const s = toAnthropicSchema(IMPORT_PROMPT.schema);
  const json = JSON.stringify(s);
  assert.ok(!/maxItems|maxLength|minimum|maximum/.test(json));
  assert.equal(s.additionalProperties, false);
  assert.equal(s.properties.rows.items.additionalProperties, false);
  assert.ok(s.properties.rows.items.properties.category.anyOf, 'anyOf kept');
});

test('reference designators are counted', () => {
  assert.equal(countRefs('R1-R4, R7'), 5);
  assert.equal(countRefs('C1 C2 C10-C12'), 5);
  assert.equal(countRefs('U1'), 1);
  assert.equal(countRefs(''), 0);
  assert.equal(countRefs('R9-R1'), 0, 'reversed range is ignored');
});

test('money in model text must appear in the facts', () => {
  assert.ok(amountsGrounded('Costs 12.40 CAD for 50 parts', 'best total 12.40 CAD'));
  assert.ok(!amountsGrounded('Costs 9.99 CAD', 'best total 12.40 CAD'));
  assert.equal(plainText('<b>Hi</b> [link](http://x) **bold** `code`', 100), 'Hi link bold code');
});

test('basic parser handles designators, quantities and part numbers without a model', () => {
  const lines = prepareText([
    "Hey, here's the BOM, we're building 25 boards.",
    'R1-R4  10k 0603 1%',
    'U1 STM32G431CBT6 x1',
    '2x BME280',
    'Total: $42.10',
  ].join('\n'));
  const { rows, boardCount } = basicExtract(lines);
  assert.equal(boardCount, 25);
  assert.deepEqual(rows.map((r) => r.line), [2, 3, 4]);
  assert.equal(rows[0].refs, 'R1-R4');
  assert.equal(rows[1].mpn, 'STM32G431CBT6');
  assert.equal(rows[1].quantity, 1);
  assert.equal(rows[2].mpn, 'BME280');
  assert.equal(rows[2].quantity, 2);
});

test('pasted text is bounded', () => {
  assert.throws(() => prepareText('   '), (e) => e.status === 422);
  assert.throws(() => prepareText('x'.repeat(21 * 1024)), (e) => e.status === 422);
  assert.throws(() => prepareText('a\n'.repeat(400)), (e) => e.status === 422);
});

test('verification drops part numbers that are not in the pasted text', () => {
  const lines = ['R1-R4 10k 0603', 'U1 STM32G431CBT6'];
  const rows = verifyRows([
    { line: 1, quantity: null, refs: 'R1-R4', manufacturer: 'Yageo', mpn: 'RC0603FR-0710KL', description: '10k 0603', category: 'Resistor' },
    { line: 2, quantity: 3, refs: 'U1', manufacturer: null, mpn: 'stm32g431cbt6', description: 'MCU', category: 'MCU' },
    { line: 9, quantity: 1, refs: '', manufacturer: null, mpn: null, description: 'out of range', category: null },
  ], lines);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].mpn, null, 'invented part number dropped');
  assert.equal(rows[0].manufacturer, null, 'invented manufacturer dropped');
  assert.equal(rows[0].quantity, 4, 'quantity from designators');
  assert.match(rows[0].warnings[0], /not found in the pasted text/);
  assert.equal(rows[1].mpn, 'stm32g431cbt6');
  assert.match(rows[1].warnings[0], /lists 1 parts but the quantity says 3/);
});

test('Gemini adapter retries a 503, sends tools and echoes model turns verbatim', async () => {
  const bodies = [];
  let n = 0;
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    n += 1;
    if (n === 1) return new Response('{}', { status: 503 });
    if (n === 2) {
      return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ functionCall: { name: 'lookup', args: { line: 'L1' } }, thoughtSignature: 'sig-A' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, thoughtsTokenCount: 3 } }));
    }
    return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'done' }] } }] }));
  };
  const p = createGeminiProvider({ apiKey: 'k', model: 'gemini-2.5-flash', timeoutMs: 1000, fetchImpl, sleep: async () => {} });
  const s = p.session({ system: 'sys', tools: [{ name: 'lookup', description: 'd', parameters: { type: 'object', properties: { line: { type: 'string' } }, required: ['line'] } }] });
  const t1 = await s.send('hello');
  assert.equal(t1.toolCalls[0].name, 'lookup');
  assert.deepEqual(t1.usage, { inputTokens: 10, outputTokens: 5 });
  assert.equal(bodies[1].tools[0].functionDeclarations[0].name, 'lookup');
  const t2 = await s.send([{ id: t1.toolCalls[0].id, name: 'lookup', result: { ok: true } }]);
  assert.equal(t2.text, 'done');
  const last = bodies[2].contents;
  assert.equal(last[1].parts[0].thoughtSignature, 'sig-A', 'signature echoed');
  assert.deepEqual(last[2].parts[0].functionResponse, { name: 'lookup', response: { result: { ok: true } } });
});

test('Gemini adapter reports HTTP errors without leaking the key', async () => {
  const p = createGeminiProvider({ apiKey: 'secret-key', model: 'gemini-2.5-flash', timeoutMs: 1000, maxRetries: 0, fetchImpl: async () => new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), { status: 403 }) });
  await assert.rejects(p.session({ system: 's' }).send('x'), (e) => e instanceof AiError && e.outcome === 'provider_error' && !e.message.includes('secret-key'));
});

test('Claude adapter sends tool results in one user turn and keeps assistant content', async () => {
  const calls = [];
  const replies = [
    { stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'tool_use', id: 'tu_1', name: 'lookup', input: { line: 'L2' } }], usage: { input_tokens: 5, output_tokens: 7 } },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'answer' }], usage: { input_tokens: 9, output_tokens: 3 } },
    { stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [], usage: {} },
  ];
  const client = { messages: { create: async (params) => { calls.push(structuredClone(params)); return replies.shift(); } } };
  const p = createAnthropicProvider({ model: 'claude-haiku-5-5', timeoutMs: 1000, client });
  const s = p.session({ system: 'sys', tools: [{ name: 'lookup', description: 'd', parameters: { type: 'object', properties: { line: { type: 'string' } }, required: ['line'] } }] });
  const t1 = await s.send('q');
  assert.deepEqual(t1.toolCalls, [{ id: 'tu_1', name: 'lookup', args: { line: 'L2' } }]);
  assert.equal(calls[0].tools[0].input_schema.additionalProperties, false);
  assert.equal(calls[0].temperature, undefined, 'no sampling parameters');
  const t2 = await s.send([{ id: 'tu_1', name: 'lookup', result: { a: 1 } }]);
  assert.equal(t2.text, 'answer');
  assert.equal(calls[1].messages[1].content[0].type, 'thinking', 'assistant content kept verbatim');
  assert.deepEqual(calls[1].messages[2].content, [{ type: 'tool_result', tool_use_id: 'tu_1', content: '{"a":1}' }]);
  await assert.rejects(s.send('again'), (e) => e.outcome === 'refused');
});

test('tracked provider validates structured output and unknown tools, and sums usage', async () => {
  const usage = { calls: 0, inputTokens: 0, outputTokens: 0 };
  const mock = createMockProvider({ respond: ({ history }) => (history.length === 1 ? { json: { n: 'bad' }, inputTokens: 3, outputTokens: 4 } : { toolCalls: [{ name: 'nope' }] }) });
  const tracked = trackProvider(mock, usage);
  await assert.rejects(tracked.session({ system: 's', schema: { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] } }).send('x'), (e) => e.outcome === 'invalid_output');
  assert.deepEqual(usage, { calls: 1, inputTokens: 3, outputTokens: 4 });
  const s = tracked.session({ system: 's', tools: [{ name: 'real', description: '', parameters: { type: 'object', properties: {} } }] });
  await s.send('a').catch(() => {});
  await assert.rejects(s.send('b'), (e) => e.outcome === 'invalid_output');
  assert.equal(estimateCostMicros('claude-opus-5-5', { inputTokens: 1000, outputTokens: 100 }), 6000);
  assert.equal(estimateCostMicros('unknown-model', { inputTokens: 1, outputTokens: 1 }), null);
});

test('burst limiter blocks after the window fills and recovers', () => {
  const l = createLimiter({ windowMs: 1000, max: 2 });
  assert.ok(l.hit('a', 0).ok);
  assert.ok(l.hit('a', 10).ok);
  const blocked = l.hit('a', 20);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.ok(l.hit('b', 20).ok, 'other keys unaffected');
  assert.ok(l.hit('a', 1011).ok, 'window slides');
});

test('substitute picks are limited to known ids and grounded amounts', () => {
  const candidates = [
    { id: 'S1', facts: ['In stock; best estimated total 12.40 CAD from Mouser.'] },
    { id: 'S2', facts: ['No catalogue offers.'] },
  ];
  const out = validatePicks({
    summary: 'Use S1 at 99.00 CAD',
    picks: [
      { id: 'S9', reason: 'not a candidate', caveat: '' },
      { id: 'S1', reason: 'Cheapest at 12.40 CAD.', caveat: '' },
      { id: 'S2', reason: 'Only 3.10 CAD.', caveat: '' },
      { id: 'S1', reason: 'duplicate', caveat: '' },
    ],
  }, candidates);
  assert.deepEqual(out.picks.map((p) => p.id), ['S1']);
  assert.equal(out.summary, '', 'summary with an invented amount is dropped');
  assert.deepEqual(compareSpecs(parseSpecs('100nF 50V X7R 0603'), parseSpecs('100nF 100V X7R 0603')), ['Same value (100 nF)', 'Same package (0603)', 'Rated 100 V vs 50 V']);
});

test('assistant input is bounded and answers resolve only real line aliases', async () => {
  assert.throws(() => parseChat({ question: '' }), (e) => e.status === 422);
  assert.throws(() => parseChat({ question: 'x'.repeat(1001) }), (e) => e.status === 422);
  const { history } = parseChat({ question: 'hi', history: [{ role: 'system', text: 'evil' }, { role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }] });
  assert.deepEqual(history.map((h) => h.role), ['user', 'assistant']);

  const ctx = { byAlias: new Map([['L1', { id: 'c.x', kind: 'catalogue', mpn: 'BME280' }]]) };
  const { segments, citedLineIds } = toSegments('Check [L1] and [L42].\n* one\n## two', ctx);
  assert.deepEqual(citedLineIds, ['c.x']);
  assert.deepEqual(segments[1], { type: 'line', lineId: 'c.x', label: 'BME280' });
  assert.ok(!segments.some((s) => s.type === 'text' && s.text.includes('[L42]')));
  assert.ok(segments.at(-1).text.includes('- one\ntwo'));
  const bare = toSegments('Lines L1 and L7 are fine.', ctx);
  assert.deepEqual(bare.segments.map((s) => s.type), ['text', 'line', 'text']);
  assert.ok(bare.segments[2].text.includes('L7'), 'unknown bare alias stays as text');

  const badArgs = await runTool({ recheck: async () => {} }, { name: 'compare_offers', args: { line: 'L1', extra: 1 } });
  assert.match(badArgs.error, /Invalid arguments/);
  assert.match((await runTool({}, { name: 'drop_tables', args: {} })).error, /Unknown tool/);
});
