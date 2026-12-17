import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Heart,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Plus,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../lib/api';
import type { Post, User } from '../types';

interface Props {
  me: User;
  posts: Post[];
  onUpdatePost: (post: Post) => void;
  onFollowToggle: (userId: number, following: boolean) => void;
  onOpenProfile: (username: string) => void;
  onOpenComments: (post: Post) => void;
  onShareToChat: (post: Post) => void;
  onCreateClip: () => void;
  onToast: (msg: string) => void;
}

export const ClipsView: React.FC<Props> = ({
  me,
  posts,
  onUpdatePost,
  onFollowToggle,
  onOpenProfile,
  onOpenComments,
  onShareToChat,
  onCreateClip,
  onToast,
}) => {
  const clips = useMemo(
    () =>
      [...posts].sort((a, b) => {
        if (a.media_type === 'video' && b.media_type !== 'video') return -1;
        if (b.media_type === 'video' && a.media_type !== 'video') return 1;
        return b.created_at - a.created_at;
      }),
    [posts]
  );

  const scrollerRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Record<number, HTMLVideoElement | null>>({});
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);

  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(true);
  const [pausedIds, setPausedIds] = useState<Record<number, boolean>>({});
  const [progressById, setProgressById] = useState<Record<number, number>>({});
  const [burstId, setBurstId] = useState<number | null>(null);

  const activeClip = clips[activeIdx];
  const activePaused = activeClip ? Boolean(pausedIds[activeClip.id]) : false;

  // Real playback controller for mounted <video> elements
  useEffect(() => {
    clips.forEach((clip, idx) => {
      const vid = videoRefs.current[clip.id];
      if (!vid) return;
      vid.muted = muted;
      const shouldPlay = idx === activeIdx && !pausedIds[clip.id];
      if (shouldPlay) {
        vid.play().catch(() => {});
      } else {
        vid.pause();
      }
    });
  }, [activeIdx, pausedIds, muted, clips]);

  // Smooth playback progress ticker for animated visual clips (photo-reels)
  useEffect(() => {
    if (!activeClip || activeClip.media_type === 'video' || activePaused) return;
    const id = window.setInterval(() => {
      setProgressById((prev) => {
        const cur = prev[activeClip.id] || 0;
        return { ...prev, [activeClip.id]: cur >= 100 ? 0 : cur + 1 };
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [activeClip?.id, activeClip?.media_type, activePaused]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const scrollToIdx = (idx: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(clips.length - 1, idx));
    setActiveIdx(clamped);
    el.scrollTo({ top: clamped * el.clientHeight, behavior: 'smooth' });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIdx(activeIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIdx(activeIdx - 1);
      } else if (e.key === ' ' && activeClip) {
        e.preventDefault();
        setPausedIds((p) => ({ ...p, [activeClip.id]: !p[activeClip.id] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIdx, clips.length, activeClip?.id]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || !el.clientHeight) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== activeIdx) setActiveIdx(idx);
  };

  const toggleLike = async (post: Post, forceLike = false) => {
    if (forceLike) {
      setBurstId(post.id);
      window.setTimeout(() => setBurstId((cur) => (cur === post.id ? null : cur)), 740);
      if (post.liked) return;
    }
    const optimistic: Post = {
      ...post,
      liked: !post.liked,
      likes_count: post.liked ? Math.max(0, post.likes_count - 1) : post.likes_count + 1,
    };
    onUpdatePost(optimistic);
    try {
      const res = await api<{ liked: boolean; likes_count: number }>(`/api/posts/${post.id}/like`, {
        method: 'POST',
      });
      onUpdatePost({ ...post, liked: res.liked, likes_count: res.likes_count });
    } catch (err: any) {
      onUpdatePost(post);
      onToast(err.message);
    }
  };

  const toggleBookmark = async (post: Post) => {
    try {
      const res = await api<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, {
        method: 'POST',
      });
      onUpdatePost({ ...post, bookmarked: res.bookmarked });
      onToast(res.bookmarked ? 'Сохранено' : 'Убрано из сохранённого');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const toggleFollow = async (post: Post) => {
    try {
      const res = await api<{ following: boolean }>(`/api/users/${post.author.id}/follow`, {
        method: 'POST',
      });
      onFollowToggle(post.author.id, res.following);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const togglePause = (clipId: number) => {
    setPausedIds((p) => ({ ...p, [clipId]: !p[clipId] }));
  };

  // Deferred single-tap so double-tap-to-like NEVER pauses the clip!
  const handleStageTap = (post: Post) => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      toggleLike(post, true);
      return;
    }
    lastTapRef.current = now;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      togglePause(post.id);
      tapTimerRef.current = null;
    }, 250);
  };

  const handleSeek = (clip: Post, e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const vid = videoRefs.current[clip.id];
    if (vid && vid.duration) {
      vid.currentTime = ratio * vid.duration;
    }
    setProgressById((prev) => ({ ...prev, [clip.id]: ratio * 100 }));
  };

  return (
    <section className="flex-1 min-h-0 w-full bg-[#070707] relative flex flex-col overflow-hidden text-white">
      {/* Minimal Top Overlay Bar (with safe-area top inset) */}
      <header className="absolute top-0 left-0 right-0 z-20 pt-[env(safe-area-inset-top)] px-4 bg-gradient-to-b from-black/75 to-transparent pointer-events-none">
        <div className="h-14 flex items-center justify-between">
          <span className="px-3 py-1 rounded-full glass-dark-pill text-[15px] font-semibold tracking-tight pointer-events-auto">
            Qukis
          </span>
          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Включить звук' : 'Выключить звук'}
              className="w-9 h-9 rounded-full glass-dark-pill hover:bg-white/15 flex items-center justify-center transition"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onCreateClip}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full glass-dark-pill hover:bg-white/15 text-[13px] font-medium transition"
            >
              <Plus className="w-4 h-4" /> Qukis
            </button>
          </div>
        </div>
      </header>

      {/* Desktop Up/Down Nav Controls */}
      {clips.length > 1 && (
        <div className="hidden md:flex flex-col gap-2 absolute right-6 top-1/2 -translate-y-1/2 z-20">
          <button
            type="button"
            disabled={activeIdx === 0}
            onClick={() => scrollToIdx(activeIdx - 1)}
            aria-label="Предыдущий Qukis"
            className="w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 disabled:opacity-30 flex items-center justify-center transition"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={activeIdx >= clips.length - 1}
            onClick={() => scrollToIdx(activeIdx + 1)}
            aria-label="Следующий Qukis"
            className="w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 disabled:opacity-30 flex items-center justify-center transition"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Vertical Snap-Scroll Container */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="flex-1 w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
      >
        {clips.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-white/60">
            <span>Qukis пока нет</span>
            <button
              type="button"
              onClick={onCreateClip}
              className="h-9 px-4 rounded-xl bg-white text-black text-[13.5px] font-medium"
            >
              Загрузить первый Qukis
            </button>
          </div>
        ) : (
          clips.map((clip, idx) => {
            const isPaused = Boolean(pausedIds[clip.id]);
            const isVideo = clip.media_type === 'video';
            const progress = progressById[clip.id] || 0;

            return (
              <div
                key={clip.id}
                className="h-full w-full snap-start flex items-center justify-center sm:pt-3 sm:pb-[calc(86px+env(safe-area-inset-bottom))]"
              >
                <div className="relative w-full h-full sm:w-auto sm:aspect-[9/16] sm:max-h-full sm:rounded-3xl overflow-hidden bg-[#111] sm:border sm:border-white/15 shadow-2xl">
                  {/* Visual / Video Layer */}
                  {isVideo ? (
                    Math.abs(idx - activeIdx) <= 1 ? (
                      <video
                        ref={(el) => {
                          videoRefs.current[clip.id] = el;
                        }}
                        src={clip.media_url}
                        loop
                        muted={muted}
                        playsInline
                        preload="metadata"
                        onTimeUpdate={(e) => {
                          const v = e.currentTarget;
                          if (Number.isFinite(v.duration) && v.duration > 0) {
                            setProgressById((prev) => ({
                              ...prev,
                              [clip.id]: (v.currentTime / v.duration) * 100,
                            }));
                          }
                        }}
                        onClick={() => handleStageTap(clip)}
                        className="w-full h-full object-cover cursor-pointer"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#111]" />
                    )
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={isPaused ? 'Воспроизвести' : 'Пауза'}
                      onClick={() => handleStageTap(clip)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          togglePause(clip.id);
                        }
                      }}
                      className="w-full h-full overflow-hidden cursor-pointer focus:outline-none"
                    >
                      <img
                        src={clip.media_url}
                        alt={clip.caption || 'Qukis'}
                        style={{
                          animationPlayState:
                            !isPaused && idx === activeIdx ? 'running' : 'paused',
                        }}
                        className="w-full h-full object-cover animate-ken-burns"
                      />
                    </div>
                  )}

                  {/* Subtle Liquid Glass Pause Indicator */}
                  {isPaused && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-16 h-16 rounded-full glass-dark-pill-flat flex items-center justify-center">
                        <Play className="w-7 h-7 fill-white translate-x-0.5" />
                      </div>
                    </div>
                  )}

                  {/* Double-tap Heart Burst */}
                  {burstId === clip.id && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <Heart className="w-24 h-24 text-white fill-white drop-shadow-xl animate-heart-pop" />
                    </div>
                  )}

                  {/* Bottom Scrim + Author / Caption (cleared above floating SocialDock on mobile) */}
                  <div className="absolute inset-x-0 bottom-0 p-4 pb-[calc(102px+env(safe-area-inset-bottom))] sm:pb-6 pr-16 pt-24 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none">
                    <div className="flex items-center gap-2.5 mb-2 pointer-events-auto">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(clip.author.username)}
                        className="flex items-center gap-2 min-w-0"
                      >
                        <img
                          src={clip.author.avatar_url}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover border border-white/30"
                        />
                        <span className="text-[14px] font-semibold truncate">
                          {clip.author.username}
                        </span>
                        {clip.author.is_verified && (
                          <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />
                        )}
                      </button>

                      {clip.author.id !== me.id && (
                        <button
                          type="button"
                          onClick={() => toggleFollow(clip)}
                          className="h-7 px-2.5 rounded-lg border border-white/40 hover:bg-white/15 text-[12px] font-medium transition"
                        >
                          {clip.author_following ? 'Читаю' : 'Подписаться'}
                        </button>
                      )}
                    </div>

                    {clip.caption && (
                      <p className="text-[13.5px] leading-snug text-white/95 line-clamp-2 mb-2">
                        {clip.caption}
                      </p>
                    )}

                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full glass-dark-pill-flat text-[11.5px] text-white/90">
                      <Music2 className="w-3 h-3" />
                      <span className="truncate max-w-[195px]">
                        {isVideo
                          ? clip.location
                            ? `${clip.location} · Видео`
                            : `Оригинальный звук · ${clip.author.username}`
                          : clip.location
                          ? `${clip.location} · Qukis`
                          : `Qukis · ${clip.author.username}`}
                      </span>
                    </div>
                  </div>

                  {/* Right Vertical Liquid Glass Action Rail */}
                  <div className="absolute right-3 bottom-[calc(102px+env(safe-area-inset-bottom))] sm:bottom-6 z-10 flex flex-col items-center gap-3.5">
                    <button
                      type="button"
                      onClick={() => toggleLike(clip, false)}
                      aria-label="Нравится"
                      className="flex flex-col items-center gap-1"
                    >
                      <div className="w-11 h-11 rounded-full glass-dark-pill-flat hover:bg-white/15 flex items-center justify-center transition-transform active:scale-90">
                        <Heart
                          className={`w-6 h-6 ${
                            clip.liked ? 'text-rose-500 fill-rose-500' : 'text-white'
                          }`}
                          strokeWidth={1.8}
                        />
                      </div>
                      <span className="text-[11.5px] font-medium drop-shadow">{clip.likes_count}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenComments(clip)}
                      aria-label="Комментарии"
                      className="flex flex-col items-center gap-1"
                    >
                      <div className="w-11 h-11 rounded-full glass-dark-pill-flat hover:bg-white/15 flex items-center justify-center">
                        <MessageCircle className="w-6 h-6 text-white" strokeWidth={1.8} />
                      </div>
                      <span className="text-[11.5px] font-medium drop-shadow">
                        {clip.comments_count}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onShareToChat(clip)}
                      aria-label="Отправить в чат"
                      title="Отправить в чат"
                      className="flex flex-col items-center gap-1"
                    >
                      <div className="w-11 h-11 rounded-full glass-dark-pill-flat hover:bg-white/15 flex items-center justify-center">
                        <Send className="w-5 h-5 text-white" strokeWidth={1.8} />
                      </div>
                      <span className="text-[11px] font-medium drop-shadow">В чат</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleBookmark(clip)}
                      aria-label="Сохранить"
                      title="Сохранить"
                      className="w-11 h-11 rounded-full glass-dark-pill-flat hover:bg-white/15 flex items-center justify-center"
                    >
                      <Bookmark
                        className={`w-5 h-5 ${clip.bookmarked ? 'fill-white text-white' : 'text-white'}`}
                        strokeWidth={1.8}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => togglePause(clip.id)}
                      aria-label={isPaused ? 'Продолжить' : 'Пауза'}
                      className="w-9 h-9 rounded-full glass-dark-pill-flat hover:bg-white/15 flex items-center justify-center text-white/90"
                    >
                      {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Interactive Bottom Playback Scrubber Bar */}
                  <div
                    onClick={(e) => handleSeek(clip, e)}
                    title="Перемотать"
                    className="absolute bottom-[calc(82px+env(safe-area-inset-bottom))] sm:bottom-0 inset-x-0 h-2.5 flex items-end cursor-pointer z-20 group/bar"
                  >
                    <div className="w-full h-[2.5px] group-hover/bar:h-[4px] bg-white/25 transition-all">
                      <div
                        className="h-full bg-white transition-[width] duration-100"
                        style={{ width: `${Math.min(100, progress)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
