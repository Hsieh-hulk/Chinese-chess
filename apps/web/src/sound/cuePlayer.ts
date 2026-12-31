import type { Cue } from './cues.ts';

interface Tone {
  readonly frequency: number;
  readonly endFrequency?: number;
  readonly gain: number;
  /** Seconds until the tone has died away. */
  readonly decay: number;
  readonly delay?: number;
  readonly wave?: OscillatorType;
}

interface ClickBurst {
  readonly filterFreq: number;
  readonly q: number;
  readonly gain: number;
  readonly duration: number;
  readonly delay?: number;
}

interface CueRecipe {
  readonly tones: readonly Tone[];
  readonly clicks?: readonly ClickBurst[];
}

const WOOD_KNOCK: readonly Tone[] = [
  { frequency: 210, endFrequency: 125, gain: 0.46, decay: 0.085 },
  { frequency: 880, endFrequency: 520, gain: 0.16, decay: 0.032, wave: 'triangle' },
];

/** Crisp wooden taps, flips, heavy capture clacks, and warm chimes for check/end. */
const CUES: Readonly<Record<Cue, CueRecipe>> = {
  select: {
    tones: [
      { frequency: 640, endFrequency: 460, gain: 0.14, decay: 0.028, wave: 'triangle' },
    ],
    clicks: [{ filterFreq: 2200, q: 2.2, gain: 0.12, duration: 0.016 }],
  },
  flip: {
    tones: [
      { frequency: 520, endFrequency: 340, gain: 0.22, decay: 0.035, wave: 'triangle' },
      { frequency: 310, endFrequency: 170, gain: 0.42, decay: 0.072, delay: 0.036 },
      { frequency: 1120, endFrequency: 680, gain: 0.18, decay: 0.028, delay: 0.036, wave: 'triangle' },
    ],
    clicks: [
      { filterFreq: 2600, q: 1.8, gain: 0.18, duration: 0.018 },
      { filterFreq: 1900, q: 2.0, gain: 0.34, duration: 0.024, delay: 0.036 },
    ],
  },
  move: {
    tones: WOOD_KNOCK,
    clicks: [{ filterFreq: 1650, q: 1.6, gain: 0.3, duration: 0.024 }],
  },
  capture: {
    tones: [
      { frequency: 145, endFrequency: 78, gain: 0.68, decay: 0.13 },
      { frequency: 740, endFrequency: 380, gain: 0.28, decay: 0.045, wave: 'triangle' },
      { frequency: 260, endFrequency: 140, gain: 0.38, decay: 0.075, delay: 0.048 },
    ],
    clicks: [
      { filterFreq: 1300, q: 1.4, gain: 0.46, duration: 0.03 },
      { filterFreq: 2400, q: 2.0, gain: 0.26, duration: 0.02, delay: 0.048 },
    ],
  },
  check: {
    tones: [
      ...WOOD_KNOCK,
      { frequency: 523, gain: 0.26, decay: 0.65, delay: 0.05 },
      { frequency: 1411, gain: 0.1, decay: 0.42, delay: 0.05 },
    ],
    clicks: [{ filterFreq: 1650, q: 1.6, gain: 0.3, duration: 0.024 }],
  },
  end: {
    tones: [
      ...WOOD_KNOCK,
      { frequency: 392, gain: 0.28, decay: 0.9, delay: 0.07 },
      { frequency: 523, gain: 0.26, decay: 1.1, delay: 0.22 },
      { frequency: 659, gain: 0.24, decay: 1.4, delay: 0.38 },
    ],
    clicks: [{ filterFreq: 1650, q: 1.6, gain: 0.3, duration: 0.024 }],
  },
  win: {
    tones: [
      ...WOOD_KNOCK,
      { frequency: 392, gain: 0.26, decay: 0.75, delay: 0.06 },
      { frequency: 523, gain: 0.26, decay: 0.85, delay: 0.18 },
      { frequency: 659, gain: 0.25, decay: 1.0, delay: 0.3 },
      { frequency: 784, gain: 0.24, decay: 1.35, delay: 0.44 },
    ],
    clicks: [{ filterFreq: 1750, q: 1.6, gain: 0.3, duration: 0.024 }],
  },
  lose: {
    tones: [
      { frequency: 170, endFrequency: 95, gain: 0.5, decay: 0.16 },
      { frequency: 330, gain: 0.22, decay: 0.75, delay: 0.08 },
      { frequency: 247, gain: 0.2, decay: 0.9, delay: 0.26 },
      { frequency: 196, gain: 0.2, decay: 1.25, delay: 0.46 },
    ],
    clicks: [{ filterFreq: 1200, q: 1.5, gain: 0.26, duration: 0.024 }],
  },
  draw: {
    tones: [
      ...WOOD_KNOCK,
      { frequency: 440, gain: 0.22, decay: 0.8, delay: 0.08 },
      { frequency: 330, gain: 0.22, decay: 1.1, delay: 0.28 },
    ],
    clicks: [{ filterFreq: 1650, q: 1.6, gain: 0.28, duration: 0.024 }],
  },
  tick: {
    tones: [
      { frequency: 1400, endFrequency: 920, gain: 0.11, decay: 0.024, wave: 'triangle' },
    ],
    clicks: [{ filterFreq: 2800, q: 2.5, gain: 0.1, duration: 0.014 }],
  },
};

