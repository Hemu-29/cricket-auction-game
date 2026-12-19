import { type Lakh } from '@cricket/engine';

let ctx: AudioContext | null = null;
let enabled = true;
let voiceEnabled = true;

type SpeechKind = 'lot' | 'bid' | 'going' | 'rtm' | 'sold';
let currentKind: SpeechKind | null = null;
let outcomePending = false;
let outcomeStartedAt = 0;
let introPending = false;
let introStartedAt = 0;

export function isVoiceActive(): boolean {
  return enabled && voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function setSound(on: boolean) {
  enabled = on;
  if (!on && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    currentKind = null;
    outcomePending = false;
    introPending = false;
  }
}

export function setVoice(on: boolean) {
  voiceEnabled = on;
  if (!on && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    currentKind = null;
    outcomePending = false;
    introPending = false;
  }
}

function ac(): AudioContext | null {
  if (!enabled) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.08, when = 0) {
  const c = ac();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, c.currentTime + when);
  g.gain.exponentialRampToValueAtTime(gain, c.currentTime + when + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + when + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + when);
  o.stop(c.currentTime + when + dur + 0.02);
}

/** Synthesize a realistic wooden gavel strike (wood crack + desk thud). */
function gavelStrike(when: number, power = 1.0) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + when;

  // 1. Resonant wooden desk body thud (240 Hz -> 78 Hz drop)
  const osc = c.createOscillator();
  const bodyGain = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(240, t0);
  osc.frequency.exponentialRampToValueAtTime(78, t0 + 0.085);
  bodyGain.gain.setValueAtTime(0.001, t0);
  bodyGain.gain.linearRampToValueAtTime(0.32 * power, t0 + 0.006);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
  osc.connect(bodyGain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + 0.16);

  // 2. Crisp wooden mallet crack (bandpass-filtered noise transient)
  const sampleCount = Math.floor(c.sampleRate * 0.08);
  const buffer = c.createBuffer(1, sampleCount, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.18));
  }
  const noise = c.createBufferSource();
  noise.buffer = buffer;

  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1150, t0);
  filter.Q.setValueAtTime(2.6, t0);

  const crackGain = c.createGain();
  crackGain.gain.setValueAtTime(0.45 * power, t0);
  crackGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);

  noise.connect(filter).connect(crackGain).connect(c.destination);
  noise.start(t0);
  noise.stop(t0 + 0.085);
}

export const sfx = {
  bid: () => tone(660, 0.09, 'triangle', 0.06),
  lot: () => { tone(392, 0.12, 'sine', 0.05); tone(523, 0.16, 'sine', 0.05, 0.1); },
  sold: () => {
    gavelStrike(0.0, 0.55);
    gavelStrike(0.18, 1.0);
    tone(523.25, 0.25, 'triangle', 0.05, 0.24);
    tone(783.99, 0.4, 'triangle', 0.05, 0.34);
  },
  unsold: () => {
    gavelStrike(0.0, 0.5);
    tone(210, 0.26, 'sawtooth', 0.04, 0.1);
  },
  tick: () => tone(880, 0.05, 'square', 0.03),
};

export function speakLakh(v: Lakh): string {
  if (v >= 100) {
    const cr = Math.floor(v / 100);
    const rem = v % 100;
    if (rem === 0) return `${cr} crore`;
    return `${cr} crore ${rem} lakh`;
  }
  return `${v} lakh`;
}

let cachedVoice: SpeechSynthesisVoice | null = null;
function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return cachedVoice;
  cachedVoice =
    voices.find((v) => /en[-_](IN|GB)/i.test(v.lang))
    ?? voices.find((v) => /^en/i.test(v.lang))
    ?? voices[0]
    ?? null;
  return cachedVoice;
}

export function isSpeechBusy(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  return window.speechSynthesis.speaking || window.speechSynthesis.pending;
}

export function isOutcomeSpeaking(): boolean {
  if (!enabled || !voiceEnabled || !outcomePending) return false;
  if (Date.now() - outcomeStartedAt > 10000) {
    outcomePending = false;
    return false;
  }
  if (!isSpeechBusy() && Date.now() - outcomeStartedAt > 1200) {
    outcomePending = false;
    return false;
  }
  return true;
}

