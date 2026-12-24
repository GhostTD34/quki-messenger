import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bell,
  Bookmark,
  Flag,
  Grid,
  Heart,
  Layers,
  Megaphone,
  MessageCircle,
  MoreHorizontal,
  Play,
  Plus,
  Send,
  Settings,
  Star,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative, ruPlural } from '../lib/format';
import { RichText } from '../lib/richText';
import type { LinkedChannel, Post, StoryGroup, User } from '../types';
import { PageHeader, SegmentedTabs } from './ui';

interface Props {
  username: string;
  initialTab?: 'posts' | 'channel' | 'saved';
  globalPosts: Post[];
  storyGroups: StoryGroup[];
  unreadNotifs: number;
  onBack: () => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onOpenStory: (groupIdx: number) => void;
  onOpenFollowers: (username: string) => void;
  onOpenFollowing: (username: string) => void;
  onStartDm: (userId: number) => void;
  onOpenChannel: (channelId: number) => void;
  onOpenPostModal: (post: Post) => void;
  onEditProfile: (profile: User, onUpdated: () => void) => void;
  onReportUser?: (profile: User) => void;
  onOpenCreate: () => void;
  onToast: (msg: string) => void;
}

export const ProfileView: React.FC<Props> = ({
  username,
  initialTab = 'posts',
  globalPosts,
  storyGroups,
  unreadNotifs,
  onBack,
  onOpenNotifications,
  onOpenSettings,
  onOpenStory,
  onOpenFollowers,
  onOpenFollowing,
  onStartDm,
  onOpenChannel,
  onOpenPostModal,
  onEditProfile,
  onReportUser,
  onOpenCreate,
  onToast,
}) => {
  const [data, setData] = useState<{
    profile: User;
    posts: Post[];
    saved: Post[];
    linked_channel: LinkedChannel | null;
  } | null>(null);
  const [tab, setTab] = useState<'posts' | 'channel' | 'saved'>(initialTab);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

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
    setTab(initialTab);
    load(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [username, initialTab]);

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
      {/* Unified Frosted Top Bar */}
      <PageHeader maxWidthClass="max-w-[820px]">
        <div className="flex items-center gap-2 min-w-0">
          {!profile.is_me && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Назад"
              className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="flex items-center gap-1.5 font-semibold text-[16px] text-tg-text truncate">
            <span className="truncate">@{profile.username}</span>
            {profile.is_verified && <BadgeCheck className="w-4 h-4 text-tg-accent shrink-0" />}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {profile.is_me ? (
            <>
              <button
                type="button"
                onClick={() => setTab((t) => (t === 'saved' ? 'posts' : 'saved'))}
                aria-label="Сохранённое"
                title={tab === 'saved' ? 'Вернуться к публикациям' : 'Сохранённые публикации'}
                className={`h-9 px-2.5 sm:px-3 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors ${
                  tab === 'saved'
                    ? 'bg-tg-accent/15 text-tg-accent'
                    : 'glass-btn text-tg-muted hover:text-tg-text hover:bg-tg-hover'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${tab === 'saved' ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">Сохранённое</span>
              </button>
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label="Уведомления"
                title="Уведомления"
                className="md:hidden relative w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-tg-text hover:bg-tg-hover"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold flex items-center justify-center">
                    {unreadNotifs > 99 ? '99+' : unreadNotifs}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Настройки"
                title="Настройки"
                className="md:hidden w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-tg-text hover:bg-tg-hover"
              >
                <Settings className="w-4 h-4" />
              </button>
            </>
          ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-label="Действия с профилем"
                className="w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {profileMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-48 glass-popover rounded-2xl py-1 z-50 text-[13px]">
                  <button
                    type="button"
                    onClick={async () => {
                      setProfileMenuOpen(false);
                      try {
                        const nextBlocked = !profile.is_blocked;
                        await api(`/api/blocks/${profile.id}`, {
                          method: nextBlocked ? 'POST' : 'DELETE',
                        });
                        setData((prev) =>
                          prev ? { ...prev, profile: { ...prev.profile, is_blocked: nextBlocked } } : prev
                        );
                        onToast(nextBlocked ? 'Пользователь заблокирован' : 'Пользователь разблокирован');
                      } catch (err: any) {
                        onToast(err.message);
                      }
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2 text-left hover:bg-tg-hover text-rose-500"
                  >
                    <Ban className="w-4 h-4 shrink-0" />
                    <span>{profile.is_blocked ? 'Разблокировать' : 'Заблокировать'}</span>
                  </button>
                  {onReportUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onReportUser(profile);
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2 text-left hover:bg-tg-hover text-rose-500"
                    >
                      <Flag className="w-4 h-4 shrink-0" />
                      <span>Пожаловаться</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          </div>
      </PageHeader>

      <div className="max-w-[820px] mx-auto sm:px-5 pt-4 sm:pt-6 pb-8">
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
              <button type="button" onClick={() => onOpenFollowers(profile.username)} className="hover:opacity-80">
                <div className="text-[16px] font-semibold text-tg-text">{followersCount}</div>
                <div className="text-[12px] text-tg-muted">
                  {ruPlural(followersCount, ['подписчик', 'подписчика', 'подписчиков'])}
                </div>
              </button>
              <button type="button" onClick={() => onOpenFollowing(profile.username)} className="hover:opacity-80">
                <div className="text-[16px] font-semibold text-tg-text">{followingCount}</div>
                <div className="text-[12px] text-tg-muted">
                  {ruPlural(followingCount, ['подписка', 'подписки', 'подписок'])}
                </div>
              </button>
            </div>

            <div className="hidden sm:block flex-1 min-w-0 space-y-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[20px] font-semibold text-tg-text flex items-center gap-1.5">
                  <span>{profile.display_name}</span>
                  {profile.is_verified && <BadgeCheck className="w-[18px] h-[18px] text-tg-accent" />}
                </h1>

                {profile.is_me ? (
                  <button
                    type="button"
                    onClick={() => onEditProfile(profile, load)}
                    className="h-8 px-3.5 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text"
                  >
                    Редактировать профиль
                  </button>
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
                <button
                  type="button"
                  onClick={() => onOpenFollowers(profile.username)}
                  className="hover:opacity-80"
                >
                  <strong className="font-semibold text-tg-text">{followersCount}</strong>{' '}
                  <span className="text-tg-muted">
                    {ruPlural(followersCount, ['подписчик', 'подписчика', 'подписчиков'])}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenFollowing(profile.username)}
                  className="hover:opacity-80"
                >
                  <strong className="font-semibold text-tg-text">{followingCount}</strong>{' '}
                  <span className="text-tg-muted">
                    {ruPlural(followingCount, ['подписка', 'подписки', 'подписок'])}
                  </span>
                </button>
              </div>

              {profile.bio && (
                <p className="text-[13.5px] text-tg-text/90 whitespace-pre-wrap">
                  <RichText text={profile.bio} />
                </p>
              )}
            </div>
          </div>

          <div className="sm:hidden mt-3 space-y-3">
            <div className="text-[13.5px]">
              <div className="font-semibold text-tg-text">{profile.display_name}</div>
              {profile.bio && (
                <p className="text-tg-text/90 mt-0.5 whitespace-pre-wrap">
                  <RichText text={profile.bio} />
                </p>
              )}
            </div>

            {profile.is_me ? (
              <button
                type="button"
                onClick={() => onEditProfile(profile, load)}
                className="w-full h-9 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text"
              >
                Редактировать профиль
              </button>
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

        {/* Clean Profile Navigation: show tabs ONLY when a channel is linked, or a simple heading when viewing Saved */}
        {tab === 'saved' ? (
          <div className="border-t border-tg-border/60 px-3 sm:px-0 py-3 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-tg-text">
            <Bookmark className="w-4 h-4 text-tg-accent fill-current" />
            <span>Сохранённые публикации</span>
          </div>
        ) : linked_channel ? (
          <div className="border-t border-tg-border/60 px-3 sm:px-0 py-3 flex justify-center">
            <SegmentedTabs
              value={tab}
              onChange={setTab}
              options={[
                { id: 'posts', label: 'Публикации', icon: <Grid className="w-3.5 h-3.5" /> },
                { id: 'channel', label: 'Канал', icon: <Megaphone className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>
        ) : (
          <div className="border-t border-tg-border/60 mb-3" />
        )}

        {/* Channel Tab (Channel-to-Profile Sync!) */}
        {tab === 'channel' && linked_channel ? (
          <div className="px-3 sm:px-0 pt-2 pb-8 space-y-4">
            <div className="p-4 rounded-2xl glass-card flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-tg-accent/90 text-white flex items-center justify-center shrink-0">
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
                      {m.shared_post.media_type === 'video' ? (
                        <video
                          src={m.shared_post.media_url}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-12 h-12 rounded-lg object-cover shrink-0 bg-black"
                        />
                      ) : (
                        <img
                          src={m.shared_post.media_url}
                          alt=""
                          className="w-12 h-12 rounded-lg object-cover shrink-0"
                        />
                      )}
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
          <div className="py-14 px-4 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl glass-btn mx-auto flex items-center justify-center text-tg-muted">
              {tab === 'saved' ? <Bookmark className="w-5 h-5" /> : <Grid className="w-5 h-5" />}
            </div>
            <div className="text-[14px] font-medium text-tg-text">
              {tab === 'saved' ? 'Нет сохранённых публикаций' : 'Пока нет публикаций'}
            </div>
            {profile.is_me && tab === 'posts' && (
              <button
                type="button"
                onClick={onOpenCreate}
                className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Добавить публикацию
              </button>
            )}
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
