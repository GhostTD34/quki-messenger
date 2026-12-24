import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Flag,
  Heart,
  Image as ImageIcon,
  Link2,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Send,
  Share2,
  Shield,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { SearchInput, Select, Switch } from '../ui';
import { api, setToken } from '../../lib/api';
import { formatRelative } from '../../lib/format';
import type { Chat, Note, NotificationItem, Post, PostComment, User } from '../../types';
import { ModalShell } from './ModalShell';
/* ==================== QUICK CREATE MENU (+ BUTTON) ==================== */
export const QuickCreateModal: React.FC<{
  onClose: () => void;
  onPickPost: () => void;
  onPickClip: () => void;
  onPickStory: () => void;
  onPickNote: () => void;
  onPickChat?: () => void;
}> = ({ onClose, onPickPost, onPickClip, onPickStory, onPickNote, onPickChat }) => (
  <ModalShell title="Создать" onClose={onClose} maxWidth="max-w-[380px]">
    <div className="space-y-1.5">
      {[
        {
          Icon: ImageIcon,
          title: 'Публикация (фото / карусель)',
          desc: 'Одно или несколько фото/видео в ленту',
          onClick: onPickPost,
        },
        {
          Icon: Clapperboard,
          title: 'Qukis (короткое видео)',
          desc: 'Вертикальное видео в раздел Qukis',
          onClick: onPickClip,
        },
        {
          Icon: Sparkles,
          title: 'Сторис (24 часа)',
          desc: 'Для всех или только для близких друзей',
          onClick: onPickStory,
        },
        {
          Icon: MessageSquarePlus,
          title: 'Заметка (24 часа)',
          desc: 'Короткий статус облачком над аватаром',
          onClick: onPickNote,
        },
        ...(onPickChat
          ? [
              {
                Icon: Users,
                title: 'Новый чат / Группа / Канал',
                desc: 'Начать переписку или создать канал',
                onClick: onPickChat,
              },
            ]
          : []),
      ].map(({ Icon, title, desc, onClick }) => (
        <button
          key={title}
          type="button"
          onClick={() => {
            onClose();
            onClick();
          }}
          className="w-full flex items-center gap-3 p-3 rounded-2xl glass-card hover:brightness-105 text-left transition"
        >
          <div className="w-10 h-10 rounded-xl glass-btn flex items-center justify-center text-tg-text shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-tg-text">{title}</div>
            <div className="text-[12px] text-tg-muted">{desc}</div>
          </div>
        </button>
      ))}
    </div>
  </ModalShell>
);

