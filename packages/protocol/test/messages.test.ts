import { describe, expect, test } from 'vitest';
import { clientMessages } from '../src/validation.ts';

describe('client messages', () => {
  test('accepts well-formed messages', () => {
    expect(clientMessages['room:create'].safeParse({ mainMinutes: 10, side: 'random' }).success).toBe(true);
    expect(clientMessages['game:move'].safeParse({ code: '884920', move: 'h2e2', clientSeq: 1, ply: 0 }).success).toBe(true);
  });

  test.each([
    ['room:create', { mainMinutes: 7, side: 'red' }],
    ['room:create', { mainMinutes: 10, side: 'green' }],
    ['room:create', null],
    ['room:join', { code: '88492' }],
    ['room:join', { code: 884920 }],
    ['game:move', { code: '884920', move: 'z9z9', clientSeq: 1 }],
    ['game:move', { code: '884920', move: ['h2e2'], clientSeq: 1 }],
    ['game:move', { code: '884920', move: 'h2e2', clientSeq: 1.5 }],
    ['game:move', { code: '884920', move: 'h2e2', clientSeq: 0, ply: 0 }],
    ['game:move', { code: '884920', move: 'h2e2', clientSeq: 1 }],
    ['game:move', { code: '884920', move: 'h2e2', clientSeq: 1, ply: -1 }],
    ['game:offer', { code: '884920', kind: 'surrender' }],
    ['game:answer', { code: '884920', offerId: 1, accept: 'yes' }],
    ['game:answer', { code: '884920', accept: true }],
  ] as const)('%s rejects %j', (name, payload) => {
    expect(clientMessages[name].safeParse(payload).success).toBe(false);
  });
});
