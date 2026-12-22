import RedisMock from 'ioredis-mock';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { takeLeadership, type LeadershipOptions } from '../src/leadership.ts';

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  await new RedisMock().flushall();
});
afterEach(() => vi.useRealTimers());

const quiet: LeadershipOptions = { retire: async () => {}, onDeserted: () => {} };
const lead = (options: Partial<LeadershipOptions> = {}) => takeLeadership(new RedisMock(), { ...quiet, ...options });
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('the only server starts at once', async () => {
  await (await lead()).release();
  expect(await new RedisMock().get('xiangqi:leader')).toBeNull();
});

test('a new server waits until the old one has put everything away, however long that takes', async () => {
  const events: string[] = [];
  await lead({
    retire: async () => {
      events.push('old retiring');
      await sleep(40_000);
      events.push('old saved');
    },
  });
  await pass(10);
  const taking = lead().then(() => events.push('new started'));
  await pass(50_000);
  await taking;
  expect(events).toEqual(['old retiring', 'old saved', 'new started']);
});

test('a crashed server is replaced once its claim runs out', async () => {
  const redis = new RedisMock();
  await redis.set('xiangqi:leader', '1-crashed', 'EX', 15);
  let hasStarted = false;
  void lead().then(() => (hasStarted = true));
  await pass(5_000);
  expect(hasStarted).toBe(false);
  await pass(15_000);
  expect(hasStarted).toBe(true);
});

test('a leader stays while nobody newer comes, whatever a dead or older server has left behind', async () => {
  const redis = new RedisMock();
  await redis.set('xiangqi:successor', '2000000-dead', 'EX', 5);
  const retire = vi.fn(async () => {});
  await lead({ retire });
  await redis.set('xiangqi:successor', '999-older', 'EX', 60);
  await pass(60_000);
  expect(retire).not.toHaveBeenCalled();
  expect(await redis.get('xiangqi:leader')).not.toBeNull();
});

test('a retired server notices when nobody has taken its place', async () => {
  const onDeserted = vi.fn();
  await lead({ onDeserted });
  await pass(10);
  // A newer server asks to take over, then dies before it can.
  await new RedisMock().set('xiangqi:successor', '2000000-doomed', 'EX', 5);
  await pass(20_000);
  expect(onDeserted).not.toHaveBeenCalled();
  await pass(30_000);
  expect(onDeserted).toHaveBeenCalledOnce();
});

test('a retired server rests while its successor is in charge', async () => {
  const onDeserted = vi.fn();
  await lead({ onDeserted });
  await pass(10);
  const taking = lead();
  await pass(120_000);
  await taking;
  expect(onDeserted).not.toHaveBeenCalled();
});
