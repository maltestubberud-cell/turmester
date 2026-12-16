/**
 * Tiny WebAudio synth for TURMESTER sound effects (no asset downloads). Every call is safe:
 * if audio is muted, unsupported or blocked by the browser until a gesture, it quietly does nothing.
 */

const STORAGE_KEY = 'turmester.sound';

let ctx: AudioContext | null = null;
let enabled = readStored();

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function ensure(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(next: boolean): void {
  enabled = next;
  try {
    localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
  } catch {
    /* ignore */
  }
  if (next) unlockAudio();
}

/** Call from a click/tap handler so the browser allows audio playback. */
export function unlockAudio(): void {
  if (enabled) ensure();
}

interface ToneOptions {
  freq: number;
  to?: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
}

function tone({ freq, to, dur, type = 'sine', gain = 0.12, delay = 0 }: ToneOptions): void {
  if (!enabled) return;
  const audio = ensure();
  if (!audio) return;
  try {
    const start = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + dur);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(amp).connect(audio.destination);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  } catch {
    /* ignore */
  }
}

function noise(dur = 0.18, gain = 0.05, delay = 0): void {
  if (!enabled) return;
  const audio = ensure();
  if (!audio) return;
  try {
    const start = audio.currentTime + delay;
    const frames = Math.floor(audio.sampleRate * dur);
    const buffer = audio.createBuffer(1, frames, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
    }
    const src = audio.createBufferSource();
    const amp = audio.createGain();
    src.buffer = buffer;
    amp.gain.value = gain;
    src.connect(amp).connect(audio.destination);
    src.start(start);
  } catch {
    /* ignore */
  }
}

export const sfx = {
  click() {
    tone({ freq: 620, to: 480, dur: 0.07, type: 'triangle', gain: 0.07 });
  },
  tick() {
    tone({ freq: 880, dur: 0.05, type: 'square', gain: 0.035 });
  },
  arrive() {
    tone({ freq: 523, dur: 0.12, type: 'triangle', gain: 0.09 });
    tone({ freq: 784, dur: 0.16, type: 'triangle', gain: 0.09, delay: 0.09 });
  },
  start() {
    tone({ freq: 392, dur: 0.14, type: 'sawtooth', gain: 0.06 });
    tone({ freq: 523, dur: 0.14, type: 'sawtooth', gain: 0.06, delay: 0.12 });
    tone({ freq: 784, dur: 0.28, type: 'triangle', gain: 0.1, delay: 0.24 });
  },
  jump() {
    tone({ freq: 330, to: 640, dur: 0.16, type: 'sine', gain: 0.08 });
  },
  submit() {
    tone({ freq: 523, dur: 0.1, type: 'triangle', gain: 0.1 });
    tone({ freq: 659, dur: 0.14, type: 'triangle', gain: 0.1, delay: 0.08 });
  },
  reveal() {
    noise(0.3, 0.05);
    tone({ freq: 220, to: 440, dur: 0.35, type: 'sawtooth', gain: 0.05 });
  },
  score(value: number) {
    const base = value >= 80 ? 660 : value >= 50 ? 520 : 392;
    tone({ freq: base, dur: 0.12, type: 'triangle', gain: 0.1 });
    tone({ freq: base * 1.25, dur: 0.14, type: 'triangle', gain: 0.1, delay: 0.1 });
    if (value >= 80) tone({ freq: base * 1.5, dur: 0.25, type: 'triangle', gain: 0.11, delay: 0.2 });
  },
  collect() {
    tone({ freq: 988, dur: 0.08, type: 'sine', gain: 0.1 });
    tone({ freq: 1319, dur: 0.18, type: 'sine', gain: 0.1, delay: 0.07 });
  },
  unlock() {
    tone({ freq: 523, dur: 0.11, type: 'triangle', gain: 0.1 });
    tone({ freq: 659, dur: 0.11, type: 'triangle', gain: 0.1, delay: 0.1 });
    tone({ freq: 784, dur: 0.11, type: 'triangle', gain: 0.1, delay: 0.2 });
    tone({ freq: 1047, dur: 0.34, type: 'triangle', gain: 0.12, delay: 0.3 });
  },
  win() {
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((freq, i) => {
      tone({ freq, dur: i === notes.length - 1 ? 0.6 : 0.16, type: 'triangle', gain: 0.12, delay: i * 0.13 });
    });
    noise(0.6, 0.05, 0.15);
  },
  checkpoint() {
    tone({ freq: 698, dur: 0.1, type: 'triangle', gain: 0.08 });
    tone({ freq: 1047, dur: 0.2, type: 'triangle', gain: 0.09, delay: 0.09 });
  },
};
