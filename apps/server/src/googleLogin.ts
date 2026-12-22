import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as oidc from 'openid-client';
import type { Player } from './match.ts';
import { RateLimiter } from './rateLimiter.ts';
import type { Records } from './records.ts';
import type { Sessions } from './sessions.ts';

const CALLBACK_PATH = '/auth/google/callback';
const COOKIE = 'xq_login';
const ATTEMPT_SECONDS = 600;
const MAX_ATTEMPTS = 10_000;
const MAX_BODY_BYTES = 2_048;

export interface GoogleOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Where players reach this server, for example https://xiangqi.example. */
  readonly publicUrl: string;
  readonly issuer: string;
}

interface Attempt {
  readonly player: Player;
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
  readonly expiresAt: number;
  /** The signed-in player, waiting for the browser to collect it. */
  readonly result: Player | null;
}

interface GoogleLoginOptions {
  readonly google: GoogleOptions;
  readonly sessions: Sessions;
  readonly records: Records;
  readonly addressOf: (request: IncomingMessage) => string;
}

function sendJson(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

function redirect(response: ServerResponse, outcome: 'done' | 'failed'): void {
  response.writeHead(302, { Location: `/me?login=${outcome}`, 'Cache-Control': 'no-store' });
  response.end();
}

/** The parsed body, or null when it is too long or not a JSON object. */
async function readJson(request: IncomingMessage): Promise<Record<string, unknown> | null> {
  let text = '';
  for await (const chunk of request) {
    text += String(chunk);
    if (text.length > MAX_BODY_BYTES) return null;
  }
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readCookie(request: IncomingMessage): string {
  const pairs = (request.headers.cookie ?? '').split(';').map((pair) => pair.trim().split('='));
  return pairs.find(([name]) => name === COOKIE)?.[1] ?? '';
}

const randomId = (): string => randomBytes(32).toString('base64url');

/**
 * Signs players in with Google. Every attempt belongs to the browser that began it, through a
 * cookie; otherwise a prepared link could tie a victim's Google account to an attacker's player.
 */
export function createGoogleLogin({ google, sessions, records, addressOf }: GoogleLoginOptions) {
  const attempts = new Map<string, Attempt>();
  const limiter = new RateLimiter({ burst: 10, perSecond: 0.2 });
  const redirectUri = new URL(CALLBACK_PATH, google.publicUrl).href;
  const isSecure = google.publicUrl.startsWith('https:');
  let configuration: Promise<oidc.Configuration> | null = null;

  /** Looked up on first use, so that an outage at Google does not keep the server from starting. */
  const configure = (): Promise<oidc.Configuration> => {
    const isLocal = google.issuer.startsWith('http://localhost');
    configuration ??= oidc
      .discovery(new URL(google.issuer), google.clientId, google.clientSecret, undefined, {
        execute: [oidc.enableNonRepudiationChecks, ...(isLocal ? [oidc.allowInsecureRequests] : [])],
      })
      .catch((error: unknown) => {
        configuration = null;
        throw error;
      });
    return configuration;
  };

  const liveAttempt = (request: IncomingMessage): [string, Attempt] | null => {
    const id = readCookie(request);
    const attempt = attempts.get(id);
    return attempt && attempt.expiresAt > Date.now() ? [id, attempt] : null;
  };

  async function start(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request);
    const player = sessions.verify(body?.token);
    if (!player) return sendJson(response, 400, { error: 'bad-request' });
    if (attempts.size >= MAX_ATTEMPTS || !limiter.take(addressOf(request))) {
      return sendJson(response, 429, { error: 'too-many-requests' });
    }
    const config = await configure();
    const id = randomId();
    const attempt: Attempt = {
      player,
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      codeVerifier: oidc.randomPKCECodeVerifier(),
      expiresAt: Date.now() + ATTEMPT_SECONDS * 1000,
      result: null,
    };
    attempts.set(id, attempt);
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: 'openid',
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(attempt.codeVerifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    const flags = `Path=/auth; Max-Age=${ATTEMPT_SECONDS}; HttpOnly; SameSite=Lax${isSecure ? '; Secure' : ''}`;
    response.setHeader('Set-Cookie', `${COOKIE}=${id}; ${flags}`);
    sendJson(response, 200, { url: url.href });
  }

  async function finish(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const found = liveAttempt(request);
    if (!found) return redirect(response, 'failed');
    const [id, attempt] = found;
    // One try only, whatever becomes of it.
    attempts.delete(id);
    try {
      const tokens = await oidc.authorizationCodeGrant(await configure(), new URL(request.url ?? '', google.publicUrl), {
        expectedState: attempt.state,
        expectedNonce: attempt.nonce,
        pkceCodeVerifier: attempt.codeVerifier,
        idTokenExpected: true,
      });
      const subject = tokens.claims()?.sub;
      if (!subject) throw new Error('The identity token names nobody');
      attempts.set(id, { ...attempt, result: await records.signInWithGoogle(attempt.player, subject) });
      redirect(response, 'done');
    } catch (error) {
      console.warn('Google sign-in did not succeed:', error instanceof Error ? error.message : error);
      redirect(response, 'failed');
    }
  }

  function claim(request: IncomingMessage, response: ServerResponse): void {
    const found = liveAttempt(request);
    if (!found?.[1].result) return sendJson(response, 404, { error: 'not-found' });
    attempts.delete(found[0]);
    sendJson(response, 200, { token: sessions.tokenFor(found[1].result) });
  }

  const routes: Readonly<Record<string, { method: string; handle: typeof start | typeof claim }>> = {
    '/auth/google/start': { method: 'POST', handle: start },
    [CALLBACK_PATH]: { method: 'GET', handle: finish },
    '/auth/claim': { method: 'POST', handle: claim },
  };

  return {
    /** Answers the request if it is about signing in; returns false if it is not. */
    async handle(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
      const route = routes[(request.url ?? '').split('?')[0] ?? ''];
      if (!route) return false;
      if (request.method !== route.method) sendJson(response, 405, { error: 'method-not-allowed' });
      else await route.handle(request, response);
      return true;
    },
    sweep(): void {
      limiter.sweep();
      for (const [id, attempt] of attempts) if (attempt.expiresAt <= Date.now()) attempts.delete(id);
    },
  };
}

export type GoogleLogin = ReturnType<typeof createGoogleLogin>;
