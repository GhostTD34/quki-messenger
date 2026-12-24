import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  Send,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative } from '../lib/format';
import type { StoryGroup, StoryViewerItem, User } from '../types';

interface Props {
  me: User;
  groups: StoryGroup[];
  startGroupIndex: number;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const StoryViewer: React.FC<Props> = ({ me, groups, startGroupIndex, onClose, onToast }) => {
  const [gIdx, setGIdx] = useState(startGroupIndex);
  const [sIdx, setSIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [reply, setReply] = useState('');
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StoryViewerItem[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const pointerDownAt = useRef<number>(0);
  const viewedIdsRef = useRef<Set<number>>(new Set());
  const advancedForStepRef = useRef<string>('');

  const group = groups[gIdx];
  const story = group?.stories[sIdx];
  const stepKey = `${gIdx}:${sIdx}:${story?.id ?? 0}`;

  useEffect(() => {
    if (!story || story.viewed || viewedIdsRef.current.has(story.id)) return;
    viewedIdsRef.current.add(story.id);
    api(`/api/stories/${story.id}/view`, { method: 'POST' }).catch(() => {});
  }, [story?.id, story?.viewed]);

  useEffect(() => {
    setProgress(0);
    advancedForStepRef.current = '';
  }, [gIdx, sIdx]);

  const goNext = useCallback(() => {
    setProgress(0);
    const g = groups[gIdx];
    if (!g) return onClose();
    if (sIdx + 1 < g.stories.length) {
      setSIdx((s) => s + 1);
    } else if (gIdx + 1 < groups.length) {
      setGIdx((gI) => gI + 1);
      setSIdx(0);
    } else {
      onClose();
    }
  }, [groups, gIdx, sIdx, onClose]);

  const goPrev = useCallback(() => {
    setProgress(0);
    if (sIdx > 0) {
      setSIdx((s) => s - 1);
    } else if (gIdx > 0) {
      const prevLen = groups[gIdx - 1]?.stories?.length || 1;
      setGIdx((gI) => gI - 1);
      setSIdx(Math.max(0, prevLen - 1));
    }
  }, [groups, gIdx, sIdx]);

  // Pause/play video story (gracefully fallback to muted if browser blocks unmuted autoplay)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || story?.media_type !== 'video') return;
    if (paused) {
      vid.pause();
    } else {
      vid.play().catch(() => {
        if (!vid.muted) {
          vid.muted = true;
          setMuted(true);
          vid.play().catch(() => {});
        }
      });
    }
  }, [paused, story?.id, story?.media_type]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) {
        if (e.key === 'Escape') onClose();
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, onClose]);

  // Image story progress timer (videos drive progress via onTimeUpdate)
  useEffect(() => {
    if (paused || !story || story.media_type === 'video') return;
    const id = window.setInterval(() => {
      setProgress((p) => Math.min(100, p + 1.8));
    }, 80);
    return () => window.clearInterval(id);
  }, [paused, story?.id, story?.media_type]);

  // Advance safely at most once per step (no double-skipping stories!)
  useEffect(() => {
    if (
      progress >= 100 &&
      story?.media_type !== 'video' &&
      advancedForStepRef.current !== stepKey
    ) {
      advancedForStepRef.current = stepKey;
      goNext();
    }
  }, [progress, goNext, story?.media_type, stepKey]);

  if (!group || !story) return null;
  const isMine = group.user.id === me.id;

