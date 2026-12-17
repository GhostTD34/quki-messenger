import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Grid,
  Heart,
  Layers,
  LogOut,
  Megaphone,
  MessageCircle,
  Moon,
  MoreHorizontal,
  Play,
  Send,
  Star,
  Sun,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative, ruPlural } from '../lib/format';
import type { LinkedChannel, Post, StoryGroup, User } from '../types';

interface Props {
  username: string;
  globalPosts: Post[];
  storyGroups: StoryGroup[];
  dark: boolean;
  onToggleTheme: () => void;
  onBack: () => void;
  onOpenStory: (groupIdx: number) => void;
  onStartDm: (userId: number) => void;
  onOpenChannel: (channelId: number) => void;
  onOpenCloseFriends: () => void;
  onOpenPostModal: (post: Post) => void;
  onEditProfile: (profile: User, onUpdated: () => void) => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

export const ProfileView: React.FC<Props> = ({
  username,
  globalPosts,
  storyGroups,
  dark,
  onToggleTheme,
  onBack,
  onOpenStory,
  onStartDm,
  onOpenChannel,
  onOpenCloseFriends,
  onOpenPostModal,
  onEditProfile,
  onLogout,
  onToast,
}) => {
  const [data, setData] = useState<{
    profile: User;
    posts: Post[];
    saved: Post[];
    linked_channel: LinkedChannel | null;
  } | null>(null);
  const [tab, setTab] = useState<'posts' | 'channel' | 'saved'>('posts');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const load = async (isCancelled?: () => boolean) => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await api<{
        profile: User;
        posts: Post[];
        saved: Post[];
        linked_channel: LinkedChannel | null;
      }>(`/api/users/${encodeURIComponent(username)}`);
      if (!isCancelled || !isCancelled()) {
        setData(res);
      }
    } catch (err: any) {
      if (!isCancelled || !isCancelled()) {
        setLoadError(true);
        onToast(err.message);
      }
    } finally {
      if (!isCancelled || !isCancelled()) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    setTab('posts');
    setMenuOpen(false);
    load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [username]);

  // Close settings menu via document pointerdown + Escape (works outside backdrop-filter header!)
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const syncedPosts = useMemo(() => {
    if (!data) return [];
    const byId = new Map(globalPosts.map((p) => [p.id, p]));
    const mapped = data.posts.map((p) => byId.get(p.id) || p);
    // Include newly created posts by this author that aren't in snapshot yet
    const existingIds = new Set(mapped.map((p) => p.id));
    const newlyAdded = globalPosts.filter(
      (p) => p.user_id === data.profile.id && !existingIds.has(p.id)
    );
    return [...newlyAdded, ...mapped];
  }, [data, globalPosts]);

  const syncedSaved = useMemo(() => {
    if (!data || !data.profile.is_me) return [];
    const byId = new Map<number, Post>();
    data.saved.forEach((p) => byId.set(p.id, p));
    globalPosts.forEach((p) => {
      if (p.bookmarked) byId.set(p.id, p);
      else byId.delete(p.id);
    });
    return Array.from(byId.values());
  }, [data, globalPosts]);

