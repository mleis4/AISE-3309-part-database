/*
 * Gemini Developer API adapter (generateContent over fetch).
 * A session keeps the conversation in Gemini's native shape and echoes model
 * turns back verbatim, which preserves thought signatures across tool calls.
 */
import { AiError } from '../errors.js';
import { stripKeywords } from '../schema.js';

export const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

/** Thinking settings per model family (thinking tokens share the output budget). */
export function thinkingFor(model, effort) {
  if (/^gemini-2\.5-flash/.test(model)) return { config: { thinkingBudget: effort === 'medium' ? 512 : 0 }, extra: effort === 'medium' ? 512 : 0 };
  if (/^gemini-2\.5-pro/.test(model)) return { config: { thinkingBudget: 128 }, extra: 1024 };
  if (/^gemini-[3-9]/.test(model)) return { config: { thinkingLevel: 'low' }, extra: 1200 };
  return { config: null, extra: 0 };
}

const parseJson = (text) => {
  try { return JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new AiError('invalid_output', 'response is not JSON'); }
};

export function createGeminiProvider({ apiKey, model, timeoutMs, fetchImpl = (...a) => globalThis.fetch(...a), maxRetries = 1, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(model)) throw new Error('invalid Gemini model name');

  async function post(payload) {
    for (let attempt = 0; ; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(`${API_BASE}/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (res.ok) return await res.json();
        let reason = '';
        try { reason = (await res.json())?.error?.status || ''; } catch { /* ignore */ }
        if (attempt < maxRetries && RETRY_STATUS.has(res.status)) { await sleep(400 * 2 ** attempt + Math.random() * 200); continue; }
        // Never include the key or prompt in errors: status and reason only.
        throw new AiError('provider_error', `Gemini HTTP ${res.status} ${reason}`.trim());
      } catch (err) {
        if (err instanceof AiError) throw err;
        if (attempt < maxRetries) { await sleep(400 * 2 ** attempt); continue; }
        if (err?.name === 'AbortError') throw new AiError('provider_error', `Gemini timed out after ${timeoutMs} ms`);
        throw new AiError('provider_error', `Gemini request failed: ${err?.message || err}`);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return {
    name: 'gemini',
    model,
    session({ system, tools = [], schema = null, maxOutputTokens = 1024, effort = 'low' }) {
      const contents = [];
      const thinking = thinkingFor(model, effort);
      const base = {
        systemInstruction: { parts: [{ text: system }] },
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: maxOutputTokens + thinking.extra,
          ...(schema ? { responseMimeType: 'application/json', responseJsonSchema: stripKeywords(schema, ['additionalProperties']) } : {}),
          ...(thinking.config ? { thinkingConfig: thinking.config } : {}),
        },
        ...(tools.length ? {
          tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
        } : {}),
      };
      return {
        async send(input) {
          if (typeof input === 'string') contents.push({ role: 'user', parts: [{ text: input }] });
          else {
            contents.push({
              role: 'user',
              parts: input.map((r) => ({ functionResponse: { ...(r.id && !r.id.startsWith('g-') ? { id: r.id } : {}), name: r.name, response: r.isError ? { error: r.result } : { result: r.result } } })),
            });
          }
          const data = await post({ ...base, contents });
          if (data?.promptFeedback?.blockReason) throw new AiError('refused', `prompt blocked: ${data.promptFeedback.blockReason}`);
          const cand = data?.candidates?.[0];
          if (!cand?.content) throw new AiError('invalid_output', 'no candidates');
          if (cand.finishReason === 'SAFETY' || cand.finishReason === 'PROHIBITED_CONTENT') throw new AiError('refused', `finishReason ${cand.finishReason}`);
          if (cand.finishReason && cand.finishReason !== 'STOP') throw new AiError('invalid_output', `finishReason ${cand.finishReason}`);
          const parts = Array.isArray(cand.content.parts) ? cand.content.parts : [];
          contents.push({ role: 'model', parts });
          const toolCalls = parts.filter((p) => p.functionCall).map((p, i) => ({
            id: p.functionCall.id || `g-${contents.length}-${i}`, name: p.functionCall.name, args: p.functionCall.args || {},
          }));
          const text = parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
          const u = data.usageMetadata || {};
          return {
            text,
            json: schema && !toolCalls.length ? parseJson(text) : undefined,
            toolCalls,
            usage: { inputTokens: u.promptTokenCount || 0, outputTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) },
          };
        },
      };
    },
  };
}
