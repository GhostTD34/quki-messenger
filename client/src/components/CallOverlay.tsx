import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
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
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const CallOverlay: React.FC<Props> = ({ session, onClose, onToast }) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    session.direction === 'incoming' ? 'ringing' : 'connecting'
  );
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(!session.video);
  const [elapsed, setElapsed] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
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

  const setupPeer = async (wantVideo: boolean): Promise<RTCPeerConnection> => {
    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: wantVideo ? { width: 640, height: 480 } : false,
      });
      localStreamRef.current = stream;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
    } catch {
      onToast('Камера/микрофон недоступны — звонок в режиме прослушивания');
    }

    pc.ontrack = (ev) => {
      if (remoteVideoRef.current && ev.streams[0]) {
        remoteVideoRef.current.srcObject = ev.streams[0];
        remoteVideoRef.current.play().catch(() => {});
      }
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

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') setStatus('connected');
      else if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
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

  // Call duration timer
  useEffect(() => {
    if (status !== 'connected') return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const acceptCall = async () => {
    if (!session.offer) return;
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
      className="fixed inset-0 z-[70] bg-[#0B0B0D]/95 backdrop-blur-xl flex flex-col items-center justify-between p-6 text-white"
    >
      {/* Remote Video Layer */}
      <video
        ref={remoteVideoRef}
        autoPlay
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
            ? 'Вызов...'
            : fmtTime}
        </p>
      </div>

      {/* Controls */}
      <div className="relative z-10 flex items-center gap-4 mb-6">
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
