import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  PictureInPicture2,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { api, socket } from '../lib/api';
import { getPrefs } from '../lib/prefs';
import {
  playCallBusy,
  playCallConnected,
  playCallEnded,
  playToggleTick,
  primeCallSounds,
  startIncomingRingtone,
  startOutgoingRingback,
  stopCallLoops,
} from '../lib/callSounds';
import type { User } from '../types';

export interface CallSession {
  direction: 'outgoing' | 'incoming';
  peer: User;
  video: boolean;
  offer?: RTCSessionDescriptionInit;
}

interface Props {
  session: CallSession;
  initialIce?: RTCIceCandidateInit[];
  onClose: () => void;
  onCallLog?: (peerId: number, text: string, durationSec: number) => void;
  onToast: (msg: string) => void;
}

const DEFAULT_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turns:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 6,
};

async function fetchIceConfig(): Promise<RTCConfiguration> {
  try {
    const res = await Promise.race([
      api<{ iceServers: RTCIceServer[] }>('/api/rtc/ice-servers'),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2000)),
    ]);
    if (res && Array.isArray(res.iceServers) && res.iceServers.length > 0) {
      return { iceServers: res.iceServers, iceCandidatePoolSize: 6 };
    }
  } catch {}
  return DEFAULT_ICE_CONFIG;
}

// HD Voice Super-Wideband sample rate (24 kHz captures crisp harmonics up to 12 kHz)
const TARGET_SR = 24000;
const CHUNK_OUT_SAMPLES = 960; // 40ms ultra-low latency frames
const IS_MOBILE =
  typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
const IS_ANDROID =
  typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
const IS_IOS =
  typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

const workletLoadedCtxs = new WeakSet<AudioContext>();
let audioSessionResetTimer: number | null = null;

// Dedicated high-priority AudioWorklet processor (resists background tab throttling!)
const WORKLET_CODE = `
class QukiPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let i = 0;
    while (i < ch.length) {
      const take = Math.min(ch.length - i, this._buf.length - this._offset);
      this._buf.set(ch.subarray(i, i + take), this._offset);
      this._offset += take;
      i += take;
      if (this._offset >= this._buf.length) {
        this.port.postMessage(this._buf.slice(0));
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('quki-pcm-capture', QukiPcmCapture);
`;

function detectWebpCanvasSupport(): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    return c.toDataURL('image/webp', 0.6).startsWith('data:image/webp');
  } catch {
    return false;
  }
}

const SUPPORTS_WEBP_CANVAS = typeof document !== 'undefined' && detectWebpCanvasSupport();

/**
 * Generates a 10-second 8kHz 16-bit mono WAV with inaudible (-84 dB) ±2 LSB dither.
 * Android Chrome requires a real looping <audio src="blob:..."> >= 5s with non-zero samples
 * to promote the tab to a Foreground Media Service and NOT pause calls when minimized!
 */
let cachedKeepAliveWavUrl: string | null = null;
function getKeepAliveWavUrl(): string {
  if (cachedKeepAliveWavUrl) return cachedKeepAliveWavUrl;
  const sampleRate = 8000;
  const durationSec = 10;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < numSamples; i++) {
    // Alternating ±2 LSB (-84 dB): completely inaudible, defeats Chrome's IsSilent() bypass
    view.setInt16(44 + i * 2, (i & 1) === 0 ? 2 : -2, true);
  }
  const blob = new Blob([buf], { type: 'audio/wav' });
  cachedKeepAliveWavUrl = URL.createObjectURL(blob);
  return cachedKeepAliveWavUrl;
}

