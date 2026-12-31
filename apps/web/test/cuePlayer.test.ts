import { describe, expect, test, vi } from 'vitest';
import { createCuePlayer } from '../src/sound/cuePlayer.ts';

function createFakeAudioContext(initialState: AudioContextState = 'suspended') {
  const createOscillator = vi.fn(() => ({
    type: 'sine' as OscillatorType,
    frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn(function (this: unknown, node: unknown) {
      return node;
    }),
    start: vi.fn(),
    stop: vi.fn(),
  }));
  const createGain = vi.fn(() => ({
    gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn(function (this: unknown, node: unknown) {
      return node;
    }),
  }));
  const createBuffer = vi.fn((_channels: number, length: number, sampleRate: number) => {
    const channelData = new Float32Array(length);
    return {
      length,
      sampleRate,
      getChannelData: () => channelData,
    };
  });
  const createBufferSource = vi.fn(() => ({
    buffer: null as unknown,
    connect: vi.fn(function (this: unknown, node: unknown) {
      return node;
    }),
    start: vi.fn(),
  }));
  const createBiquadFilter = vi.fn(() => ({
    type: 'bandpass' as BiquadFilterType,
    frequency: { value: 0 },
    Q: { value: 0 },
    connect: vi.fn(function (this: unknown, node: unknown) {
      return node;
    }),
  }));
  const resume = vi.fn(() => Promise.resolve());

  const context = {
    state: initialState,
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume,
    createOscillator,
    createGain,
    createBuffer,
    createBufferSource,
    createBiquadFilter,
  } as unknown as AudioContext;

  return { context, resume, createOscillator, createGain, createBuffer, createBufferSource, createBiquadFilter };
}

describe('createCuePlayer', () => {
  test('returns a callable function with warmUp()', () => {
    const fake = createFakeAudioContext();
    const player = createCuePlayer(() => fake.context);
    expect(typeof player).toBe('function');
    expect(typeof player.warmUp).toBe('function');
  });

  test('warmUp creates and resumes AudioContext once and pre-populates noise buffers', () => {
    const fake = createFakeAudioContext('suspended');
    const createContext = vi.fn(() => fake.context);
    const player = createCuePlayer(createContext);

    player.warmUp();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(fake.resume).toHaveBeenCalledTimes(1);
    const buffersCreatedDuringWarmUp = fake.createBuffer.mock.calls.length;
    expect(buffersCreatedDuringWarmUp).toBeGreaterThan(0);

    // Calling warmUp again is idempotent.
    player.warmUp();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(fake.createBuffer).toHaveBeenCalledTimes(buffersCreatedDuringWarmUp);

    // Playing flip afterwards reuses the warmed context and cached buffers.
    player('flip');
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(fake.createBuffer).toHaveBeenCalledTimes(buffersCreatedDuringWarmUp);
    expect(fake.createOscillator).toHaveBeenCalledTimes(3);
    expect(fake.createBufferSource).toHaveBeenCalledTimes(2);
  });

  test('playing directly without warmUp creates context and plays tones and clicks', () => {
    const fake = createFakeAudioContext('running');
    const createContext = vi.fn(() => fake.context);
    const player = createCuePlayer(createContext);

    player('flip');
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(fake.resume).not.toHaveBeenCalled();
    expect(fake.createOscillator).toHaveBeenCalledTimes(3);
    expect(fake.createBufferSource).toHaveBeenCalledTimes(2);
    expect(fake.createBuffer.mock.calls.length).toBeGreaterThan(0);
  });

  test.each([
    ['win', 6, 1],
    ['lose', 4, 1],
    ['draw', 4, 1],
    ['tick', 1, 1],
  ] as const)('plays %s cue with expected oscillators and click bursts', (cue, tones, clicks) => {
    const fake = createFakeAudioContext('running');
    const player = createCuePlayer(() => fake.context);
    player(cue);
    expect(fake.createOscillator).toHaveBeenCalledTimes(tones);
    expect(fake.createBufferSource).toHaveBeenCalledTimes(clicks);
  });
});
