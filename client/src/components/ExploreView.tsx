import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BadgeCheck, Heart, MessageCircle, Play, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Post, User } from '../types';

interface Props {
  me: User;
  users: User[];
  posts: Post[];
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
  onBackToFeed,
  onRefreshUsers,
  onFollowToggle,
  onStartDm,
  onOpenProfile,
  onOpenPostModal,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const handleSearch = (val: string) => {
    setQuery(val);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      onRefreshUsers(val);
    }, 220);
  };

  const toggleFollow = async (u: User) => {
    try {
      const res = await api<{ following: boolean }>(`/api/users/${u.id}/follow`, { method: 'POST' });
      onFollowToggle(u.id, res.following);
      onRefreshUsers(query);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const people = users.filter((u) => u.id !== me.id);
  const q = query.trim().toLowerCase();
  const filteredPosts = q
    ? posts.filter(
        (p) =>
          (p.caption || '').toLowerCase().includes(q) ||
          (p.location || '').toLowerCase().includes(q) ||
          p.author.username.toLowerCase().includes(q)
      )
    : posts;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-tg-feedBg">
      <header className="sticky top-0 z-10 h-[54px] px-4 bg-tg-feedBg md:bg-tg-feedBg/95 md:backdrop-blur-md border-b border-tg-border">
        <div className="max-w-[900px] mx-auto h-full flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToFeed}
            aria-label="Назад к ленте"
            className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex-1 h-9 rounded-full bg-tg-surface border border-tg-border flex items-center gap-2 px-3.5">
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

      <div className="max-w-[900px] mx-auto px-3 sm:px-4 pt-4 pb-10 space-y-5">
        {people.length > 0 && (
          <div>
            <h2 className="text-[12px] font-medium uppercase tracking-wider text-tg-muted mb-2.5 px-1">
              Люди в Quki
            </h2>
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {people.map((u) => (
                <div
                  key={u.id}
                  className="w-[164px] shrink-0 p-3 rounded-xl bg-tg-sidebar border border-tg-border flex flex-col items-center text-center gap-1.5"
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
                      className={`flex-1 h-8 rounded-lg text-[12px] font-medium transition-colors ${
                        u.following
                          ? 'bg-tg-surface text-tg-muted hover:text-tg-text border border-tg-border'
                          : 'bg-tg-accent text-white hover:bg-tg-accentHover'
                      }`}
                    >
                      {u.following ? 'Читаю' : 'Читать'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDm(u.id)}
                      aria-label={`Написать ${u.display_name}`}
                      title="Написать"
                      className="h-8 px-2.5 rounded-lg bg-tg-surface hover:bg-tg-hover border border-tg-border text-[12px] text-tg-text"
                    >
                      Чат
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <h2 className="text-[12px] font-medium uppercase tracking-wider text-tg-muted mb-2.5 px-1">
            Публикации
          </h2>
          {filteredPosts.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-tg-muted">Ничего не найдено</div>
          ) : (
            <div className="grid grid-cols-3 gap-[2px] sm:gap-[3px]">
              {filteredPosts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-label={p.caption || `Публикация @${p.author.username}`}
                  onClick={() => onOpenPostModal(p)}
                  className="group relative aspect-square bg-tg-surface overflow-hidden"
                >
                  {p.media_type === 'video' ? (
                    <>
                      <video src={p.media_url} muted playsInline className="w-full h-full object-cover" />
                      <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center">
                        <Play className="w-3 h-3 fill-white translate-x-[0.5px]" />
                      </span>
                    </>
                  ) : (
                    <img
                      src={p.media_url}
                      alt={p.caption || 'Публикация'}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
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
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
