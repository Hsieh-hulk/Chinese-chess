import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.string().optional(),
    PORT: z.coerce.number().int().min(0).max(65_535).default(3001),
    SESSION_SECRET: z.string().min(32).optional(),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
    /** Reverse proxies in front of the server that append to X-Forwarded-For. */
    TRUSTED_PROXIES: z.coerce.number().int().min(0).optional(),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    for (const name of ['SESSION_SECRET', 'REDIS_URL', 'TRUSTED_PROXIES'] as const) {
      if (env[name] === undefined) context.addIssue({ code: 'custom', path: [name], message: 'required in production' });
    }
  });

export interface Config {
  readonly port: number;
  readonly sessionSecret: string;
  readonly redisUrl: string | undefined;
  readonly trustedProxies: number;
  readonly webRoot: string;
}

/** Reads the settings from the environment; throws an error naming whatever is missing or wrong. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  const { PORT, SESSION_SECRET, REDIS_URL, TRUSTED_PROXIES } = parsed.data;
  return {
    port: PORT,
    // Without a fixed secret, guests simply become new players after a development restart.
    sessionSecret: SESSION_SECRET ?? randomBytes(32).toString('hex'),
    redisUrl: REDIS_URL,
    trustedProxies: TRUSTED_PROXIES ?? 0,
    webRoot: fileURLToPath(new URL('../../web/dist', import.meta.url)),
  };
}
