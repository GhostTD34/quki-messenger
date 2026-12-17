import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BadgeCheck, Heart, Layers, MessageCircle, Play, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Post, User } from '../types';

interface Props {
  me: User;
  users: User[];
  posts: Post[];
  initialQuery?: string;
  onBackToFeed: () => void;
  onRefreshUsers: (q?: string) => void;
  onFollowToggle: (userId: number, following: boolean) => void;
  onStartDm: (userId: number) => void;
  onOpenProfile: (username: string) => void;
  onOpenPostModal: (post: Post) => void;
  onToast: (msg: string) => void;
}

export const ExploreView: React.FC<Props> = ({
  me,
  users,
  posts,
  initialQuery = '',
  onBackToFeed,
  onRefreshUsers,
  onFollowToggle,
  onStartDm,
  onOpenProfile,
  onOpenPostModal,
  onToast,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [filterTab, setFilterTab] = useState<'all' | 'people' | 'posts'>('all');
  const [searchUsers, setSearchUsers] = useState<User[] | null>(null);
  const [globalPosts, setGlobalPosts] = useState<Post[] | null>(null);
  const debounceRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => {
    setQuery(initialQuery);
    if (initialQuery) fetchFilteredUsers(initialQuery.replace(/^#/, ''));
  }, [initialQuery]);

  useEffect(() => {
    let cancelled = false;
    api<{ posts: Post[] }>('/api/posts?tab=feed&limit=60')
      .then((res) => {
        if (!cancelled) setGlobalPosts(res.posts || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const fetchFilteredUsers = (val: string) => {
    const reqId = ++searchSeqRef.current;
    const trimmed = val.trim();
    if (!trimmed) {
      setSearchUsers(null);
      return;
    }
    api<{ users: User[] }>(`/api/users?q=${encodeURIComponent(trimmed)}`)
      .then((res) => {
        if (searchSeqRef.current === reqId) setSearchUsers(res.users || []);
      })
      .catch(() => {});
  };

  const handleSearch = (val: string) => {
    setQuery(val);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    if (!val.trim()) {
      searchSeqRef.current += 1;
      setSearchUsers(null);
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      fetchFilteredUsers(val);
    }, 220);
  };

  const toggleFollow = async (u: User) => {
    try {
      const res = await api<{ following: boolean }>(`/api/users/${u.id}/follow`, { method: 'POST' });
      onFollowToggle(u.id, res.following);
      if (searchUsers) {
        setSearchUsers((prev) =>
          prev ? prev.map((x) => (x.id === u.id ? { ...x, following: res.following } : x)) : null
        );
      }
      onRefreshUsers();
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const people = (searchUsers ?? users).filter((u) => u.id !== me.id);
  const q = query.trim().toLowerCase();
  const basePosts = globalPosts ?? posts;
  const filteredPosts = q
    ? basePosts.filter(
        (p) =>
          (p.caption || '').toLowerCase().includes(q) ||
          (p.location || '').toLowerCase().includes(q) ||
          p.author.username.toLowerCase().includes(q)
      )
    : basePosts;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-transparent">
      <header className="sticky top-0 z-10 min-h-[56px] pt-[env(safe-area-inset-top)] px-4 glass-bar border-b flex items-center">
        <div className="max-w-[900px] w-full mx-auto h-[56px] flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToFeed}
            aria-label="Назад к ленте"
            className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 h-9 rounded-full glass-input flex items-center gap-2 px-3.5">
            <Search className="w-4 h-4 text-tg-subtle shrink-0" />
            <input
              type="text"
              aria-label="Поиск людей и публикаций"
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Поиск людей, мест и публикаций..."
              className="w-full bg-transparent text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Очистить"
                onClick={() => handleSearch('')}
                className="text-tg-subtle hover:text-tg-text"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-[900px] mx-auto px-3 sm:px-4 pt-4 pb-8 space-y-5">
        <div className="flex items-center gap-2">
          {([
            { id: 'all', label: 'Всё' },
            { id: 'people', label: 'Люди' },
            { id: 'posts', label: 'Публикации' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`h-8 px-3.5 rounded-full text-[12.5px] font-medium transition ${
                filterTab === t.id ? 'glass-btn-accent' : 'glass-btn text-tg-muted hover:text-tg-text'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(filterTab === 'all' || filterTab === 'people') && people.length > 0 && (
          <div>
            <h2 className="text-[12px] font-medium uppercase tracking-wider text-tg-muted mb-2.5 px-1">
              Люди в Quki
            </h2>
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {people.map((u) => (
                <div
                  key={u.id}
                  className="w-[164px] shrink-0 p-3 rounded-2xl glass-card flex flex-col items-center text-center gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(u.username)}
                    className="rounded-full overflow-hidden"
                  >
                    <img src={u.avatar_url} alt="" className="w-12 h-12 object-cover" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProfile(u.username)}
                    className="text-[13px] font-medium text-tg-text flex items-center gap-1 max-w-full"
                  >
                    <span className="truncate">{u.display_name}</span>
                    {u.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />}
                  </button>
                  <span className="text-[11.5px] text-tg-muted truncate max-w-full">@{u.username}</span>
                  <div className="flex items-center gap-1.5 w-full mt-1">
                    <button
                      type="button"
                      onClick={() => toggleFollow(u)}
                      className={`flex-1 h-8 rounded-xl text-[12px] font-medium transition ${
                        u.following
                          ? 'glass-btn text-tg-muted hover:text-tg-text'
                          : 'glass-btn-accent hover:brightness-105'
                      }`}
                    >
                      {u.following ? 'Читаю' : 'Читать'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDm(u.id)}
                      aria-label={`Написать ${u.display_name}`}
                      title="Написать"
                      className="h-8 px-2.5 rounded-xl glass-btn hover:brightness-105 text-[12px] text-tg-text"
                    >
                      Чат
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {(filterTab === 'all' || filterTab === 'posts') && (
        <div>
          <h2 className="text-[12px] font-medium uppercase tracking-wider text-tg-muted mb-2.5 px-1">
            Публикации
          </h2>
          {filteredPosts.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-tg-muted">Ничего не найдено</div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
              {filteredPosts.map((p) => {
                const isCarousel = (p.media_items?.length || 0) > 1;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-label={p.caption || `Публикация @${p.author.username}`}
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
        )}
      </div>
    </section>
  );
};
