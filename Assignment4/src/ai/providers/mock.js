/*
 * Scripted provider for tests and offline development. respond(request)
 * receives { system, input, tools, schema, history } and returns
 * { text?, json?, toolCalls? }. Nothing leaves the process.
 */
export function createMockProvider({ respond, model = 'mock-1' }) {
  return {
    name: 'mock',
    model,
    session({ system, tools = [], schema = null }) {
      const history = [];
      return {
        async send(input) {
          history.push(input);
          const out = await respond({ system, input, tools, schema, history });
          const toolCalls = (out.toolCalls || []).map((c, i) => ({ id: c.id || `m-${history.length}-${i}`, name: c.name, args: c.args || {} }));
          const text = out.text ?? (out.json !== undefined ? JSON.stringify(out.json) : '');
          return { text, json: schema && !toolCalls.length ? (out.json ?? JSON.parse(text)) : undefined, toolCalls, usage: { inputTokens: out.inputTokens || 0, outputTokens: out.outputTokens || 0 } };
        },
      };
    },
  };
}
