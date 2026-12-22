import { createGame, formatMove } from '@xiangqi/rules';
import { afterEach, expect, test, vi } from 'vitest';
import { createComputer } from '../src/computer/computer.ts';

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  asked: { id: number }[] = [];
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(question: { id: number }) {
    this.asked.push(question);
  }
  terminate() {}
}

afterEach(() => vi.unstubAllGlobals());

test('answers reach the question they belong to', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const computer = createComputer();
  const [first, second] = [computer.choose(createGame(), 'easy'), computer.choose(createGame(), 'easy')];
  FakeWorker.last.onmessage!({ data: { id: 2, move: 'h2e2' } });
  FakeWorker.last.onmessage!({ data: { id: 1, move: 'b2e2' } });
  expect([await first, await second].map((move) => formatMove(move!))).toEqual(['b2e2', 'h2e2']);
});

test('a worker that failed to load fails every question, also later ones', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const computer = createComputer();
  FakeWorker.last.onerror!({ message: 'not found' });
  await expect(computer.choose(createGame(), 'easy')).rejects.toThrow('not found');
});
