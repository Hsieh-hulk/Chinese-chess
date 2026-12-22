import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { GoogleOptions } from './googleLogin.ts';

const schema = z
  .object({
    NODE_ENV: z.string().optional(),
    PORT: z.coerce.number().int().min(0).max(65_535).default(3001),
    SESSION_SECRET: z.string().min(32).optional(),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
    DATABASE_CA_CERT: z.string().includes('BEGIN CERTIFICATE').optional(),
    PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    GOOGLE_ISSUER: z.url().default('https://accounts.google.com'),
    /** Reverse proxies in front of the server that append to X-Forwarded-For. */
    TRUSTED_PROXIES: z.coerce.number().int().min(0).optional(),
  })
  .superRefine((env, context) => {
    const google = [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET];
    if (google.some(Boolean) && !(google.every(Boolean) && env.PUBLIC_URL)) {
      const message = 'Google sign-in needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and PUBLIC_URL together';
      context.addIssue({ code: 'custom', path: ['GOOGLE_CLIENT_ID'], message });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.PUBLIC_URL && !env.PUBLIC_URL.startsWith('https:')) {
      context.addIssue({ code: 'custom', path: ['PUBLIC_URL'], message: 'must use https in production' });
    }
    for (const name of ['SESSION_SECRET', 'REDIS_URL', 'DATABASE_URL', 'TRUSTED_PROXIES'] as const) {
      if (env[name] === undefined) context.addIssue({ code: 'custom', path: [name], message: 'required in production' });
    }
  });

export interface Config {
  readonly port: number;
  readonly sessionSecret: string;
  readonly redisUrl: string | undefined;
  readonly databaseUrl: string | undefined;
  readonly databaseCa: string | undefined;
  readonly google: GoogleOptions | null;
  readonly trustedProxies: number;
  readonly webRoot: string;
}

/** Reads the settings from the environment; throws an error naming whatever is missing or wrong. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // Hosting dashboards may pass a field that was left empty as an empty string.
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const parsed = schema.safeParse(given);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  const { PORT, SESSION_SECRET, REDIS_URL, DATABASE_URL, TRUSTED_PROXIES } = parsed.data;
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_ISSUER, PUBLIC_URL } = parsed.data;
  return {
    port: PORT,
    // Without a fixed secret, guests simply become new players after a development restart.
    sessionSecret: SESSION_SECRET ?? randomBytes(32).toString('hex'),
    redisUrl: REDIS_URL,
    databaseUrl: DATABASE_URL,
    databaseCa: parsed.data.DATABASE_CA_CERT,
    google:
      GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && PUBLIC_URL
        ? { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, publicUrl: PUBLIC_URL, issuer: GOOGLE_ISSUER }
        : null,
    trustedProxies: TRUSTED_PROXIES ?? 0,
    webRoot: fileURLToPath(new URL('../../web/dist', import.meta.url)),
  };
}
