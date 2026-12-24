import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Send,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, socket } from '../lib/api';
import { formatTime } from '../lib/format';
import type { Chat, Message, Post, User } from '../types';

interface Props {
  me: User;
  chat: Chat;
  posts: Post[];
  messages: Message[];
  initialIndex?: number;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const WatchTogetherOverlay: React.FC<Props> = ({
  me,
  chat,
  posts,
  messages,
  initialIndex = 0,
  onClose,
  onToast,
}) => {
  const [idx, setIdx] = useState(Math.max(0, Math.min(posts.length - 1, initialIndex)));
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [msgText, setMsgText] = useState('');
  const [bursts, setBursts] = useState<Array<{ id: number; emoji: string; who: string }>>([]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const burstTimersRef = useRef<Set<number>>(new Set());

  const clip = posts[idx] || posts[0];

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      burstTimersRef.current.forEach((t) => window.clearTimeout(t));
      burstTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chat.id]);

  // Listen for synchronized Watch Together updates from chat peers
  useEffect(() => {
    return socket.subscribe((ev) => {
      if (ev.chat_id !== chat.id) return;
      if (ev.type === 'watch:sync') {
        if (typeof ev.post_id === 'number') {
          const found = posts.findIndex((p) => p.id === ev.post_id);
          if (found >= 0) setIdx(found);
        } else if (typeof ev.index === 'number' && posts.length > 0) {
          setIdx(Math.max(0, Math.min(posts.length - 1, ev.index)));
        }
        if (typeof ev.paused === 'boolean') setPaused(ev.paused);
        if (typeof ev.time === 'number' && videoRef.current) {
          videoRef.current.currentTime = ev.time;
        }
      } else if (ev.type === 'watch:react' && ev.emoji) {
        const bid = Date.now() + Math.random();
        setBursts((prev) => [...prev, { id: bid, emoji: ev.emoji, who: ev.from_name || '' }]);
        const timer = window.setTimeout(() => {
          burstTimersRef.current.delete(timer);
          setBursts((prev) => prev.filter((b) => b.id !== bid));
        }, 1600);
        burstTimersRef.current.add(timer);
      } else if (ev.type === 'watch:end') {
        onToast(`${ev.from_name || 'Собеседник'} вышел из совместного просмотра`);
      }
    });
  }, [chat.id, posts, onToast]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (paused) vid.pause();
    else vid.play().catch(() => {});
  }, [paused, idx]);

  const broadcastSync = (nextIdx: number, nextPaused: boolean) => {
    const clamped = Math.max(0, Math.min(posts.length - 1, nextIdx));
    const syncTime = clamped !== idx ? 0 : videoRef.current?.currentTime || 0;
    setIdx(clamped);
    setPaused(nextPaused);
    socket.send({
      type: 'watch:sync',
      chat_id: chat.id,
      index: clamped,
      post_id: posts[clamped]?.id,
      paused: nextPaused,
      time: syncTime,
    });
  };

  const sendReaction = (emoji: string) => {
    const bid = Date.now() + Math.random();
    setBursts((prev) => [...prev, { id: bid, emoji, who: me.display_name }]);
    const timer = window.setTimeout(() => {
      burstTimersRef.current.delete(timer);
      setBursts((prev) => prev.filter((b) => b.id !== bid));
    }, 1600);
    burstTimersRef.current.add(timer);
    socket.send({ type: 'watch:react', chat_id: chat.id, emoji });
  };

  const sendLiveMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) return;
    const t = msgText.trim();
    setMsgText('');
    const fd = new FormData();
    fd.append('kind', 'text');
    fd.append('text', t);
    try {
      await api(`/api/chats/${chat.id}/messages`, { method: 'POST', body: fd });
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const handleClose = () => {
    socket.send({ type: 'watch:end', chat_id: chat.id });
    onClose();
  };

  if (!clip) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Watch Together Qukis"
      className="fixed inset-0 z-[65] bg-[#08080A]/94 flex flex-col text-white"
    >
      {/* Top Bar */}
      <header className="min-h-14 pt-[env(safe-area-inset-top)] px-4 bg-white/[0.04] backdrop-blur-xl border-b border-white/15 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-tg-accent/20 text-tg-accent flex items-center justify-center shrink-0">
            <Tv className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold truncate">
              Watch Together · {chat.title}
            </div>
            <div className="text-[11.5px] text-emerald-400">
              Синхронизация Qukis в реальном времени
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleClose}
          aria-label="Выйти из совместного просмотра"
          className="h-8 px-3 rounded-full glass-dark-pill hover:bg-white/15 text-[12.5px] font-medium inline-flex items-center gap-1.5"
        >
          <X className="w-4 h-4" /> Закрыть
        </button>
      </header>

      {/* Main Split: Synced Qukis Stage + Live Chat */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Synced Qukis Player */}
        <div className="flex-1 min-h-0 relative flex flex-col sm:flex-row items-center justify-center gap-3 p-3 sm:p-5 bg-black/40">
          <div className="relative h-full max-h-[520px] md:max-h-[76dvh] aspect-[9/16] rounded-2xl overflow-hidden bg-[#111] border border-white/10 shadow-2xl">
            {clip.media_type === 'video' ? (
              <video
                ref={videoRef}
                src={clip.media_url}
                autoPlay
                muted={muted}
                loop
                playsInline
                onClick={() => broadcastSync(idx, !paused)}
                className="w-full h-full object-cover cursor-pointer"
              />
            ) : (
              <img
                src={clip.media_url}
                alt=""
                onClick={() => broadcastSync(idx, !paused)}
                style={{ animationPlayState: paused ? 'paused' : 'running' }}
                className="w-full h-full object-cover animate-ken-burns cursor-pointer"
              />
            )}

            {/* Floating Live Reactions */}
            <div className="absolute right-3 top-14 flex flex-col gap-1.5 pointer-events-none">
              {bursts.map((b) => (
                <div
                  key={b.id}
                  className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-sm text-[13px] flex items-center gap-1.5 animate-bounce"
                >
                  <span>{b.emoji}</span>
                  {b.who && <span className="text-[11px] text-white/80">{b.who}</span>}
                </div>
              ))}
            </div>

            <div className="absolute inset-x-0 bottom-0 p-3.5 pt-14 bg-gradient-to-t from-black/85 to-transparent">
              <div className="text-[13px] font-semibold">@{clip.author.username}</div>
              {clip.caption && (
                <p className="text-[12.5px] text-white/85 line-clamp-2 mt-0.5">{clip.caption}</p>
              )}
            </div>
          </div>

          {/* Synced Controls */}
          <div className="flex sm:flex-col gap-2">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => broadcastSync(Math.max(0, idx - 1), false)}
              aria-label="Предыдущий Qukis"
              className="w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 disabled:opacity-30 flex items-center justify-center"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => broadcastSync(idx, !paused)}
              aria-label={paused ? 'Продолжить' : 'Пауза'}
              className="w-10 h-10 rounded-full glass-btn-accent hover:brightness-105 flex items-center justify-center"
            >
              {paused ? <Play className="w-4 h-4 fill-white" /> : <Pause className="w-4 h-4 fill-white" />}
            </button>
            <button
              type="button"
              disabled={idx >= posts.length - 1}
              onClick={() => broadcastSync(Math.min(posts.length - 1, idx + 1), false)}
              aria-label="Следующий Qukis"
              className="w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 disabled:opacity-30 flex items-center justify-center"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              aria-label={muted ? 'Включить звук' : 'Выключить звук'}
              className="w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 flex items-center justify-center"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Live Mini-Chat Frosted Glass Sidebar */}
        <aside className="h-[240px] md:h-full md:w-[340px] shrink-0 border-t md:border-t-0 md:border-l border-white/15 bg-white/[0.04] backdrop-blur-xl flex flex-col">
          {/* Quick Sync Reactions */}
          <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between">
            <span className="text-[12px] text-white/60">Живые реакции:</span>
            <div className="flex gap-1.5">
              {['❤️', '🔥', '😂', '😮'].map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => sendReaction(em)}
                  className="w-8 h-8 rounded-full glass-dark-pill hover:bg-white/20 text-[16px] transition"
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2">
            {messages.slice(-25).map((m) => (
              <div key={m.id} className="text-[13px] leading-snug">
                <span className="font-semibold text-tg-accent mr-1.5">
                  {m.sender_id === me.id ? 'Вы' : m.sender?.display_name || 'Пользователь'}
                </span>
                <span className="text-white/90">{m.text || 'Медиа'}</span>
                <span className="text-[10.5px] text-white/40 ml-1.5">{formatTime(m.created_at)}</span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={sendLiveMsg} className="p-2.5 pb-[max(10px,env(safe-area-inset-bottom))] border-t border-white/10 flex items-center gap-2">
            <input
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              placeholder="Написать в чат..."
              className="flex-1 h-9 px-3 rounded-full glass-dark-pill text-[16px] sm:text-[13px] text-white placeholder:text-white/50 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Отправить"
              className="w-9 h-9 rounded-full glass-btn-accent hover:brightness-105 flex items-center justify-center shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
};
