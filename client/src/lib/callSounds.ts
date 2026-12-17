// Pure Web Audio minimalist call & message sound engine (Telegram / iOS style, zero external files)
import { getPrefs } from './prefs';

let soundCtx: AudioContext | null = null;
let loopTimer: number | null = null;
let activeLoopKind: 'none' | 'ringtone' | 'ringback' = 'none';
let loopGeneration = 0;
const activeOscs = new Set<OscillatorNode>();

function getSoundCtx(): AudioContext | null {
  try {
    if (!soundCtx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      soundCtx = new AC();
    }
    if (soundCtx.state === 'suspended') {
      soundCtx.resume().catch(() => {});
    }
    return soundCtx;
  } catch {
    return null;
  }
}

/** Call once on first user touch/click in the app so incoming ringtones play automatically on mobile */
export function primeCallSounds() {
  const ctx = getSoundCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {}
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  type: OscillatorType,
  freqEnd?: number
) {
  try {
    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }

    // Soft click-free ADSR envelope
    const attack = Math.min(0.018, durationSec * 0.25);
    const release = Math.min(0.09, durationSec * 0.5);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + attack);
    gain.gain.setValueAtTime(volume, Math.max(now + attack, now + durationSec - release));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    activeOscs.add(osc);
    osc.onended = () => {
      activeOscs.delete(osc);
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {}
    };
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {}
}

function playTone(
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume = 0.14,
  type: OscillatorType = 'sine',
  freqEnd?: number
) {
  const ctx = getSoundCtx();
  if (!ctx) return;
  const gen = loopGeneration;
  if (ctx.state === 'suspended') {
    ctx.resume().then(() => {
      if (gen === loopGeneration && ctx.state === 'running') {
        scheduleTone(ctx, freq, startOffsetSec, durationSec, volume, type, freqEnd);
      }
    }).catch(() => {});
    return;
  }
  if (ctx.state !== 'running') return;
  scheduleTone(ctx, freq, startOffsetSec, durationSec, volume, type, freqEnd);
}

/** Stop any looping ringtone or outgoing ringback immediately */
export function stopCallLoops() {
  loopGeneration++;
  activeLoopKind = 'none';
  if (loopTimer !== null) {
    window.clearInterval(loopTimer);
    loopTimer = null;
  }
  activeOscs.forEach((osc) => {
    try {
      osc.stop();
      osc.disconnect();
    } catch {}
  });
  activeOscs.clear();
  try {
    navigator.vibrate?.(0);
  } catch {}
}

/** Soft, airy Telegram-style incoming chime arpeggio */
export function startIncomingRingtone() {
  if (!getPrefs().callSounds) return;
  if (activeLoopKind === 'ringtone') return;
  stopCallLoops();
  activeLoopKind = 'ringtone';

  const burst = () => {
    if (activeLoopKind !== 'ringtone') return;
    // Gentle glassy major-9th arpeggio: C5 -> E5 -> G5 -> D6 -> B5
    playTone(523.25, 0.0, 0.24, 0.13, 'sine');
    playTone(1046.5, 0.0, 0.18, 0.035, 'triangle');
    playTone(659.25, 0.13, 0.24, 0.13, 'sine');
    playTone(783.99, 0.26, 0.28, 0.14, 'sine');
    playTone(1174.66, 0.4, 0.34, 0.11, 'sine');
    playTone(987.77, 0.56, 0.45, 0.12, 'sine');
    try {
      navigator.vibrate?.([220, 140, 220]);
    } catch {}
  };

  burst();
  loopTimer = window.setInterval(burst, 2400);
}

/** Classic soft outgoing ringback hum while waiting for peer to pick up */
export function startOutgoingRingback() {
  if (!getPrefs().callSounds) return;
  if (activeLoopKind === 'ringback') return;
  stopCallLoops();
  activeLoopKind = 'ringback';

  const pulse = () => {
    if (activeLoopKind !== 'ringback') return;
    // Subtle dual-sine warm ringback (425 Hz + gentle 450 Hz warmth)
    playTone(425, 0.0, 0.95, 0.085, 'sine');
    playTone(450, 0.0, 0.95, 0.04, 'sine');
  };

  pulse();
  loopTimer = window.setInterval(pulse, 3100);
}

/** Crisp ascending two-note confirmation when call connects */
export function playCallConnected() {
  stopCallLoops();
  if (!getPrefs().callSounds) return;
  playTone(523.25, 0.0, 0.12, 0.12, 'sine');
  playTone(783.99, 0.09, 0.2, 0.13, 'sine');
}

/** Soft descending hangup tone when call ends */
export function playCallEnded() {
  stopCallLoops();
  if (!getPrefs().callSounds) return;
  playTone(480, 0.0, 0.14, 0.12, 'sine', 420);
  playTone(340, 0.12, 0.24, 0.12, 'sine', 260);
}

/** Triple short busy tone when call is rejected */
export function playCallBusy() {
  stopCallLoops();
  if (!getPrefs().callSounds) return;
  playTone(460, 0.0, 0.15, 0.11, 'sine');
  playTone(460, 0.24, 0.15, 0.11, 'sine');
  playTone(420, 0.48, 0.2, 0.1, 'sine');
}

/** Subtle tactile blip when toggling mic or camera */
export function playToggleTick(enabled: boolean) {
  if (!getPrefs().callSounds) return;
  if (enabled) {
    playTone(620, 0.0, 0.06, 0.055, 'sine', 760);
  } else {
    playTone(500, 0.0, 0.06, 0.055, 'sine', 380);
  }
}

/** Subtle Telegram-like whoosh pop on sending a message */
export function playMessageSent() {
  if (!getPrefs().messageSounds) return;
  playTone(520, 0.0, 0.055, 0.055, 'sine', 840);
}

/** Warm glassy chime on receiving a message */
export function playMessageReceived() {
  if (!getPrefs().messageSounds) return;
  playTone(659.25, 0.0, 0.09, 0.075, 'sine');
  playTone(880, 0.07, 0.13, 0.065, 'sine');
}