  if (loading) {
    return (
      <section className="flex-1 min-h-0 bg-transparent p-6">
        <div className="max-w-[780px] mx-auto animate-pulse space-y-6">
          <div className="flex items-center gap-6">
            <div className="w-24 h-24 rounded-full bg-tg-surface" />
            <div className="space-y-3 flex-1">
              <div className="h-5 w-36 rounded bg-tg-surface" />
              <div className="h-4 w-56 rounded bg-tg-surface" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[1, 2, 3].map((n) => (
              <div key={n} className="aspect-square bg-tg-surface" />
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (loadError || !data) {
    return (
      <section className="flex-1 min-h-0 bg-transparent flex flex-col items-center justify-center p-6 gap-3 text-center">
        <p className="text-[14px] text-tg-muted">Не удалось загрузить профиль @{username}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
          >
            Назад
          </button>
          <button
            type="button"
            onClick={() => load()}
            className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium"
          >
            Повторить
          </button>
        </div>
      </section>
    );
  }

  const { profile, linked_channel } = data;
  const list = tab === 'saved' && profile.is_me ? syncedSaved : syncedPosts;
  const storyIdx = storyGroups.findIndex((g) => g.user.id === profile.id);
  const showActiveRing = storyIdx >= 0 && (profile.is_me || storyGroups[storyIdx].has_unseen);

  const toggleFollow = async () => {
    try {
      const res = await api<{ following: boolean; followers_count: number }>(
        `/api/users/${profile.id}/follow`,
        { method: 'POST' }
      );
      setData({
        ...data,
        profile: { ...profile, following: res.following, followers_count: res.followers_count },
      });
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const toggleCloseFriend = async () => {
    try {
      const res = await api<{ is_close_friend: boolean }>(`/api/close-friends/${profile.id}`, {
        method: 'POST',
      });
      setData({ ...data, profile: { ...profile, is_close_friend: res.is_close_friend } });
      onToast(res.is_close_friend ? 'Добавлен в близкие друзья' : 'Убран из близких друзей');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const joinAndOpenChannel = async (ch: LinkedChannel) => {
    try {
      if (!ch.is_member) {
        await api(`/api/chats/${ch.id}/join`, { method: 'POST' });
      }
      onOpenChannel(ch.id);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const postsCount = syncedPosts.length;
  const followersCount = profile.followers_count ?? 0;
  const followingCount = profile.following_count ?? 0;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-transparent">
      {/* Liquid Glass Top Bar */}
      <header className="sticky top-0 z-10 min-h-[52px] pt-[env(safe-area-inset-top)] px-4 glass-bar border-b flex items-center">
        <div ref={menuWrapRef} className="max-w-[780px] w-full mx-auto h-[52px] flex items-center justify-between relative">
          <div className="flex items-center gap-2 min-w-0">
            {!profile.is_me && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Назад"
                className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="flex items-center gap-1.5 font-semibold text-[16px] text-tg-text truncate">
              <span className="truncate">{profile.username}</span>
              {profile.is_verified && <BadgeCheck className="w-4 h-4 text-tg-accent shrink-0" />}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={dark ? 'Светлая тема' : 'Тёмная тема'}
              title={dark ? 'Светлая тема' : 'Тёмная тема'}
              className="w-8 h-8 rounded-full flex items-center justify-center text-tg-text/80 hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {profile.is_me && (
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Настройки профиля"
                aria-expanded={menuOpen}
                className="w-8 h-8 rounded-full flex items-center justify-center text-tg-text/80 hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
            )}
          </div>

          {menuOpen && profile.is_me && (
            <div className="absolute right-0 top-12 z-30 w-52 glass-popover rounded-2xl py-1 text-[13px] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEditProfile(profile, () => load());
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-tg-text"
              >
                Редактировать профиль
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCloseFriends();
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-tg-text flex items-center gap-2"
              >
                <Star className="w-3.5 h-3.5 text-emerald-500 fill-emerald-500" /> Близкие друзья
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleTheme();
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-tg-text"
              >
                {dark ? 'Светлая тема' : 'Тёмная тема'}
              </button>
              <div className="my-1 border-t border-black/5 dark:border-white/10" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="w-full px-3.5 py-2 text-left hover:bg-tg-hover text-rose-600 dark:text-rose-400 flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" /> Выйти из аккаунта
              </button>
            </div>
          )}
        </div>
      </header>

      <div className="max-w-[780px] mx-auto sm:px-5 pt-4 sm:pt-6 pb-[calc(104px+env(safe-area-inset-bottom))]">
        {/* Liquid Glass Profile Header Card */}
        <div className="glass-card rounded-2xl p-4 sm:p-6 mx-3 sm:mx-0 mb-4">
          <div className="flex items-center gap-5 sm:gap-11">
            <button
              type="button"
              disabled={storyIdx < 0}
              onClick={() => storyIdx >= 0 && onOpenStory(storyIdx)}
              aria-label={storyIdx >= 0 ? 'Открыть сторис' : profile.display_name}
              className={`w-[82px] h-[82px] sm:w-[122px] sm:h-[122px] rounded-full p-[2.5px] shrink-0 ${
                storyIdx >= 0
                  ? showActiveRing
                    ? storyGroups[storyIdx].has_close_friends
                      ? 'bg-emerald-500 cursor-pointer'
                      : 'ig-ring-unseen cursor-pointer'
                    : 'bg-tg-border dark:bg-[#3A3A3C] cursor-pointer'
                  : 'bg-tg-border cursor-default'
              }`}
            >
              <img
                src={profile.avatar_url}
                alt={profile.display_name}
                className="w-full h-full rounded-full object-cover border-[3px] border-tg-feedBg"
              />
            </button>

            <div className="flex-1 grid grid-cols-3 text-center sm:hidden">
              <div>
                <div className="text-[16px] font-semibold text-tg-text">{postsCount}</div>
                <div className="text-[12px] text-tg-muted">
                  {ruPlural(postsCount, ['пост', 'поста', 'постов'])}
                </div>
              </div>
              <div>
                <div className="text-[16px] font-semibold text-tg-text">{followersCount}</div>
                <div className="text-[12px] text-tg-muted">
                  {ruPlural(followersCount, ['подписчик', 'подписчика', 'подписчиков'])}
                </div>
              </div>
              <div>
                <div className="text-[16px] font-semibold text-tg-text">{followingCount}</div>
                <div className="text-[12px] text-tg-muted">
                  {ruPlural(followingCount, ['подписка', 'подписки', 'подписок'])}
                </div>
              </div>
            </div>

            <div className="hidden sm:block flex-1 min-w-0 space-y-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[20px] font-normal text-tg-text flex items-center gap-1.5">
                  <span>{profile.username}</span>
                  {profile.is_verified && <BadgeCheck className="w-[18px] h-[18px] text-tg-accent" />}
                </h1>

                {profile.is_me ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditProfile(profile, load)}
                      className="h-8 px-3.5 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text"
                    >
                      Редактировать профиль
                    </button>
                    <button
                      type="button"
                      onClick={onOpenCloseFriends}
                      className="h-8 px-3 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text inline-flex items-center gap-1.5"
                    >
                      <Star className="w-3.5 h-3.5 text-emerald-500 fill-emerald-500" /> Близкие
                    </button>
                  </>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleFollow}
                      className={`h-8 px-4 rounded-xl text-[13px] font-medium transition ${
                        profile.following
                          ? 'glass-btn text-tg-text hover:brightness-105'
                          : 'glass-btn-accent hover:brightness-105'
                      }`}
                    >
                      {profile.following ? 'Вы подписаны' : 'Подписаться'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDm(profile.id)}
                      className="h-8 px-3.5 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text inline-flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" /> Написать
                    </button>
                    <button
                      type="button"
                      onClick={toggleCloseFriend}
                      title={profile.is_close_friend ? 'В близких друзьях' : 'Добавить в близкие друзья'}
                      className={`h-8 w-8 rounded-xl border flex items-center justify-center transition ${
                        profile.is_close_friend
                          ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-500'
                          : 'glass-btn text-tg-muted hover:text-tg-text'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${profile.is_close_friend ? 'fill-emerald-500' : ''}`} />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-6 text-[14px]">
                <div>
                  <strong className="font-semibold text-tg-text">{postsCount}</strong>{' '}
                  <span className="text-tg-muted">
                    {ruPlural(postsCount, ['публикация', 'публикации', 'публикаций'])}
                  </span>
                </div>
                <div>
                  <strong className="font-semibold text-tg-text">{followersCount}</strong>{' '}
                  <span className="text-tg-muted">
                    {ruPlural(followersCount, ['подписчик', 'подписчика', 'подписчиков'])}
                  </span>
                </div>
                <div>
                  <strong className="font-semibold text-tg-text">{followingCount}</strong>{' '}
                  <span className="text-tg-muted">
                    {ruPlural(followingCount, ['подписка', 'подписки', 'подписок'])}
                  </span>
                </div>
              </div>

              <div className="text-[13.5px]">
                <div className="font-semibold text-tg-text">{profile.display_name}</div>
                {profile.bio && (
                  <p className="text-tg-text/90 mt-0.5 whitespace-pre-wrap">{profile.bio}</p>
                )}
              </div>
            </div>
          </div>

          <div className="sm:hidden mt-3 space-y-3">
            <div className="text-[13.5px]">
              <div className="font-semibold text-tg-text">{profile.display_name}</div>
              {profile.bio && <p className="text-tg-text/90 mt-0.5 whitespace-pre-wrap">{profile.bio}</p>}
            </div>

            {profile.is_me ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onEditProfile(profile, load)}
                  className="h-9 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text"
                >
                  Редактировать
                </button>
                <button
                  type="button"
                  onClick={onOpenCloseFriends}
                  className="h-9 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text inline-flex items-center justify-center gap-1.5"
                >
                  <Star className="w-3.5 h-3.5 text-emerald-500 fill-emerald-500" /> Близкие
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={toggleFollow}
                  className={`flex-1 h-9 rounded-xl text-[13px] font-medium ${
                    profile.following
                      ? 'glass-btn text-tg-text'
                      : 'glass-btn-accent'
                  }`}
                >
                  {profile.following ? 'Вы подписаны' : 'Подписаться'}
                </button>
                <button
                  type="button"
                  onClick={() => onStartDm(profile.id)}
                  className="flex-1 h-9 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
                >
                  Написать
                </button>
                <button
                  type="button"
                  onClick={toggleCloseFriend}
                  aria-label="Близкие друзья"
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                    profile.is_close_friend
                      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-500'
                      : 'glass-btn text-tg-muted'
                  }`}
                >
                  <Star className={`w-4 h-4 ${profile.is_close_friend ? 'fill-emerald-500' : ''}`} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Hairline Top-Indicator Tabs: Публикации · Канал · Сохранённое */}
        <div className="border-t border-black/5 dark:border-white/10 flex items-center justify-center gap-8 sm:gap-10 mb-2">
          <button
            type="button"
            onClick={() => setTab('posts')}
            className={`py-3 text-[11.5px] font-semibold tracking-widest uppercase flex items-center gap-1.5 border-t -mt-px transition-colors ${
              tab === 'posts'
                ? 'border-tg-text text-tg-text'
                : 'border-transparent text-tg-muted hover:text-tg-text'
            }`}
          >
            <Grid className="w-3.5 h-3.5" /> Публикации
          </button>

          {linked_channel && (
            <button
              type="button"
              onClick={() => setTab('channel')}
              className={`py-3 text-[11.5px] font-semibold tracking-widest uppercase flex items-center gap-1.5 border-t -mt-px transition-colors ${
                tab === 'channel'
                  ? 'border-tg-text text-tg-text'
                  : 'border-transparent text-tg-muted hover:text-tg-text'
              }`}
            >
              <Megaphone className="w-3.5 h-3.5" /> Канал
            </button>
          )}

          {profile.is_me && (
            <button
              type="button"
              onClick={() => setTab('saved')}
              className={`py-3 text-[11.5px] font-semibold tracking-widest uppercase flex items-center gap-1.5 border-t -mt-px transition-colors ${
                tab === 'saved'
                  ? 'border-tg-text text-tg-text'
                  : 'border-transparent text-tg-muted hover:text-tg-text'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" /> Сохранённое
            </button>
          )}
        </div>

        {/* Channel Tab (Channel-to-Profile Sync!) */}
        {tab === 'channel' && linked_channel ? (
          <div className="px-3 sm:px-0 pt-2 pb-8 space-y-4">
            <div className="p-4 rounded-2xl glass-card flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-[#2B5278] text-white flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-tg-text truncate">
                    {linked_channel.title}
                  </div>
                  <div className="text-[12.5px] text-tg-muted">
                    {linked_channel.members_count}{' '}
                    {ruPlural(linked_channel.members_count, ['подписчик', 'подписчика', 'подписчиков'])}
                    {linked_channel.description ? ` · ${linked_channel.description}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => joinAndOpenChannel(linked_channel)}
                className="h-9 px-4 rounded-xl glass-btn-accent hover:brightness-105 text-[13px] font-medium"
              >
                {linked_channel.is_member ? 'Открыть в чатах' : 'Подписаться и открыть'}
              </button>
            </div>

            <div className="space-y-3">
              {linked_channel.messages.map((m) => (
                <div
                  key={m.id}
                  className="p-4 rounded-2xl glass-card space-y-2"
                >
                  {m.media_url && m.kind === 'image' && (
                    <img
                      src={m.media_url}
                      alt=""
                      className="w-full max-h-[360px] object-cover rounded-xl"
                    />
                  )}
                  {m.media_url && (m.kind === 'video' || m.kind === 'video_note') && (
                    <video
                      src={m.media_url}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-[360px] rounded-xl bg-black"
                    />
                  )}
                  {m.media_url && m.kind === 'voice' && (
                    <audio src={m.media_url} controls className="w-full" />
                  )}
                  {m.shared_post && (
                    <button
                      type="button"
                      onClick={() => onOpenPostModal(m.shared_post!)}
                      className="flex items-center gap-3 p-2.5 rounded-xl glass-input w-full text-left"
                    >
                      <img
                        src={m.shared_post.media_url}
                        alt=""
                        className="w-12 h-12 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-tg-text truncate">
                          @{m.shared_post.author.username}
                        </div>
                        <div className="text-[12px] text-tg-muted truncate">
                          {m.shared_post.caption || 'Публикация из ленты'}
                        </div>
                      </div>
                    </button>
                  )}
                  {m.text && (
                    <p className="text-[14px] text-tg-text whitespace-pre-wrap leading-relaxed">
                      {m.text}
                    </p>
                  )}
                  <div className="text-[11.5px] text-tg-muted">{formatRelative(m.created_at)}</div>
                </div>
              ))}
            </div>
          </div>
        ) : list.length === 0 ? (
          <div className="py-16 text-center text-[13.5px] text-tg-muted">
            {tab === 'saved' ? 'Нет сохранённых публикаций' : 'Пока нет публикаций'}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 px-3 sm:px-0">
            {list.map((p) => {
              const isCarousel = (p.media_items?.length || 0) > 1;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-label={p.caption || `Публикация @${profile.username}`}
                  onClick={() => onOpenPostModal(p)}
                  className="group relative aspect-square rounded-lg sm:rounded-xl bg-black/10 dark:bg-white/5 border border-black/5 dark:border-white/10 overflow-hidden"
                >
                  {p.media_type === 'video' ? (
                    <>
                      <video
                        src={p.media_url}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center">
                        <Play className="w-3 h-3 fill-white translate-x-[0.5px]" />
                      </span>
                    </>
                  ) : (
                    <>
                      <img
                        src={p.media_url}
                        alt={p.caption || 'Публикация'}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                      {isCarousel && (
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center">
                          <Layers className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </>
                  )}
                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-4 text-white text-[13.5px] font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Heart className="w-4 h-4 fill-white" /> {p.likes_count}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <MessageCircle className="w-4 h-4 fill-white" /> {p.comments_count}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