export function isIntroSpeaking(): boolean {
  if (!enabled || !voiceEnabled || !introPending) return false;
  if (Date.now() - introStartedAt > 8000) {
    introPending = false;
    return false;
  }
  if (!isSpeechBusy() && Date.now() - introStartedAt > 1000) {
    introPending = false;
    return false;
  }
  return true;
}

export function speak(
  text: string,
  kind: SpeechKind,
  opts: { rate?: number; pitch?: number; interrupt?: boolean } = {},
) {
  if (!enabled || !voiceEnabled) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    if (opts.interrupt) {
      synth.cancel();
      if (kind !== 'sold') outcomePending = false;
      if (kind !== 'lot') introPending = false;
    }
    if (kind === 'sold') {
      outcomePending = true;
      outcomeStartedAt = Date.now();
    }
    if (kind === 'lot') {
      introPending = true;
      introStartedAt = Date.now();
    }
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = opts.rate ?? 0.96;
    u.pitch = opts.pitch ?? 1.0;
    u.volume = 0.95;
    u.onstart = () => { currentKind = kind; };
    u.onend = () => {
      if (currentKind === kind) currentKind = null;
      if (kind === 'sold') outcomePending = false;
      if (kind === 'lot') introPending = false;
    };
    u.onerror = () => {
      if (currentKind === kind) currentKind = null;
      if (kind === 'sold') outcomePending = false;
      if (kind === 'lot') introPending = false;
    };
    synth.speak(u);
  } catch {
    if (kind === 'sold') outcomePending = false;
    if (kind === 'lot') introPending = false;
  }
}

export const announcer = {
  lotOpened(name: string, roleLabel: string, basePrice: Lakh, overseas: boolean) {
    const origin = overseas ? 'overseas ' : '';
    const holdSold = isSpeechBusy() && (currentKind === 'sold' || currentKind === 'going' || currentKind === 'rtm');
    speak(`${name}, ${origin}${roleLabel}. Base price ${speakLakh(basePrice)}.`, 'lot', {
      rate: 0.96,
      interrupt: !holdSold,
    });
  },
  bidAccepted(teamName: string, amount: Lakh) {
    const keepGoing = isSpeechBusy() && currentKind === 'going';
    speak(`${speakLakh(amount)} with ${teamName}.`, 'bid', {
      rate: 1.0,
      interrupt: !keepGoing,
    });
  },
  goingOnce(amount: Lakh | null, teamName?: string) {
    if (isSpeechBusy()) return;
    if (amount !== null && teamName) {
      speak(`Going once at ${speakLakh(amount)} to ${teamName}.`, 'going', {
        rate: 0.95,
        interrupt: false,
      });
    } else {
      speak('Any opening bid?', 'going', {
        rate: 0.95,
        interrupt: false,
      });
    }
  },
  goingTwice(amount: Lakh | null) {
    if (isSpeechBusy() || amount === null) return;
    speak(`Going twice at ${speakLakh(amount)}.`, 'going', {
      rate: 0.95,
      interrupt: false,
    });
  },
  rtmOpened(formerTeam: string, playerName: string, amount: Lakh) {
    const holdGoing = isSpeechBusy() && currentKind === 'going';
    speak(`Right to Match option for ${formerTeam} on ${playerName} at ${speakLakh(amount)}.`, 'rtm', {
      rate: 0.96,
      interrupt: !holdGoing,
    });
  },
  rtmMatched(teamName: string, playerName: string, amount: Lakh) {
    speak(`Right to Match matched! ${playerName} goes to ${teamName} for ${speakLakh(amount)}.`, 'sold', {
      rate: 0.96,
      interrupt: true,
    });
  },
  sold(playerName: string, teamName: string, amount: Lakh) {
    // Play Sold immediately in sync with the Sold screen & gavel strike
    speak(`Sold! ${playerName} to ${teamName} for ${speakLakh(amount)}.`, 'sold', {
      rate: 0.95,
      interrupt: true,
    });
  },
  unsold(playerName: string) {
    speak(`Unsold! ${playerName}.`, 'sold', {
      rate: 0.95,
      interrupt: true,
    });
  },
  stop() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      currentKind = null;
      outcomePending = false;
      introPending = false;
    }
  },
};
