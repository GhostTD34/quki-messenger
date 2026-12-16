import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { socket } from '../lib/api';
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
  onToast: (msg: string) => void;
}

const ICE_CONFIG: RTCConfiguration = {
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
  ],
  iceCandidatePoolSize: 6,
};

const TARGET_SR = 16000;

function downsampleToInt16Base64(input: Float32Array, inputSr: number): string {
  const ratio = inputSr / TARGET_SR;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const sample = count > 0 ? sum / count : input[start] || 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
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
  onToast,
}) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    session.direction === 'incoming' ? 'ringing' : 'connecting'
  );
  const [transport, setTransport] = useState<'none' | 'p2p' | 'relay'>('none');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(!session.video);
  const [elapsed, setElapsed] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream>(new MediaStream());
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([...initialIce]);

  // WebSocket Relay Audio refs (guaranteed fallback across strict 4G/5G NAT!)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const relayActiveRef = useRef(false);
  const p2pConnectedRef = useRef(false);
  const micMutedRef = useRef(false);
  const nextPlayTimeRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);

  micMutedRef.current = micMuted;

  const ensureAudioCtx = (): AudioContext | null => {
    try {
      if (!audioCtxRef.current) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return null;
        audioCtxRef.current = new AC();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const stopRelayAudio = () => {
    relayActiveRef.current = false;
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {}
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
  };

  const startRelayAudio = () => {
    if (relayActiveRef.current || p2pConnectedRef.current) return;
    const stream = localStreamRef.current;
    const ctx = ensureAudioCtx();
    if (!ctx) return;

    relayActiveRef.current = true;
    setTransport('relay');
    setStatus('connected');

    if (stream && stream.getAudioTracks().length > 0) {
      try {
        const src = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        proc.onaudioprocess = (ev) => {
          if (!relayActiveRef.current || p2pConnectedRef.current || micMutedRef.current) return;
          const input = ev.inputBuffer.getChannelData(0);
          // Skip dead silence to save bandwidth
          let peak = 0;
          for (let i = 0; i < input.length; i += 8) {
            const a = Math.abs(input[i]);
            if (a > peak) peak = a;
          }
          if (peak < 0.004) return;
          const b64 = downsampleToInt16Base64(input, ctx.sampleRate);
          socket.send({
            type: 'call:pcm',
            target_user_id: session.peer.id,
            d: b64,
            sr: TARGET_SR,
          });
        };

        src.connect(proc);
        proc.connect(silentGain);
        silentGain.connect(ctx.destination);
        sourceNodeRef.current = src;
        processorRef.current = proc;
      } catch {}
    }
  };

  const playIncomingPcm = (b64: string, sr: number) => {
    // If P2P audio is working cleanly, ignore relay packets to prevent echo
    if (p2pConnectedRef.current) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      setAudioBlocked(true);
      return;
    }
    setAudioBlocked(false);
    if (!relayActiveRef.current) startRelayAudio();

    try {
      const float32 = base64Int16ToFloat32(b64);
      const buf = ctx.createBuffer(1, float32.length, sr || TARGET_SR);
      buf.getChannelData(0).set(float32);
      const node = ctx.createBufferSource();
      node.buffer = buf;
      node.connect(ctx.destination);
      const now = ctx.currentTime;
      if (nextPlayTimeRef.current < now || nextPlayTimeRef.current > now + 0.6) {
        nextPlayTimeRef.current = now + 0.04;
      }
      node.start(nextPlayTimeRef.current);
      nextPlayTimeRef.current += buf.duration;
    } catch {}
  };

  const cleanup = () => {
    if (fallbackTimerRef.current) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    stopRelayAudio();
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

  const endCall = (notifyPeer = true) => {
    if (notifyPeer) {
      socket.send({ type: 'call:end', target_user_id: session.peer.id });
    }
    cleanup();
    onClose();
  };

  const unlockAudio = () => {
    const ctx = ensureAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => setAudioBlocked(false)).catch(() => {});
    }
    const a = remoteAudioRef.current;
    if (a) {
      a.muted = false;
      a.volume = 1.0;
      a.play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    }
    const v = remoteVideoRef.current;
    if (v && session.video) {
      v.play().catch(() => {});
    }
  };

  const scheduleRelayFallback = () => {
    if (fallbackTimerRef.current) window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = window.setTimeout(() => {
      if (!p2pConnectedRef.current) {
        startRelayAudio();
      }
    }, 3200);
  };

  const setupPeer = async (wantVideo: boolean): Promise<RTCPeerConnection> => {
    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: wantVideo
          ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
          : false,
      });
      localStreamRef.current = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      if (localVideoRef.current && wantVideo) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
    } catch {
      if (wantVideo) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
          localStreamRef.current = audioOnly;
          audioOnly.getTracks().forEach((t) => pc.addTrack(t, audioOnly));
          setCamOff(true);
          onToast('Камера недоступна — подключён только звук');
        } catch {
          onToast('Нет доступа к микрофону — проверьте разрешения браузера');
        }
      } else {
        onToast('Нет доступа к микрофону — проверьте разрешения браузера');
      }
    }

    pc.ontrack = (ev) => {
      const targetStream = ev.streams && ev.streams[0] ? ev.streams[0] : remoteStreamRef.current;
      if (!ev.streams || !ev.streams[0]) {
        remoteStreamRef.current.addTrack(ev.track);
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = targetStream;
      }
      if (remoteVideoRef.current && session.video) {
        remoteVideoRef.current.srcObject = targetStream;
      }
      unlockAudio();
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        socket.send({
          type: 'call:ice',
          target_user_id: session.peer.id,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    const handleIceConnected = () => {
      p2pConnectedRef.current = true;
      stopRelayAudio();
      setTransport('p2p');
      setStatus('connected');
      unlockAudio();
    };

    pc.oniceconnectionstatechange = () => {
      const s = pc.iceConnectionState;
      if (s === 'connected' || s === 'completed') {
        handleIceConnected();
      } else if (s === 'failed' || s === 'disconnected') {
        p2pConnectedRef.current = false;
        startRelayAudio();
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        handleIceConnected();
      } else if (pc.connectionState === 'failed') {
        p2pConnectedRef.current = false;
        startRelayAudio();
      }
    };

    return pc;
  };

  // Start outgoing call
  useEffect(() => {
    if (session.direction !== 'outgoing') return;
    let active = true;
    ensureAudioCtx();
    (async () => {
      const pc = await setupPeer(session.video);
      if (!active) return;
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: session.video,
      });
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, 1200);
      if (!active) return;
      socket.send({
        type: 'call:offer',
        target_user_id: session.peer.id,
        video: session.video,
        offer: pc.localDescription?.toJSON() || offer,
      });
    })();
    return () => {
      active = false;
      cleanup();
    };
  }, [session.peer.id]);

  // Listen to WebRTC signaling + WS audio relay
  useEffect(() => {
    return socket.subscribe(async (ev) => {
      if (ev.from_user_id !== session.peer.id) return;
      const pc = pcRef.current;

      if (ev.type === 'call:pcm' && ev.d) {
        playIncomingPcm(ev.d, ev.sr || TARGET_SR);
      } else if (ev.type === 'call:answer' && pc && ev.answer) {
        await pc.setRemoteDescription(new RTCSessionDescription(ev.answer));
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        unlockAudio();
        scheduleRelayFallback();
      } else if (ev.type === 'call:ice' && ev.candidate) {
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(ev.candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(ev.candidate);
        }
      } else if (ev.type === 'call:reject') {
        onToast(`${session.peer.display_name} отклонил(а) звонок`);
        endCall(false);
      } else if (ev.type === 'call:end') {
        onToast('Звонок завершён');
        endCall(false);
      }
    });
  }, [session.peer.id]);

  useEffect(() => {
    if (status !== 'connected') return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const acceptCall = async () => {
    if (!session.offer) return;
    // Unlock both Web Audio & HTMLAudio inside the tap gesture!
    unlockAudio();
    setStatus('connecting');
    const pc = await setupPeer(session.video);
    await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
    for (const c of pendingIceRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
    pendingIceRef.current = [];
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, 1200);
    socket.send({
      type: 'call:answer',
      target_user_id: session.peer.id,
      answer: pc.localDescription?.toJSON() || answer,
    });
    scheduleRelayFallback();
  };

  const rejectCall = () => {
    socket.send({ type: 'call:reject', target_user_id: session.peer.id });
    cleanup();
    onClose();
  };

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleCam = () => {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const fmtTime = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Звонок Quki"
      className="fixed inset-0 z-[70] bg-[#0B0B0D] flex flex-col items-center justify-between p-6 text-white"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <video
        ref={remoteVideoRef}
        autoPlay
        muted
        playsInline
        className={`absolute inset-0 w-full h-full object-cover ${
          session.video && status === 'connected' && transport === 'p2p'
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      />

      {session.video && !camOff && (
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className="absolute top-6 right-6 z-20 w-28 sm:w-36 aspect-[3/4] rounded-2xl object-cover border border-white/20 shadow-2xl -scale-x-100"
        />
      )}

      {/* Top Info */}
      <div className="relative z-10 flex flex-col items-center mt-10 text-center">
        <img
          src={session.peer.avatar_url}
          alt=""
          className={`w-24 h-24 rounded-full object-cover border-2 border-white/20 shadow-xl mb-4 ${
            status !== 'connected' ? 'animate-pulse' : ''
          }`}
        />
        <h2 className="text-[22px] font-semibold">{session.peer.display_name}</h2>
        <p className="text-[14px] text-white/70 mt-1">
          {status === 'ringing'
            ? session.video
              ? 'Входящий видеозвонок...'
              : 'Входящий аудиозвонок...'
            : status === 'connecting'
            ? 'Соединение...'
            : `${fmtTime} · ${transport === 'p2p' ? 'P2P HD' : 'Relay HD'}`}
        </p>

        {audioBlocked && status === 'connected' && (
          <button
            type="button"
            onClick={unlockAudio}
            className="mt-4 h-9 px-4 rounded-full bg-tg-accent text-white text-[13px] font-medium inline-flex items-center gap-1.5"
          >
            <Volume2 className="w-4 h-4" /> Включить звук
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="relative z-10 flex items-center gap-4 mb-6 pb-[env(safe-area-inset-bottom)]">
        {session.direction === 'incoming' && status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={rejectCall}
              aria-label="Отклонить"
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg transition"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={acceptCall}
              aria-label="Принять"
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center shadow-lg transition"
            >
              <Phone className="w-6 h-6" />
            </button>
          </>
        ) : (
          <>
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

            {session.video && (
              <button
                type="button"
                onClick={toggleCam}
                aria-label={camOff ? 'Включить камеру' : 'Выключить камеру'}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
                  camOff ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => endCall(true)}
              aria-label="Завершить звонок"
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg transition"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
