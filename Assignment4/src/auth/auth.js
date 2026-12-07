import { betterAuth } from 'better-auth';
import { config } from '../config.js';
import { getPool } from '../db/pool.js';

if (!config.authSecret && config.isProduction) {
  throw new Error('BETTER_AUTH_SECRET must be set in production');
}

/**
 * Better Auth owns credential and session tables (auth_user, auth_session,
 * auth_account, auth_verification). Public self sign-up is disabled: class
 * accounts are provisioned with scripts/provision-accounts.js, which also
 * maps each account to an A3 customer row through app_account.
 */
export const auth = betterAuth({
  appName: 'Engineering Part Sourcer',
  baseURL: config.baseUrl,
  secret: config.authSecret || 'dev-only-insecure-secret-change-me-0000000000',
  database: getPool(),
  user: { modelName: 'auth_user' },
  session: {
    modelName: 'auth_session',
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  account: { modelName: 'auth_account' },
  verification: { modelName: 'auth_verification' },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
  },
  advanced: {
    useSecureCookies: config.baseUrl.startsWith('https://'),
  },
  trustedOrigins: [config.baseUrl],
  rateLimit: { enabled: true, window: 60, max: 30 },
  telemetry: { enabled: false },
});
