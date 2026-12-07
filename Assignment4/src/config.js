import 'dotenv/config';

function int(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) throw new Error(`${name} must be an integer`);
  return n;
}

export const config = {
  port: int('PORT', 3000),
  baseUrl: process.env.BETTER_AUTH_URL || `http://localhost:${int('PORT', 3000)}`,
  authSecret: process.env.BETTER_AUTH_SECRET || '',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: int('DB_PORT', 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'ep_sourcer_a4',
    ssl: process.env.DB_SSL === 'true',
    connectionLimit: int('DB_CONNECTION_LIMIT', 5),
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    perAccountPerHour: int('REVIEW_LIMIT_PER_HOUR', 5),
    globalPerDay: int('REVIEW_GLOBAL_LIMIT_PER_DAY', 200),
    timeoutMs: int('GEMINI_TIMEOUT_MS', 20000),
    aiPerAccountPerHour: int('AI_LIMIT_PER_HOUR', 40),
    aiGlobalPerDay: int('AI_GLOBAL_LIMIT_PER_DAY', 1000),
  },
  // Provider for smart import, substitutes and the assistant.
  // auto: Claude when ANTHROPIC_API_KEY is set, else Gemini when GEMINI_API_KEY is set.
  ai: {
    provider: process.env.AI_PROVIDER || 'auto',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
    anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    timeoutMs: int('AI_TIMEOUT_MS', 45000),
  },
  isProduction: process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL),
};
