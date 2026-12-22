import type { Cue } from './cues.ts';

interface Tone {
  readonly frequency: number;
  readonly gain: number;
  /** Seconds until the tone has died away. */
  readonly decay: number;
  readonly delay?: number;
  readonly wave?: OscillatorType;
}

const KNOCK: readonly Tone[] = [
  { frequency: 190, gain: 0.5, decay: 0.09 },
  { frequency: 820, gain: 0.16, decay: 0.035, wave: 'triangle' },
];

/** Wood on stone for moves, a struck brass bowl for check and the end of the game. */
const CUES: Readonly<Record<Cue, readonly Tone[]>> = {
  move: KNOCK,
  capture: [
    { frequency: 120, gain: 0.7, decay: 0.14 },
    { frequency: 640, gain: 0.25, decay: 0.05, wave: 'triangle' },
    { frequency: 230, gain: 0.35, decay: 0.08, delay: 0.06 },
  ],
  check: [
    ...KNOCK,
    { frequency: 523, gain: 0.28, decay: 0.7, delay: 0.05 },
    { frequency: 1411, gain: 0.1, decay: 0.45, delay: 0.05 },
  ],
  end: [
    ...KNOCK,
    { frequency: 262, gain: 0.35, decay: 1.6, delay: 0.08 },
    { frequency: 707, gain: 0.14, decay: 1.1, delay: 0.08 },
    { frequency: 392, gain: 0.25, decay: 1.8, delay: 0.42 },
  ],
};

const SILENCE = 0.0001;

function playTone(context: AudioContext, tone: Tone): void {
  const start = context.currentTime + (tone.delay ?? 0);
  const oscillator = context.createOscillator();
  const volume = context.createGain();
  oscillator.type = tone.wave ?? 'sine';
  oscillator.frequency.setValueAtTime(tone.frequency, start);
  volume.gain.setValueAtTime(tone.gain, start);
  volume.gain.exponentialRampToValueAtTime(SILENCE, start + tone.decay);
  oscillator.connect(volume).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + tone.decay);
}

/** The audio context is created on first use, since browsers only allow it after a gesture. */
export function createCuePlayer(createContext: () => AudioContext = () => new AudioContext()) {
  let context: AudioContext | null = null;
  return (cue: Cue): void => {
    context ??= createContext();
    if (context.state === 'suspended') {
      context.resume().catch((error: unknown) => console.warn('Sound is unavailable', error));
    }
    for (const tone of CUES[cue]) playTone(context, tone);
  };
}
