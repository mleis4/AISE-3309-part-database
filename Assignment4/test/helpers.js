// Shared HTTP helpers for integration tests: start the app on a random port,
// sign in through Better Auth and call the JSON API with the session cookie.
// Same approach as the inline helpers in import.test.js and purchasing.test.js.
// Better Auth allows 10 sign-ins per minute per IP, so sign each account in
// once per file and reuse the returned client.
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { config } from '../src/config.js';

export const ACCOUNTS = {
  demo: { email: 'demo@partsourcer.test', password: 'demo-pass-2026' },
  teammate: { email: 'teammate@partsourcer.test', password: 'team-pass-2026' },
  outsider: { email: 'outsider@partsourcer.test', password: 'outsider-pass-2026' },
  jordan: { email: 'jordan.li1@example.com', password: 'jordan-pass-2026' },
};

/** Start the app on an ephemeral port. Returns { base, close }. */
export async function startServer() {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
}

/** One HTTP call; body is sent as JSON. Returns { status, body, text, headers }. */
export async function call(base, method, path, body, cookie) {
  const headers = { Origin: config.baseUrl };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: json, text, headers: res.headers };
}

/**
 * Sign in and return a client `(method, path, body) => response`.
 * The client also carries `.cookie` and `.sessionToken` (the auth_session.token value).
 */
export async function signIn(base, { email, password }) {
  const res = await fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: config.baseUrl },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `sign in ${email}: ${res.status} ${await res.clone().text()}`);
  const pairs = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  const cookie = pairs.join('; ');
  const sessionPair = pairs.find((p) => /session_token=/.test(p));
  const sessionToken = sessionPair ? decodeURIComponent(sessionPair.split('=').slice(1).join('=')).split('.')[0] : null;
  const client = (method, path, body) => call(base, method, path, body, cookie);
  client.cookie = cookie;
  client.sessionToken = sessionToken;
  return client;
}

/** Signed-out client. */
export const guest = (base) => (method, path, body) => call(base, method, path, body);

/** Line id for a catalogue part, matching src/boms/lineIds.js. */
export const lineId = (manufacturer, mpn) => 'c.' + Buffer.from(JSON.stringify([manufacturer, mpn])).toString('base64url');

/** Unique, readable BOM name for a test. */
let seq = 0;
export const uniqueName = (prefix) => `${prefix}-${Date.now()}-${process.pid}-${++seq}`;
