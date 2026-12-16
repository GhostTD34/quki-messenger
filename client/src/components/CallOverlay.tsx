import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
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
const VIDEO_RELAY_INTERVAL_MS = 125; // ~8 fps adaptive relay when 4G/5G NAT blocks P2P
const VIDEO_RELAY_MAX_DIM = 320;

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
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [switchingCam, setSwitchingCam] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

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
  const relayImgRef = useRef<HTMLImageElement>(null);
  const relayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([...initialIce]);

  // WebSocket Relay Audio & Video refs (guaranteed fallback across strict 4G/5G NAT!)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const relayActiveRef = useRef(false);
  const videoRelayTimerRef = useRef<number | null>(null);
  const remoteRelayWatchdogRef = useRef<number | null>(null);
  const p2pConnectedRef = useRef(false);
  const micMutedRef = useRef(false);
  const camOffRef = useRef(!session.video);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const nextPlayTimeRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);

  micMutedRef.current = micMuted;
  camOffRef.current = camOff;
  facingModeRef.current = facingMode;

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
      window.clearInterval(videoRelayTimerRef.current);
      videoRelayTimerRef.current = null;
    }
  };

  const startRelayVideoLoop = () => {
    if (videoRelayTimerRef.current) return;
    if (!relayCanvasRef.current) {
      relayCanvasRef.current = document.createElement('canvas');
    }
    videoRelayTimerRef.current = window.setInterval(() => {
      if (!relayActiveRef.current || p2pConnectedRef.current || camOffRef.current) return;
      // Backpressure guard: never let video frames delay voice packets!
      if (socket.bufferedAmount > 90000) return;
      const vid = localVideoRef.current;
      if (!vid || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;
      const canvas = relayCanvasRef.current;
      if (!canvas) return;

      const scale = Math.min(1, VIDEO_RELAY_MAX_DIM / Math.max(vid.videoWidth, vid.videoHeight));
      const w = Math.max(2, Math.round(vid.videoWidth * scale));
      const h = Math.max(2, Math.round(vid.videoHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;
      ctx2d.drawImage(vid, 0, 0, w, h);
      try {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.52);
        if (dataUrl.length <= 135000) {
          socket.send({
            type: 'call:vframe',
            target_user_id: session.peer.id,
            d: dataUrl,
          });
        }
      } catch {}
    }, VIDEO_RELAY_INTERVAL_MS);
  };

  const stopRelay = () => {
    relayActiveRef.current = false;
    stopRelayVideo();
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

  const startRelay = () => {
    if (relayActiveRef.current || p2pConnectedRef.current) return;
    const stream = localStreamRef.current;
    const ctx = ensureAudioCtx();
    if (!ctx) return;

    relayActiveRef.current = true;
    setTransport('relay');
    setStatus('connected');
    startRelayVideoLoop();

    if (stream && stream.getAudioTracks().length > 0) {
      try {
        const src = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        proc.onaudioprocess = (ev) => {
          if (!relayActiveRef.current || p2pConnectedRef.current || micMutedRef.current) return;
          const input = ev.inputBuffer.getChannelData(0);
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
      node.connect(ctx.destination);
      const now = ctx.currentTime;
      if (nextPlayTimeRef.current < now || nextPlayTimeRef.current > now + 0.6) {
        nextPlayTimeRef.current = now + 0.04;
      }
      node.start(nextPlayTimeRef.current);
      nextPlayTimeRef.current += buf.duration;
    } catch {}
  };

  const handleIncomingVideoFrame = (dataUrl: string) => {
    if (p2pConnectedRef.current) return;
    if (!relayActiveRef.current) startRelay();
    if (relayImgRef.current) {
      relayImgRef.current.src = dataUrl;
    }
    setRemotePeerCamOff(false);
    setRemoteRelayVideoLive(true);
    if (remoteRelayWatchdogRef.current) window.clearTimeout(remoteRelayWatchdogRef.current);
    remoteRelayWatchdogRef.current = window.setTimeout(() => {
      setRemoteRelayVideoLive(false);
    }, 3500);
  };

  const cleanup = () => {
    if (fallbackTimerRef.current) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (remoteRelayWatchdogRef.current) {
      window.clearTimeout(remoteRelayWatchdogRef.current);
      remoteRelayWatchdogRef.current = null;
    }
    stopRelay();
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
    if (v && v.srcObject) {
      v.play().catch(() => {});
    }
  };

  const scheduleRelayFallback = () => {
    if (fallbackTimerRef.current) window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = window.setTimeout(() => {
      if (!p2pConnectedRef.current) {
        startRelay();
      }
    }, 3200);
  };

  const getVideoConstraints = (facing: 'user' | 'environment'): MediaTrackConstraints => ({
    facingMode: { ideal: facing },
    width: { ideal: 640 },
    height: { ideal: 480 },
    frameRate: { ideal: 24 },
  });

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
        video: wantVideo ? getVideoConstraints(facingModeRef.current) : false,
      });
      localStreamRef.current = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      attachLocalPreview(stream);
      if (wantVideo && stream.getVideoTracks().length > 0) {
        setCamOff(false);
        camOffRef.current = false;
      }
    } catch {
      if (wantVideo) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          localStreamRef.current = audioOnly;
          audioOnly.getTracks().forEach((t) => pc.addTrack(t, audioOnly));
          setCamOff(true);
          camOffRef.current = true;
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
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = targetStream;
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = targetStream;
        remoteVideoRef.current.play().catch(() => {});
      }
      if (ev.track.kind === 'video') {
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
      stopRelay();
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
        startRelay();
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        handleIceConnected();
      } else if (pc.connectionState === 'failed') {
        p2pConnectedRef.current = false;
        startRelay();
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
        offerToReceiveVideo: true,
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

  // Listen to WebRTC signaling + WS audio/video relay
  useEffect(() => {
    return socket.subscribe(async (ev) => {
      if (ev.from_user_id !== session.peer.id) return;
      const pc = pcRef.current;

      if (ev.type === 'call:pcm' && ev.d) {
        playIncomingPcm(ev.d, ev.sr || TARGET_SR);
      } else if (ev.type === 'call:vframe' && ev.d) {
        handleIncomingVideoFrame(ev.d);
      } else if (ev.type === 'call:vstate') {
        const isOn = Boolean(ev.video_on);
        setRemotePeerCamOff(!isOn);
        if (!isOn) {
          setRemoteRelayVideoLive(false);
        }
      } else if (ev.type === 'call:answer' && pc && ev.answer) {
        await pc.setRemoteDescription(new RTCSessionDescription(ev.answer));
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        unlockAudio();
        scheduleRelayFallback();
      } else if (ev.type === 'call:reoffer' && pc && ev.offer) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.offer));
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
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
    socket.send({
      type: 'call:vstate',
      target_user_id: session.peer.id,
      video_on: !camOffRef.current,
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

  const renegotiateP2p = async () => {
    const pc = pcRef.current;
    if (!pc || !p2pConnectedRef.current) return;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.send({
        type: 'call:reoffer',
        target_user_id: session.peer.id,
        offer: pc.localDescription?.toJSON() || offer,
      });
    } catch {}
  };

  const toggleCam = async () => {
    const stream = localStreamRef.current;
    const existingTracks = stream?.getVideoTracks() || [];

    // Turning ON camera when we started as an audio-only call (no video track yet)
    if (camOff && existingTracks.length === 0) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: getVideoConstraints(facingModeRef.current),
        });
        const newTrack = camStream.getVideoTracks()[0];
        if (!newTrack) return;

        const targetStream = stream || new MediaStream();
        if (!stream) localStreamRef.current = targetStream;
        targetStream.addTrack(newTrack);

        const pc = pcRef.current;
        if (pc) {
          const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(newTrack);
          } else {
            pc.addTrack(newTrack, targetStream);
            await renegotiateP2p();
          }
        }

        setCamOff(false);
        camOffRef.current = false;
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
      // Stop existing video tracks first (required on Android Chrome before opening the other lens)
      stream?.getVideoTracks().forEach((t) => {
        t.stop();
        stream.removeTrack(t);
      });

      const newCamStream = await navigator.mediaDevices.getUserMedia({
        video: getVideoConstraints(nextFacing),
      });
      const newTrack = newCamStream.getVideoTracks()[0];
      if (!newTrack) throw new Error('no video track');

      const targetStream = stream || new MediaStream();
      if (!stream) localStreamRef.current = targetStream;
      targetStream.addTrack(newTrack);

      const pc = pcRef.current;
      if (pc) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newTrack);
        } else {
          pc.addTrack(newTrack, targetStream);
          await renegotiateP2p();
        }
      }

      setFacingMode(nextFacing);
      facingModeRef.current = nextFacing;
      attachLocalPreview(targetStream);
    } catch {
      onToast('Не удалось переключить камеру');
      // Attempt to restore previous camera
      try {
        const restore = await navigator.mediaDevices.getUserMedia({
          video: getVideoConstraints(facingMode),
        });
        const t = restore.getVideoTracks()[0];
        if (t && localStreamRef.current) {
          localStreamRef.current.addTrack(t);
          attachLocalPreview(localStreamRef.current);
        }
      } catch {}
    } finally {
      setSwitchingCam(false);
    }
  };

  const fmtTime = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const showRemoteP2p =
    status === 'connected' && transport === 'p2p' && remoteP2pVideoLive && !remotePeerCamOff;
  const showRemoteRelay =
    status === 'connected' && transport === 'relay' && remoteRelayVideoLive && !remotePeerCamOff;
  const showAnyRemoteVideo = showRemoteP2p || showRemoteRelay;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Звонок Quki"
      className="fixed inset-0 z-[70] bg-[#0B0B0D] flex flex-col items-center justify-between p-5 sm:p-6 text-white overflow-hidden select-none"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Remote WebRTC P2P Video */}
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

      {/* Remote WebSocket Relay Video (4G/5G NAT fallback) */}
      <img
        ref={relayImgRef}
        alt=""
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
          showRemoteRelay ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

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
        className={`absolute top-16 right-4 sm:top-6 sm:right-6 z-20 w-24 sm:w-36 aspect-[3/4] rounded-2xl object-cover border border-white/25 shadow-2xl bg-black transition-opacity duration-200 ${
          facingMode === 'user' ? '-scale-x-100' : ''
        } ${status !== 'ringing' && !camOff ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />

      {/* Top Info — compact pill during active video, centered hero during audio/ringing */}
      {showAnyRemoteVideo ? (
        <div className="relative z-10 w-full flex items-center justify-between pt-[env(safe-area-inset-top)]">
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-black/45 border border-white/15">
            <img
              src={session.peer.avatar_url}
              alt=""
              className="w-8 h-8 rounded-full object-cover border border-white/20"
            />
            <div className="leading-tight pr-1">
              <div className="text-[14px] font-semibold truncate max-w-[160px] sm:max-w-[240px]">
                {session.peer.display_name}
              </div>
              <div className="text-[11.5px] text-white/75">
                {fmtTime} · {transport === 'p2p' ? 'P2P HD' : 'Relay HD'}
              </div>
            </div>
          </div>

          {audioBlocked && (
            <button
              type="button"
              onClick={unlockAudio}
              className="h-9 px-3.5 rounded-full bg-tg-accent text-white text-[12.5px] font-medium inline-flex items-center gap-1.5"
            >
              <Volume2 className="w-4 h-4" /> Звук
            </button>
          )}
        </div>
      ) : (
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
              ? session.video
                ? 'Подключаем видео...'
                : 'Соединение...'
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
      )}

      {/* Bottom Controls Dock */}
      <div className="relative z-10 flex items-center gap-3.5 sm:gap-4 mb-5 pb-[env(safe-area-inset-bottom)]">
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
              aria-label={session.video ? 'Принять видеозвонок' : 'Принять звонок'}
              className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center shadow-lg transition"
            >
              {session.video ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
            </button>
          </>
        ) : (
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-full bg-black/50 border border-white/12 shadow-2xl">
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
              className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 flex items-center justify-center shadow-lg transition"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