function int16ToBase64(out: Int16Array): string {
  const bytes = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function downsampleToInt16(input: Float32Array, inputSr: number, fadeOut = false): Int16Array {
  const ratio = inputSr / TARGET_SR;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    let sample = sum / (end - start);
    if (fadeOut) {
      sample *= Math.max(0, 1 - i / outLen);
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function base64Int16ToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) out[i] = int16[i] / 0x8000;
  return out;
}

/** Tune Opus SDP parameters for crisp 48 kHz / 64 kbps HD voice with packet-loss FEC */
function tuneSdpForHd(sdp?: string): string | undefined {
  if (!sdp) return sdp;
  const match = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000\/2/i);
  if (!match) return sdp;
  const pt = match[1];
  const desired: Record<string, string> = {
    minptime: '10',
    useinbandfec: '1',
    usedtx: '1',
    maxaveragebitrate: '64000',
    'sprop-maxcapturerate': '48000',
  };
  const fmtpRe = new RegExp(`(a=fmtp:${pt}\\s+)([^\\r\\n]+)`, 'i');
  if (fmtpRe.test(sdp)) {
    return sdp.replace(fmtpRe, (_, prefix: string, existing: string) => {
      const map = new Map<string, string>();
      existing.split(';').forEach((pair) => {
        const clean = pair.trim();
        if (!clean) return;
        const eqIdx = clean.indexOf('=');
        if (eqIdx > 0) {
          map.set(clean.slice(0, eqIdx).trim().toLowerCase(), clean.slice(eqIdx + 1).trim());
        } else {
          map.set(clean.toLowerCase(), '');
        }
      });
      Object.entries(desired).forEach(([k, v]) => map.set(k, v));
      const merged = Array.from(map.entries())
        .map(([k, v]) => (v ? `${k}=${v}` : k))
        .join(';');
      return `${prefix}${merged}`;
    });
  }
  const hdParams = Object.entries(desired)
    .map(([k, v]) => `${k}=${v}`)
    .join(';');
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000\\/2\\r?\\n)`, 'i'),
    `$1a=fmtp:${pt} ${hdParams}\r\n`
  );
}

/** Prefer hardware-accelerated H.264 on iPhone/mobile so video uses ~8% CPU instead of ~65% */
function preferHardwareVideoCodec(pc: RTCPeerConnection) {
  try {
    const caps = (RTCRtpReceiver as any)?.getCapabilities?.('video');
    if (!caps?.codecs?.length) return;
    const h264 = caps.codecs.filter((c: any) => String(c.mimeType).toLowerCase() === 'video/h264');
    const rest = caps.codecs.filter((c: any) => String(c.mimeType).toLowerCase() !== 'video/h264');
    if (!h264.length) return;
    for (const tr of pc.getTransceivers()) {
      if (tr.sender?.track?.kind === 'video' && typeof (tr as any).setCodecPreferences === 'function') {
        (tr as any).setCodecPreferences([...h264, ...rest]);
      }
    }
  } catch {}
}

/** Tune WebRTC sender bitrates (smooth hardware 480p24 on mobile, 720p30 on desktop + 64 kbps HD audio) */
async function applyHdSenderParams(pc: RTCPeerConnection) {
  for (const sender of pc.getSenders()) {
    if (!sender.track) continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (sender.track.kind === 'video') {
        params.encodings[0].maxBitrate = IS_MOBILE ? 900_000 : 1_600_000;
        params.encodings[0].maxFramerate = IS_MOBILE ? 24 : 30;
        (params as any).degradationPreference = 'maintain-framerate';
      } else if (sender.track.kind === 'audio') {
        params.encodings[0].maxBitrate = 64_000;
      }
      await sender.setParameters(params);
    } catch {}
  }
}

/** Wait briefly (up to 1.2s) for ICE candidates to embed right into the SDP offer/answer */
function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1200): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

export const CallOverlay: React.FC<Props> = ({
  session,
  initialIce = [],
  onClose,
  onCallLog,
  onToast,
}) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    session.direction === 'incoming' ? 'ringing' : 'connecting'
  );
  const [transport, setTransport] = useState<'none' | 'p2p' | 'relay'>('none');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(!session.video);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [switchingCam, setSwitchingCam] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [inPip, setInPip] = useState(false);

  // Remote video visibility states
  const [remoteP2pVideoLive, setRemoteP2pVideoLive] = useState(false);
  const [remoteRelayVideoLive, setRemoteRelayVideoLive] = useState(false);
  const [remotePeerCamOff, setRemotePeerCamOff] = useState(!session.video);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream>(new MediaStream());
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const relayAudioRef = useRef<HTMLAudioElement>(null);
  const bgKeepAliveRef = useRef<HTMLAudioElement>(null);
  const relayViewCanvasRef = useRef<HTMLCanvasElement>(null);
  const relayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([...initialIce]);

  // Ping-Pong flow control & off-main-thread decode refs for zero-lag Relay video
  const frameInFlightRef = useRef(false);
  const frameEncodingRef = useRef(false);
  const frameSentAtRef = useRef(0);
  const relayRttRef = useRef(120);
  const vackTimeoutRef = useRef<number | null>(null);
  const latestFrameRef = useRef<string | null>(null);
  const decodingFrameRef = useRef(false);
  const decodeImgRef = useRef<HTMLImageElement | null>(null);

  // Background-resilient HD Audio engine refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const relayDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const keepAliveUrlRef = useRef<string>(getKeepAliveWavUrl());
  const relayActiveRef = useRef(false);
  const relayMicAttachedRef = useRef(false);
  const videoRelayTimerRef = useRef<number | null>(null);
  const remoteRelayWatchdogRef = useRef<number | null>(null);
  const disconnectGraceTimerRef = useRef<number | null>(null);
  const acceptingRef = useRef(false);
  const offerSentRef = useRef(false);
  const p2pConnectedRef = useRef(false);
  const micMutedRef = useRef(false);
  const camOffRef = useRef(!session.video);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const nextPlayTimeRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);
  const hangoverRef = useRef(0);
  const outCarryRef = useRef<number[]>([]);
  const wakeLockRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const connectedSoundPlayedRef = useRef(false);
  const restartingIceRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      cleanup();
    };
  }, []);

  micMutedRef.current = micMuted;
  camOffRef.current = camOff;
  facingModeRef.current = facingMode;

  const requestWakeLock = async () => {
    try {
      const wl = (navigator as any).wakeLock;
      if (wl && !wakeLockRef.current && !document.hidden) {
        wakeLockRef.current = await wl.request('screen');
        wakeLockRef.current.addEventListener?.('release', () => {
          wakeLockRef.current = null;
        });
      }
    } catch {}
  };

  const releaseWakeLock = () => {
    if (wakeLockRef.current) {
      try {
        wakeLockRef.current.release();
      } catch {}
      wakeLockRef.current = null;
    }
  };

  /** Activate OS Media Session so Android Chrome runs a Foreground Service & never kills the call in background */
  const setupMediaSession = () => {
    try {
      if (!('mediaSession' in navigator)) return;
      const ms = navigator.mediaSession;
      const avatarAbs = session.peer.avatar_url?.startsWith('http')
        ? session.peer.avatar_url
        : `${window.location.origin}${session.peer.avatar_url || '/assets/quki-logo.png'}`;
      const artworkMime = avatarAbs.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      ms.metadata = new MediaMetadata({
        title: session.peer.display_name,
        artist: session.video ? 'Quki · HD Видеозвонок' : 'Quki · HD Звонок',
        album: 'Quki Messenger',
        artwork: [{ src: avatarAbs, sizes: '256x256', type: artworkMime }],
      });
      ms.playbackState = 'playing';
      const keepPlaying = () => {
        unlockAudio();
      };
      try {
        ms.setActionHandler('play', keepPlaying);
        // Do NOT mute or drop call if OS fires a transient pause event on app switch!
        ms.setActionHandler('pause', keepPlaying);
        ms.setActionHandler('stop', () => endCallRef.current(true));
        (ms as any).setActionHandler?.('hangup', () => endCallRef.current(true));
        (ms as any).setActionHandler?.('togglemicrophone', () => toggleMic());
      } catch {}
    } catch {}
  };

  const clearMediaSession = () => {
    try {
      if (!('mediaSession' in navigator)) return;
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
      for (const act of ['play', 'pause', 'stop', 'hangup', 'togglemicrophone']) {
        try {
          (navigator.mediaSession as any).setActionHandler?.(act, null);
        } catch {}
      }
    } catch {}
  };

  const startBgKeepAlive = () => {
    // Tell iOS 17+ WebKit AVAudioSession this is a two-way voice call (enables background audio + AirPods)
    try {
      if (audioSessionResetTimer) {
        window.clearTimeout(audioSessionResetTimer);
        audioSessionResetTimer = null;
      }
      const as = (navigator as any).audioSession;
      if (as && as.type !== 'play-and-record') {
        as.type = 'play-and-record';
      }
    } catch {}
    if (!IS_ANDROID) return;
    const el = bgKeepAliveRef.current;
    if (!el) return;
    if (!el.src) el.src = keepAliveUrlRef.current;
    el.loop = true;
    el.muted = false;
    el.volume = 1.0;
    if (el.paused) {
      el.play().catch(() => {});
    }
  };

  const ensureAudioCtx = (): AudioContext | null => {
    try {
      startBgKeepAlive();
      if (!audioCtxRef.current) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return null;
        const ctx = new AC({ latencyHint: 'interactive' });
        audioCtxRef.current = ctx;

        // Warm broadcast voice compressor (prevents clipping & boosts quiet voice clarity)
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 18;
        comp.ratio.value = 3.5;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;
        if (
          !IS_IOS &&
          typeof ctx.createMediaStreamDestination === 'function' &&
          relayAudioRef.current
        ) {
          try {
            const dest = ctx.createMediaStreamDestination();
            comp.connect(dest);
            relayDestRef.current = dest;
            relayAudioRef.current.srcObject = dest.stream;
            relayAudioRef.current.play().catch(() => {});
          } catch {
            comp.connect(ctx.destination);
          }
        } else {
          comp.connect(ctx.destination);
        }
        compressorRef.current = comp;
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const attachLocalPreview = (stream: MediaStream | null) => {
    const v = localVideoRef.current;
    if (!v) return;
    if (stream && stream.getVideoTracks().length > 0) {
      if (v.srcObject !== stream) {
        v.srcObject = stream;
      }
      v.play().catch(() => {});
    } else {
      v.srcObject = null;
    }
  };

  const stopRelayVideo = () => {
    if (videoRelayTimerRef.current) {
      window.clearTimeout(videoRelayTimerRef.current);
      videoRelayTimerRef.current = null;
    }
    if (vackTimeoutRef.current) {
      window.clearTimeout(vackTimeoutRef.current);
      vackTimeoutRef.current = null;
    }
    frameInFlightRef.current = false;
    frameEncodingRef.current = false;
  };

  /**
   * Zero-lag Adaptive Relay Video:
   * - Async off-main-thread canvas.toBlob() (never freezes iPhone Safari UI!)
   * - Strict Ping-Pong ACK (max 1 frame in flight -> 0 queue delay, 0 voice stutter!)
   * - Adapts resolution & quality smoothly to real RTT
   */
  const scheduleNextRelayFrame = (delayMs: number) => {
    if (videoRelayTimerRef.current) window.clearTimeout(videoRelayTimerRef.current);
    videoRelayTimerRef.current = window.setTimeout(() => {
      videoRelayTimerRef.current = null;
      captureAndSendRelayFrame();
    }, delayMs);
  };

  const captureAndSendRelayFrame = () => {
    if (!mountedRef.current || !relayActiveRef.current || p2pConnectedRef.current) return;

    // Pause capture in background or when camera is off (keeps voice 100% crisp)
    if (document.hidden || camOffRef.current) {
      scheduleNextRelayFrame(350);
      return;
    }

    // Wait if previous frame is still encoding or waiting for peer ACK
    if (frameEncodingRef.current || frameInFlightRef.current) {
      return;
    }

    // Never let video delay voice packets
    if (socket.bufferedAmount > 45000) {
      scheduleNextRelayFrame(140);
      return;
    }

    const vid = localVideoRef.current;
    if (!vid || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) {
      scheduleNextRelayFrame(150);
      return;
    }

    if (!relayCanvasRef.current) {
      relayCanvasRef.current = document.createElement('canvas');
    }
    const canvas = relayCanvasRef.current;

    // Adapt resolution to measured RTT so mobile 4G stays fluid without lag
    const rtt = relayRttRef.current;
    const maxDim = rtt < 160 ? 288 : rtt < 300 ? 224 : 176;
    const quality = rtt < 160 ? 0.56 : rtt < 300 ? 0.48 : 0.4;

    const scale = Math.min(1, maxDim / Math.max(vid.videoWidth, vid.videoHeight));
    const w = Math.max(2, Math.round(vid.videoWidth * scale));
    const h = Math.max(2, Math.round(vid.videoHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx2d = canvas.getContext('2d', { alpha: false });
    if (!ctx2d) {
      scheduleNextRelayFrame(150);
      return;
    }

    ctx2d.drawImage(vid, 0, 0, w, h);
    frameEncodingRef.current = true;
    const mime = SUPPORTS_WEBP_CANVAS ? 'image/webp' : 'image/jpeg';

    canvas.toBlob(
      (blob) => {
        if (!blob || !mountedRef.current || !relayActiveRef.current || p2pConnectedRef.current) {
          frameEncodingRef.current = false;
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          frameEncodingRef.current = false;
          if (!mountedRef.current || !relayActiveRef.current || p2pConnectedRef.current) return;
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl || dataUrl.length > 115000) {
            scheduleNextRelayFrame(120);
            return;
          }
          frameInFlightRef.current = true;
          frameSentAtRef.current = performance.now();
          socket.send({
            type: 'call:vframe',
            target_user_id: session.peer.id,
            d: dataUrl,
          });
          // Safety release if peer ACK gets dropped
          if (vackTimeoutRef.current) window.clearTimeout(vackTimeoutRef.current);
          vackTimeoutRef.current = window.setTimeout(() => {
            if (frameInFlightRef.current) {
              frameInFlightRef.current = false;
              relayRttRef.current = Math.min(500, relayRttRef.current + 120);
              captureAndSendRelayFrame();
            }
          }, 750);
        };
        reader.onerror = () => {
          frameEncodingRef.current = false;
          scheduleNextRelayFrame(150);
        };
        reader.readAsDataURL(blob);
      },
      mime,
      quality
    );
  };

  const startRelayVideoLoop = () => {
    if (videoRelayTimerRef.current || frameEncodingRef.current || frameInFlightRef.current) return;
    scheduleNextRelayFrame(80);
  };

  const handleVideoAck = () => {
    if (vackTimeoutRef.current) {
      window.clearTimeout(vackTimeoutRef.current);
      vackTimeoutRef.current = null;
    }
    const sampleRtt = Math.max(20, performance.now() - frameSentAtRef.current);
    relayRttRef.current = relayRttRef.current * 0.7 + sampleRtt * 0.3;
    frameInFlightRef.current = false;
    // Target smooth ~10-12 fps cap (85ms min frame period) so CPU stays cool
    const waitMs = Math.max(16, Math.round(85 - sampleRtt));
    scheduleNextRelayFrame(waitMs);
  };

  const stopRelay = () => {
    relayActiveRef.current = false;
    relayMicAttachedRef.current = false;
    stopRelayVideo();
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {}
      workletNodeRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {}
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {}
      silentGainRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    outCarryRef.current = [];
  };

  /** Process captured float32 mic samples with 350ms hangover voice gate & 24 kHz HD encoding */
  const handleCapturedSamples = (input: Float32Array, inputSr: number) => {
    if (!relayActiveRef.current || p2pConnectedRef.current || micMutedRef.current) return;

    let peak = 0;
    for (let i = 0; i < input.length; i += 4) {
      const a = Math.abs(input[i]);
      if (a > peak) peak = a;
    }
    if (peak >= 0.0028) {
      hangoverRef.current = 9; // ~360ms smooth tail so word endings never clip
    } else if (hangoverRef.current > 0) {
      hangoverRef.current -= 1;
    } else {
      outCarryRef.current = [];
      return;
    }

    const fadeOut = hangoverRef.current === 0;
    const pcm = downsampleToInt16(input, inputSr, fadeOut);
    const carry = outCarryRef.current;
    for (let i = 0; i < pcm.length; i++) carry.push(pcm[i]);

    while (carry.length >= CHUNK_OUT_SAMPLES) {
      const slice = new Int16Array(carry.splice(0, CHUNK_OUT_SAMPLES));
      socket.send({
        type: 'call:pcm',
        target_user_id: session.peer.id,
        d: int16ToBase64(slice),
        sr: TARGET_SR,
      });
    }
  };

  const attachRelayMic = async () => {
    if (!relayActiveRef.current || p2pConnectedRef.current || relayMicAttachedRef.current || !mountedRef.current) return;
    const stream = localStreamRef.current;
    const ctx = ensureAudioCtx();
    if (!ctx || !stream || stream.getAudioTracks().length === 0) return;

    relayMicAttachedRef.current = true;
    try {
      if (workletNodeRef.current) {
        try {
          workletNodeRef.current.port.onmessage = null;
          workletNodeRef.current.disconnect();
        } catch {}
        workletNodeRef.current = null;
      }
      if (processorRef.current) {
        try {
          processorRef.current.disconnect();
        } catch {}
        processorRef.current = null;
      }
      if (silentGainRef.current) {
        try {
          silentGainRef.current.disconnect();
        } catch {}
        silentGainRef.current = null;
      }
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.disconnect();
        } catch {}
        sourceNodeRef.current = null;
      }

      const src = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = src;

      // Prefer real-time AudioWorklet (stays alive & unthrottled when Chrome is minimized!)
      if (ctx.audioWorklet) {
        try {
          if (!workletLoadedCtxs.has(ctx)) {
            const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
            const workletUrl = URL.createObjectURL(blob);
            try {
              await ctx.audioWorklet.addModule(workletUrl);
              workletLoadedCtxs.add(ctx);
            } finally {
              URL.revokeObjectURL(workletUrl);
            }
          }

          if (!relayActiveRef.current || p2pConnectedRef.current || !mountedRef.current) return;

          const worklet = new AudioWorkletNode(ctx, 'quki-pcm-capture', {
            numberOfInputs: 1,
            numberOfOutputs: 0,
          });
          worklet.port.onmessage = (ev) => {
            if (ev.data instanceof Float32Array) {
              handleCapturedSamples(ev.data, ctx.sampleRate);
            }
          };
          src.connect(worklet);
          workletNodeRef.current = worklet;
          return;
        } catch {}
      }

      // Fallback for older browsers without AudioWorklet
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      proc.onaudioprocess = (ev) => {
        handleCapturedSamples(ev.inputBuffer.getChannelData(0), ctx.sampleRate);
      };
      src.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(ctx.destination);
      processorRef.current = proc;
      silentGainRef.current = silentGain;
    } catch {
      relayMicAttachedRef.current = false;
    }
  };

  const startRelay = async () => {
    if (relayActiveRef.current || p2pConnectedRef.current) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;

    relayActiveRef.current = true;
    setTransport('relay');
    setStatus('connected');
    setupMediaSession();
    startRelayVideoLoop();
    await attachRelayMic();
  };

  const playIncomingPcm = (b64: string, sr: number) => {
    if (p2pConnectedRef.current) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      setAudioBlocked(true);
      return;
    }
    setAudioBlocked(false);
    if (!relayActiveRef.current) startRelay();

    try {
      const float32 = base64Int16ToFloat32(b64);
      const buf = ctx.createBuffer(1, float32.length, sr || TARGET_SR);
      buf.getChannelData(0).set(float32);
      const node = ctx.createBufferSource();
      node.buffer = buf;
      node.connect(compressorRef.current || ctx.destination);
      const now = ctx.currentTime;
      // Smooth 50ms jitter cushion; resync cleanly if drift grows
      if (nextPlayTimeRef.current < now - 0.015 || nextPlayTimeRef.current > now + 0.35) {
        nextPlayTimeRef.current = now + 0.045;
      }
      node.start(nextPlayTimeRef.current);
      nextPlayTimeRef.current += buf.duration;
    } catch {}
  };

  const drainLatestRelayFrame = () => {
    if (decodingFrameRef.current || !latestFrameRef.current || !mountedRef.current) return;
    const url = latestFrameRef.current;
    latestFrameRef.current = null;
    if (
      typeof url !== 'string' ||
      !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(url)
    ) {
      return;
    }
    decodingFrameRef.current = true;

    if (!decodeImgRef.current) {
      decodeImgRef.current = new Image();
    }
    const img = decodeImgRef.current;
    img.src = url;
    const paint = () => {
      const outCanvas = relayViewCanvasRef.current;
      if (outCanvas && img.naturalWidth > 0 && img.naturalHeight > 0) {
        if (outCanvas.width !== img.naturalWidth || outCanvas.height !== img.naturalHeight) {
          outCanvas.width = img.naturalWidth;
          outCanvas.height = img.naturalHeight;
        }
        const ctx2d = outCanvas.getContext('2d', { alpha: false });
        if (ctx2d) {
          ctx2d.drawImage(img, 0, 0);
        }
      }
      decodingFrameRef.current = false;
      if (latestFrameRef.current) {
        drainLatestRelayFrame();
      }
    };
    if (typeof img.decode === 'function') {
      img
        .decode()
        .then(() => requestAnimationFrame(paint))
        .catch(() => {
          decodingFrameRef.current = false;
          if (latestFrameRef.current) drainLatestRelayFrame();
        });
    } else {
      img.onload = () => requestAnimationFrame(paint);
      img.onerror = () => {
        decodingFrameRef.current = false;
        if (latestFrameRef.current) drainLatestRelayFrame();
      };
    }
  };

  const handleIncomingVideoFrame = (dataUrl: string) => {
    if (p2pConnectedRef.current) return;
    if (!relayActiveRef.current) startRelay();
    // Acknowledge receipt immediately so sender's Ping-Pong loop stays low-latency
    socket.send({ type: 'call:vack', target_user_id: session.peer.id });
    latestFrameRef.current = dataUrl;
    drainLatestRelayFrame();
    setRemotePeerCamOff(false);
    setRemoteRelayVideoLive(true);
    if (remoteRelayWatchdogRef.current) window.clearTimeout(remoteRelayWatchdogRef.current);
    remoteRelayWatchdogRef.current = window.setTimeout(() => {
      setRemoteRelayVideoLive(false);
    }, 3500);
  };

  const cleanup = () => {
    mountedRef.current = false;
    stopCallLoops();
    releaseWakeLock();
    clearMediaSession();
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture?.().catch(() => {});
    }
    if (fallbackTimerRef.current) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (disconnectGraceTimerRef.current) {
      window.clearTimeout(disconnectGraceTimerRef.current);
      disconnectGraceTimerRef.current = null;
    }
    if (remoteRelayWatchdogRef.current) {
      window.clearTimeout(remoteRelayWatchdogRef.current);
      remoteRelayWatchdogRef.current = null;
    }
    stopRelay();
    if (relayAudioRef.current) {
      relayAudioRef.current.srcObject = null;
    }
    relayDestRef.current = null;
    if (bgKeepAliveRef.current) {
      try {
        bgKeepAliveRef.current.pause();
        bgKeepAliveRef.current.removeAttribute('src');
      } catch {}
    }
    if (audioSessionResetTimer) {
      window.clearTimeout(audioSessionResetTimer);
    }
    audioSessionResetTimer = window.setTimeout(() => {
      audioSessionResetTimer = null;
      try {
        const as = (navigator as any).audioSession;
        if (as) as.type = 'auto';
      } catch {}
    }, 650);
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
  };

  const statusRef = useRef(status);
  const connectedAtRef = useRef<number | null>(null);
  statusRef.current = status;
  useEffect(() => {
    if (status === 'connected' && connectedAtRef.current === null) {
      connectedAtRef.current = Date.now();
    }
  }, [status]);

  const endCall = (notifyPeer = true, sound: 'ended' | 'busy' | 'none' = 'ended') => {
    if (notifyPeer) {
      socket.send({ type: 'call:end', target_user_id: session.peer.id });
    }
    if (session.direction === 'outgoing' && onCallLog) {
      const dur =
        statusRef.current === 'connected' && connectedAtRef.current
          ? Math.max(1, Math.round((Date.now() - connectedAtRef.current) / 1000))
          : 0;
      const mins = Math.floor(dur / 60);
      const secs = String(dur % 60).padStart(2, '0');
      const kindLabel = session.video ? 'Видеозвонок' : 'Аудиозвонок';
      const label =
        dur > 0
          ? `${kindLabel} · ${mins}:${secs}`
          : sound === 'busy'
          ? 'Отклонённый звонок'
          : 'Пропущенный звонок';
      onCallLog(session.peer.id, label, dur);
    }
    if (sound === 'ended') playCallEnded();
    else if (sound === 'busy') playCallBusy();
    else stopCallLoops();
    cleanup();
    onClose();
  };
  const endCallRef = useRef(endCall);
  endCallRef.current = endCall;

  const unlockAudio = () => {
    startBgKeepAlive();
    const ctx = ensureAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => setAudioBlocked(false)).catch(() => {});
    }
    const ra = relayAudioRef.current;
    if (ra && ra.srcObject) {
      ra.muted = false;
      ra.volume = 1.0;
      ra.play().catch(() => {});
    }
    const a = remoteAudioRef.current;
    if (a) {
      a.muted = false;
      a.volume = 1.0;
      a.play()
        .then(() => setAudioBlocked(false))
        .catch(() => {
          if (p2pConnectedRef.current) setAudioBlocked(true);
        });
    }
    const v = remoteVideoRef.current;
    if (v && v.srcObject) {
      v.play().catch(() => {});
    }
    const lv = localVideoRef.current;
    if (lv && lv.srcObject && !camOffRef.current) {
      lv.play().catch(() => {});
    }
  };

  const scheduleRelayFallback = () => {
    if (fallbackTimerRef.current) window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = window.setTimeout(() => {
      if (!p2pConnectedRef.current) {
        startRelay();
      }
    }, 3800);
  };

  const getVideoConstraints = (facing: 'user' | 'environment'): MediaTrackConstraints => {
    const prefs = getPrefs();
    const isEco = prefs.videoQuality === 'eco' || (prefs.videoQuality === 'auto' && IS_MOBILE);
    const base: MediaTrackConstraints = isEco
      ? {
          facingMode: { ideal: facing },
          width: { ideal: 640, max: 640 },
          height: { ideal: 480, max: 480 },
          frameRate: { ideal: 24, max: 24 },
        }
      : {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        };
    if (prefs.preferredCamId && facing === 'user') {
      base.deviceId = { ideal: prefs.preferredCamId };
    }
    return base;
  };

  const getAudioConstraints = (): MediaTrackConstraints => {
    const prefs = getPrefs();
    const c: MediaTrackConstraints = {
      echoCancellation: prefs.echoCancellation !== false,
      noiseSuppression: prefs.noiseSuppression !== false,
      autoGainControl: prefs.autoGainControl !== false,
      sampleRate: { ideal: 48000 },
      channelCount: { ideal: 1 },
    };
    if (prefs.preferredMicId) {
      c.deviceId = { ideal: prefs.preferredMicId };
    }
    return c;
  };

  const attemptIceRestart = async (pc: RTCPeerConnection) => {
    const now = Date.now();
    if (now - restartingIceRef.current < 10_000) return;
    if (pc.signalingState !== 'stable') return;
    restartingIceRef.current = now;
    try {
      const rawOffer = await pc.createOffer({ iceRestart: true });
      const offer: RTCSessionDescriptionInit = {
        type: rawOffer.type,
        sdp: tuneSdpForHd(rawOffer.sdp),
      };
      try {
        await pc.setLocalDescription(offer);
      } catch {
        await pc.setLocalDescription(rawOffer);
      }
      socket.send({
        type: 'call:reoffer',
        target_user_id: session.peer.id,
        offer: pc.localDescription?.toJSON() || offer,
      });
    } catch {}
  };

  const setupPeer = async (wantVideo: boolean): Promise<RTCPeerConnection> => {
    const iceConfig = await fetchIceConfig();
    const pc = new RTCPeerConnection(iceConfig);
    pcRef.current = pc;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: getAudioConstraints(),
        video: wantVideo ? getVideoConstraints(facingModeRef.current) : false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return pc;
      }
      localStreamRef.current = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      attachLocalPreview(stream);
      if (wantVideo && stream.getVideoTracks().length > 0) {
        setCamOff(false);
        camOffRef.current = false;
      }
      preferHardwareVideoCodec(pc);
      await applyHdSenderParams(pc);
      if (relayActiveRef.current && !relayMicAttachedRef.current) {
        attachRelayMic();
      }
    } catch {
      if (wantVideo) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: getAudioConstraints(),
          });
          if (!mountedRef.current) {
            audioOnly.getTracks().forEach((t) => t.stop());
            return pc;
          }
          localStreamRef.current = audioOnly;
          audioOnly.getTracks().forEach((t) => pc.addTrack(t, audioOnly));
          setCamOff(true);
          camOffRef.current = true;
          await applyHdSenderParams(pc);
          if (relayActiveRef.current && !relayMicAttachedRef.current) {
            attachRelayMic();
          }
          onToast('Камера недоступна — подключён только звук');
        } catch {
          onToast('Нет доступа к камере и микрофону — проверьте разрешения браузера');
        }
      } else {
        onToast('Нет доступа к микрофону — проверьте разрешения браузера');
      }
    }

    pc.ontrack = (ev) => {
      const targetStream = ev.streams && ev.streams[0] ? ev.streams[0] : remoteStreamRef.current;
      if (!ev.streams || !ev.streams[0]) {
        if (!remoteStreamRef.current.getTracks().includes(ev.track)) {
          remoteStreamRef.current.addTrack(ev.track);
        }
      }
      if (ev.track.kind === 'audio' && remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = targetStream;
        const spk = getPrefs().preferredSpeakerId;
        if (spk && typeof (remoteAudioRef.current as any).setSinkId === 'function') {
          (remoteAudioRef.current as any).setSinkId(spk).catch(() => {});
        }
      }
      if (ev.track.kind === 'video') {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = targetStream;
          remoteVideoRef.current.play().catch(() => {});
        }
        setRemotePeerCamOff(false);
        setRemoteP2pVideoLive(true);
        ev.track.onunmute = () => {
          setRemotePeerCamOff(false);
          setRemoteP2pVideoLive(true);
        };
        ev.track.onended = () => {
          setRemoteP2pVideoLive(false);
        };
      }
      unlockAudio();
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && offerSentRef.current) {
        socket.send({
          type: 'call:ice',
          target_user_id: session.peer.id,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    const handleIceConnected = () => {
      if (disconnectGraceTimerRef.current) {
        window.clearTimeout(disconnectGraceTimerRef.current);
        disconnectGraceTimerRef.current = null;
      }
      p2pConnectedRef.current = true;
      stopRelay();
      setTransport('p2p');
      setStatus('connected');
      setupMediaSession();
      requestWakeLock();
      applyHdSenderParams(pc).catch(() => {});
      unlockAudio();
    };

    pc.oniceconnectionstatechange = () => {
      const s = pc.iceConnectionState;
      if (s === 'connected' || s === 'completed') {
        handleIceConnected();
      } else if (s === 'disconnected') {
        if (!disconnectGraceTimerRef.current) {
          void attemptIceRestart(pc);
          disconnectGraceTimerRef.current = window.setTimeout(() => {
            disconnectGraceTimerRef.current = null;
            if (mountedRef.current && pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
              p2pConnectedRef.current = false;
              startRelay();
            }
          }, 4500);
        }
      } else if (s === 'failed') {
        if (disconnectGraceTimerRef.current) {
          window.clearTimeout(disconnectGraceTimerRef.current);
          disconnectGraceTimerRef.current = null;
        }
        void attemptIceRestart(pc);
        p2pConnectedRef.current = false;
        startRelay();
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        handleIceConnected();
      } else if (pc.connectionState === 'failed') {
        if (disconnectGraceTimerRef.current) {
          window.clearTimeout(disconnectGraceTimerRef.current);
          disconnectGraceTimerRef.current = null;
        }
        p2pConnectedRef.current = false;
        startRelay();
      }
    };

    return pc;
  };

  // Background / Foreground lifecycle: keep call alive when switching apps or locking screen!
  useEffect(() => {
    const onVisibility = async () => {
      if (!document.hidden) {
        socket.ensureConnected();
        unlockAudio();
        requestWakeLock();

        // Recover dead microphone track after iOS screen-lock / app backgrounding
        const stream = localStreamRef.current;
        const deadAudio = stream?.getAudioTracks().find((t) => t.readyState === 'ended');
        if (deadAudio) {
          try {
            const fresh = await navigator.mediaDevices.getUserMedia({ audio: getAudioConstraints() });
            if (!mountedRef.current) {
              fresh.getTracks().forEach((t) => t.stop());
              return;
            }
            const newTrack = fresh.getAudioTracks()[0];
            if (newTrack && stream) {
              stream.removeTrack(deadAudio);
              stream.addTrack(newTrack);
              newTrack.enabled = !micMutedRef.current;
              const audioSender = pcRef.current?.getSenders().find((s) => s.track?.kind === 'audio');
              if (audioSender) await audioSender.replaceTrack(newTrack).catch(() => {});
              if (relayActiveRef.current) {
                relayMicAttachedRef.current = false;
                attachRelayMic();
              }
            }
          } catch {}
        }

        const pc = pcRef.current;
        if (
          pc &&
          (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') &&
          !relayActiveRef.current
        ) {
          p2pConnectedRef.current = false;
          startRelay();
        }
      } else {
        // Right before moving to background: keep AudioContext & optional Android WAV playing!
        startBgKeepAlive();
        setupMediaSession();
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        if (remoteAudioRef.current && remoteAudioRef.current.srcObject && remoteAudioRef.current.paused) {
          remoteAudioRef.current.play().catch(() => {});
        }
      }
    };

    const onBeforeUnload = () => {
      socket.send({ type: 'call:end', target_user_id: session.peer.id });
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [session.peer.id]);

  // Start outgoing call
  useEffect(() => {
    if (session.direction !== 'outgoing') return;
    let active = true;
    ensureAudioCtx();
    setupMediaSession();
    requestWakeLock();
    (async () => {
      const pc = await setupPeer(session.video);
      if (!active) return;
      const rawOffer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      const offer: RTCSessionDescriptionInit = {
        type: rawOffer.type,
        sdp: tuneSdpForHd(rawOffer.sdp),
      };
      try {
        await pc.setLocalDescription(offer);
      } catch {
        await pc.setLocalDescription(rawOffer);
      }
      await waitForIceGathering(pc, 1200);
      if (!active) return;
      offerSentRef.current = true;
      socket.send({
        type: 'call:offer',
        target_user_id: session.peer.id,
        video: session.video,
        offer: pc.localDescription?.toJSON() || offer,
      });
    })();
    return () => {
      active = false;
    };
  }, [session.peer.id]);

  // Listen to WebRTC signaling + WS audio/video relay
  useEffect(() => {
    return socket.subscribe(async (ev) => {
      if (ev.from_user_id !== session.peer.id) return;
      const pc = pcRef.current;

      if (ev.type === 'call:answered_elsewhere') {
        cleanup();
        onClose();
        return;
      }
      if (session.direction === 'incoming' && !acceptingRef.current) {
        if (
          ev.type === 'call:pcm' ||
          ev.type === 'call:vframe' ||
          ev.type === 'call:vack' ||
          ev.type === 'call:vstate'
        ) {
          return;
        }
      }
      if (ev.type === 'call:pcm' && ev.d) {
        playIncomingPcm(ev.d, ev.sr || TARGET_SR);
      } else if (ev.type === 'call:vframe' && ev.d) {
        handleIncomingVideoFrame(ev.d);
      } else if (ev.type === 'call:vack') {
        handleVideoAck();
      } else if (ev.type === 'call:vstate') {
        const isOn = Boolean(ev.video_on);
        setRemotePeerCamOff(!isOn);
        if (!isOn) {
          setRemoteRelayVideoLive(false);
        }
      } else if (ev.type === 'call:answer' && pc && ev.answer) {
        stopCallLoops();
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.answer));
          for (const c of pendingIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          pendingIceRef.current = [];
        } catch {}
        unlockAudio();
        scheduleRelayFallback();
      } else if (ev.type === 'call:reoffer' && pc && ev.offer) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.offer));
          const rawAns = await pc.createAnswer();
          const ans: RTCSessionDescriptionInit = {
            type: rawAns.type,
            sdp: tuneSdpForHd(rawAns.sdp),
          };
          try {
            await pc.setLocalDescription(ans);
          } catch {
            await pc.setLocalDescription(rawAns);
          }
          socket.send({
            type: 'call:reanswer',
            target_user_id: session.peer.id,
            answer: pc.localDescription?.toJSON() || ans,
          });
        } catch {}
      } else if (ev.type === 'call:reanswer' && pc && ev.answer) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.answer));
        } catch {}
      } else if (ev.type === 'call:ice' && ev.candidate) {
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(ev.candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(ev.candidate);
        }
      } else if (ev.type === 'call:reject') {
        onToast(`${session.peer.display_name} отклонил(а) звонок`);
        endCallRef.current(false, 'busy');
      } else if (ev.type === 'call:end') {
        onToast('Звонок завершён');
        endCallRef.current(false, 'ended');
      }
    });
  }, [session.peer.id]);

  // Call sound effects lifecycle: ringtone, outgoing ringback, connected chime
  useEffect(() => {
    if (status === 'ringing' && session.direction === 'incoming') {
      startIncomingRingtone();
    } else if (status === 'connecting' && session.direction === 'outgoing') {
      primeCallSounds();
      startOutgoingRingback();
    } else if (status === 'connected') {
      if (!connectedSoundPlayedRef.current) {
        connectedSoundPlayedRef.current = true;
        playCallConnected();
      } else {
        stopCallLoops();
      }
    }
  }, [status, session.direction]);

  useEffect(() => {
    if (session.direction !== 'outgoing' || status !== 'connecting') return;
    const tid = window.setTimeout(() => {
      if (mountedRef.current && statusRef.current === 'connecting') {
        playCallBusy();
        onToast('Абонент не отвечает');
        endCallRef.current(true, 'none');
      }
    }, 45_000);
    return () => window.clearTimeout(tid);
  }, [session.direction, status]);

  useEffect(() => {
    if (status !== 'connected') return;
    requestWakeLock();
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const acceptCall = async () => {
    if (!session.offer || acceptingRef.current) return;
    acceptingRef.current = true;
    try {
      primeCallSounds();
      stopCallLoops();
      unlockAudio();
      setupMediaSession();
      requestWakeLock();
      setStatus('connecting');
      const pc = await setupPeer(session.video);
      if (!mountedRef.current) return;
      await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
      for (const c of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingIceRef.current = [];
      const rawAnswer = await pc.createAnswer();
      const answer: RTCSessionDescriptionInit = {
        type: rawAnswer.type,
        sdp: tuneSdpForHd(rawAnswer.sdp),
      };
      try {
        await pc.setLocalDescription(answer);
      } catch {
        await pc.setLocalDescription(rawAnswer);
      }
      await waitForIceGathering(pc, 1200);
      if (!mountedRef.current) return;
      offerSentRef.current = true;
      socket.send({
        type: 'call:answer',
        target_user_id: session.peer.id,
        answer: pc.localDescription?.toJSON() || answer,
      });
      socket.send({
        type: 'call:vstate',
        target_user_id: session.peer.id,
        video_on: !camOffRef.current,
      });
      scheduleRelayFallback();
    } catch {
      acceptingRef.current = false;
      onToast('Не удалось ответить на звонок');
    }
  };

  const rejectCall = () => {
    socket.send({ type: 'call:reject', target_user_id: session.peer.id });
    playCallEnded();
    cleanup();
    onClose();
  };

  const toggleMic = () => {
    const next = !micMutedRef.current;
    setMicMuted(next);
    micMutedRef.current = next;
    playToggleTick(!next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const renegotiateP2p = async () => {
    const pc = pcRef.current;
    if (!pc || !p2pConnectedRef.current) return;
    try {
      const rawOffer = await pc.createOffer();
      const offer: RTCSessionDescriptionInit = {
        type: rawOffer.type,
        sdp: tuneSdpForHd(rawOffer.sdp),
      };
      try {
        await pc.setLocalDescription(offer);
      } catch {
        await pc.setLocalDescription(rawOffer);
      }
      socket.send({
        type: 'call:reoffer',
        target_user_id: session.peer.id,
        offer: pc.localDescription?.toJSON() || offer,
      });
    } catch {}
  };

  const findVideoSender = (pc: RTCPeerConnection) =>
    pc
      .getTransceivers()
      .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video')
      ?.sender || pc.getSenders().find((s) => s.track?.kind === 'video');

  const toggleCam = async () => {
    const stream = localStreamRef.current;
    const existingTracks = stream?.getVideoTracks() || [];

    if (camOff && existingTracks.length === 0) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: getVideoConstraints(facingModeRef.current),
        });
        if (!mountedRef.current) {
          camStream.getTracks().forEach((t) => t.stop());
          return;
        }
        const newTrack = camStream.getVideoTracks()[0];
        if (!newTrack) return;

        const targetStream = stream || new MediaStream();
        if (!stream) localStreamRef.current = targetStream;
        targetStream.addTrack(newTrack);

        const pc = pcRef.current;
        if (pc) {
          const videoTr = pc
            .getTransceivers()
            .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');
          if (videoTr) {
            const needsReneg =
              videoTr.direction !== 'sendrecv' && videoTr.direction !== 'sendonly';
            if (needsReneg) {
              videoTr.direction = 'sendrecv';
            }
            await videoTr.sender.replaceTrack(newTrack);
            if (needsReneg) {
              await renegotiateP2p();
            }
          } else {
            pc.addTrack(newTrack, targetStream);
            await renegotiateP2p();
          }
          await applyHdSenderParams(pc);
        }

        setCamOff(false);
        camOffRef.current = false;
        playToggleTick(true);
        attachLocalPreview(targetStream);
        socket.send({
          type: 'call:vstate',
          target_user_id: session.peer.id,
          video_on: true,
        });
        if (relayActiveRef.current) startRelayVideoLoop();
      } catch {
        onToast('Не удалось включить камеру — проверьте разрешения');
      }
      return;
    }

    const nextOff = !camOff;
    setCamOff(nextOff);
    camOffRef.current = nextOff;
    playToggleTick(!nextOff);
    existingTracks.forEach((t) => {
      t.enabled = !nextOff;
    });
    if (!nextOff) {
      attachLocalPreview(localStreamRef.current);
      if (relayActiveRef.current) startRelayVideoLoop();
    }
    socket.send({
      type: 'call:vstate',
      target_user_id: session.peer.id,
      video_on: !nextOff,
    });
  };

  const flipCamera = async () => {
    if (switchingCam || camOff) return;
    setSwitchingCam(true);
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    const stream = localStreamRef.current;

    try {
      stream?.getVideoTracks().forEach((t) => {
        t.stop();
        stream.removeTrack(t);
      });

      const newCamStream = await navigator.mediaDevices.getUserMedia({
        video: getVideoConstraints(nextFacing),
      });
      if (!mountedRef.current) {
        newCamStream.getTracks().forEach((t) => t.stop());
        return;
      }
      const newTrack = newCamStream.getVideoTracks()[0];
      if (!newTrack) throw new Error('no video track');

      const targetStream = stream || new MediaStream();
      if (!stream) localStreamRef.current = targetStream;
      targetStream.addTrack(newTrack);

      const pc = pcRef.current;
      if (pc) {
        const videoSender = findVideoSender(pc);
        if (videoSender) {
          await videoSender.replaceTrack(newTrack);
        } else {
          pc.addTrack(newTrack, targetStream);
          await renegotiateP2p();
        }
        await applyHdSenderParams(pc);
      }

      setFacingMode(nextFacing);
      facingModeRef.current = nextFacing;
      attachLocalPreview(targetStream);
    } catch {
      onToast('Не удалось переключить камеру');
      try {
        const restore = await navigator.mediaDevices.getUserMedia({
          video: getVideoConstraints(facingMode),
        });
        const t = restore.getVideoTracks()[0];
        if (t && localStreamRef.current) {
          localStreamRef.current.addTrack(t);
          attachLocalPreview(localStreamRef.current);
          if (pcRef.current) {
            await findVideoSender(pcRef.current)?.replaceTrack(t).catch(() => {});
          }
        }
      } catch {}
    } finally {
      setSwitchingCam(false);
    }
  };

  const togglePip = async () => {
    const v = remoteVideoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setInPip(false);
      } else if ((v as any).requestPictureInPicture) {
        await (v as any).requestPictureInPicture();
        setInPip(true);
      }
    } catch {}
  };

  const fmtTime = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const showRemoteP2p =
    status === 'connected' && transport === 'p2p' && remoteP2pVideoLive && !remotePeerCamOff;
  const showRemoteRelay =
    status === 'connected' && transport === 'relay' && remoteRelayVideoLive && !remotePeerCamOff;
  const showAnyRemoteVideo = showRemoteP2p || showRemoteRelay;
  const canPip =
    showRemoteP2p &&
    typeof document !== 'undefined' &&
    Boolean((document as any).pictureInPictureEnabled);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Звонок Quki"
      className="fixed inset-0 z-[70] bg-[#0B0B0D] flex flex-col items-center justify-between p-5 sm:p-6 text-white overflow-hidden select-none"
    >
      {/* Dedicated audio elements for WebRTC P2P, AEC Relay output, & Android Foreground Media Service keep-alive */}
      <audio ref={remoteAudioRef} autoPlay playsInline />
      <audio ref={relayAudioRef} autoPlay playsInline />
      {IS_ANDROID && (
        <audio
          ref={bgKeepAliveRef}
          src={keepAliveUrlRef.current}
          loop
          playsInline
          onPause={() => {
            if (mountedRef.current) {
              window.setTimeout(() => {
                if (mountedRef.current && bgKeepAliveRef.current?.paused) {
                  bgKeepAliveRef.current.play().catch(() => {});
                }
              }, 60);
            }
          }}
        />
      )}

      {/* Remote WebRTC P2P HD Video */}
      <video
        ref={remoteVideoRef}
        autoPlay
        muted
        playsInline
        onLoadedData={() => {
          if (remoteVideoRef.current && remoteVideoRef.current.videoWidth > 0) {
            setRemoteP2pVideoLive(true);
          }
        }}
        onPlaying={() => {
          if (remoteVideoRef.current && remoteVideoRef.current.videoWidth > 0) {
            setRemoteP2pVideoLive(true);
          }
        }}
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
          showRemoteP2p ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Remote WebSocket Adaptive Video (GPU Canvas, zero DOM layout thrashing) */}
      <canvas
        ref={relayViewCanvasRef}
        className={`absolute inset-0 w-full h-full object-cover ${
          showRemoteRelay ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Ambient sapphire/violet Liquid Glass glow during audio / ringing */}
      {!showAnyRemoteVideo && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(circle at 30% 25%, rgba(51,144,236,0.24), transparent 46%), radial-gradient(circle at 75% 75%, rgba(124,58,237,0.22), transparent 48%)',
          }}
        />
      )}

      {/* Subtle readability vignettes when video is live */}
      {showAnyRemoteVideo && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/70 via-black/30 to-transparent z-[5]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/75 via-black/30 to-transparent z-[5]" />
        </>
      )}

      {/* Local PiP Camera Preview (always mounted so srcObject never drops on toggle) */}
      <video
        ref={localVideoRef}
        autoPlay
        muted
        playsInline
        className={`absolute top-[calc(72px+env(safe-area-inset-top))] right-4 sm:top-20 sm:right-6 z-20 w-24 sm:w-36 aspect-[3/4] rounded-2xl object-cover border border-white/25 shadow-2xl bg-black transition-opacity duration-200 ${
          facingMode === 'user' && getPrefs().mirrorSelfVideo !== false ? '-scale-x-100' : ''
        } ${status !== 'ringing' && !camOff ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />

      {/* Top Info */}
      {showAnyRemoteVideo ? (
        <div className="relative z-10 w-full flex items-center justify-between pt-[env(safe-area-inset-top)]">
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-full glass-dark-pill">
            <img
              src={session.peer.avatar_url}
              alt=""
              className="w-8 h-8 rounded-full object-cover border border-white/25"
            />
            <div className="leading-tight pr-1">
              <div className="text-[14px] font-semibold truncate max-w-[160px] sm:max-w-[240px]">
                {session.peer.display_name}
              </div>
              <div className="text-[11.5px] text-white/75 flex items-center gap-1.5">
                <span>{fmtTime}</span>
                <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-semibold tracking-wide text-white">
                  {transport === 'p2p' ? 'P2P HD' : 'RELAY HD'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canPip && (
              <button
                type="button"
                onClick={togglePip}
                aria-label="Картинка в картинке"
                title="Картинка в картинке"
                className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                  inPip ? 'bg-white text-black' : 'glass-dark-pill text-white hover:bg-white/15'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
            {audioBlocked && (
              <button
                type="button"
                onClick={unlockAudio}
                className="h-9 px-3.5 rounded-full glass-btn-accent text-[12.5px] font-medium inline-flex items-center gap-1.5"
              >
                <Volume2 className="w-4 h-4" /> Звук
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex flex-col items-center mt-10 text-center">
          <div className="p-1.5 rounded-full glass-dark-pill mb-4">
            <img
              src={session.peer.avatar_url}
              alt=""
              className={`w-24 h-24 rounded-full object-cover ${
                status !== 'connected' ? 'animate-pulse' : ''
              }`}
            />
          </div>
          <h2 className="text-[22px] font-semibold">{session.peer.display_name}</h2>
          <p className="text-[14px] text-white/75 mt-1.5 flex items-center gap-2 justify-center">
            {status === 'ringing'
              ? session.video
                ? 'Входящий HD видеозвонок...'
                : 'Входящий HD аудиозвонок...'
              : status === 'connecting'
              ? session.video
                ? 'Подключаем HD видео...'
                : 'Соединение...'
              : (
                <>
                  <span>{fmtTime}</span>
                  <span className="px-2.5 py-0.5 rounded-full glass-dark-pill text-[11px] font-semibold tracking-wide text-white">
                    {transport === 'p2p' ? 'P2P HD' : 'RELAY HD'}
                  </span>
                </>
              )}
          </p>

          {audioBlocked && status === 'connected' && (
            <button
              type="button"
              onClick={unlockAudio}
              className="mt-4 h-9 px-4 rounded-full glass-btn-accent text-[13px] font-medium inline-flex items-center gap-1.5"
            >
              <Volume2 className="w-4 h-4" /> Включить звук
            </button>
          )}
        </div>
      )}

      {/* Bottom Controls Dock */}
      <div className="relative z-10 flex items-center gap-3.5 sm:gap-4 mb-5 pb-[env(safe-area-inset-bottom)]">
        {session.direction === 'incoming' && status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={rejectCall}
              aria-label="Отклонить"
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 border border-white/25 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_25px_-6px_rgba(225,29,72,0.55)] transition"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={acceptCall}
              aria-label={session.video ? 'Принять видеозвонок' : 'Принять звонок'}
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 border border-white/25 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_25px_-6px_rgba(16,185,129,0.55)] transition"
            >
              {session.video ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
            </button>
          </>
        ) : (
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-full glass-dark-pill">
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micMuted ? 'Включить микрофон' : 'Выключить микрофон'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
                micMuted ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={toggleCam}
              aria-label={camOff ? 'Включить камеру' : 'Выключить камеру'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
                camOff ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-white text-black'
              }`}
            >
              {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>

            {!camOff && (
              <button
                type="button"
                onClick={flipCamera}
                disabled={switchingCam}
                aria-label="Переключить камеру"
                title="Переключить камеру"
                className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition disabled:opacity-50"
              >
                <SwitchCamera className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => endCall(true)}
              aria-label="Завершить звонок"
              className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 border border-white/25 flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_20px_-4px_rgba(225,29,72,0.55)] transition"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
