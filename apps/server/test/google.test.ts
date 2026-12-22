import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CLIENT, startFakeOidc } from './fakeOidc.ts';
import { startHarness, type Harness } from './harness.ts';

let harness: Harness;
let google: Awaited<ReturnType<typeof startFakeOidc>>;

beforeEach(async () => {
  google = await startFakeOidc();
  harness = await startHarness({ google: { ...CLIENT, issuer: google.issuer, publicUrl: 'http://app.test' } });
});
afterEach(async () => {
  await harness.close();
  await google.close();
});

const post = (path: string, body: unknown, cookie = '') =>
  fetch(harness.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });

async function begin(token: string) {
  const response = await post('/auth/google/start', { token });
  const setCookie = response.headers.get('set-cookie')!;
  const { url } = (await response.json()) as { url: string };
  return { url, setCookie, cookie: setCookie.split(';')[0]! };
}

/** Follows the provider's redirect back, as the browser with `cookie` would. */
async function comeBack(url: string, cookie: string) {
  const consent = await fetch(url, { redirect: 'manual' });
  const back = new URL(consent.headers.get('location')!);
  return fetch(harness.url + back.pathname + back.search, { redirect: 'manual', headers: { Cookie: cookie } });
}

async function signIn(token: string): Promise<string> {
  const { url, cookie } = await begin(token);
  expect((await comeBack(url, cookie)).headers.get('location')).toBe('/me?login=done');
  return ((await (await post('/auth/claim', {}, cookie)).json()) as { token: string }).token;
}

test('linking keeps the player, and the same account restores it elsewhere', async () => {
  const guest = await harness.connect();
  expect(await guest.client.emitWithAck('profile:get', {})).toMatchObject({ profile: { google: 'available' } });
  expect(await signIn(guest.token)).toBe(guest.token);
  expect(await guest.client.emitWithAck('profile:get', {})).toMatchObject({ profile: { google: 'linked' } });
  const elsewhere = await harness.connect();
  expect(await signIn(elsewhere.token)).toBe(guest.token);
});

test('asks only for the identity, with PKCE, and protects its cookie', async () => {
  const { url, setCookie } = await begin((await harness.connect()).token);
  const { searchParams } = new URL(url);
  expect(searchParams.get('scope')).toBe('openid');
  expect(searchParams.get('code_challenge_method')).toBe('S256');
  expect(searchParams.get('redirect_uri')).toBe('http://app.test/auth/google/callback');
  expect(setCookie).toMatch(/HttpOnly/);
  expect(setCookie).toMatch(/SameSite=Lax/);
});

test('a link prepared by someone else cannot finish in another browser', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const attacker = await begin((await harness.connect()).token);
  const victim = await begin((await harness.connect()).token);
  expect((await comeBack(attacker.url, '')).headers.get('location')).toBe('/me?login=failed');
  expect((await comeBack(attacker.url, victim.cookie)).headers.get('location')).toBe('/me?login=failed');
  expect((await post('/auth/claim', {}, victim.cookie)).status).toBe(404);
  log.mockRestore();
});

test('an identity token for another request is refused', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  google.settings.nonce = 'stolen';
  const { url, cookie } = await begin((await harness.connect()).token);
  expect((await comeBack(url, cookie)).headers.get('location')).toBe('/me?login=failed');
  log.mockRestore();
});

test('a result can be claimed once', async () => {
  const { url, cookie } = await begin((await harness.connect()).token);
  await comeBack(url, cookie);
  expect((await post('/auth/claim', {}, cookie)).status).toBe(200);
  expect((await post('/auth/claim', {}, cookie)).status).toBe(404);
});

test('odd requests are answered, not crashed on', async () => {
  expect((await post('/auth/google/start', { token: 5 })).status).toBe(400);
  expect((await fetch(`${harness.url}/auth/google/start`, { method: 'POST', body: '{' })).status).toBe(400);
  expect((await fetch(`${harness.url}/auth/google/start`, { method: 'POST', body: 'x'.repeat(10_000) })).status).toBe(400);
  expect((await fetch(`${harness.url}/auth/google/start`)).status).toBe(405);
  expect((await fetch(`${harness.url}/healthz`)).status).toBe(200);
});