/* ==================== CLOSE FRIENDS MANAGER ==================== */
export const CloseFriendsModal: React.FC<{
  me: User;
  users: User[];
  onClose: () => void;
  onChanged: () => void;
  onToast: (m: string) => void;
}> = ({ me, users, onClose, onChanged, onToast }) => {
  const [query, setQuery] = useState('');
  const [cfIds, setCfIds] = useState<Set<number>>(
    () => new Set(users.filter((u) => u.is_close_friend).map((u) => u.id))
  );
  const others = users.filter((u) => u.id !== me.id);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? others.filter(
        (u) =>
          (u.display_name || '').toLowerCase().includes(q) ||
          (u.username || '').toLowerCase().includes(q)
      )
    : others;

  const toggle = async (uid: number) => {
    try {
      const res = await api<{ is_close_friend: boolean }>(`/api/close-friends/${uid}`, {
        method: 'POST',
      });
      setCfIds((prev) => {
        const next = new Set(prev);
        if (res.is_close_friend) next.add(uid);
        else next.delete(uid);
        return next;
      });
      onChanged();
    } catch (err: any) {
      onToast(err.message);
    }
  };

  return (
    <ModalShell title="Близкие друзья" onClose={onClose}>
      <p className="text-[12.5px] text-tg-muted">
        Только отмеченные люди увидят ваши зелёные Сторис и приватные Заметки.
      </p>
      {others.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-tg-muted">Пока нет других пользователей</div>
      ) : (
        <>
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Поиск людей..."
            ariaLabel="Поиск близких друзей"
          />
          {filtered.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-tg-muted">Никого не найдено</div>
          ) : (
            <div className="space-y-1 max-h-[300px] overflow-y-auto">
              {filtered.map((u) => {
          const active = cfIds.has(u.id);
          return (
            <button
              key={u.id}
              type="button"
              onClick={() => toggle(u.id)}
              className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-tg-hover text-left transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <img src={u.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                <div>
                  <div className="text-[13.5px] font-medium text-tg-text">{u.display_name}</div>
                  <div className="text-[12px] text-tg-muted">@{u.username}</div>
                </div>
              </div>
              <span
                className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                  active
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : 'border-tg-border text-tg-muted'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${active ? 'fill-white' : ''}`} />
              </span>
            </button>
              );
            })}
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
};

/* ==================== NOTE PREVIEW MODAL ==================== */
export const NotePreviewModal: React.FC<{
  note: Note;
  onClose: () => void;
  onOpenProfile: (username: string) => void;
  onStartDm: (userId: number) => void;
}> = ({ note, onClose, onOpenProfile, onStartDm }) => (
  <ModalShell title={`Заметка · ${note.user.display_name}`} onClose={onClose} maxWidth="max-w-[360px]">
    <div className="flex flex-col items-center text-center gap-3 py-2">
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenProfile(note.user.username);
        }}
        className="rounded-full overflow-hidden"
      >
        <img src={note.user.avatar_url} alt="" className="w-16 h-16 object-cover" />
      </button>
      <div className="px-4 py-3 rounded-2xl glass-card text-[15px] text-tg-text w-full">
        <span className="mr-1.5">{note.mood_emoji}</span>
        {note.text}
      </div>
      <div className="text-[12px] text-tg-muted">
        @{note.user.username} · {formatRelative(note.created_at)}
      </div>
      <div className="grid grid-cols-2 gap-2 w-full pt-1">
        <button
          type="button"
          onClick={() => {
            onClose();
            onStartDm(note.user.id);
          }}
          className="h-9 rounded-xl glass-btn-accent hover:brightness-105 text-[13px] font-medium"
        >
          Написать
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenProfile(note.user.username);
          }}
          className="h-9 rounded-xl glass-btn hover:brightness-105 text-tg-text text-[13px] font-medium"
        >
          Профиль
        </button>
      </div>
    </div>
  </ModalShell>
);


/* ==================== CREATE POST (CAROUSELS + CHANNEL SYNC) / QUKIS ==================== */
export const CreatePostModal: React.FC<{
  mode?: 'post' | 'clip';
  ownedChannels: Chat[];
  onClose: () => void;
  onCreated: () => void;
  onToast: (m: string) => void;
}> = ({ mode = 'post', ownedChannels, onClose, onCreated, onToast }) => {
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<Array<{ url: string; isVideo: boolean }>>([]);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [crosspostChannelId, setCrosspostChannelId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      previews.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [previews]);

  const submit = async () => {
    if (busy) return;
    if (!files.length) {
      return onToast(mode === 'clip' ? 'Выберите видео или кадр' : 'Выберите фото или видео');
    }
    setBusy(true);
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    fd.append('caption', caption.trim());
    fd.append('location', location.trim());
    if (crosspostChannelId) fd.append('crosspost_channel_id', crosspostChannelId);
    try {
      await api('/api/posts', { method: 'POST', body: fd });
      onToast(mode === 'clip' ? 'Qukis опубликован' : 'Публикация добавлена');
      onClose();
      onCreated();
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title={mode === 'clip' ? 'Новый Qukis' : 'Новая публикация'} onClose={onClose}>
      {previews.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar rounded-xl">
          {previews.map((p, idx) =>
            p.isVideo ? (
              <video
                key={idx}
                src={p.url}
                controls
                muted
                playsInline
                className={`${previews.length > 1 ? 'w-44 shrink-0' : 'w-full'} max-h-[220px] rounded-xl object-cover bg-black`}
              />
            ) : (
              <img
                key={idx}
                src={p.url}
                alt=""
                className={`${previews.length > 1 ? 'w-44 shrink-0' : 'w-full'} max-h-[220px] rounded-xl object-cover`}
              />
            )
          )}
        </div>
      )}
      <label className="block border border-dashed border-tg-border hover:border-tg-accent rounded-xl p-4 text-center cursor-pointer transition-colors">
        <input
          type="file"
          multiple={mode === 'post'}
          accept={mode === 'clip' ? 'video/*,image/*' : 'image/*,video/*'}
          hidden
          onChange={(e) => {
            const raw = Array.from(e.target.files || []).slice(0, 10);
            e.target.value = '';
            if (!raw.length) return;
            const list = raw.filter((f) => f.size <= 20 * 1024 * 1024);
            if (list.length < raw.length) onToast('Файлы > 20 МБ пропущены');
            if (!list.length) return;
            previews.forEach((p) => URL.revokeObjectURL(p.url));
            setFiles(list);
            setPreviews(
              list.map((f) => ({ url: URL.createObjectURL(f), isVideo: f.type.startsWith('video/') }))
            );
          }}
        />
        <div className={`${previews.length > 0 ? 'py-1' : 'py-4'} flex flex-col items-center gap-1.5 text-tg-muted text-[13px]`}>
          {mode === 'clip' ? <Clapperboard className="w-6 h-6" /> : <ImageIcon className="w-6 h-6" />}
          <span>
            {previews.length > 0
              ? 'Выбрать другие файлы (до 20 МБ)'
              : mode === 'clip'
                ? 'Выберите вертикальное видео (MP4 / WebM)'
                : 'Выберите 1 или несколько фото/видео (карусель)'}
          </span>
        </div>
      </label>

      <textarea
        rows={3}
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Добавьте подпись..."
        className="w-full p-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none resize-none"
      />
      <input
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        placeholder="Местоположение (необязательно)"
        className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
      />

      {ownedChannels.length > 0 && (
        <div className="flex items-center justify-between gap-3 text-[13px]">
          <span className="text-tg-muted shrink-0">Дублировать в канал:</span>
          <Select
            compact
            value={crosspostChannelId}
            onChange={setCrosspostChannelId}
            className="w-[190px]"
            options={[
              { value: '', label: 'Не дублировать' },
              ...ownedChannels.map((c) => ({ value: String(c.id), label: c.title })),
            ]}
          />
        </div>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="w-full h-10 rounded-xl glass-btn-accent hover:brightness-105 font-medium text-[13.5px] disabled:opacity-60"
      >
        Опубликовать{files.length > 1 ? ` (${files.length})` : ''}
      </button>
    </ModalShell>
  );
};

/* ==================== CREATE STORY (WITH CLOSE FRIENDS TOGGLE) ==================== */
export const CreateStoryModal: React.FC<{
  onClose: () => void;
  onCreated: () => void;
  onToast: (m: string) => void;
}> = ({ onClose, onCreated, onToast }) => {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [caption, setCaption] = useState('');
  const [closeFriendsOnly, setCloseFriendsOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const submit = async () => {
    if (busy) return;
    if (!file) return onToast('Выберите фото или видео');
    setBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('caption', caption.trim());
    fd.append('close_friends_only', String(closeFriendsOnly));
    try {
      await api('/api/stories', { method: 'POST', body: fd });
      onToast(closeFriendsOnly ? 'Сторис для близких друзей опубликована' : 'Сторис опубликована');
      onClose();
      onCreated();
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Новая сторис" onClose={onClose}>
      {preview &&
        (file?.type.startsWith('video/') ? (
          <video src={preview} controls muted playsInline className="w-full max-h-[240px] rounded-xl object-cover bg-black" />
        ) : (
          <img src={preview} alt="" className="w-full max-h-[240px] rounded-xl object-cover" />
        ))}
      <label className="block border border-dashed border-tg-border hover:border-tg-accent rounded-xl p-4 text-center cursor-pointer transition-colors">
        <input
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (f.size > 20 * 1024 * 1024) return onToast('Файл больше 20 МБ');
            if (preview) URL.revokeObjectURL(preview);
            setFile(f);
            setPreview(URL.createObjectURL(f));
          }}
        />
        <div className={`${preview ? 'py-1' : 'py-5'} flex flex-col items-center gap-1.5 text-tg-muted text-[13px]`}>
          <ImageIcon className="w-6 h-6" />
          <span>{preview ? 'Выбрать другой файл (до 20 МБ)' : 'Выберите фото или видео (24ч)'}</span>
        </div>
      </label>
      <input
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        placeholder="Подпись (необязательно)"
        maxLength={180}
        className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
      />
      <div
        className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-3 text-[13px] font-medium transition-colors ${
          closeFriendsOnly
            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
            : 'glass-btn text-tg-muted'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <Star className={`w-4 h-4 ${closeFriendsOnly ? 'fill-current' : ''}`} />
          Только для близких друзей
        </span>
        <Switch
          checked={closeFriendsOnly}
          onToggle={() => setCloseFriendsOnly((v) => !v)}
          ariaLabel="Только для близких друзей"
        />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="w-full h-10 rounded-xl glass-btn-accent hover:brightness-105 font-medium text-[13.5px] disabled:opacity-60"
      >
        Опубликовать сторис
      </button>
    </ModalShell>
  );
};

/* ==================== NOTE MODAL (WITH CLOSE FRIENDS TOGGLE) ==================== */
export const NoteModal: React.FC<{
  myNote?: Note;
  onClose: () => void;
  onSaved: () => void;
  onToast: (m: string) => void;
}> = ({ myNote, onClose, onSaved, onToast }) => {
  const [text, setText] = useState(myNote?.text || '');
  const [emoji, setEmoji] = useState(myNote?.mood_emoji || '☕');
  const [cfOnly, setCfOnly] = useState(Boolean(myNote?.close_friends_only));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    if (!text.trim()) return onToast('Введите текст заметки');
    setBusy(true);
    try {
      await api('/api/notes', {
        method: 'POST',
        json: { text: text.trim(), mood_emoji: emoji, close_friends_only: cfOnly },
      });
      onClose();
      onSaved();
      onToast('Заметка обновлена');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api('/api/notes', { method: 'DELETE' });
      onClose();
      onSaved();
    } catch (err: any) {
      onToast(err.message || 'Не удалось удалить заметку');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Заметка на 24 часа" onClose={onClose}>
      <div className="flex gap-1.5 flex-wrap">
        {['☕', '🎧', '💻', '🌙', '✈️', '🔥', '📍'].map((em) => (
          <button
            key={em}
            type="button"
            onClick={() => setEmoji(em)}
            className={`w-9 h-9 rounded-lg border text-[16px] ${
              emoji === em ? 'border-tg-accent bg-tg-accent/15' : 'glass-btn'
            }`}
          >
            {em}
          </button>
        ))}
      </div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={70}
        placeholder="Чем заняты?"
        className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
      />
      <div
        className={`w-full min-h-[42px] px-3 py-2 rounded-xl border flex items-center justify-between gap-3 text-[12.5px] font-medium transition-colors ${
          cfOnly
            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-600 dark:text-emerald-400'
            : 'glass-btn text-tg-muted'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <Star className={`w-3.5 h-3.5 ${cfOnly ? 'fill-current' : ''}`} />
          Только близким друзьям
        </span>
        <Switch
          checked={cfOnly}
          onToggle={() => setCfOnly((v) => !v)}
          ariaLabel="Только близким друзьям"
        />
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={save}
          className="flex-1 h-10 rounded-xl glass-btn-accent hover:brightness-105 font-medium text-[13.5px] disabled:opacity-60"
        >
          Сохранить
        </button>
        {myNote && (
          <button
            type="button"
            disabled={busy}
            onClick={remove}
            className="h-10 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/20 text-[13.5px] font-medium text-rose-600 dark:text-rose-400 disabled:opacity-60"
          >
            Удалить
          </button>
        )}
      </div>
    </ModalShell>
  );
};

/* ==================== COMMENTS MODAL / SIDE-BY-SIDE POST + COMMENTS ==================== */
export const CommentsModal: React.FC<{
  post: Post;
  meId?: number;
  drawer?: boolean;
  onClose: () => void;
  onCountChange: (count: number) => void;
  onOpenProfile: (username: string) => void;
  onToast: (m: string) => void;
}> = ({ post, meId, drawer = false, onClose, onCountChange, onOpenProfile, onToast }) => {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  const mediaList =
    post.media_items && post.media_items.length > 0
      ? post.media_items
      : [{ url: post.media_url, type: post.media_type }];
  const activeMedia = mediaList[Math.min(slideIdx, mediaList.length - 1)] || {
    url: post.media_url,
    type: post.media_type,
  };

  useEffect(() => {
    setSlideIdx(0);
  }, [post.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    api<{ comments: PostComment[] }>(`/api/posts/${post.id}/comments`)
      .then((res) => {
        if (!cancelled) setComments(res.comments || []);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [post.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const res = await api<{ comment: PostComment; comments_count: number }>(
        `/api/posts/${post.id}/comments`,
        { method: 'POST', json: { text: text.trim() } }
      );
      setComments((prev) => [...prev, res.comment]);
      setText('');
      onCountChange(res.comments_count);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const renderCommentsList = () => (
    <div className="space-y-3">
      {loading ? (
        <div className="py-8 text-center text-[13px] text-tg-muted">Загрузка...</div>
      ) : loadError ? (
        <div className="py-8 text-center text-[13px] text-rose-500">Не удалось загрузить комментарии</div>
      ) : comments.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-tg-muted">Пока нет комментариев</div>
      ) : (
        comments.map((c) => (
          <div key={c.id} className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenProfile(c.author.username);
              }}
              className="rounded-full overflow-hidden shrink-0 mt-0.5"
            >
              <img src={c.author.avatar_url} alt="" className="w-7 h-7 object-cover" />
            </button>
            <div className="flex-1 min-w-0 text-[13px]">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(c.author.username);
                }}
                className="font-semibold text-tg-text hover:opacity-80 mr-1.5"
              >
                {c.author.username}
              </button>
              <span className="text-tg-text/95">{c.text}</span>
              <div className="text-[11px] text-tg-subtle mt-0.5">{formatRelative(c.created_at)}</div>
            </div>
            {meId && (c.author.id === meId || post.user_id === meId) && (
              <button
                type="button"
                aria-label="Удалить комментарий"
                onClick={async () => {
                  try {
                    const res = await api<{ comments_count: number }>(`/api/comments/${c.id}`, {
                      method: 'DELETE',
                    });
                    setComments((prev) => prev.filter((x) => x.id !== c.id));
                    onCountChange(res.comments_count);
                  } catch (err: any) {
                    onToast(err.message);
                  }
                }}
                className="w-7 h-7 rounded-full flex items-center justify-center text-tg-muted hover:text-rose-500 hover:bg-tg-hover shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))
      )}
    </div>
  );

  const renderForm = () => (
    <form
      onSubmit={submit}
      className="flex items-center gap-2 pt-2.5 border-t border-tg-border/60 shrink-0"
    >
      <input
        value={text}
        aria-label="Написать комментарий"
        onChange={(e) => setText(e.target.value)}
        placeholder="Комментарий..."
        className="flex-1 h-9 px-3 rounded-xl glass-input text-[13px] text-tg-text focus:outline-none"
      />
      <button
        type="submit"
        disabled={busy || !text.trim()}
        aria-label="Отправить"
        className="w-9 h-9 rounded-xl glass-btn-accent hover:brightness-105 flex items-center justify-center shrink-0 disabled:opacity-50"
      >
        <Send className="w-4 h-4" />
      </button>
    </form>
  );

  // Qukis mode: crisp unblurred drawer keeping playing clip clearly visible above
  if (drawer) {
    return (
      <ModalShell title={`Комментарии (${comments.length || post.comments_count})`} onClose={onClose} drawer zIndex="z-[55]">
        {renderCommentsList()}
        {renderForm()}
      </ModalShell>
    );
  }

  // Feed / Profile / Explore mode: side-by-side on desktop, full post + comments stacked cleanly on mobile
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Комментарии"
      className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-[920px] h-[94dvh] sm:h-[min(86dvh,700px)] rounded-t-3xl sm:rounded-3xl glass-modal overflow-hidden flex flex-col md:grid md:grid-cols-[minmax(0,1.08fr)_minmax(340px,1fr)] pb-[env(safe-area-inset-bottom)] sm:pb-0">
        {/* Desktop left panel: Full Post Media */}
        <div className="hidden md:flex relative bg-black items-center justify-center overflow-hidden">
          {activeMedia.type === 'video' ? (
            <video
              src={activeMedia.url}
              controls
              playsInline
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <img
              src={activeMedia.url}
              alt={post.caption || 'Публикация'}
              className="w-full h-full object-contain bg-black"
            />
          )}

          {mediaList.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Предыдущий слайд"
                onClick={() => setSlideIdx((i) => (i > 0 ? i - 1 : mediaList.length - 1))}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Следующий слайд"
                onClick={() => setSlideIdx((i) => (i < mediaList.length - 1 ? i + 1 : 0))}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 px-2 py-1 rounded-full bg-black/45">
                {mediaList.map((_, i) => (
                  <span
                    key={i}
                    className={`w-1.5 h-1.5 rounded-full ${
                      i === slideIdx ? 'bg-white' : 'bg-white/40'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Right panel (full view on mobile): Header + Post preview + Comments + Form */}
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Header with author */}
          <div className="h-12 px-4 border-b border-tg-border/60 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenProfile(post.author.username);
              }}
              className="flex items-center gap-2.5 min-w-0 hover:opacity-80"
            >
              <img
                src={post.author.avatar_url}
                alt=""
                className="w-7 h-7 rounded-full object-cover shrink-0"
              />
              <span className="text-[14px] font-semibold text-tg-text truncate">
                @{post.author.username}
              </span>
              {post.author.is_verified && (
                <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable full post media (mobile) + caption + comments */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
            {/* Mobile full post media so the entire post is visible */}
            <div className="md:hidden relative -mx-4 -mt-3 bg-black flex items-center justify-center overflow-hidden">
              {activeMedia.type === 'video' ? (
                <video
                  src={activeMedia.url}
                  controls
                  playsInline
                  className="w-full max-h-[52dvh] object-contain bg-black"
                />
              ) : (
                <img
                  src={activeMedia.url}
                  alt={post.caption || 'Публикация'}
                  className="w-full max-h-[52dvh] object-contain bg-black"
                />
              )}
              {mediaList.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Предыдущий слайд"
                    onClick={() => setSlideIdx((i) => (i > 0 ? i - 1 : mediaList.length - 1))}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Следующий слайд"
                    onClick={() => setSlideIdx((i) => (i < mediaList.length - 1 ? i + 1 : 0))}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex gap-1.5 px-2 py-1 rounded-full bg-black/45">
                    {mediaList.map((_, i) => (
                      <span
                        key={i}
                        className={`w-1.5 h-1.5 rounded-full ${
                          i === slideIdx ? 'bg-white' : 'bg-white/40'
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {post.caption && (
              <div className="flex items-start gap-2.5 pb-3 border-b border-tg-border/60">
                <img
                  src={post.author.avatar_url}
                  alt=""
                  className="w-7 h-7 rounded-full object-cover shrink-0 mt-0.5"
                />
                <div className="text-[13px] min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProfile(post.author.username);
                    }}
                    className="font-semibold text-tg-text hover:opacity-80 mr-1.5"
                  >
                    {post.author.username}
                  </button>
                  <span className="text-tg-text/95">{post.caption}</span>
                  <div className="text-[11px] text-tg-subtle mt-0.5">
                    {formatRelative(post.created_at)}
                  </div>
                </div>
              </div>
            )}
            {renderCommentsList()}
          </div>

          <div className="px-4 pb-3 shrink-0">{renderForm()}</div>
        </div>
      </div>
    </div>
  );
};

/* ==================== SHARE POST TO CHAT (WITH PREVIEW, NOTE, MULTI-SEND & LINK) ==================== */
export const SharePostModal: React.FC<{
  post: Post;
  chats: Chat[];
  onClose: () => void;
  onSent: (chatTitle: string) => void;
  onToast: (m: string) => void;
}> = ({ post, chats, onClose, onSent, onToast }) => {
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [sentIds, setSentIds] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);

  const sendable = chats.filter((c) => !(c.type === 'channel' && !['owner', 'admin'].includes(c.role)));
  const sq = query.trim().toLowerCase();
  const filteredSendable = sq
    ? sendable.filter(
        (c) =>
          (c.title || '').toLowerCase().includes(sq) ||
          (c.other_user?.username || '').toLowerCase().includes(sq)
      )
    : sendable;

  const shareUrl = `${window.location.origin}/post/${post.id}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onToast('Ссылка скопирована');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Не удалось скопировать ссылку');
    }
  };

  const nativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Публикация @${post.author.username} в Quki`,
          text: post.caption || `Посмотри пост @${post.author.username} в Quki`,
          url: shareUrl,
        });
      } catch {}
      return;
    }
    await copyLink();
  };

  const sendTo = async (c: Chat) => {
    if (busyId !== null || sentIds.has(c.id)) return;
    setBusyId(c.id);
    const fd = new FormData();
    fd.append('kind', 'shared_post');
    fd.append('shared_post_id', String(post.id));
    fd.append('text', note.trim());
    try {
      await api(`/api/chats/${c.id}/messages`, { method: 'POST', body: fd });
      setSentIds((prev) => {
        const next = new Set(prev);
        next.add(c.id);
        return next;
      });
      onSent(c.title);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModalShell title="Поделиться" onClose={onClose} zIndex="z-[55]">
      {/* Post preview */}
      <div className="flex items-center gap-3 p-2.5 rounded-2xl glass-card">
        <div className="w-12 h-12 rounded-xl overflow-hidden bg-black shrink-0">
          {post.media_type === 'video' ? (
            <video
              src={post.media_url}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover"
            />
          ) : (
            <img src={post.media_url} alt="" className="w-full h-full object-cover" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-tg-text truncate">
            @{post.author.username}
          </div>
          <div className="text-[12px] text-tg-muted truncate">
            {post.caption || 'Публикация в Quki'}
          </div>
        </div>
      </div>

      {/* Quick share actions (show native share only when supported by browser) */}
      <div className={typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1'}>
        <button
          type="button"
          onClick={copyLink}
          className="h-9 px-3 rounded-xl glass-btn hover:bg-tg-hover text-[12.5px] font-medium text-tg-text flex items-center justify-center gap-1.5 transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Link2 className="w-3.5 h-3.5 text-tg-muted" />}
          <span>{copied ? 'Скопировано' : 'Копировать ссылку'}</span>
        </button>
        {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <button
            type="button"
            onClick={nativeShare}
            className="h-9 px-3 rounded-xl glass-btn hover:bg-tg-hover text-[12.5px] font-medium text-tg-text flex items-center justify-center gap-1.5 transition-colors"
          >
            <Share2 className="w-3.5 h-3.5 text-tg-muted" />
            <span>Другие приложения</span>
          </button>
        )}
      </div>

      {sendable.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-tg-muted">Нет доступных чатов</div>
      ) : (
        <>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Добавить сообщение..."
            maxLength={280}
            className="w-full h-9 px-3 rounded-xl glass-input text-[13px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
          />

          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Поиск чата..."
            ariaLabel="Поиск чата для отправки"
          />
          {filteredSendable.length === 0 ? (
            <div className="py-5 text-center text-[13px] text-tg-muted">Ничего не найдено</div>
          ) : (
            <div className="space-y-1 max-h-[240px] overflow-y-auto">
              {filteredSendable.map((c) => {
                const isCustomAv =
                  c.type === 'dm' || (c.avatar_url && !c.avatar_url.includes('quki-logo'));
                const isSent = sentIds.has(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={busyId !== null || isSent}
                    onClick={() => sendTo(c)}
                    className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-tg-hover text-left transition-colors disabled:opacity-80"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isCustomAv ? (
                        <img src={c.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                      ) : (
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 ${
                            c.type === 'channel' ? 'bg-tg-accent/90' : 'bg-emerald-600/90'
                          }`}
                        >
                          {c.type === 'channel' ? <Megaphone className="w-4 h-4" /> : <Users className="w-4 h-4" />}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium text-tg-text truncate">{c.title}</div>
                        <div className="text-[12px] text-tg-muted">
                          {c.type === 'dm' ? 'Личный чат' : c.type === 'group' ? 'Группа' : 'Канал'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`h-7 px-3 rounded-lg text-[12px] font-medium flex items-center gap-1 shrink-0 ${
                        isSent
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'glass-btn text-tg-text'
                      }`}
                    >
                      {isSent ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Отправлено
                        </>
                      ) : busyId === c.id ? (
                        '...'
                      ) : (
                        'Отправить'
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {sentIds.size > 0 && (
            <button
              type="button"
              onClick={onClose}
              className="w-full h-9 rounded-xl glass-btn text-[13px] font-medium text-tg-text hover:bg-tg-hover"
            >
              Готово ({sentIds.size})
            </button>
          )}
        </>
      )}
    </ModalShell>
  );
};

/* ==================== EDIT PROFILE ==================== */
export const EditProfileModal: React.FC<{
  profile: User;
  onClose: () => void;
  onSaved: (user: User) => void;
  onToast: (m: string) => void;
}> = ({ profile, onClose, onSaved, onToast }) => {
  const [username, setUsername] = useState(profile.username);
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio || '');
  const [avFile, setAvFile] = useState<File | null>(null);
  const [avPreview, setAvPreview] = useState(profile.avatar_url);
  const [busy, setBusy] = useState(false);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  const save = async () => {
    if (busy) return;
    const cleanUser = username.trim().replace(/^@/, '').toLowerCase();
    if (cleanUser !== profile.username.toLowerCase() && !/^[a-z][a-z0-9]{4,31}$/.test(cleanUser)) {
      return onToast('Юзернейм: от 5 символов, с английской буквы, только латиница и цифры');
    }
    if (!displayName.trim()) return onToast('Введите имя');
    setBusy(true);
    const fd = new FormData();
    fd.append('username', cleanUser);
    fd.append('display_name', displayName.trim());
    fd.append('bio', bio.trim());
    if (avFile) fd.append('avatar', avFile);
    try {
      const res = await api<{ user: User; token?: string }>('/api/users/me', { method: 'PATCH', body: fd });
      if (res.token) setToken(res.token);
      onToast('Профиль обновлён');
      onClose();
      onSaved(res.user);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Редактировать профиль" onClose={onClose}>
      <div className="flex items-center gap-4">
        <img src={avPreview} alt="" className="w-16 h-16 rounded-full object-cover" />
        <label className="h-8 px-3 rounded-lg glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text flex items-center cursor-pointer">
          Сменить фото
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 20 * 1024 * 1024) return onToast('Файл больше 20 МБ');
              if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
              const nextUrl = URL.createObjectURL(f);
              blobUrlRef.current = nextUrl;
              setAvFile(f);
              setAvPreview(nextUrl);
            }}
          />
        </label>
      </div>
      <div>
        <label className="text-[11.5px] text-tg-muted block mb-1">@username</label>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="username"
          className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
        />
      </div>
      <div>
        <label className="text-[11.5px] text-tg-muted block mb-1">Имя</label>
        <input
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="Имя"
          className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
        />
      </div>
      <div>
        <label className="text-[11.5px] text-tg-muted block mb-1">О себе</label>
        <textarea
          rows={3}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="О себе"
          className="w-full p-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none resize-none"
        />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={save}
        className="w-full h-10 rounded-xl glass-btn-accent hover:brightness-105 font-medium text-[13.5px] disabled:opacity-60"
      >
        Сохранить
      </button>
    </ModalShell>
  );
};

/* ==================== ACTIVITY / NOTIFICATIONS MODAL ==================== */
export const NotificationsModal: React.FC<{
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkAllRead: () => void;
  onOpenProfile: (username: string) => void;
  onOpenChatId: (chatId: number) => void;
  onOpenPostId?: (postId: number) => void;
}> = ({ notifications, onClose, onMarkAllRead, onOpenProfile, onOpenChatId, onOpenPostId }) => {
  const [unreadSnapshot] = useState<Set<number>>(
    () => new Set(notifications.filter((n) => !n.is_read).map((n) => n.id))
  );
  useEffect(() => {
    onMarkAllRead();
  }, []);

  const iconForKind = (kind: string) => {
    if (kind === 'like') return <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />;
    if (kind === 'comment') return <MessageCircle className="w-4 h-4 text-sky-500" />;
    if (kind === 'follow') return <UserPlus className="w-4 h-4 text-emerald-500" />;
    if (kind === 'story_reply') return <Sparkles className="w-4 h-4 text-amber-500" />;
    return <Bell className="w-4 h-4 text-tg-accent" />;
  };

  return (
    <ModalShell title="Уведомления" onClose={onClose}>
      {notifications.length === 0 ? (
        <div className="py-10 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl glass-btn mx-auto flex items-center justify-center text-tg-muted">
            <Bell className="w-5 h-5" />
          </div>
          <div className="text-[13.5px] font-medium text-tg-text">Пока тихо</div>
          <div className="text-[12px] text-tg-muted">Лайки, комментарии и новые подписчики появятся здесь</div>
        </div>
      ) : (
        <div className="space-y-1.5 max-h-[380px] overflow-y-auto">
          {notifications.map((n) => {
            const isUnread = unreadSnapshot.has(n.id);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  onClose();
                  if (n.kind === 'story_reply' && n.entity_id) {
                    onOpenChatId(n.entity_id);
                  } else if ((n.kind === 'like' || n.kind === 'comment') && n.entity_id && onOpenPostId) {
                    onOpenPostId(n.entity_id);
                  } else if (n.actor) {
                    onOpenProfile(n.actor.username);
                  }
                }}
                className={`w-full flex items-center gap-3 p-2.5 rounded-2xl glass-card hover:brightness-105 text-left transition ${
                  isUnread ? 'ring-1 ring-tg-accent/40 bg-tg-accent/10' : ''
                }`}
              >
                <div className="relative shrink-0">
                  <img
                    src={n.actor?.avatar_url || '/assets/quki-logo.png'}
                    alt=""
                    className="w-10 h-10 rounded-full object-cover"
                  />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-tg-sidebar border border-tg-border flex items-center justify-center">
                    {iconForKind(n.kind)}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-tg-text leading-snug">
                    <span className="font-semibold mr-1">{n.actor?.display_name || 'Кто-то'}</span>
                    <span className="text-tg-muted">
                      {n.kind === 'comment'
                        ? `прокомментировал(а): «${n.text}»`
                        : n.kind === 'story_reply'
                        ? `ответил(а) на сторис: «${n.text}»`
                        : n.text}
                    </span>
                  </div>
                  <div className="text-[11px] text-tg-subtle mt-0.5">{formatRelative(n.created_at)}</div>
                </div>
                {isUnread && (
                  <span className="w-2 h-2 rounded-full bg-tg-accent shrink-0" aria-label="Новое" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
};

/* ==================== USER LIST MODAL (FOLLOWERS / FOLLOWING / LIKES) ==================== */
export const UserListModal: React.FC<{
  title: string;
  endpoint: string;
  onClose: () => void;
  onOpenProfile: (username: string) => void;
  onToast: (m: string) => void;
}> = ({ title, endpoint, onClose, onOpenProfile, onToast }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api<{ users: User[] }>(endpoint)
      .then((res) => {
        if (!cancelled) setUsers(res.users || []);
      })
      .catch((err: any) => onToast(err.message))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  const toggleFollow = async (u: User) => {
    try {
      const res = await api<{ following: boolean }>(`/api/users/${u.id}/follow`, { method: 'POST' });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, following: res.following } : x)));
    } catch (err: any) {
      onToast(err.message);
    }
  };

  return (
    <ModalShell title={title} onClose={onClose}>
      {loading ? (
        <div className="py-10 text-center text-[13px] text-tg-muted">Загрузка...</div>
      ) : users.length === 0 ? (
        <div className="py-10 text-center text-[13px] text-tg-muted">Список пока пуст</div>
      ) : (
        <div className="space-y-1.5 max-h-[360px] overflow-y-auto">
          {users.map((u) => (
            <div key={u.id} className="flex items-center justify-between gap-2 p-2 rounded-2xl hover:bg-tg-hover">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(u.username);
                }}
                className="flex items-center gap-2.5 min-w-0 text-left flex-1"
              >
                <img src={u.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-tg-text flex items-center gap-1 truncate">
                    <span className="truncate">{u.display_name}</span>
                    {u.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />}
                  </div>
                  <div className="text-[12px] text-tg-muted truncate">@{u.username}</div>
                </div>
              </button>
              {!u.is_me && (
                <button
                  type="button"
                  onClick={() => toggleFollow(u)}
                  className={`h-8 px-3 rounded-xl text-[12px] font-medium shrink-0 ${
                    u.following ? 'glass-btn text-tg-text' : 'glass-btn-accent'
                  }`}
                >
                  {u.following ? 'Читаю' : 'Подписаться'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
};

/* ==================== EDIT POST MODAL ==================== */
export const EditPostModal: React.FC<{
  post: Post;
  onClose: () => void;
  onSaved: (updated: Post) => void;
  onToast: (m: string) => void;
}> = ({ post, onClose, onSaved, onToast }) => {
  const [caption, setCaption] = useState(post.caption || '');
  const [location, setLocation] = useState(post.location || '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await api<{ post: Post }>(`/api/posts/${post.id}`, {
        method: 'PATCH',
        json: { caption: caption.trim(), location: location.trim() },
      });
      onSaved(res.post);
      onToast('Публикация обновлена');
      onClose();
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Редактировать публикацию" onClose={onClose} maxWidth="max-w-[440px]">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-[12px] font-medium text-tg-muted mb-1">Описание</label>
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            maxLength={2200}
            rows={4}
            placeholder="Добавьте подпись к публикации..."
            className="w-full px-3 py-2.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none resize-none"
          />
          <div className="text-right text-[11px] text-tg-subtle mt-0.5">{caption.length}/2200</div>
        </div>
        <div>
          <label className="block text-[12px] font-medium text-tg-muted mb-1">Локация</label>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            maxLength={80}
            placeholder="Например, Алматы"
            className="w-full h-10 px-3 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
          />
        </div>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium disabled:opacity-50"
          >
            {busy ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ==================== REPORT MODAL ==================== */
const REPORT_REASONS = [
  'Спам или реклама',
  'Оскорбления или травля',
  'Мошенничество',
  'Неприемлемый контент',
  'Нарушение авторских прав',
  'Другое',
];

export const ReportModal: React.FC<{
  targetType: 'user' | 'post' | 'comment' | 'message' | 'story' | 'chat';
  targetId: number;
  targetLabel: string;
  onClose: () => void;
  onToast: (m: string) => void;
}> = ({ targetType, targetId, targetLabel, onClose, onToast }) => {
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api('/api/reports', {
        method: 'POST',
        json: { target_type: targetType, target_id: targetId, reason, details: details.trim() },
      });
      onToast('Жалоба отправлена — спасибо, мы проверим');
      onClose();
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Пожаловаться" onClose={onClose} maxWidth="max-w-[420px]">
      <form onSubmit={submit} className="space-y-3">
        <div className="text-[13px] text-tg-muted flex items-center gap-2">
          <Flag className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="truncate">{targetLabel}</span>
        </div>
        <div className="space-y-1.5">
          {REPORT_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={`w-full px-3 py-2 rounded-xl text-left text-[13.5px] flex items-center justify-between transition-colors ${
                reason === r
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-medium'
                  : 'glass-btn text-tg-text hover:bg-tg-hover'
              }`}
            >
              <span>{r}</span>
              {reason === r && <Check className="w-4 h-4 shrink-0" />}
            </button>
          ))}
        </div>
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Комментарий (необязательно)"
          className="w-full px-3 py-2 rounded-xl glass-input text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none resize-none"
        />
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={busy}
            className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-medium disabled:opacity-50"
          >
            {busy ? 'Отправка...' : 'Отправить'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};

/* ==================== LEGAL MODAL (TERMS & PRIVACY) ==================== */
export const LegalModal: React.FC<{
  onClose: () => void;
}> = ({ onClose }) => (
  <ModalShell title="Условия и конфиденциальность" onClose={onClose} maxWidth="max-w-[520px]">
    <div className="space-y-4 max-h-[65dvh] overflow-y-auto pr-1 text-[13px] leading-relaxed text-tg-text/90">
      <div className="flex items-start gap-2.5 p-3 rounded-2xl glass-card">
        <Shield className="w-4 h-4 text-tg-accent shrink-0 mt-0.5" />
        <p className="text-tg-muted">
          Используя Quki Messenger, вы подтверждаете, что вам исполнилось 13 лет, и соглашаетесь с базовыми правилами безопасности и обработки данных.
        </p>
      </div>

      <section className="space-y-1.5">
        <h3 className="text-[14px] font-semibold text-tg-text">1. Правила сообщества</h3>
        <p className="text-tg-muted">
          В Quki запрещены спам, мошенничество, травля, выдача себя за других лиц, незаконный контент и нарушение авторских прав. При нарушениях контент и аккаунт могут быть ограничены по жалобам пользователей.
        </p>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-[14px] font-semibold text-tg-text">2. Какие данные хранятся</h3>
        <p className="text-tg-muted">
          Мы храним только данные, необходимые для работы сервиса: профиль (@username, имя, фото, био), контакты для входа и восстановления (почта/телефон), ваши сообщения, публикации, сторис, заметки, подписки и активные сессии.
        </p>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-[14px] font-semibold text-tg-text">3. Приватность и контроль</h3>
        <p className="text-tg-muted">
          Вы сами управляете видимостью статуса, сообщений, звонков, групп и сторис в разделе «Настройки → Конфиденциальность», можете завершить любые активные сессии, заблокировать пользователей и полностью удалить свой аккаунт вместе с данными.
        </p>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-[14px] font-semibold text-tg-text">4. Ответственность</h3>
        <p className="text-tg-muted">
          Сервис предоставляется «как есть». Не передавайте пароли и коды подтверждения третьим лицам. Секретные фото (1×) удаляются с сервера после просмотра и закрытия.
        </p>
      </section>

      <div className="pt-2 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-5 rounded-xl glass-btn-accent text-[13px] font-medium"
        >
          Понятно
        </button>
      </div>
    </div>
  </ModalShell>
);
