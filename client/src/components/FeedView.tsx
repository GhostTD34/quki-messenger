import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flag,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative } from '../lib/format';
import { RichText } from '../lib/richText';
import type { Note, Post, StoryGroup, User } from '../types';
import { StoriesStrip } from './StoriesStrip';
import { PageHeader, SectionLabel } from './ui';

interface PostCardProps {
  me: User;
  post: Post;
  compact?: boolean;
  onUpdatePost: (post: Post) => void;
  onDeletePost?: (postId: number) => void;
  onEditPost?: (post: Post) => void;
  onReportPost?: (post: Post) => void;
  onFollowToggle: (userId: number, following: boolean) => void;
  onOpenProfile: (username: string) => void;
  onOpenComments: (post: Post) => void;
  onOpenLikes?: (post: Post) => void;
  onHashtagClick?: (tag: string) => void;
  onShareToChat: (post: Post) => void;
  onToast: (msg: string) => void;
}

export const MinimalPostItem: React.FC<PostCardProps> = ({
  me,
  post,
  compact = false,
  onUpdatePost,
  onDeletePost,
  onEditPost,
  onReportPost,
  onFollowToggle,
  onOpenProfile,
  onOpenComments,
  onOpenLikes,
  onHashtagClick,
  onShareToChat,
  onToast,
}) => {
  const [heartBurst, setHeartBurst] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);
  const lastTapRef = useRef(0);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const items =
    post.media_items && post.media_items.length > 0
      ? post.media_items
      : [{ url: post.media_url, type: post.media_type }];
  const currentMedia = items[Math.min(slideIdx, items.length - 1)] || items[0];

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menuOpen]);

  const handleLike = async (isDoubleTap = false) => {
    if (isDoubleTap) {
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 740);
      if (post.liked) return;
    }
    const nextLiked = !post.liked;
    const optimistic: Post = {
      ...post,
      liked: nextLiked,
      likes_count: nextLiked ? post.likes_count + 1 : Math.max(0, post.likes_count - 1),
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

  const handleMediaTap = () => {
    if (currentMedia.type === 'video') return;
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      handleLike(true);
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const handleBookmark = async () => {
    try {
      const res = await api<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, {
        method: 'POST',
      });
      onUpdatePost({ ...post, bookmarked: res.bookmarked });
      onToast(res.bookmarked ? 'Сохранено в закладки' : 'Убрано из закладок');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const handleFollow = async () => {
    setMenuOpen(false);
    try {
      const res = await api<{ following: boolean }>(`/api/users/${post.author.id}/follow`, {
        method: 'POST',
      });
      onFollowToggle(post.author.id, res.following);
      onToast(
        res.following
          ? `Вы подписались на @${post.author.username}`
          : `Вы отписались от @${post.author.username}`
      );
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    try {
      await api(`/api/posts/${post.id}`, { method: 'DELETE' });
      onToast('Публикация удалена');
      if (onDeletePost) onDeletePost(post.id);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const isLongCaption = (post.caption || '').length > 130;

  return (
    <article
      className={
        compact
          ? 'space-y-3'
          : 'glass-card rounded-3xl p-4 mb-4 mx-2.5 sm:mx-0 space-y-3 transition-colors hover:border-tg-border'
      }
    >
      {/* Author Row (Quki editorial layout: Display Name + @handle + time) */}
      {!compact && (
        <div className="flex items-center justify-between gap-3 relative">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onOpenProfile(post.author.username)}
              aria-label={`Профиль ${post.author.username}`}
              className="rounded-full overflow-hidden shrink-0 ring-1 ring-tg-border/70"
            >
              <img src={post.author.avatar_url} alt="" className="w-9 h-9 object-cover" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[14px] leading-tight">
                <button
                  type="button"
                  onClick={() => onOpenProfile(post.author.username)}
                  className="font-semibold text-tg-text hover:opacity-80 truncate"
                >
                  {post.author.display_name || post.author.username}
                </button>
                {post.author.is_verified && (
                  <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[12px] text-tg-muted mt-0.5 truncate">
                <span className="truncate">@{post.author.username}</span>
                <span className="text-tg-subtle">·</span>
                <span className="shrink-0">{formatRelative(post.created_at)}</span>
                {post.location && (
                  <>
                    <span className="text-tg-subtle">·</span>
                    <span className="truncate">{post.location}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div ref={menuWrapRef} className="flex items-center gap-1.5 relative shrink-0">
            {post.author.id !== me.id && !post.author_following && (
              <button
                type="button"
                onClick={handleFollow}
                className="h-7 px-3 rounded-full bg-tg-accent/15 hover:bg-tg-accent/20 text-[12px] font-semibold text-tg-accent transition-colors"
              >
                Подписаться
              </button>
            )}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Действия с публикацией"
              className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-9 z-40 w-48 glass-popover rounded-2xl py-1 overflow-hidden text-[13px]">
                {post.author.id !== me.id && post.author_following && (
                  <button
                    type="button"
                    onClick={handleFollow}
                    className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-tg-text"
                  >
                    Отписаться
                  </button>
                )}
                {post.author.id === me.id && onEditPost && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEditPost(post);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-tg-text flex items-center gap-2"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Редактировать
                  </button>
                )}
                {post.author.id === me.id && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-rose-600 dark:text-rose-400 flex items-center gap-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Удалить публикацию
                  </button>
                )}
                {post.author.id !== me.id && onReportPost && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onReportPost(post);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-rose-600 dark:text-rose-400 flex items-center gap-2"
                  >
                    <Flag className="w-3.5 h-3.5" /> Пожаловаться
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Post Copy FIRST (editorial Quki rhythm — no redundant username prefix) */}
      {post.caption && (
        <div className="text-[14.5px] text-tg-text leading-[1.5]">
          <div className={!captionExpanded && isLongCaption ? 'line-clamp-4' : ''}>
            <RichText
              text={post.caption}
              onMentionClick={onOpenProfile}
              onHashtagClick={onHashtagClick}
              className="text-tg-text/95"
            />
          </div>
          {!captionExpanded && isLongCaption && (
            <button
              type="button"
              onClick={() => setCaptionExpanded(true)}
              className="text-[12.5px] font-medium text-tg-accent hover:underline mt-1"
            >
              Показать полностью
            </button>
          )}
        </div>
      )}

      {/* Media / Multi-Slide Carousel */}
      <div
        onClick={handleMediaTap}
        className={`relative w-full bg-black/90 overflow-hidden select-none rounded-2xl border border-tg-border/60 ${
          currentMedia.type === 'image' ? 'cursor-pointer' : ''
        } ${compact ? 'max-h-[440px]' : 'max-h-[540px]'}`}
      >
        {currentMedia.type === 'video' ? (
          <video
            src={currentMedia.url}
            controls
            playsInline
            preload="metadata"
            className={`w-full ${compact ? 'max-h-[440px]' : 'max-h-[540px]'} object-contain bg-black`}
          />
        ) : (
          <img
            src={currentMedia.url}
            alt={post.caption || 'Публикация'}
            loading="lazy"
            className={`w-full ${compact ? 'max-h-[440px]' : 'max-h-[540px]'} object-cover`}
          />
        )}

        {/* Carousel Controls */}
        {items.length > 1 && (
          <>
            <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11.5px] font-medium pointer-events-none">
              {slideIdx + 1}/{items.length}
            </span>
            {slideIdx > 0 && (
              <button
                type="button"
                aria-label="Предыдущий слайд"
                onClick={(e) => {
                  e.stopPropagation();
                  setSlideIdx((i) => Math.max(0, i - 1));
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full glass-dark-pill-flat hover:bg-black/70 text-white flex items-center justify-center transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {slideIdx < items.length - 1 && (
              <button
                type="button"
                aria-label="Следующий слайд"
                onClick={(e) => {
                  e.stopPropagation();
                  setSlideIdx((i) => Math.min(items.length - 1, i + 1));
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full glass-dark-pill-flat hover:bg-black/70 text-white flex items-center justify-center transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full glass-dark-pill-flat">
              {items.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Слайд ${i + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSlideIdx(i);
                  }}
                  className={`w-1.5 h-1.5 rounded-full transition-all ${
                    i === slideIdx ? 'bg-white scale-125' : 'bg-white/45'
                  }`}
                />
              ))}
            </div>
          </>
        )}

        {heartBurst && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <Heart className="w-24 h-24 text-white fill-white drop-shadow-lg animate-heart-pop" />
          </div>
        )}
      </div>

      {/* Modern Pill Action Bar (live counters inside pills — clean & scannable) */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <div
            className={`h-8 rounded-full inline-flex items-center transition-colors ${
              post.liked
                ? 'bg-rose-500/15 text-rose-500'
                : 'bg-tg-surface text-tg-muted hover:text-tg-text'
            }`}
          >
            <button
              type="button"
              onClick={() => handleLike(false)}
              aria-label="Нравится"
              className="h-8 pl-2.5 pr-1.5 inline-flex items-center active:scale-90 transition-transform"
            >
              <Heart
                className={`w-[16px] h-[16px] ${post.liked ? 'fill-rose-500' : ''}`}
                strokeWidth={2}
              />
            </button>
            {post.likes_count > 0 ? (
              <button
                type="button"
                onClick={() => onOpenLikes?.(post)}
                aria-label="Кто оценил"
                className="h-8 pr-2.5 text-[12.5px] font-semibold tabular-nums hover:opacity-80"
              >
                {post.likes_count}
              </button>
            ) : (
              <span className="pr-2" />
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenComments(post)}
            aria-label="Комментарии"
            className="h-8 px-2.5 rounded-full bg-tg-surface hover:bg-tg-hover text-tg-muted hover:text-tg-text inline-flex items-center gap-1.5 text-[12.5px] font-semibold tabular-nums transition-colors"
          >
            <MessageCircle className="w-[16px] h-[16px]" strokeWidth={2} />
            {post.comments_count > 0 && <span>{post.comments_count}</span>}
          </button>

          <button
            type="button"
            onClick={() => onShareToChat(post)}
            aria-label="Поделиться"
            title="Поделиться"
            className="h-8 px-2.5 rounded-full bg-tg-surface hover:bg-tg-hover text-tg-muted hover:text-tg-text inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-colors"
          >
            <Send className="w-[15px] h-[15px]" strokeWidth={2} />
            <span className="hidden sm:inline">Поделиться</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleBookmark}
          aria-label={post.bookmarked ? 'Убрать из сохранённого' : 'Сохранить'}
          title={post.bookmarked ? 'Убрать из сохранённого' : 'Сохранить'}
          className={`w-8 h-8 rounded-full inline-flex items-center justify-center transition-colors shrink-0 ${
            post.bookmarked
              ? 'bg-tg-accent/15 text-tg-accent'
              : 'bg-tg-surface hover:bg-tg-hover text-tg-muted hover:text-tg-text'
          }`}
        >
          <Bookmark
            className={`w-[16px] h-[16px] ${post.bookmarked ? 'fill-current' : ''}`}
            strokeWidth={2}
          />
        </button>
      </div>
    </article>
  );
};

interface FeedProps {
  me: User;
  users: User[];
  posts: Post[];
  feedMode: 'feed' | 'following';
  storyGroups: StoryGroup[];
  notes: Note[];
  unreadNotifs: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onFeedModeChange: (m: 'feed' | 'following') => void;
  onOpenNotifications: () => void;
  onOpenCreate: () => void;
  onCreatePost: () => void;
  onUpdatePost: (post: Post) => void;
  onDeletePost: (postId: number) => void;
  onEditPost?: (post: Post) => void;
  onReportPost?: (post: Post) => void;
  onFollowToggle: (userId: number, following: boolean) => void;
  onOpenProfile: (username: string) => void;
  onOpenComments: (post: Post) => void;
  onOpenLikes: (post: Post) => void;
  onHashtagClick: (tag: string) => void;
  onShareToChat: (post: Post) => void;
  onOpenExplore: () => void;
  onOpenStory: (groupIdx: number) => void;
  onCreateStory: () => void;
  onEditNote: () => void;
  onInspectNote: (note: Note) => void;
  onToast: (msg: string) => void;
}

export const FeedView: React.FC<FeedProps> = ({
  me,
  users,
  posts,
  feedMode,
  storyGroups,
  notes,
  unreadNotifs,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onFeedModeChange,
  onOpenNotifications,
  onOpenCreate,
  onCreatePost,
  onUpdatePost,
  onDeletePost,
  onEditPost,
  onReportPost,
  onFollowToggle,
  onOpenProfile,
  onOpenComments,
  onOpenLikes,
  onHashtagClick,
  onShareToChat,
  onOpenExplore,
  onOpenStory,
  onCreateStory,
  onEditNote,
  onInspectNote,
  onToast,
}) => {
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const suggested = users.filter((u) => u.id !== me.id).slice(0, 5);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModeMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [modeMenuOpen]);

  const followUser = async (u: User) => {
    try {
      const res = await api<{ following: boolean }>(`/api/users/${u.id}/follow`, { method: 'POST' });
      onFollowToggle(u.id, res.following);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-transparent">
      {/* Clean Instagram-style Feed Header with compact mode dropdown */}
      <PageHeader maxWidthClass="max-w-[820px]">
        <div ref={modeMenuRef} className="relative flex items-center">
          <button
            type="button"
            onClick={() => setModeMenuOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={modeMenuOpen}
            className="inline-flex items-center gap-1.5 px-2 py-1 -ml-2 rounded-xl hover:bg-tg-hover transition-colors text-[18px] font-bold tracking-tight text-tg-text"
          >
            <span>{feedMode === 'following' ? 'Подписки' : 'Для вас'}</span>
            <ChevronDown
              className={`w-4 h-4 text-tg-muted transition-transform ${
                modeMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {modeMenuOpen && (
            <div
              role="listbox"
              aria-label="Выбор ленты"
              className="absolute left-0 top-full mt-1.5 w-[180px] glass-popover rounded-2xl p-1.5 z-50"
            >
              {(
                [
                  { id: 'feed', label: 'Для вас' },
                  { id: 'following', label: 'Подписки' },
                ] as const
              ).map((opt) => {
                const active = feedMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onFeedModeChange(opt.id);
                      setModeMenuOpen(false);
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-[13.5px] flex items-center justify-between transition-colors ${
                      active
                        ? 'bg-tg-accent/15 text-tg-accent font-semibold'
                        : 'text-tg-text hover:bg-tg-hover font-medium'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={onOpenExplore}
            aria-label="Поиск и Обзор"
            title="Поиск людей и публикаций"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl glass-btn hover:bg-tg-hover text-[13px] text-tg-muted hover:text-tg-text transition"
          >
            <Search className="w-4 h-4" />
            <span className="inline">Поиск</span>
          </button>
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Уведомления"
            title="Уведомления"
            className="relative w-9 h-9 rounded-xl glass-btn hover:bg-tg-hover flex items-center justify-center text-tg-text transition"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifs > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold flex items-center justify-center">
                {unreadNotifs > 99 ? '99+' : unreadNotifs}
              </span>
            )}
          </button>
        </div>
      </PageHeader>

      <div className="max-w-[820px] mx-auto sm:px-4 pb-8 flex items-start justify-center gap-6">
        <div className="w-full max-w-[470px]">
          <StoriesStrip
            me={me}
            storyGroups={storyGroups}
            notes={notes}
            variant="feed"
            onOpenStory={onOpenStory}
            onCreateStory={onCreateStory}
            onEditNote={onEditNote}
            onInspectNote={onInspectNote}
            onOpenProfile={onOpenProfile}
          />

          <div className="pt-3">
            {posts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl glass-btn mx-auto flex items-center justify-center text-tg-muted">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div className="text-[14px] font-medium text-tg-text">
                  {feedMode === 'following'
                    ? 'В подписках пока тихо'
                    : 'В ленте пока нет публикаций'}
                </div>
                <div className="text-[12.5px] text-tg-muted">
                  {feedMode === 'following'
                    ? 'Найдите интересных авторов через Поиск или создайте свой пост'
                    : 'Опубликуйте первое фото или Qukis'}
                </div>
                <div className="flex justify-center gap-2 pt-1">
                  {feedMode === 'following' && (
                    <button
                      type="button"
                      onClick={onOpenExplore}
                      className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
                    >
                      Найти авторов
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenCreate}
                    className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Создать
                  </button>
                </div>
              </div>
            ) : (
              <>
                {posts.map((post) => (
                  <MinimalPostItem
                    key={post.id}
                    me={me}
                    post={post}
                    onUpdatePost={onUpdatePost}
                    onDeletePost={onDeletePost}
                    onEditPost={onEditPost}
                    onReportPost={onReportPost}
                    onFollowToggle={onFollowToggle}
                    onOpenProfile={onOpenProfile}
                    onOpenComments={onOpenComments}
                    onOpenLikes={onOpenLikes}
                    onHashtagClick={onHashtagClick}
                    onShareToChat={onShareToChat}
                    onToast={onToast}
                  />
                ))}
                {hasMore && onLoadMore && (
                  <div className="flex justify-center pt-2 pb-4">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={onLoadMore}
                      className="h-9 px-5 rounded-full glass-btn text-[13px] font-medium text-tg-text hover:bg-tg-hover disabled:opacity-60 transition"
                    >
                      {loadingMore ? 'Загрузка...' : 'Загрузить ещё'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Desktop Sidebar: Quick Create & Suggestions */}
        <aside className="hidden lg:flex w-[280px] shrink-0 flex-col gap-4 sticky top-[72px] pt-3">
          <div className="glass-card rounded-3xl p-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <img src={me.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-tg-text truncate">{me.display_name}</div>
                <div className="text-[12px] text-tg-muted truncate">@{me.username}</div>
              </div>
            </div>
          </div>

          {suggested.length > 0 && (
            <div className="glass-card rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <SectionLabel>Рекомендации</SectionLabel>
                <button
                  type="button"
                  onClick={onOpenExplore}
                  className="text-[12px] font-medium text-tg-accent hover:underline"
                >
                  Все
                </button>
              </div>
              <div className="space-y-2.5">
                {suggested.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(u.username)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                    >
                      <img src={u.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-tg-text truncate">{u.display_name}</div>
                        <div className="text-[11px] text-tg-muted truncate">@{u.username}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => followUser(u)}
                      className={`text-[12px] font-semibold shrink-0 ${
                        u.following ? 'text-tg-muted' : 'text-tg-accent hover:underline'
                      }`}
                    >
                      {u.following ? 'Читаю' : 'Читать'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};
