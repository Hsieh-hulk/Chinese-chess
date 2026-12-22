import RedisMock from 'ioredis-mock';
import { describe, expect, test } from 'vitest';
import { createMemoryStore, createRedisStore } from '../src/roomStore.ts';

describe.each([
  ['memory', createMemoryStore],
  ['redis', () => createRedisStore(new RedisMock())],
])('%s store', (_, create) => {
  test('loads what was saved last and forgets what was removed', async () => {
    const store = create();
    await store.save('111111', 'old');
    await store.save('111111', 'new');
    await store.save('222222', 'two');
    await store.remove('222222');
    expect(await store.loadAll()).toEqual(['new']);
    await store.remove('111111');
    expect(await store.loadAll()).toEqual([]);
  });

  test('keeps unrecorded matches apart from rooms', async () => {
    const store = create();
    await store.saveMatch('m', 'match');
    expect(await store.loadAll()).toEqual([]);
    expect(await store.loadMatches()).toEqual(['match']);
    await store.removeMatch('m');
    expect(await store.loadMatches()).toEqual([]);
  });
});

test('redis records expire', async () => {
  const redis = new RedisMock();
  await createRedisStore(redis).save('333333', 'x');
  expect(await redis.ttl('xiangqi:room:333333')).toBeGreaterThan(3600);
});
