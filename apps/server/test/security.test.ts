import { describe, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { RateLimiter } from '../src/rateLimiter.ts';
import { createSessions } from '../src/sessions.ts';

describe('sessions', () => {
  const sessions = createSessions('a-secret-that-is-long-enough-123456');

  test('a token identifies the same player again', () => {
    const { token, player } = sessions.issue();
    expect(sessions.verify(token)).toEqual(player);
  });

  test.each([undefined, 7, '', 'abc', 'abc.def', '.'])('rejects %j', (token) => {
    expect(sessions.verify(token)).toBeNull();
  });

  test('rejects a tampered token and one signed with another secret', () => {
    const { token } = sessions.issue();
    expect(sessions.verify(`0${token}`)).toBeNull();
    expect(createSessions('another-secret-that-is-long-enough-1').verify(token)).toBeNull();
  });
});

test('the rate limiter allows a burst, then refills over time', () => {
  let now = 0;
  const limiter = new RateLimiter({ burst: 2, perSecond: 1 }, () => now);
  expect([limiter.take('a'), limiter.take('a'), limiter.take('a')]).toEqual([true, true, false]);
  expect(limiter.take('b')).toBe(true);
  now = 1000;
  expect([limiter.take('a'), limiter.take('a')]).toEqual([true, false]);
  now = 60_000;
  limiter.sweep();
  expect(limiter.size).toBe(0);
});

describe('configuration', () => {
  test('development works without any settings', () => {
    expect(loadConfig({})).toMatchObject({ port: 3001, redisUrl: undefined, trustedProxies: 0 });
  });

  test('settings left empty count as not set', () => {
    const empty = { GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', DATABASE_CA_CERT: '', PUBLIC_URL: '', DATABASE_URL: '' };
    expect(loadConfig(empty)).toMatchObject({ google: null, databaseUrl: undefined, databaseCa: undefined });
  });

  test('production refuses to start without a proper secret or Redis', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32) })).toThrow(/REDIS_URL/);
    const complete = { NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32), REDIS_URL: 'redis://localhost', DATABASE_URL: 'postgresql://localhost/x' };
    expect(() => loadConfig(complete)).toThrow(/TRUSTED_PROXIES/);
    expect(() => loadConfig({ GOOGLE_CLIENT_ID: 'only-half' })).toThrow(/PUBLIC_URL/);
    const google = { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', TRUSTED_PROXIES: '1' };
    expect(() => loadConfig({ ...complete, ...google, PUBLIC_URL: 'http://x.example' })).toThrow(/https/);
    expect(loadConfig({ ...complete, TRUSTED_PROXIES: '0' }).trustedProxies).toBe(0);
  });
});