const UNIQUE_CLICK_DURATIONS = [...new Set(
  Object.values(CUES).flatMap((recipe) => recipe.clicks?.map((click) => click.duration) ?? []),
)];

const SILENCE = 0.0001;

export type CuePlayer = ((cue: Cue) => void) & { readonly warmUp: () => void };

function ensureNoiseBuffer(context: AudioContext, duration: number, cache: Map<number, AudioBuffer>): AudioBuffer {
  let buffer = cache.get(duration);
  if (!buffer) {
    const sampleRate = context.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    buffer = context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const envelope = 1 - i / length;
      data[i] = (Math.random() * 2 - 1) * envelope * envelope;
    }
    cache.set(duration, buffer);
  }
  return buffer;
}

function prewarmNoiseBuffers(context: AudioContext, cache: Map<number, AudioBuffer>): void {
  if (typeof context.createBuffer !== 'function') return;
  for (const duration of UNIQUE_CLICK_DURATIONS) ensureNoiseBuffer(context, duration, cache);
}

function playTone(context: AudioContext, tone: Tone): void {
  const start = context.currentTime + (tone.delay ?? 0);
  const oscillator = context.createOscillator();
  const volume = context.createGain();
  oscillator.type = tone.wave ?? 'sine';
  oscillator.frequency.setValueAtTime(tone.frequency, start);
  if (tone.endFrequency !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(tone.endFrequency, start + tone.decay);
  }
  volume.gain.setValueAtTime(tone.gain, start);
  volume.gain.exponentialRampToValueAtTime(SILENCE, start + tone.decay);
  oscillator.connect(volume).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + tone.decay);
}

function playClick(context: AudioContext, click: ClickBurst, cache: Map<number, AudioBuffer>): void {
  if (
    typeof context.createBuffer !== 'function' ||
    typeof context.createBufferSource !== 'function' ||
    typeof context.createBiquadFilter !== 'function'
  ) {
    return;
  }
  const buffer = ensureNoiseBuffer(context, click.duration, cache);
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = click.filterFreq;
  filter.Q.value = click.q;
  const gain = context.createGain();
  const start = context.currentTime + (click.delay ?? 0);
  gain.gain.setValueAtTime(click.gain, start);
  gain.gain.exponentialRampToValueAtTime(SILENCE, start + click.duration);
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(start);
}

/** The audio context is created on first use or warmUp, since browsers only allow it after a gesture. */
export function createCuePlayer(createContext: () => AudioContext = () => new AudioContext()): CuePlayer {
  let context: AudioContext | null = null;
  let noiseCache = new Map<number, AudioBuffer>();
  const ensureContext = (): AudioContext => {
    const nextContext = context ?? createContext();
    if (nextContext !== context) {
      context = nextContext;
      noiseCache = new Map();
      prewarmNoiseBuffers(context, noiseCache);
    }
    if (context.state === 'suspended') {
      context.resume().catch((error: unknown) => console.warn('Sound is unavailable', error));
    }
    return context;
  };
  const play = (cue: Cue): void => {
    const activeContext = ensureContext();
    const recipe = CUES[cue];
    for (const tone of recipe.tones) playTone(activeContext, tone);
    if (recipe.clicks) {
      for (const click of recipe.clicks) playClick(activeContext, click, noiseCache);
    }
  };
  return Object.assign(play, { warmUp: () => { ensureContext(); } });
}
