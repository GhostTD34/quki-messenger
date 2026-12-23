import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bookmark,
  Check,
  CheckCheck,
  CircleDot,
  Copy,
  Eraser,
  Eye,
  Flame,
  Forward,
  Info,
  Megaphone,
  Mic,
  MoreVertical,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Pin,
  Play,
  Reply,
  Search,
  Send,
  Settings,
  Smile,
  SquarePen,
  Trash2,
  Tv,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, socket } from '../lib/api';
import { playMessageSent } from '../lib/callSounds';
import { formatDateDivider, formatRelative, formatTime, messagePreview, ruPlural } from '../lib/format';
import { getDraft, getPrefs, setDraft } from '../lib/prefs';
import { RichText } from '../lib/richText';
import type { Chat, Message, Post, User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  me: User;
  chat: Chat | null;
  messages: Message[];
  hasMore: boolean;
  dark: boolean;
  onlineUsers: Set<number>;
  typingNames: string[];
  onLoadOlder: () => void;
  onBackMobile: () => void;
  onRefreshChats: () => void;
  onDraftChange?: (chatId: number, text: string) => void;
  onOpenProfile: (username: string) => void;
  onOpenGroupInfo: (chat: Chat) => void;
  onOpenPostModal: (post: Post) => void;
  onForwardMessage: (msg: Message) => void;
  onStartCall: (targetUser: User, video: boolean) => void;
  onStartWatchTogether: (chat: Chat) => void;
  onHashtagClick?: (tag: string) => void;
  onNewChat?: () => void;
  onOpenSaved?: () => void;
  onOpenFeed?: () => void;
  onOpenSettings?: () => void;
  onBurnPhoto: (msgId: number) => void;
  onZoomImage: (url: string) => void;
  onToast: (msg: string) => void;
}

const CHAT_THEMES: Array<{
  id: Chat['theme'];
  label: string;
  darkColor: string;
  lightColor: string;
}> = [
  { id: 'obsidian', label: 'Классический', darkColor: '#2B5278', lightColor: '#DFF7CE' },
  { id: 'neon', label: 'Индиго', darkColor: '#5A4E9E', lightColor: '#DDD6FE' },
  { id: 'aurora', label: 'Изумруд', darkColor: '#225444', lightColor: '#BBF7D0' },
  { id: 'sunset', label: 'Монохром', darkColor: '#36363A', lightColor: '#D1D5DB' },
];

const QUICK_REACTIONS = ['❤️', '🔥', '👍', '😂'];
const EXTRA_REACTIONS = ['❤️', '🔥', '👍', '😂', '😮', '😢', '👏', '🎉', '🙏', '💯', '🤩', '🫡'];
const COMPOSER_EMOJIS = [
  '😀', '😂', '🥹', '😍', '🤩', '😎', '🥳', '🤔',
  '😴', '😭', '🤯', '🫡', '❤️', '🧡', '💙', '🔥',
  '✨', '💯', '👍', '👎', '👏', '🙏', '🤝', '🎉',
  '🚀', '🎧', '☕', '🌙', '⚡', '💎', '📍', '👀',
];

function isBigEmojiText(t: string): boolean {
  const s = t.trim();
  if (!s || s.length > 14 || /[a-zA-Zа-яА-ЯёЁ0-9\s]/.test(s)) return false;
  return /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D){1,3}$/u.test(s);
}

const SENDER_COLORS = [
  'text-sky-600 dark:text-sky-400',
  'text-emerald-600 dark:text-emerald-400',
  'text-amber-600 dark:text-amber-400',
  'text-violet-600 dark:text-violet-400',
  'text-rose-600 dark:text-rose-400',
  'text-cyan-600 dark:text-cyan-400',
];

function senderColor(userId: number): string {
  return SENDER_COLORS[userId % SENDER_COLORS.length];
}

/* Custom seekable, singleton Telegram Voice Bubble */
const VoiceBubble: React.FC<{ url: string; duration: number; isOut: boolean }> = ({
  url,
  duration,
  isOut,
}) => {
  const voiceId = useId();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [curTime, setCurTime] = useState(0);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const bars = useMemo(() => {
    let seed = 0;
    for (let i = 0; i < url.length; i++) seed = (seed * 31 + url.charCodeAt(i)) | 0;
    return Array.from({ length: 18 }, (_, idx) => {
      seed = (seed * 1664525 + 1013904223 + idx) | 0;
      return 28 + (Math.abs(seed) % 68);
    });
  }, [url]);

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  useEffect(() => {
    const onOther = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== voiceId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
      }
    };
    window.addEventListener('quki:voice-play', onOther);
    return () => window.removeEventListener('quki:voice-play', onOther);
  }, [voiceId]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
      setPlaying(false);
    } else {
      window.dispatchEvent(new CustomEvent('quki:voice-play', { detail: voiceId }));
      a.muted = false;
      a.play()
        .then(() => setPlaying(true))
        .catch(() => {
          a.load();
          a.play().then(() => setPlaying(true)).catch(() => {});
        });
    }
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    a.currentTime = ratio * a.duration;
    setProgress(ratio * 100);
  };

  const displaySec = playing ? Math.floor(curTime) : duration || 3;
  const fmt = `${Math.floor(displaySec / 60)}:${String(displaySec % 60).padStart(2, '0')}`;

  return (
    <div className="flex items-center gap-2.5 py-0.5 min-w-[205px] max-w-[240px]">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        playsInline
        onTimeUpdate={() => {
          const a = audioRef.current;
          if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return;
          setCurTime(a.currentTime);
          setProgress((a.currentTime / a.duration) * 100);
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurTime(0);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Пауза' : 'Воспроизвести голосовое'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 text-white ${
          isOut ? 'bg-tg-accent dark:bg-white/25' : 'bg-tg-accent'
        }`}
      >
        {playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current translate-x-[1px]" />
        )}
      </button>

      <div className="flex-1 min-w-0">
        <div
          onClick={seek}
          role="slider"
          aria-label="Перемотка голосового"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          tabIndex={0}
          className="flex items-center gap-[2.5px] h-6 cursor-pointer"
        >
          {bars.map((h, i) => {
            const pct = (i / bars.length) * 100;
            const active = pct <= progress;
            return (
              <span
                key={i}
                style={{
                  height: `${Math.round((h / 100) * 20)}px`,
                  backgroundColor: active && isOut ? 'var(--tg-quote-out-border)' : undefined,
                }}
                className={`w-[2.5px] rounded-full transition-colors ${
                  active
                    ? isOut
                      ? ''
                      : 'bg-tg-accent'
                    : isOut
                    ? 'bg-black/20 dark:bg-white/30'
                    : 'bg-tg-muted/40'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[11px] opacity-75 leading-none mt-0.5">
          <span>{fmt}</span>
          <button
            type="button"
            onClick={cycleRate}
            className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/15 font-semibold hover:opacity-100"
          >
            {rate}×
          </button>
        </div>
      </div>
    </div>
  );
};

/* Telegram-authentic Circular Video Note (Видео-кружочек) */
const VideoCircleBubble: React.FC<{
  url: string;
  duration: number;
  createdAt: number;
  isOut: boolean;
  isRead: boolean;
}> = ({ url, duration, createdAt, isOut, isRead }) => {
  const circleId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const vidRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const onOther = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== circleId && vidRef.current && !vidRef.current.muted) {
        vidRef.current.muted = true;
        setMuted(true);
      }
    };
    window.addEventListener('quki:voice-play', onOther);
    return () => window.removeEventListener('quki:voice-play', onOther);
  }, [circleId]);

  useEffect(() => {
    const el = wrapRef.current;
    const vid = vidRef.current;
    if (!el || !vid || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          vid.play().catch(() => {});
        } else {
          vid.pause();
          if (!vid.muted) {
            vid.muted = true;
            setMuted(true);
          }
        }
      },
      { threshold: 0.25 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const toggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = vidRef.current;
    if (!v) return;
    if (muted) {
      window.dispatchEvent(new CustomEvent('quki:voice-play', { detail: circleId }));
      v.muted = false;
      v.currentTime = 0;
      v.play().catch(() => {});
      setMuted(false);
    } else {
      v.muted = true;
      setMuted(true);
    }
  };

  const radius = 102;
  const circ = 2 * Math.PI * radius;
  const safeDur = Math.max(1, duration || 5);
  const durFmt = `${Math.floor(safeDur / 60)}:${String(safeDur % 60).padStart(2, '0')}`;

  return (
    <div ref={wrapRef} className="relative w-[212px] h-[212px] cursor-pointer select-none" onClick={toggleSound}>
      <video
        ref={vidRef}
        src={url}
        loop
        muted={muted}
        playsInline
        preload="metadata"
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) {
            setProgress((v.currentTime / v.duration) * 100);
          }
        }}
        className="w-full h-full rounded-full object-cover shadow-lg border-2 border-tg-border"
      />
      {/* Circular progress SVG ring */}
      <svg
        className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
        viewBox="0 0 212 212"
      >
        <circle
          cx="106"
          cy="106"
          r={radius}
          fill="none"
          stroke="rgb(var(--tg-accent) / 0.9)"
          strokeWidth="3"
          strokeDasharray={circ}
          strokeDashoffset={circ - (circ * progress) / 100}
          strokeLinecap="round"
        />
      </svg>

      {/* Mute / Duration badge */}
      <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11px]">
        {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
        <span>{durFmt}</span>
      </span>

      {/* Timestamp pill */}
      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11px]">
        {formatTime(createdAt)}
        {isOut &&
          (isRead ? (
            <CheckCheck className="w-3.5 h-3.5 text-[#6CC1FF]" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          ))}
      </span>
    </div>
  );
};

