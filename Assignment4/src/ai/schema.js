import { AiError } from './errors.js';

/*
 * Minimal JSON Schema validator for model output and tool arguments. Supports
 * the subset our schemas use: type (incl. ["x","null"]), properties,
 * required, additionalProperties:false, items, enum, maxItems, maxLength,
 * minimum, maximum. Providers enforce schemas loosely (or strip keywords they
 * do not support), so every structured result is checked here as well.
 */

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeOk = (want, v) => {
  const t = typeOf(v);
  return want === t || (want === 'number' && t === 'integer');
};

/** Returns a list of error strings (empty when valid). */
export function validate(schema, value, path = '$') {
  const errors = [];
  if (!schema || typeof schema !== 'object') return errors;
  if (Array.isArray(schema.anyOf)) {
    const ok = schema.anyOf.some((s) => validate(s, value, path).length === 0);
    if (!ok) errors.push(`${path}: matches none of the allowed shapes`);
    return errors;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeOk(t, value))) {
      errors.push(`${path}: expected ${types.join(' or ')}`);
      return errors;
    }
  }
  if (value === null) return errors;
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: not an allowed value`);
  if (typeof value === 'string' && schema.maxLength != null && value.length > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength}`);
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => errors.push(...validate(schema.items, v, `${path}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required || []) if (!(key in value)) errors.push(`${path}.${key}: required`);
    const props = schema.properties || {};
    for (const [key, v] of Object.entries(value)) {
      if (props[key]) errors.push(...validate(props[key], v, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${key}: not allowed`);
    }
  }
  return errors;
}

/** Throw AiError('invalid_output') unless value matches schema. */
export function assertValid(schema, value, what = 'model output') {
  const errors = validate(schema, value);
  if (errors.length) throw new AiError('invalid_output', `${what} failed schema: ${errors.slice(0, 3).join('; ')}`);
  return value;
}

/**
 * Copy of a schema without the keywords a provider's structured-output mode
 * does not accept. Validation above still enforces the full schema.
 */
export function stripKeywords(schema, drop) {
  if (Array.isArray(schema)) return schema.map((s) => stripKeywords(s, drop));
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (drop.includes(k)) continue;
    out[k] = k === 'properties'
      ? Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, stripKeywords(pv, drop)]))
      : stripKeywords(v, drop);
  }
  return out;
}