  const sendReply = async (text: string) => {
    if (!text.trim()) return;
    try {
      await api(`/api/stories/${story.id}/reply`, { method: 'POST', json: { text: text.trim() } });
      setReply('');
      setPaused(false);
      onToast(`Ответ отправлен (${group.user.display_name})`);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  // Only suppress after hold-to-pause on pointer clicks (detail !== 0); keyboard Enter/Space always works
  const handleZoneClick = (dir: 'prev' | 'next', e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail !== 0 && Date.now() - pointerDownAt.current > 220) return;
    if (dir === 'prev') goPrev();
    else goNext();
  };

  const handleDeleteStory = async () => {
    try {
      await api(`/api/stories/${story.id}`, { method: 'DELETE' });
      onToast('Сторис удалена');
      onClose();
    } catch (err: any) {
      onToast(err.message);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Сторис ${group.user.display_name}`}
      className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex items-center justify-center p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Desktop Outer Prev Arrow */}
      <button
        type="button"
        onClick={goPrev}
        aria-label="Предыдущая сторис"
        className="hidden sm:flex w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 text-white items-center justify-center mr-4 transition"
      >
        <ChevronLeft className="w-6 h-6" />
      </button>

      <div className="relative w-full h-full sm:max-w-[395px] sm:h-[min(88dvh,720px)] sm:rounded-3xl overflow-hidden bg-[#111] flex flex-col shadow-2xl sm:border sm:border-white/15">
        {story.media_type === 'video' ? (
          <video
            key={story.id}
            ref={videoRef}
            src={story.media_url}
            autoPlay
            muted={muted}
            playsInline
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration) setProgress((v.currentTime / v.duration) * 100);
            }}
            onEnded={goNext}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <img src={story.media_url} alt="" className="absolute inset-0 w-full h-full object-cover" />
        )}

        {/* Top Progress + User */}
        <div className="relative z-10 p-3 pt-[max(12px,env(safe-area-inset-top))] pb-8 bg-gradient-to-b from-black/75 via-black/30 to-transparent">
          <div className="flex gap-1 mb-2.5">
            {group.stories.map((st, idx) => (
              <div key={st.id} className="flex-1 h-[2.5px] rounded-full bg-white/30 overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-75"
                  style={{ width: `${idx < sIdx ? 100 : idx === sIdx ? Math.min(100, progress) : 0}%` }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-white">
            <div className="flex items-center gap-2.5">
              <img src={group.user.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover border border-white/30" />
              <div>
                <div className="text-[13px] font-medium flex items-center gap-1 drop-shadow">
                  {group.user.display_name}
                  {group.user.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent" />}
                </div>
                <div className="text-[11px] text-white/80 drop-shadow">{formatRelative(story.created_at)}</div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {story.close_friends_only && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-white text-[10.5px] font-semibold inline-flex items-center gap-1">
                  <Star className="w-3 h-3 fill-white" /> Близкие
                </span>
              )}
              {isMine && (
                <button
                  type="button"
                  onClick={handleDeleteStory}
                  aria-label="Удалить сторис"
                  title="Удалить сторис"
                  className="w-8 h-8 rounded-full glass-dark-pill hover:bg-rose-600/80 flex items-center justify-center transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              {story.media_type === 'video' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                  className="w-8 h-8 rounded-full glass-dark-pill hover:bg-white/15 flex items-center justify-center"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть сторис"
                className="w-8 h-8 rounded-full glass-dark-pill hover:bg-white/15 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Left / Right Tap Zones + Hold to Pause (only unpause if user actually held pointer!) */}
        <div
          className="relative z-10 flex-1 flex select-none"
          onPointerDown={() => {
            pointerDownAt.current = Date.now();
            setPaused(true);
          }}
          onPointerUp={() => {
            if (pointerDownAt.current > 0) {
              pointerDownAt.current = 0;
              setPaused(false);
            }
          }}
          onPointerCancel={() => {
            if (pointerDownAt.current > 0) {
              pointerDownAt.current = 0;
              setPaused(false);
            }
          }}
          onPointerLeave={() => {
            if (pointerDownAt.current > 0) {
              pointerDownAt.current = 0;
              setPaused(false);
            }
          }}
        >
          <button
            type="button"
            aria-label="Предыдущая сторис"
            className="w-1/3 h-full cursor-pointer focus:outline-none"
            onClick={(e) => handleZoneClick('prev', e)}
          />
          <button
            type="button"
            aria-label="Следующая сторис"
            className="w-2/3 h-full cursor-pointer focus:outline-none"
            onClick={(e) => handleZoneClick('next', e)}
          />
        </div>

        {/* Bottom Caption & Reply with Scrim */}
        <div className="relative z-10 p-3.5 pb-[max(14px,env(safe-area-inset-bottom))] pt-14 bg-gradient-to-t from-black/90 via-black/55 to-transparent text-white space-y-2.5">
          {story.caption && <p className="text-[14px] leading-snug drop-shadow">{story.caption}</p>}

          {!isMine ? (
            <>
              <div className="flex items-center justify-center gap-2">
                {['🔥', '❤️', '😂', '👏', '😮'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    aria-label={`Отреагировать ${em}`}
                    title={`Отреагировать ${em}`}
                    onClick={() => sendReply(em)}
                    className="w-9 h-9 rounded-full glass-dark-pill hover:bg-white/20 text-[18px] transition active:scale-90"
                  >
                    {em}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendReply(reply);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={reply}
                  aria-label="Ответить на сторис"
                  onFocus={() => setPaused(true)}
                  onBlur={() => setPaused(false)}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder="Ответить на сторис..."
                  className="flex-1 h-10 px-4 rounded-full glass-dark-pill text-[13.5px] placeholder:text-white/75 focus:outline-none focus:border-white/50"
                />
                <button
                  type="submit"
                  disabled={!reply.trim()}
                  aria-label="Отправить ответ"
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition ${
                    reply.trim()
                      ? 'glass-btn-accent'
                      : 'glass-dark-pill text-white/50 cursor-default'
                  }`}
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={async () => {
                  setViewersOpen(true);
                  setPaused(true);
                  setViewersLoading(true);
                  try {
                    const res = await api<{ viewers: StoryViewerItem[] }>(`/api/stories/${story.id}/views`);
                    setViewers(res.viewers || []);
                  } catch (err: any) {
                    onToast(err.message);
                  } finally {
                    setViewersLoading(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full glass-dark-pill hover:bg-white/15 text-[12.5px] text-white/90 transition"
              >
                <Eye className="w-3.5 h-3.5" />
                Просмотров: {story.views_count ?? 0}
              </button>
            </div>
          )}
        </div>

        {/* Viewers Bottom Sheet */}
        {viewersOpen && isMine && (
          <div
            className="absolute inset-0 z-30 bg-black/60 backdrop-blur-sm flex items-end"
            onClick={() => {
              setViewersOpen(false);
              setPaused(false);
            }}
          >
            <div
              className="w-full max-h-[60%] rounded-t-3xl glass-modal p-4 flex flex-col gap-3 text-tg-text"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-black/5 dark:border-white/10 pb-2">
                <span className="text-[14.5px] font-semibold">Просмотры ({viewers.length})</span>
                <button
                  type="button"
                  aria-label="Закрыть список просмотров"
                  onClick={() => {
                    setViewersOpen(false);
                    setPaused(false);
                  }}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto space-y-2">
                {viewersLoading ? (
                  <div className="py-6 text-center text-[13px] text-tg-muted">Загрузка...</div>
                ) : viewers.length === 0 ? (
                  <div className="py-6 text-center text-[13px] text-tg-muted">Пока никто не посмотрел</div>
                ) : (
                  viewers.map((v) => (
                    <div key={v.user.id} className="flex items-center justify-between py-1">
                      <div className="flex items-center gap-2.5">
                        <img src={v.user.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover" />
                        <div>
                          <div className="text-[13px] font-medium">{v.user.display_name}</div>
                          <div className="text-[11px] text-tg-muted">@{v.user.username}</div>
                        </div>
                      </div>
                      <span className="text-[11.5px] text-tg-muted">{formatRelative(v.viewed_at)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Outer Next Arrow */}
      <button
        type="button"
        onClick={goNext}
        aria-label="Следующая сторис"
        className="hidden sm:flex w-10 h-10 rounded-full glass-dark-pill hover:bg-white/15 text-white items-center justify-center ml-4 transition"
      >
        <ChevronRight className="w-6 h-6" />
      </button>
    </div>
  );
};
