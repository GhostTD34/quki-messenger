// Pure Web Audio minimalist call & message sound engine (Telegram / iOS style, zero external files)
import { getPrefs, isDndActive, type NotifToneKey, type RingtoneKey } from './prefs';

let soundCtx: AudioContext | null = null;
let loopTimer: number | null = null;
let activeLoopKind: 'none' | 'ringtone' | 'ringback' = 'none';
const activeOscs = new Set<OscillatorNode>();

function volScale(): number {
  const v = getPrefs().soundVolume;
  if (typeof v !== 'number' || Number.isNaN(v)) return 0.75;
  return Math.max(0, Math.min(1, v / 100));
}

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
  const scaled = Math.max(0.0002, volume * volScale());
  if (volScale() <= 0) return;
  try {
    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }

    const attack = Math.min(0.018, durationSec * 0.25);
    const release = Math.min(0.09, durationSec * 0.5);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(scaled, now + attack);
    gain.gain.setValueAtTime(scaled, Math.max(now + attack, now + durationSec - release));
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
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
    return;
  }
  if (ctx.state !== 'running') return;
  scheduleTone(ctx, freq, startOffsetSec, durationSec, volume, type, freqEnd);
}

/** Stop any looping ringtone or outgoing ringback immediately */
export function stopCallLoops() {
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

function playRingtoneBurst(ringtone: RingtoneKey) {
  if (ringtone === 'classic') {
    playTone(880, 0.0, 0.18, 0.11, 'triangle');
    playTone(1174.66, 0.2, 0.22, 0.11, 'triangle');
    playTone(880, 0.52, 0.18, 0.11, 'triangle');
    playTone(1174.66, 0.72, 0.26, 0.11, 'triangle');
  } else if (ringtone === 'minimal') {
    playTone(440, 0.0, 0.35, 0.12, 'sine');
    playTone(659.25, 0.18, 0.45, 0.10, 'sine');
  } else if (ringtone === 'pulse') {
    playTone(587.33, 0.0, 0.12, 0.12, 'sine');
    playTone(587.33, 0.18, 0.12, 0.12, 'sine');
    playTone(783.99, 0.36, 0.22, 0.12, 'sine');
  } else {
    // arpeggio (default)
    playTone(523.25, 0.0, 0.24, 0.13, 'sine');
    playTone(1046.5, 0.0, 0.18, 0.035, 'triangle');
    playTone(659.25, 0.13, 0.24, 0.13, 'sine');
    playTone(783.99, 0.26, 0.28, 0.14, 'sine');
    playTone(1174.66, 0.4, 0.34, 0.11, 'sine');
    playTone(987.77, 0.56, 0.45, 0.12, 'sine');
  }
}

function playNotifBurst(tone: NotifToneKey) {
  if (tone === 'pop') {
    playTone(360, 0.0, 0.07, 0.12, 'sine', 760);
  } else if (tone === 'bell') {
    playTone(1046.5, 0.0, 0.22, 0.10, 'sine');
    playTone(2093, 0.0, 0.14, 0.03, 'triangle');
  } else if (tone === 'crystal') {
    playTone(987.77, 0.0, 0.11, 0.09, 'sine');
    playTone(1318.5, 0.07, 0.16, 0.08, 'sine');
    playTone(1975.5, 0.14, 0.22, 0.05, 'sine');
  } else {
    // chime
    playTone(659.25, 0.0, 0.09, 0.09, 'sine');
    playTone(880, 0.07, 0.13, 0.08, 'sine');
  }
}

export function previewNotifTone(tone: NotifToneKey) {
  primeCallSounds();
  playNotifBurst(tone);
}

export function previewRingtone(ringtone: RingtoneKey) {
  primeCallSounds();
  playRingtoneBurst(ringtone);
}

/** Synthesize a clean dual-note WAV and route to preferred speaker via setSinkId if supported */
export async function playSpeakerTest(speakerId?: string): Promise<void> {
  try {
    const sampleRate = 22050;
    const dur = 0.65;
    const n = Math.floor(sampleRate * dur);
    const dataSize = n * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    const gain = Math.max(0.15, volScale()) * 0.25;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const freq = t < 0.28 ? 523.25 : 659.25;
      const env = t < 0.28
        ? Math.min(1, t / 0.02) * Math.max(0, 1 - (t - 0.16) / 0.12)
        : Math.min(1, (t - 0.28) / 0.02) * Math.max(0, 1 - (t - 0.45) / 0.2);
      const s = Math.sin(2 * Math.PI * freq * t) * env * gain;
      view.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(s * 32767))), true);
    }
    const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const audio = new Audio(url);
    if (speakerId && typeof (audio as any).setSinkId === 'function') {
      await (audio as any).setSinkId(speakerId).catch(() => {});
    }
    audio.onended = () => URL.revokeObjectURL(url);
    await audio.play();
  } catch {
    previewNotifTone('chime');
  }
}

/** Soft, airy Telegram-style incoming chime arpeggio */
export function startIncomingRingtone() {
  const prefs = getPrefs();
  if (!prefs.callSounds || isDndActive(prefs)) return;
  if (activeLoopKind === 'ringtone') return;
  stopCallLoops();
  activeLoopKind = 'ringtone';

  const burst = () => {
    if (activeLoopKind !== 'ringtone') return;
    playRingtoneBurst(getPrefs().ringtone || 'arpeggio');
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
  const prefs = getPrefs();
  if (!prefs.messageSounds || isDndActive(prefs)) return;
  playTone(520, 0.0, 0.055, 0.055, 'sine', 840);
}

/** Warm glassy chime on receiving a message */
export function playMessageReceived() {
  const prefs = getPrefs();
  if (!prefs.messageSounds || isDndActive(prefs)) return;
  playNotifBurst(prefs.notifTone || 'chime');
}