export const ChatWindow: React.FC<Props> = ({
  me,
  chat,
  messages,
  hasMore,
  dark,
  onlineUsers,
  typingNames,
  onLoadOlder,
  onBackMobile,
  onRefreshChats,
  onDraftChange,
  onOpenProfile,
  onOpenGroupInfo,
  onOpenPostModal,
  onForwardMessage,
  onStartCall,
  onStartWatchTogether,
  onHashtagClick,
  onNewChat,
  onOpenSaved,
  onOpenFeed,
  onOpenSettings,
  onBurnPhoto,
  onZoomImage,
  onToast,
}) => {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [secretMode, setSecretMode] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [moreReactId, setMoreReactId] = useState<number | null>(null);
  const [pendingMedia, setPendingMedia] = useState<{ file: File; url: string; isVideo: boolean } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [activeActionMsgId, setActiveActionMsgId] = useState<number | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  // In-chat Search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Message[] | null>(null);

  // Voice & Video Circle Recording
  const [recordingMode, setRecordingMode] = useState<'none' | 'voice' | 'video_note'>('none');
  const [recElapsed, setRecElapsed] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const liveVideoPreviewRef = useRef<HTMLVideoElement>(null);
  const typingTimer = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recCanceledRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef<number>(0);
  const nearBottomRef = useRef(true);
  const prevChatIdRef = useRef<number | null>(null);
  const prevLastMsgIdRef = useRef<number | null>(null);
  const prevFirstMsgIdRef = useRef<number | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const activeChatIdRef = useRef<number | null>(chat?.id ?? null);
  activeChatIdRef.current = chat?.id ?? null;
  const themeWrapRef = useRef<HTMLDivElement>(null);
  const emojiWrapRef = useRef<HTMLDivElement>(null);
  const recStartingRef = useRef(false);
  const recAutoStopRef = useRef<number | null>(null);
  const pendingUrlRef = useRef<string | null>(null);

  const clearPendingMedia = () => {
    if (pendingUrlRef.current) {
      URL.revokeObjectURL(pendingUrlRef.current);
      pendingUrlRef.current = null;
    }
    setPendingMedia(null);
  };

  const cleanupRecording = () => {
    if (recAutoStopRef.current) {
      window.clearTimeout(recAutoStopRef.current);
      recAutoStopRef.current = null;
    }
    if (liveVideoPreviewRef.current) {
      liveVideoPreviewRef.current.srcObject = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recCanceledRef.current = true;
      try {
        recorderRef.current.stop();
      } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recStartingRef.current = false;
    setRecordingMode('none');
  };

  useEffect(() => {
    setReplyTo(null);
    setEditingMsg(null);
    setText(chat ? getDraft(chat.id) : '');
    setSecretMode(false);
    setMenuOpen(false);
    setEmojiOpen(false);
    setMoreReactId(null);
    clearPendingMedia();
    setSearchOpen(false);
    setSearchQuery('');
    setSearchResults(null);
    setActiveActionMsgId(null);
    return () => {
      clearPendingMedia();
      cleanupRecording();
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
    };
  }, [chat?.id]);

  // Bind live camera preview when recording a video circle
  useEffect(() => {
    if (recordingMode === 'video_note' && liveVideoPreviewRef.current && streamRef.current) {
      liveVideoPreviewRef.current.srcObject = streamRef.current;
      liveVideoPreviewRef.current.play().catch(() => {});
    }
  }, [recordingMode]);

  useEffect(() => {
    if (!menuOpen && !emojiOpen && activeActionMsgId === null && !searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setEmojiOpen(false);
        setMoreReactId(null);
        setActiveActionMsgId(null);
        if (searchOpen) {
          setSearchOpen(false);
          setSearchQuery('');
          setSearchResults(null);
        }
      }
    };
    const onDown = (e: PointerEvent) => {
      if (menuOpen && !themeWrapRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (emojiOpen && !emojiWrapRef.current?.contains(e.target as Node)) {
        setEmojiOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menuOpen, emojiOpen, activeActionMsgId, searchOpen]);

  useEffect(() => {
    if (recordingMode === 'none') {
      setRecElapsed(0);
      return;
    }
    const id = window.setInterval(() => {
      setRecElapsed(Math.floor((Date.now() - recStartRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [recordingMode]);

  // Debounced in-chat search
  useEffect(() => {
    if (!searchOpen || !chat) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const res = await api<{ messages: Message[] }>(
          `/api/chats/${chat.id}/messages?q=${encodeURIComponent(q)}`
        );
        if (!cancelled) setSearchResults(res.messages || []);
      } catch {}
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [searchQuery, searchOpen, chat?.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !chat || searchResults !== null) return;
    const switchedChat = prevChatIdRef.current !== chat.id;
    prevChatIdRef.current = chat.id;
    if (switchedChat) nearBottomRef.current = true;
    const firstId = messages[0]?.id ?? null;
    const last = messages[messages.length - 1];
    const lastId = last?.id ?? null;

    if (switchedChat) {
      el.scrollTop = el.scrollHeight;
      setShowScrollBtn(false);
    } else if (
      prevFirstMsgIdRef.current !== null &&
      firstId !== null &&
      firstId !== prevFirstMsgIdRef.current &&
      prevScrollHeightRef.current > 0
    ) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      if (delta > 0) el.scrollTop += delta;
    } else if (lastId !== prevLastMsgIdRef.current && (nearBottomRef.current || last?.sender_id === me.id)) {
      el.scrollTop = el.scrollHeight;
      setShowScrollBtn(false);
    }
    prevFirstMsgIdRef.current = firstId;
    prevLastMsgIdRef.current = lastId;
    prevScrollHeightRef.current = el.scrollHeight;
  }, [chat?.id, messages, me.id, searchResults]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = '24px';
    ta.style.height = `${Math.min(120, Math.max(24, ta.scrollHeight))}px`;
  }, [text]);

  const prefs = getPrefs();
  const wpClass =
    prefs.wallpaper === 'dots'
      ? 'wp-dots'
      : prefs.wallpaper === 'clean'
      ? 'wp-clean'
      : prefs.wallpaper === 'aurora'
      ? 'wp-aurora'
      : 'wp-ambient';

  if (!chat) {
    return (
      <div className={`flex-1 h-full ${wpClass} flex flex-col items-center justify-center p-6 text-center select-none`}>
        <div className="glass-card rounded-3xl p-6 max-w-[380px] w-full space-y-4">
          <div className="p-2 rounded-3xl glass-btn w-fit mx-auto">
            <QukiLogo size={54} className="rounded-2xl opacity-95" />
          </div>
          <div>
            <h2 className="text-[17px] font-semibold text-tg-text">Добро пожаловать в Quki</h2>
            <p className="text-[13px] text-tg-muted mt-1">
              Выберите диалог слева или перейдите в нужное действие
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onNewChat}
              className="h-9 px-3 rounded-xl glass-btn-accent text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5"
            >
              <SquarePen className="w-3.5 h-3.5" /> Новый чат
            </button>
            <button
              type="button"
              onClick={onOpenSaved}
              className="h-9 px-3 rounded-xl glass-btn text-[12.5px] font-medium text-tg-text inline-flex items-center justify-center gap-1.5"
            >
              <Bookmark className="w-3.5 h-3.5 text-tg-accent" /> Избранное
            </button>
            <button
              type="button"
              onClick={onOpenFeed}
              className="h-9 px-3 rounded-xl glass-btn text-[12.5px] font-medium text-tg-text inline-flex items-center justify-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" /> Лента
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="h-9 px-3 rounded-xl glass-btn text-[12.5px] font-medium text-tg-text inline-flex items-center justify-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" /> Настройки
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isChannel = chat.type === 'channel';
  const isOnline = chat.type === 'dm' && !chat.is_saved && chat.other_user && onlineUsers.has(chat.other_user.id);
  const canSend = !(isChannel && !['owner', 'admin'].includes(chat.role));
  const displayedMessages = searchResults !== null ? searchResults : messages;

  let subtitle = '';
  let subHighlight = false;
  if (chat.is_saved) {
    subtitle = 'ваши сохранённые заметки и файлы';
  } else if (typingNames.length) {
    subtitle = `${typingNames.join(', ')} печатает...`;
    subHighlight = true;
  } else if (chat.type === 'dm') {
    if (isOnline) {
      subtitle = 'в сети';
      subHighlight = true;
    } else {
      subtitle = chat.other_user?.last_seen
        ? `был(а) ${formatRelative(chat.other_user.last_seen)}`
        : 'не в сети';
    }
  } else if (isChannel) {
    subtitle = `${chat.members_count} ${ruPlural(chat.members_count, ['подписчик', 'подписчика', 'подписчиков'])}`;
  } else {
    subtitle = `${chat.members_count} ${ruPlural(chat.members_count, ['участник', 'участника', 'участников'])}`;
  }

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = dist < 120;
    setShowScrollBtn(dist > 260);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      setShowScrollBtn(false);
    }
  };

  const jumpToMessage = (msgId: number) => {
    const target = scrollRef.current?.querySelector(`[data-msg-id="${msgId}"]`);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleImageDecoded = () => {
    const el = scrollRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  };

  const stageAttachment = (file: File) => {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      return onToast('Поддерживаются только фото и видео');
    }
    if (file.size > 20 * 1024 * 1024) {
      return onToast('Файл слишком большой (максимум 20 МБ)');
    }
    if (pendingUrlRef.current) URL.revokeObjectURL(pendingUrlRef.current);
    const url = URL.createObjectURL(file);
    pendingUrlRef.current = url;
    setPendingMedia({ file, url, isVideo: file.type.startsWith('video/') });
  };

  const submitText = async () => {
    const trimmed = text.trim();

    if (pendingMedia && !editingMsg) {
      const { file, isVideo } = pendingMedia;
      const savedReply = replyTo;
      const savedText = text;
      const kind = secretMode && !isVideo ? 'secret_image' : isVideo ? 'video' : 'image';
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', kind);
      if (trimmed) fd.append('text', trimmed);
      if (replyTo) fd.append('reply_to_id', String(replyTo.id));
      socket.send({ type: 'typing', chat_id: chat.id, is_typing: false });
      try {
        await api(`/api/chats/${chat.id}/messages`, { method: 'POST', body: fd });
        clearPendingMedia();
        setText('');
        setDraft(chat.id, '');
        onDraftChange?.(chat.id, '');
        setReplyTo(null);
        setSecretMode(false);
        playMessageSent();
      } catch (err: any) {
        setText(savedText);
        setReplyTo(savedReply);
        onToast(err.message);
      }
      return;
    }

    if (!trimmed) return;

    if (editingMsg) {
      const targetId = editingMsg.id;
      try {
        await api(`/api/messages/${targetId}`, { method: 'PATCH', json: { text: trimmed } });
        setEditingMsg(null);
        setText(getDraft(chat.id));
      } catch (err: any) {
        onToast(err.message);
      }
      return;
    }

    const savedReply = replyTo;
    const savedText = text;
    setText('');
    setDraft(chat.id, '');
    onDraftChange?.(chat.id, '');
    socket.send({ type: 'typing', chat_id: chat.id, is_typing: false });
    const fd = new FormData();
    fd.append('kind', 'text');
    fd.append('text', trimmed);
    if (replyTo) fd.append('reply_to_id', String(replyTo.id));
    setReplyTo(null);
    try {
      await api(`/api/chats/${chat.id}/messages`, { method: 'POST', body: fd });
      playMessageSent();
    } catch (err: any) {
      setText(savedText);
      setDraft(chat.id, savedText);
      onDraftChange?.(chat.id, savedText);
      setReplyTo(savedReply);
      onToast(err.message);
    }
  };

  const handleTyping = (val: string) => {
    setText(val);
    if (editingMsg) return;
    setDraft(chat.id, val);
    onDraftChange?.(chat.id, val);
    if (me.privacy_typing === false) return;
    socket.send({ type: 'typing', chat_id: chat.id, is_typing: true });
    if (typingTimer.current) window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => {
      socket.send({ type: 'typing', chat_id: chat.id, is_typing: false });
    }, 1500);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stageAttachment(file);
  };

  const pickRecorderMime = (mode: 'voice' | 'video_note'): string => {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    const isSafari = /Safari/i.test(navigator.userAgent) && !/Chrome|Chromium|Android/i.test(navigator.userAgent);
    const candidates =
      mode === 'video_note'
        ? isSafari
          ? ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']
          : ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
        : isSafari
          ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
          : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4'];
    return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
  };

  const startRecording = async (mode: 'voice' | 'video_note') => {
    if (recordingMode !== 'none' && recorderRef.current) {
      recCanceledRef.current = false;
      if (recAutoStopRef.current) {
        window.clearTimeout(recAutoStopRef.current);
        recAutoStopRef.current = null;
      }
      try {
        recorderRef.current.stop();
      } catch {}
      setRecordingMode('none');
      return;
    }
    if (recStartingRef.current) return;
    if (typeof MediaRecorder === 'undefined') {
      onToast('Ваш браузер не поддерживает запись аудио/видео');
      return;
    }
    recStartingRef.current = true;
    const targetChatId = chat.id;
    let stream: MediaStream | null = null;
    try {
      const constraints: MediaStreamConstraints =
        mode === 'video_note'
          ? { audio: true, video: { width: { ideal: 360 }, height: { ideal: 360 }, facingMode: 'user' } }
          : { audio: { echoCancellation: true, noiseSuppression: true } };
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (activeChatIdRef.current !== targetChatId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const chunks: Blob[] = [];
      chunksRef.current = chunks;
      recStartRef.current = Date.now();
      recCanceledRef.current = false;

      const preferredMime = pickRecorderMime(mode);
      const recOpts: MediaRecorderOptions = {};
      if (preferredMime) recOpts.mimeType = preferredMime;
      if (mode === 'video_note') recOpts.videoBitsPerSecond = 650_000;
      const rec = new MediaRecorder(stream, recOpts);

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onerror = () => {
        cleanupRecording();
        onToast('Ошибка записи медиа');
      };
      rec.onstop = async () => {
        if (recAutoStopRef.current) {
          window.clearTimeout(recAutoStopRef.current);
          recAutoStopRef.current = null;
        }
        stream?.getTracks().forEach((t) => t.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (liveVideoPreviewRef.current) liveVideoPreviewRef.current.srcObject = null;
        if (recCanceledRef.current) return;
        const actualMime = rec.mimeType || preferredMime || (mode === 'video_note' ? 'video/webm' : 'audio/webm');
        const blob = new Blob(chunks, { type: actualMime });
        if (blob.size < 200) {
          onToast('Запись слишком короткая — удерживайте чуть дольше');
          return;
        }
        const ext = actualMime.includes('mp4')
          ? mode === 'video_note'
            ? '.mp4'
            : '.m4a'
          : actualMime.includes('ogg')
          ? '.ogg'
          : '.webm';
        const dur = Math.min(60, Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000)));
        const fd = new FormData();
        fd.append('file', blob, `${mode === 'video_note' ? 'circle' : 'voice'}_${Date.now()}${ext}`);
        fd.append('kind', mode);
        fd.append('duration_sec', String(dur));
        try {
          await api(`/api/chats/${targetChatId}/messages`, { method: 'POST', body: fd });
        } catch (err: any) {
          onToast(err.message);
        }
      };
      stream.getTracks().forEach((t) => {
        t.onended = () => {
          if (recorderRef.current === rec && rec.state === 'recording') {
            try {
              rec.stop();
            } catch {}
            setRecordingMode('none');
          }
        };
      });
      recorderRef.current = rec;
      if ((preferredMime || rec.mimeType || '').includes('mp4')) {
        rec.start();
      } else {
        rec.start(250);
      }
      setRecordingMode(mode);
      recAutoStopRef.current = window.setTimeout(() => {
        if (recorderRef.current === rec && rec.state === 'recording') {
          recCanceledRef.current = false;
          try {
            rec.stop();
          } catch {}
          setRecordingMode('none');
          onToast('Достигнут лимит записи 60 сек — отправлено');
        }
      }, 60_000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      onToast(
        mode === 'video_note'
          ? 'Нет доступа к камере/микрофону (проверьте HTTPS и разрешения)'
          : 'Нет доступа к микрофону (проверьте разрешения браузера)'
      );
    } finally {
      recStartingRef.current = false;
    }
  };

  const react = async (msgId: number, emoji: string) => {
    setActiveActionMsgId(null);
    try {
      await api(`/api/messages/${msgId}/react`, { method: 'POST', json: { emoji } });
    } catch {}
  };

  const deleteMsg = async (msgId: number) => {
    setActiveActionMsgId(null);
    try {
      await api(`/api/messages/${msgId}`, { method: 'DELETE' });
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const pinMessage = async (msgId: number | null) => {
    setActiveActionMsgId(null);
    try {
      await api(`/api/chats/${chat.id}/pin-message`, {
        method: 'POST',
        json: { message_id: msgId },
      });
      onToast(msgId ? 'Сообщение закреплено' : 'Сообщение откреплено');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const togglePinChat = async () => {
    setMenuOpen(false);
    try {
      await api(`/api/chats/${chat.id}`, { method: 'PATCH', json: { pinned: !chat.pinned } });
      onRefreshChats();
    } catch (err: any) {
      onToast(err.message || 'Не удалось обновить закрепление');
    }
  };

  const toggleMuteChat = async () => {
    setMenuOpen(false);
    try {
      await api(`/api/chats/${chat.id}`, { method: 'PATCH', json: { muted: !chat.muted } });
      onToast(!chat.muted ? 'Уведомления чата отключены' : 'Уведомления чата включены');
      onRefreshChats();
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const clearHistory = async () => {
    setMenuOpen(false);
    try {
      await api(`/api/chats/${chat.id}/messages`, { method: 'DELETE' });
      onToast('История чата очищена');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const blockPeer = async () => {
    if (!chat.other_user) return;
    setMenuOpen(false);
    try {
      await api(`/api/blocks/${chat.other_user.id}`, { method: 'POST' });
      onToast(`${chat.other_user.display_name} добавлен(а) в чёрный список`);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const changeTheme = async (theme: Chat['theme']) => {
    setMenuOpen(false);
    try {
      await api(`/api/chats/${chat.id}`, { method: 'PATCH', json: { theme } });
      onRefreshChats();
    } catch (err: any) {
      onToast(err.message || 'Не удалось сменить тему');
    }
  };

  const isCustomAvatar =
    !chat.is_saved && (chat.type === 'dm' || (chat.avatar_url && !chat.avatar_url.includes('quki-logo')));

  return (
    <section
      onDragOver={(e) => {
        if (canSend) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (!canSend) return;
        const f = e.dataTransfer.files?.[0];
        if (f) stageAttachment(f);
      }}
      className={`flex-1 h-full flex flex-col min-w-0 ${wpClass} chat-theme-${
        chat.theme && chat.theme !== 'obsidian' ? chat.theme : prefs.bubbleTheme || 'obsidian'
      } relative`}
      onClick={() => activeActionMsgId !== null && setActiveActionMsgId(null)}
    >
      {prefs.customWallpaper && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <img
            src={prefs.customWallpaper}
            alt=""
            className="w-full h-full object-cover"
            style={prefs.wallpaperBlur > 0 ? { filter: `blur(${prefs.wallpaperBlur}px)`, transform: 'scale(1.06)' } : undefined}
          />
          <div
            className="absolute inset-0"
            style={{ backgroundColor: `rgba(0, 0, 0, ${Math.max(0, Math.min(80, prefs.wallpaperDim)) / 100})` }}
          />
        </div>
      )}
      {/* Clean Liquid Glass Top Header */}
      <header className="pt-[env(safe-area-inset-top)] px-3 sm:px-4 glass-bar border-b shrink-0 z-10">
        <div className="h-[56px] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Назад к чатам"
            className="md:hidden w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (chat.is_saved) return;
              if (chat.type === 'dm' && chat.other_user) onOpenProfile(chat.other_user.username);
              else onOpenGroupInfo(chat);
            }}
            className={`flex items-center gap-3 min-w-0 text-left ${
              chat.is_saved ? 'cursor-default' : 'cursor-pointer hover:opacity-90'
            }`}
          >
            {chat.is_saved ? (
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0">
                <Bookmark className="w-4 h-4 fill-white" />
              </div>
            ) : isCustomAvatar ? (
              <img
                src={chat.avatar_url || '/assets/quki-logo.png'}
                alt=""
                className="w-10 h-10 rounded-full object-cover shrink-0"
              />
            ) : (
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 ${
                  isChannel ? 'bg-[#2B5278]' : 'bg-[#3A4D3F]'
                }`}
              >
                {isChannel ? <Megaphone className="w-4 h-4" /> : <Users className="w-4 h-4" />}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1 text-[15px] font-medium text-tg-text truncate">
                <span className="truncate">{chat.title}</span>
                {chat.is_verified && <BadgeCheck className="w-4 h-4 text-tg-accent shrink-0" />}
              </div>
              <div className={`text-[12.5px] truncate ${subHighlight ? 'text-tg-accent' : 'text-tg-muted'}`}>
                {subtitle}
              </div>
            </div>
          </button>
        </div>

        <div ref={themeWrapRef} className="flex items-center gap-1 relative shrink-0">
          {chat.type === 'dm' && !chat.is_saved && chat.other_user && (
            <>
              <button
                type="button"
                onClick={() => onStartCall(chat.other_user!, false)}
                aria-label="Аудиозвонок"
                title="Аудиозвонок"
                className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors"
              >
                <Phone className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => onStartCall(chat.other_user!, true)}
                aria-label="Видеозвонок"
                title="Видеозвонок"
                className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors"
              >
                <Video className="w-[19px] h-[19px]" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Действия чата"
            title="Меню чата"
            className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors"
          >
            <MoreVertical className="w-[18px] h-[18px]" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 w-60 glass-popover rounded-2xl py-1.5 z-40 text-[13px] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSearchOpen((v) => !v);
                  setSearchQuery('');
                  setSearchResults(null);
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-tg-text"
              >
                <Search className="w-4 h-4 text-tg-muted" /> Поиск по чату
              </button>

              {!isChannel && !chat.is_saved && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onStartWatchTogether(chat);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-tg-text"
                >
                  <Tv className="w-4 h-4 text-tg-accent" /> Смотреть Qukis вместе
                </button>
              )}

              <button
                type="button"
                onClick={togglePinChat}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-tg-text"
              >
                <Pin className="w-4 h-4 text-tg-muted rotate-45" />
                {chat.pinned ? 'Открепить чат' : 'Закрепить чат'}
              </button>

              {!chat.is_saved && (
                <button
                  type="button"
                  onClick={toggleMuteChat}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-tg-text"
                >
                  {chat.muted ? <Volume2 className="w-4 h-4 text-tg-muted" /> : <VolumeX className="w-4 h-4 text-tg-muted" />}
                  {chat.muted ? 'Включить уведомления' : 'Отключить уведомления'}
                </button>
              )}

              {!chat.is_saved && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    if (chat.type === 'dm' && chat.other_user) onOpenProfile(chat.other_user.username);
                    else onOpenGroupInfo(chat);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-tg-text"
                >
                  <Info className="w-4 h-4 text-tg-muted" />
                  {chat.type === 'dm' ? 'Открыть профиль' : 'Информация о чате'}
                </button>
              )}

              <div className="my-1 border-t border-black/5 dark:border-white/10" />
              <div className="px-3.5 py-2 flex items-center justify-between">
                <span className="text-[12px] text-tg-muted">Цвет пузырей</span>
                <div className="flex items-center gap-1.5">
                  {CHAT_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      aria-label={t.label}
                      onClick={() => changeTheme(t.id)}
                      style={{ backgroundColor: dark ? t.darkColor : t.lightColor }}
                      className={`w-5 h-5 rounded-full border border-tg-border transition-transform hover:scale-110 ${
                        chat.theme === t.id ? 'ring-2 ring-tg-accent' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>

              {(chat.type === 'dm' || ['owner', 'admin'].includes(chat.role)) && (
                <>
                  <div className="my-1 border-t border-black/5 dark:border-white/10" />
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-rose-500"
                  >
                    <Eraser className="w-4 h-4" /> Очистить историю
                  </button>
                </>
              )}

              {chat.type === 'dm' && !chat.is_saved && chat.other_user && (
                <button
                  type="button"
                  onClick={blockPeer}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-tg-hover text-rose-500"
                >
                  <Ban className="w-4 h-4" /> Заблокировать
                </button>
              )}
            </div>
          )}
        </div>
        </div>
      </header>

      {/* In-Chat Search Bar */}
      {searchOpen && (
        <div className="px-4 py-2 glass-bar border-b flex items-center gap-2 shrink-0 z-10">
          <Search className="w-4 h-4 text-tg-subtle shrink-0" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по сообщениям..."
            className="flex-1 bg-transparent text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
          />
          {searchResults !== null && (
            <span className="text-[12px] text-tg-muted shrink-0">
              Найдено: {searchResults.length}
            </span>
          )}
          <button
            type="button"
            aria-label="Закрыть поиск"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
              setSearchResults(null);
            }}
            className="text-tg-muted hover:text-tg-text p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pinned Message Bar */}
      {chat.pinned_message && !searchOpen && (
        <div className="px-4 py-1.5 glass-bar border-b flex items-center justify-between gap-2 shrink-0 z-10">
          <button
            type="button"
            onClick={() => jumpToMessage(chat.pinned_message!.id)}
            className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
          >
            <span className="w-[2.5px] h-7 rounded-full bg-tg-accent shrink-0" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-tg-accent leading-tight">
                Закреплённое сообщение
              </div>
              <div className="text-[12.5px] text-tg-muted truncate">
                {messagePreview(chat.pinned_message)}
              </div>
            </div>
          </button>
          {canSend && (
            <button
              type="button"
              onClick={() => pinMessage(null)}
              aria-label="Открепить сообщение"
              title="Открепить"
              className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Messages Stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 sm:px-6 pt-4 pb-6"
      >
        <div className="max-w-[740px] mx-auto flex flex-col">
          {/* Load older cursor pagination button */}
          {hasMore && searchResults === null && (
            <div className="flex justify-center mb-3">
              <button
                type="button"
                onClick={onLoadOlder}
                className="px-3.5 py-1 rounded-full glass-card text-[12px] text-tg-muted hover:text-tg-text transition"
              >
                Загрузить ранние сообщения
              </button>
            </div>
          )}

          {displayedMessages.length === 0 ? (
            <div className="my-20 text-center">
              <span className="inline-block px-4 py-1.5 rounded-full glass-card text-[13px] text-tg-muted">
                {searchResults !== null ? 'Совпадений не найдено' : 'Сообщений пока нет'}
              </span>
            </div>
          ) : (
            displayedMessages.map((m, idx) => {
              const isOut = !isChannel && m.sender_id === me.id;
              const isOwn = m.sender_id === me.id;
              const prev = idx > 0 ? displayedMessages[idx - 1] : null;
              const next = idx < displayedMessages.length - 1 ? displayedMessages[idx + 1] : null;
              const samePrev =
                !isChannel &&
                prev &&
                prev.sender_id === m.sender_id &&
                m.created_at - prev.created_at < 300;
              const sameNext =
                !isChannel &&
                next &&
                next.sender_id === m.sender_id &&
                next.created_at - m.created_at < 300;

              const prevDate = prev ? formatDateDivider(prev.created_at) : null;
              const curDate = formatDateDivider(m.created_at);
              const showDate = curDate !== prevDate;

              const showGroupAvatar = !isOut && chat.type === 'group';
              const showSenderName = !isOut && chat.type === 'group' && !samePrev && m.sender;

              const isVideoCircle = m.kind === 'video_note' && Boolean(m.media_url);
              const isPureVisual =
                (m.kind === 'image' || m.kind === 'video') &&
                !m.text &&
                !m.reply_to &&
                !m.forwarded_from &&
                !m.reactions?.length;

              const hasMediaBlock =
                m.kind === 'image' || m.kind === 'video' || m.kind === 'shared_post';

              const bubbleRounding = isOut
                ? `rounded-[16px] ${samePrev ? 'rounded-tr-[6px]' : ''} ${
                    !sameNext ? 'rounded-br-[4px]' : 'rounded-br-[6px]'
                  }`
                : `rounded-[16px] ${samePrev ? 'rounded-tl-[6px]' : ''} ${
                    !sameNext ? 'rounded-bl-[4px]' : 'rounded-bl-[6px]'
                  }`;

              const isActionOpen = activeActionMsgId === m.id;
              const pillPosition = idx === 0 ? 'top-full mt-1.5' : '-top-9';

              return (
                <React.Fragment key={m.id}>
                  {showDate && (
                    <div className="flex justify-center my-3">
                      <span className="px-3 py-0.5 rounded-full glass-dark-pill-flat text-[12px] font-medium text-white/95">
                        {curDate}
                      </span>
                    </div>
                  )}

                  <div
                    data-msg-id={m.id}
                    className={`group relative flex items-end gap-2 ${
                      isChannel
                        ? 'max-w-[92%] sm:max-w-[500px] self-start'
                        : `max-w-[85%] sm:max-w-[70%] ${
                            isOut ? 'self-end flex-row-reverse' : 'self-start'
                          }`
                    } ${samePrev ? 'mt-[3px]' : 'mt-2.5'}`}
                  >
                    {showGroupAvatar && (
                      <div className="w-7 shrink-0">
                        {!sameNext && m.sender && (
                          <button
                            type="button"
                            onClick={() => onOpenProfile(m.sender!.username)}
                            aria-label={m.sender.display_name}
                            className="block rounded-full overflow-hidden"
                          >
                            <img src={m.sender.avatar_url} alt="" className="w-7 h-7 object-cover" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Video Circle renders directly as sleek round bubble + action button */}
                    {isVideoCircle ? (
                      <div className="relative flex flex-col items-end gap-1">
                        <div className="flex items-center gap-1.5">
                          {(isOwn || ['owner', 'admin'].includes(chat.role)) && (
                            <button
                              type="button"
                              aria-label="Удалить видеосообщение"
                              title="Удалить видеосообщение"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteMsg(m.id);
                              }}
                              className="w-8 h-8 rounded-full glass-btn flex items-center justify-center text-rose-500 hover:bg-tg-hover"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <VideoCircleBubble
                            url={m.media_url}
                            duration={m.duration_sec}
                            createdAt={m.created_at}
                            isOut={isOut}
                            isRead={m.is_read}
                          />
                        </div>
                      </div>
                    ) : (
                      /* Liquid Glass Telegram Bubble (zero-blur specular glass for 60fps scroll) */
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.getSelection()?.toString()) return;
                          setActiveActionMsgId((cur) => (cur === m.id ? null : m.id));
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (m.is_deleted || !prefs.quickReaction) return;
                          api(`/api/messages/${m.id}/react`, {
                            method: 'POST',
                            json: { emoji: prefs.quickReaction },
                          }).catch(() => {});
                        }}
                        style={
                          isPureVisual
                            ? undefined
                            : { borderRadius: 'var(--chat-bubble-radius, 16px)' }
                        }
                        className={`relative ${
                          hasMediaBlock
                            ? isChannel
                              ? 'w-full max-w-[460px]'
                              : 'w-full max-w-[300px]'
                            : ''
                        } ${
                          isPureVisual
                            ? 'p-1'
                            : prefs.density === 'compact'
                            ? 'px-2.5 py-1.5'
                            : 'px-3 py-2'
                        } ${bubbleRounding} ${
                          isOut
                            ? 'glass-bubble-out text-[var(--tg-bubble-out-text)]'
                            : 'glass-bubble-in text-tg-text'
                        }`}
                      >
                        {/* Floating Liquid Glass Action Pill (clamped & wrapping safely on mobile) */}
                        {isActionOpen && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`absolute ${pillPosition} ${
                              isOut ? 'right-0' : 'left-0'
                            } z-20 flex flex-wrap items-center gap-0.5 max-w-[calc(100vw-32px)] glass-popover rounded-2xl px-1.5 py-1`}
                          >
                            {canSend && (
                              <button
                                type="button"
                                title="Ответить"
                                aria-label="Ответить"
                                onClick={() => {
                                  setEditingMsg(null);
                                  setReplyTo(m);
                                  setActiveActionMsgId(null);
                                  textareaRef.current?.focus();
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {m.kind !== 'secret_image' && (
                              <button
                                type="button"
                                title="Переслать"
                                aria-label="Переслать"
                                onClick={() => {
                                  setActiveActionMsgId(null);
                                  onForwardMessage(m);
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                              >
                                <Forward className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {canSend && (
                              <button
                                type="button"
                                title="Закрепить"
                                aria-label="Закрепить"
                                onClick={() => pinMessage(m.id)}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {isOwn && m.kind === 'text' && (
                              <button
                                type="button"
                                title="Редактировать"
                                aria-label="Редактировать"
                                onClick={() => {
                                  setReplyTo(null);
                                  setEditingMsg(m);
                                  setText(m.text);
                                  setActiveActionMsgId(null);
                                  textareaRef.current?.focus();
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {m.text && (
                              <button
                                type="button"
                                title="Копировать"
                                aria-label="Копировать"
                                onClick={() => {
                                  navigator.clipboard?.writeText(m.text).then(() => onToast('Скопировано')).catch(() => {});
                                  setActiveActionMsgId(null);
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {(isOwn || ['owner', 'admin'].includes(chat.role)) && (
                              <button
                                type="button"
                                title="Удалить"
                                aria-label="Удалить"
                                onClick={() => deleteMsg(m.id)}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-rose-500 hover:bg-tg-hover"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <span className="w-px h-4 bg-tg-border mx-0.5" />
                            {(moreReactId === m.id ? EXTRA_REACTIONS : QUICK_REACTIONS).map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => {
                                  setMoreReactId(null);
                                  react(m.id, em);
                                }}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[14px] hover:bg-tg-hover hover:scale-110 transition-transform"
                              >
                                {em}
                              </button>
                            ))}
                            {moreReactId !== m.id && (
                              <button
                                type="button"
                                aria-label="Все реакции"
                                onClick={() => setMoreReactId(m.id)}
                                className="w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold text-tg-muted hover:bg-tg-hover"
                              >
                                +
                              </button>
                            )}
                          </div>
                        )}

                        {isChannel && (
                          <div className="text-[12.5px] font-semibold text-tg-accent mb-1">
                            {chat.title}
                          </div>
                        )}

                        {showSenderName && m.sender && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenProfile(m.sender!.username);
                            }}
                            className={`text-[12.5px] font-semibold hover:underline mb-0.5 block ${senderColor(
                              m.sender.id
                            )}`}
                          >
                            {m.sender.display_name}
                          </button>
                        )}

                        {m.forwarded_from && (
                          <div className="text-[11.5px] italic opacity-75 mb-1 flex items-center gap-1">
                            <Forward className="w-3 h-3" />
                            <span>Переслано от {m.forwarded_from}</span>
                          </div>
                        )}

                        {/* Reply quote */}
                        {m.reply_to && (
                          <div
                            style={{
                              backgroundColor: isOut
                                ? 'var(--tg-quote-out-bg)'
                                : 'var(--tg-quote-in-bg)',
                              borderLeftColor: isOut ? 'var(--tg-quote-out-border)' : 'rgb(var(--tg-accent))',
                            }}
                            className="border-l-2 rounded-r-md px-2 py-1 mb-1.5 text-[12px]"
                          >
                            <div
                              style={{ color: isOut ? 'var(--tg-quote-out-name)' : 'rgb(var(--tg-accent))' }}
                              className="font-semibold leading-tight"
                            >
                              {m.reply_to.sender_name}
                            </div>
                            <div className="opacity-80 truncate max-w-[235px]">{m.reply_to.text}</div>
                          </div>
                        )}

                        {/* Story reply preview */}
                        {m.story_preview && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenProfile(m.story_preview!.username);
                            }}
                            style={{
                              backgroundColor: isOut
                                ? 'var(--tg-quote-out-bg)'
                                : 'var(--tg-quote-in-bg)',
                            }}
                            className="flex items-center gap-2.5 rounded-lg p-1.5 pr-3 mb-1.5 text-left w-full hover:opacity-90 transition-opacity"
                          >
                            {m.story_preview.media_type === 'video' ? (
                              <video
                                src={m.story_preview.media_url}
                                muted
                                playsInline
                                preload="metadata"
                                className="w-9 h-12 rounded object-cover shrink-0 bg-black"
                              />
                            ) : (
                              <img
                                src={m.story_preview.media_url}
                                alt=""
                                className="w-9 h-12 rounded object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] opacity-75 truncate">
                                Ответ на сторис · {m.story_preview.display_name}
                              </div>
                              <div className="text-[12px] font-medium truncate">
                                {m.story_preview.caption || 'Сторис'}
                              </div>
                            </div>
                          </button>
                        )}

                        {/* Shared Post Card */}
                        {m.shared_post && (
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenPostModal(m.shared_post!);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onOpenPostModal(m.shared_post!);
                              }
                            }}
                            className="w-full rounded-xl overflow-hidden glass-card mb-1.5 cursor-pointer hover:opacity-95 transition-opacity text-tg-text"
                          >
                            <div className="flex items-center gap-2 px-2.5 py-2 text-[12px] font-medium">
                              <img
                                src={m.shared_post.author.avatar_url}
                                alt=""
                                className="w-5 h-5 rounded-full object-cover"
                              />
                              <span className="truncate">@{m.shared_post.author.username}</span>
                              {m.shared_post.author.is_verified && (
                                <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />
                              )}
                            </div>
                            {m.shared_post.media_type === 'video' ? (
                              <video
                                src={m.shared_post.media_url}
                                muted
                                playsInline
                                preload="metadata"
                                className="w-full aspect-square object-cover bg-black"
                              />
                            ) : (
                              <img
                                src={m.shared_post.media_url}
                                alt=""
                                onLoad={handleImageDecoded}
                                className="w-full aspect-square object-cover"
                              />
                            )}
                            {m.shared_post.caption && (
                              <div className="px-2.5 py-2 text-[12px] opacity-90 line-clamp-2">
                                {m.shared_post.caption}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Secret 1-time photo (sender cannot burn their own photo in DMs/groups) */}
                        {m.kind === 'secret_image' && (
                          <button
                            type="button"
                            disabled={m.is_burned || (isOwn && !chat.is_saved)}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!m.is_burned && !(isOwn && !chat.is_saved)) onBurnPhoto(m.id);
                            }}
                            style={{
                              backgroundColor: isOut
                                ? 'var(--tg-quote-out-bg)'
                                : 'var(--tg-quote-in-bg)',
                            }}
                            className={`w-[228px] p-3 rounded-xl flex items-center gap-3 text-left mb-1 transition-opacity ${
                              m.is_burned || (isOwn && !chat.is_saved)
                                ? 'opacity-65 cursor-default'
                                : 'hover:opacity-90'
                            }`}
                          >
                            <div className="w-9 h-9 rounded-full bg-black/10 dark:bg-white/10 flex items-center justify-center shrink-0">
                              <Flame
                                className={`w-4 h-4 ${
                                  m.is_burned ? 'opacity-50' : 'text-amber-600 dark:text-amber-400'
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium">
                                {m.is_burned ? 'Фото сгорело' : 'Фото (1 просмотр)'}
                              </div>
                              <div className="text-[11px] opacity-75">
                                {m.is_burned ? 'Просмотрено' : 'Нажмите, чтобы открыть'}
                              </div>
                            </div>
                          </button>
                        )}

                        {/* Standard Image */}
                        {m.kind === 'image' && m.media_url && (
                          <div className={`relative ${isPureVisual ? '' : 'mb-1.5'}`}>
                            <img
                              src={m.media_url}
                              alt=""
                              onLoad={handleImageDecoded}
                              onClick={(e) => {
                                e.stopPropagation();
                                onZoomImage(m.media_url);
                              }}
                              className="w-full rounded-[12px] max-h-[360px] object-cover cursor-pointer"
                            />
                            {isPureVisual && (
                              <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11px] select-none">
                                {isChannel && (
                                  <span className="inline-flex items-center gap-0.5 mr-1">
                                    <Eye className="w-3 h-3" /> {chat.members_count}
                                  </span>
                                )}
                                {formatTime(m.created_at)}
                                {isOut &&
                                  (m.is_read ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-[#6CC1FF]" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  ))}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Standard Video */}
                        {m.kind === 'video' && m.media_url && (
                          <div className={`relative ${isPureVisual ? '' : 'mb-1.5'}`}>
                            <video
                              src={m.media_url}
                              controls
                              playsInline
                              className="w-full rounded-[12px] max-h-[340px]"
                            />
                            {isPureVisual && (
                              <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11px] select-none pointer-events-none">
                                {formatTime(m.created_at)}
                                {isOut &&
                                  (m.is_read ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-[#6CC1FF]" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  ))}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Voice Message */}
                        {m.kind === 'voice' && m.media_url && (
                          <VoiceBubble url={m.media_url} duration={m.duration_sec} isOut={isOut} />
                        )}

                        {/* Call Log Card */}
                        {m.kind === 'call' ? (
                          <div className="flex items-center gap-2.5 py-0.5 min-w-[180px]">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                m.text.includes('Пропущ') || m.text.includes('Отклон')
                                  ? 'bg-rose-500/15 text-rose-500'
                                  : 'bg-emerald-500/15 text-emerald-500'
                              }`}
                            >
                              {m.text.includes('Видео') ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                            </div>
                            <div className="min-w-0 flex-1 pr-2">
                              <div className="text-[13.5px] font-medium">{m.text || 'Звонок'}</div>
                              <div className="text-[11px] opacity-70">{formatTime(m.created_at)}</div>
                            </div>
                            {chat.other_user && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onStartCall(chat.other_user!, m.text.includes('Видео'));
                                }}
                                aria-label="Перезвонить"
                                className="w-7 h-7 rounded-full bg-tg-accent/15 text-tg-accent flex items-center justify-center shrink-0"
                              >
                                <Phone className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : !isPureVisual && (
                          <div className="relative chat-msg-text leading-[1.38] whitespace-pre-wrap break-words">
                            {m.text &&
                              (isBigEmojiText(m.text) && !m.reply_to && !m.forwarded_from ? (
                                <div className="text-[38px] leading-tight py-0.5 pr-10 select-text">
                                  {m.text}
                                </div>
                              ) : (
                                <>
                                  <RichText
                                    text={m.text}
                                    inverted={isOut}
                                    onMentionClick={onOpenProfile}
                                    onHashtagClick={onHashtagClick}
                                  />
                                  <span
                                    aria-hidden="true"
                                    className={`inline-block align-bottom h-3 ${
                                      m.edited_at
                                        ? 'w-[104px]'
                                        : isChannel
                                        ? 'w-[76px]'
                                        : isOut
                                        ? 'w-[58px]'
                                        : 'w-[42px]'
                                    }`}
                                  />
                                </>
                              ))}
                            <span
                              className={`${
                                m.text ? 'absolute bottom-0 right-0' : 'flex justify-end mt-1'
                              } inline-flex items-center gap-1 text-[11px] opacity-65 select-none leading-none`}
                            >
                              {Boolean(m.edited_at) && <span className="italic">изм.</span>}
                              {isChannel && (
                                <span className="inline-flex items-center gap-0.5 mr-1">
                                  <Eye className="w-3 h-3" /> {chat.members_count}
                                </span>
                              )}
                              {formatTime(m.created_at)}
                              {isOut &&
                                (m.is_read ? (
                                  <CheckCheck
                                    className="w-3.5 h-3.5"
                                    style={{ color: 'var(--tg-tick-read)' }}
                                  />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                ))}
                            </span>
                          </div>
                        )}

                        {/* Reactions */}
                        {m.reactions && m.reactions.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {m.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  react(m.id, r.emoji);
                                }}
                                style={
                                  r.me
                                    ? undefined
                                    : {
                                        backgroundColor: isOut
                                          ? 'var(--tg-rx-out-bg)'
                                          : 'var(--tg-rx-bg)',
                                      }
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] border border-black/5 dark:border-white/10 transition-colors ${
                                  r.me ? 'glass-btn-accent border-white/25' : 'hover:opacity-85'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span className="text-[11px] font-medium">{r.count}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })
          )}

          {/* Animated 3-dot Live Typing Bubble */}
          {typingNames.length > 0 && searchResults === null && (
            <div className="self-start mt-2 px-3.5 py-2.5 rounded-2xl rounded-bl-[4px] glass-bubble-in inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-tg-muted animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-tg-muted animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-tg-muted animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
          )}
        </div>
      </div>

      {dragOver && (
        <div className="absolute inset-0 z-40 bg-tg-accent/15 backdrop-blur-sm border-2 border-dashed border-tg-accent flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 rounded-2xl glass-modal text-[14px] font-semibold text-tg-text">
            Отпустите файл, чтобы прикрепить к сообщению
          </div>
        </div>
      )}

      {/* Live Circular Camera Preview Overlay while recording Video Circle */}
      {recordingMode === 'video_note' && (
        <div className="absolute inset-0 z-30 bg-black/65 backdrop-blur-sm flex flex-col items-center justify-center gap-4 p-4">
          <div className="relative w-[220px] h-[220px]">
            <video
              ref={liveVideoPreviewRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full rounded-full object-cover border-4 border-tg-accent shadow-2xl -scale-x-100"
            />
            <span className="absolute top-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[12px] font-medium flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              {Math.floor(recElapsed / 60)}:{String(recElapsed % 60).padStart(2, '0')}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={cleanupRecording}
              className="h-10 px-4 rounded-full glass-dark-pill hover:bg-white/15 text-white text-[13.5px] font-medium flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" /> Отмена
            </button>
            <button
              type="button"
              onClick={() => startRecording('video_note')}
              className="h-10 px-5 rounded-full glass-btn-accent hover:brightness-105 text-[13.5px] font-medium flex items-center gap-1.5"
            >
              <Send className="w-4 h-4" /> Отправить кружочек
            </button>
          </div>
        </div>
      )}

      {/* Floating Glass Scroll-to-Bottom Button */}
      {showScrollBtn && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Вниз к новым сообщениям"
          className="absolute right-5 bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 w-10 h-10 rounded-full glass-popover flex items-center justify-center text-tg-muted hover:text-tg-text transition"
        >
          <ArrowDown className="w-5 h-5" />
        </button>
      )}

      {/* Floating Liquid Glass Telegram Composer */}
      {canSend ? (
        <div className="px-2.5 sm:px-6 pb-[max(10px,env(safe-area-inset-bottom))] pt-1 shrink-0">
          <div className="max-w-[740px] mx-auto">
            {pendingMedia && (
              <div className="mb-1.5 px-3 py-2 rounded-2xl glass-popover flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {pendingMedia.isVideo ? (
                    <video
                      src={pendingMedia.url}
                      muted
                      playsInline
                      className="w-12 h-12 rounded-xl object-cover bg-black shrink-0"
                    />
                  ) : (
                    <img
                      src={pendingMedia.url}
                      alt=""
                      className="w-12 h-12 rounded-xl object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-tg-text truncate">
                      {pendingMedia.file.name || 'Изображение'}
                    </div>
                    <div className="text-[11px] text-tg-muted">
                      {secretMode && !pendingMedia.isVideo
                        ? 'Секретное фото (1 просмотр)'
                        : `${(pendingMedia.file.size / 1024 / 1024).toFixed(1)} МБ`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Убрать вложение"
                  onClick={clearPendingMedia}
                  className="text-tg-muted hover:text-tg-text p-1 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {(replyTo || editingMsg) && (
              <div className="mb-1.5 px-3 py-2 rounded-2xl glass-popover flex items-center justify-between gap-2">
                <div className="border-l-2 border-tg-accent pl-2.5 min-w-0">
                  <div className="text-[12px] font-medium text-tg-accent">
                    {editingMsg ? 'Редактирование' : replyTo?.sender?.display_name || 'Ответ'}
                  </div>
                  <div className="text-[12.5px] text-tg-muted truncate">
                    {editingMsg ? editingMsg.text : messagePreview(replyTo)}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Отменить"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    if (editingMsg) setText(getDraft(chat.id));
                  }}
                  className="text-tg-muted hover:text-tg-text p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex items-end gap-1 sm:gap-1.5 glass-dock rounded-[24px] px-2.5 py-1.5">
              <input
                ref={fileRef}
                type="file"
                accept="image/*,video/*"
                hidden
                onChange={handleFile}
              />

              {recordingMode === 'voice' ? (
                <div className="flex-1 flex items-center justify-between px-2 py-1.5">
                  <div className="flex items-center gap-2 text-[13.5px] text-rose-600 dark:text-rose-400 font-medium">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                    <span>
                      Запись {Math.floor(recElapsed / 60)}:
                      {String(recElapsed % 60).padStart(2, '0')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={cleanupRecording}
                    className="inline-flex items-center gap-1 text-[13px] text-tg-muted hover:text-rose-500 px-2 py-1"
                  >
                    <Trash2 className="w-4 h-4" /> Отмена
                  </button>
                </div>
              ) : (
                <>
                  <div ref={emojiWrapRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setEmojiOpen((v) => !v)}
                      aria-label="Эмодзи"
                      title="Эмодзи"
                      className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                        emojiOpen ? 'text-tg-accent bg-tg-accent/10' : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
                      }`}
                    >
                      <Smile className="w-[19px] h-[19px]" />
                    </button>

                    {emojiOpen && (
                      <div className="absolute bottom-12 left-0 w-[264px] glass-popover rounded-2xl p-2 grid grid-cols-8 gap-1 z-40">
                        {COMPOSER_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => handleTyping(`${text}${em}`)}
                            className="w-7 h-7 rounded-lg hover:bg-tg-hover flex items-center justify-center text-[18px] transition-transform hover:scale-110"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    aria-label="Прикрепить медиа"
                    title="Прикрепить фото или видео"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
                  >
                    <Paperclip className="w-[19px] h-[19px]" />
                  </button>

                  {!isChannel && !editingMsg && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !secretMode;
                        setSecretMode(next);
                        if (next) onToast('Режим 1×: фото сгорит после просмотра');
                      }}
                      aria-label="Секретное фото (1 просмотр)"
                      title="Секретное фото (1 просмотр)"
                      className={`w-8 h-9 sm:w-auto sm:px-2 rounded-full text-[11.5px] font-medium flex items-center justify-center gap-1 transition-colors shrink-0 ${
                        secretMode
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
                      }`}
                    >
                      <Flame className="w-4 h-4" />
                      <span className="hidden sm:inline">1×</span>
                    </button>
                  )}

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    aria-label="Текст сообщения"
                    value={text}
                    onPaste={(e) => {
                      const items = e.clipboardData?.items;
                      if (!items) return;
                      for (let i = 0; i < items.length; i++) {
                        if (items[i].type.startsWith('image/')) {
                          const f = items[i].getAsFile();
                          if (f) {
                            e.preventDefault();
                            stageAttachment(f);
                            break;
                          }
                        }
                      }
                    }}
                    onChange={(e) => handleTyping(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && prefs.enterToSend) {
                        e.preventDefault();
                        submitText();
                      }
                    }}
                    placeholder={
                      editingMsg
                        ? 'Изменить сообщение...'
                        : pendingMedia
                        ? 'Добавить подпись...'
                        : isChannel
                        ? 'Опубликовать в канал...'
                        : secretMode
                        ? 'Выберите фото для 1×...'
                        : 'Сообщение'
                    }
                    className="flex-1 bg-transparent text-[14.5px] text-tg-text placeholder:text-tg-subtle py-1.5 focus:outline-none min-w-0 resize-none max-h-[120px] leading-[22px]"
                  />
                </>
              )}

              {(text.trim() || pendingMedia) && recordingMode === 'none' ? (
                <button
                  type="button"
                  onClick={submitText}
                  aria-label={editingMsg ? 'Сохранить' : 'Отправить'}
                  title={editingMsg ? 'Сохранить изменения' : 'Отправить'}
                  className="w-9 h-9 rounded-full glass-btn-accent hover:brightness-105 flex items-center justify-center shrink-0 transition"
                >
                  {editingMsg ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4 translate-x-[1px]" />}
                </button>
              ) : (
                <div className="flex items-center gap-0.5 shrink-0">
                  {recordingMode === 'none' && !isChannel && (
                    <button
                      type="button"
                      onClick={() => startRecording('video_note')}
                      aria-label="Записать видео-кружочек"
                      title="Видео-кружочек"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors"
                    >
                      <CircleDot className="w-[19px] h-[19px]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startRecording('voice')}
                    aria-label={recordingMode === 'voice' ? 'Отправить голосовое' : 'Записать голосовое'}
                    title={recordingMode === 'voice' ? 'Отправить голосовое' : 'Голосовое сообщение'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                      recordingMode === 'voice'
                        ? 'glass-btn-accent'
                        : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
                    }`}
                  >
                    {recordingMode === 'voice' ? (
                      <Send className="w-4 h-4 translate-x-[1px]" />
                    ) : (
                      <Mic className="w-[19px] h-[19px]" />
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="py-3 pb-[max(12px,env(safe-area-inset-bottom))] text-center text-[13px] text-tg-muted glass-bar border-t">
          Вы подписаны на канал «{chat.title}»
        </div>
      )}
    </section>
  );
};
