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
  onClose: () => void;
  onToast: (msg: string) => void;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    // Public OpenRelay TURN servers for mobile 4G/5G NAT traversal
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
  iceCandidatePoolSize: 4,
};

export const CallOverlay: React.FC<Props> = ({ session, onClose, onToast }) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    session.direction === 'incoming' ? 'ringing' : 'connecting'
  );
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
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const cleanup = () => {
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

  const playRemoteAudio = () => {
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
        video: wantVideo ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } : false,
      });
      localStreamRef.current = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      if (localVideoRef.current && wantVideo) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
    } catch {
      // Fallback: if video failed, try audio-only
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
      playRemoteAudio();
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

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        setStatus('connected');
        playRemoteAudio();
      } else if (pc.iceConnectionState === 'failed') {
        onToast('Не удалось установить аудио-канал (ограничение сети)');
        endCall(false);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('connected');
        playRemoteAudio();
      } else if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
        endCall(false);
      }
    };

    return pc;
  };

  // Start outgoing call automatically
  useEffect(() => {
    if (session.direction !== 'outgoing') return;
    let active = true;
    (async () => {
      const pc = await setupPeer(session.video);
      if (!active) return;
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: session.video,
      });
      await pc.setLocalDescription(offer);
      socket.send({
        type: 'call:offer',
        target_user_id: session.peer.id,
        video: session.video,
        offer,
      });
    })();
    return () => {
      active = false;
      cleanup();
    };
  }, [session.peer.id]);

  // Listen to WebRTC signaling messages
  useEffect(() => {
    return socket.subscribe(async (ev) => {
      if (ev.from_user_id !== session.peer.id) return;
      const pc = pcRef.current;

      if (ev.type === 'call:answer' && pc && ev.answer) {
        await pc.setRemoteDescription(new RTCSessionDescription(ev.answer));
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        setStatus('connected');
        playRemoteAudio();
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
    // Unlock mobile Safari/Chrome audio element inside user tap gesture!
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.play().catch(() => {});
    }
    setStatus('connecting');
    const pc = await setupPeer(session.video);
    await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
    for (const c of pendingIceRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
    pendingIceRef.current = [];
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.send({
      type: 'call:answer',
      target_user_id: session.peer.id,
      answer,
    });
    setStatus('connected');
    playRemoteAudio();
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
      {/* Dedicated always-mounted Remote Audio element for reliable mobile audio! */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Remote Video Layer (muted so audio plays cleanly through remoteAudioRef without echo) */}
      <video
        ref={remoteVideoRef}
        autoPlay
        muted
        playsInline
        className={`absolute inset-0 w-full h-full object-cover ${
          session.video && status === 'connected' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Local PiP Video */}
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
            status === 'ringing' || status === 'connecting' ? 'animate-pulse' : ''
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
            : fmtTime}
        </p>

        {audioBlocked && status === 'connected' && (
          <button
            type="button"
            onClick={playRemoteAudio}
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
