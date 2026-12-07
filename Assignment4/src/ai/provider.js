/*
 * Provider selection and the tracked session wrapper used by every AI
 * feature. Features never talk to a vendor SDK directly: they open a session
 * through runAi() (see run.js), which validates structured output against
 * the schema and accumulates token usage and estimated cost.
 */
import { config } from '../config.js';
import { AiError } from './errors.js';
import { assertValid, stripKeywords } from './schema.js';
import { createAnthropicProvider } from './providers/anthropic.js';
import { createGeminiProvider } from './providers/gemini.js';

// USD per million tokens (input, output). Unknown models record no cost.
export const PRICES = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
  'gemini-2.5-flash': [0.3, 2.5],
  'gemini-2.5-flash-lite': [0.1, 0.4],
};

export function estimateCostMicros(model, { inputTokens, outputTokens }) {
  const p = PRICES[model];
  if (!p) return null;
  return Math.round(inputTokens * p[0] + outputTokens * p[1]); // tokens x $/M = micro-dollars
}

/** Overridable for tests: return a provider object or null. */
export const providerDeps = {
  create: () => defaultProvider(),
};

let cached = null;
function defaultProvider() {
  if (cached) return cached;
  const { ai, gemini } = config;
  const choice = ai.provider === 'auto'
    ? (ai.anthropicApiKey ? 'anthropic' : gemini.apiKey ? 'gemini' : 'off')
    : ai.provider;
  if (choice === 'anthropic' && ai.anthropicApiKey) {
    cached = createAnthropicProvider({ apiKey: ai.anthropicApiKey, model: ai.anthropicModel, timeoutMs: ai.timeoutMs });
  } else if (choice === 'gemini' && gemini.apiKey) {
    cached = createGeminiProvider({ apiKey: gemini.apiKey, model: gemini.model, timeoutMs: ai.timeoutMs });
  }
  return cached;
}

export const getProvider = () => providerDeps.create();

/**
 * Wrap a provider so every session reports into one usage accumulator and
 * every structured answer is schema-checked before a feature sees it.
 * With lenient: true the check skips enum and maxItems, for features that
 * validate each item themselves and drop only the bad ones (one invented id
 * should not throw away an otherwise good answer).
 */
export function trackProvider(provider, usage) {
  return {
    name: provider.name,
    model: provider.model,
    session(opts) {
      const inner = provider.session(opts);
      const check = opts.schema && (opts.lenient ? stripKeywords(opts.schema, ['enum', 'maxItems']) : opts.schema);
      return {
        async send(input) {
          usage.calls += 1;
          const turn = await inner.send(input);
          usage.inputTokens += turn.usage?.inputTokens || 0;
          usage.outputTokens += turn.usage?.outputTokens || 0;
          if (check && !turn.toolCalls.length) assertValid(check, turn.json);
          for (const call of turn.toolCalls) {
            if (!opts.tools?.some((t) => t.name === call.name)) throw new AiError('invalid_output', `unknown tool ${call.name}`);
          }
          return turn;
        },
      };
    },
  };
}
