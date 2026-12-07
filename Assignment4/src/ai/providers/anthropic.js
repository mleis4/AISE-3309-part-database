/*
 * Claude adapter (official @anthropic-ai/sdk, Messages API).
 * A session keeps the conversation in the SDK's native shape and appends each
 * assistant turn's full content (thinking blocks included) unchanged, as
 * required for tool loops. Retries and timeouts are the SDK's own.
 */
import Anthropic from '@anthropic-ai/sdk';
import { AiError } from '../errors.js';
import { stripKeywords } from '../schema.js';

// Structured outputs reject these keywords; our validator still enforces them.
const UNSUPPORTED = ['maxItems', 'maxLength', 'minimum', 'maximum'];

/** Objects need additionalProperties:false for structured outputs. */
function closeObjects(schema) {
  if (Array.isArray(schema)) return schema.map(closeObjects);
  if (!schema || typeof schema !== 'object') return schema;
  const out = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, k === 'properties'
    ? Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, closeObjects(pv)]))
    : closeObjects(v)]));
  const types = Array.isArray(out.type) ? out.type : [out.type];
  if (types.includes('object') && out.additionalProperties === undefined) out.additionalProperties = false;
  return out;
}

export const toAnthropicSchema = (schema) => closeObjects(stripKeywords(schema, UNSUPPORTED));

// Models that accept the server-side refusal fallback.
const FALLBACK_MODELS = /^claude-(opus-5|sonnet-5-5|fable-5)/;

const parseJson = (text) => {
  try { return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new AiError('invalid_output', 'response is not JSON'); }
};

export function createAnthropicProvider({ apiKey, model, timeoutMs, client = null, maxRetries = 1 }) {
  const sdk = client || new Anthropic({ apiKey, timeout: timeoutMs, maxRetries });
  const useFallback = FALLBACK_MODELS.test(model);

  async function create(params) {
    try {
      if (useFallback) {
        return await sdk.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
      }
      return await sdk.messages.create(params);
    } catch (err) {
      // Typed SDK errors; never log the key or the prompt.
      if (err instanceof Anthropic.APIConnectionTimeoutError) throw new AiError('provider_error', `Claude timed out after ${timeoutMs} ms`);
      if (err instanceof Anthropic.RateLimitError) throw new AiError('provider_error', 'Claude rate limited (429)');
      if (err instanceof Anthropic.AuthenticationError) throw new AiError('provider_error', 'Claude authentication failed (401)');
      if (err instanceof Anthropic.APIError) throw new AiError('provider_error', `Claude HTTP ${err.status ?? '?'} ${err.error?.error?.type || ''}`.trim());
      throw new AiError('provider_error', `Claude request failed: ${err?.message || err}`);
    }
  }

  return {
    name: 'anthropic',
    model,
    session({ system, tools = [], schema = null, maxOutputTokens = 1024, effort = 'low' }) {
      const messages = [];
      const base = {
        model,
        // Thinking shares max_tokens; leave headroom above the visible answer.
        max_tokens: maxOutputTokens + 4096,
        system,
        output_config: { effort, ...(schema ? { format: { type: 'json_schema', schema: toAnthropicSchema(schema) } } : {}) },
        ...(tools.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: closeObjects(t.parameters) })) } : {}),
      };
      return {
        async send(input) {
          if (typeof input === 'string') messages.push({ role: 'user', content: [{ type: 'text', text: input }] });
          else {
            // All results for one assistant turn go back in a single user message.
            messages.push({
              role: 'user',
              content: input.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: JSON.stringify(r.result), ...(r.isError ? { is_error: true } : {}) })),
            });
          }
          const res = await create({ ...base, messages });
          if (res.stop_reason === 'refusal') throw new AiError('refused', `refusal ${res.stop_details?.category || ''}`.trim());
          if (res.stop_reason === 'max_tokens') throw new AiError('invalid_output', 'hit max_tokens');
          messages.push({ role: 'assistant', content: res.content });
          const toolCalls = res.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));
          const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
          const u = res.usage || {};
          return {
            text,
            json: schema && !toolCalls.length ? parseJson(text) : undefined,
            toolCalls,
            usage: {
              inputTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
              outputTokens: u.output_tokens || 0,
            },
            model: res.model,
          };
        },
      };
    },
  };
}
