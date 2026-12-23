import React, { useEffect, useId, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Check,
  Clapperboard,
  Heart,
  Image as ImageIcon,
  Megaphone,
  MessageCircle,
  MessageSquarePlus,
  Send,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative } from '../lib/format';
import type { Chat, Message, Note, NotificationItem, Post, PostComment, User } from '../types';

const modalCloseStack: Array<{ id: string; close: () => void }> = [];

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
  drawer?: boolean;
  zIndex?: string;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  onClose,
  children,
  maxWidth = 'max-w-[440px]',
  drawer = false,
  zIndex = 'z-50',
}) => {
  const modalId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const entry = { id: modalId, close: () => closeRef.current() };
    modalCloseStack.push(entry);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const top = modalCloseStack[modalCloseStack.length - 1];
      if (top && top.id === modalId) {
        e.stopImmediatePropagation();
        top.close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const idx = modalCloseStack.findIndex((m) => m.id === modalId);
      if (idx >= 0) modalCloseStack.splice(idx, 1);
    };
  }, [modalId]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`fixed inset-0 ${zIndex} flex justify-center ${
        drawer
          ? 'bg-black/30 backdrop-blur-sm items-end p-0 sm:px-4'
          : 'bg-black/55 backdrop-blur-md items-end sm:items-center p-0 sm:p-4'
      }`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`w-full ${maxWidth} ${
          drawer ? 'max-h-[62dvh] rounded-t-3xl' : 'max-h-[90dvh] rounded-t-3xl sm:rounded-3xl'
        } glass-modal flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]`}
      >
        <div className="h-12 px-4 border-b border-black/5 dark:border-white/10 flex items-center justify-between shrink-0">
          <span className="text-[15px] font-semibold text-tg-text truncate">{title}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 flex-1 min-h-0 overflow-y-auto space-y-3">{children}</div>
      </div>
    </div>
  );
};

/* ==================== REUSABLE CONFIRM MODAL ==================== */
export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <ModalShell title={title} onClose={onCancel} maxWidth="max-w-[380px]">
      <p className="text-[13.5px] text-tg-muted leading-relaxed">{description}</p>
      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text hover:brightness-105"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`h-9 px-4 rounded-xl text-[13px] font-semibold transition ${
            danger
              ? 'bg-rose-600 hover:bg-rose-500 text-white'
              : 'glass-btn-accent hover:brightness-105'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
};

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
  const [cfIds, setCfIds] = useState<Set<number>>(
    () => new Set(users.filter((u) => u.is_close_friend).map((u) => u.id))
  );
  const others = users.filter((u) => u.id !== me.id);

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
      <div className="space-y-1 max-h-[300px] overflow-y-auto">
        {others.map((u) => {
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

/* ==================== GROUP / CHANNEL INFO MODAL ==================== */
export const GroupInfoModal: React.FC<{
  me: User;
  chat: Chat;
  onClose: () => void;
  onOpenProfile: (username: string) => void;
  onRefreshChats: () => void;
  onToast: (m: string) => void;
}> = ({ me, chat, onClose, onOpenProfile, onRefreshChats, onToast }) => {
  const isOwner = chat.type === 'channel' && chat.role === 'owner';
  const isLinked = chat.linked_user_id === me.id;

  const toggleLink = async () => {
    try {
      const res = await api<{ linked: boolean }>(`/api/chats/${chat.id}/link-profile`, {
        method: 'POST',
      });
      onRefreshChats();
      onToast(res.linked ? 'Канал привязан к вашему профилю' : 'Канал отвязан от профиля');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  return (
    <ModalShell title={chat.type === 'channel' ? 'О канале' : 'О группе'} onClose={onClose}>
      <div className="flex items-center gap-3.5 pb-2 border-b border-tg-border">
        <div
          className={`w-12 h-12 rounded-full flex items-center justify-center text-white shrink-0 ${
            chat.type === 'channel' ? 'bg-[#2B5278]' : 'bg-[#3A4D3F]'
          }`}
        >
          {chat.type === 'channel' ? <Megaphone className="w-5 h-5" /> : <Users className="w-5 h-5" />}
        </div>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-tg-text truncate">{chat.title}</div>
          <div className="text-[12.5px] text-tg-muted">
            {chat.type === 'channel'
              ? `${chat.members_count} подписчиков`
              : `${chat.members_count} участников`}
          </div>
        </div>
      </div>

      {chat.description && (
        <p className="text-[13.5px] text-tg-text/90 leading-snug">{chat.description}</p>
      )}

      {isOwner && (
        <button
          type="button"
          onClick={toggleLink}
          className="w-full h-9 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text"
        >
          {isLinked ? 'Отвязать канал от профиля' : 'Показать канал в моём профиле'}
        </button>
      )}

      <div className="space-y-1 max-h-[240px] overflow-y-auto">
        <div className="text-[11.5px] font-medium uppercase tracking-wider text-tg-muted mb-1">
          Участники
        </div>
        {chat.members.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile(m.username);
            }}
            className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-tg-hover text-left transition-colors"
          >
            <img src={m.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-tg-text flex items-center gap-1 truncate">
                <span className="truncate">{m.display_name}</span>
                {m.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />}
              </div>
              <div className="text-[12px] text-tg-muted">@{m.username}</div>
            </div>
          </button>
        ))}
      </div>
    </ModalShell>
  );
};

/* ==================== FORWARD MESSAGE MODAL ==================== */
export const ForwardMessageModal: React.FC<{
  message: Message;
  chats: Chat[];
  onClose: () => void;
  onForwarded: (chatTitle: string) => void;
  onToast: (m: string) => void;
}> = ({ message, chats, onClose, onForwarded, onToast }) => {
  const [busyId, setBusyId] = useState<number | null>(null);
  const sendable = chats.filter((c) => !(c.type === 'channel' && !['owner', 'admin'].includes(c.role)));

  const forwardTo = async (c: Chat) => {
    if (busyId !== null) return;
    setBusyId(c.id);
    try {
      await api(`/api/messages/${message.id}/forward`, {
        method: 'POST',
        json: { target_chat_id: c.id },
      });
      onClose();
      onForwarded(c.title);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModalShell title="Переслать сообщение" onClose={onClose}>
      {sendable.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-tg-muted">Нет доступных чатов</div>
      ) : (
        <div className="space-y-1 max-h-[300px] overflow-y-auto">
          {sendable.map((c) => {
            const isCustomAv =
              c.type === 'dm' || (c.avatar_url && !c.avatar_url.includes('quki-logo'));
            return (
              <button
                key={c.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => forwardTo(c)}
                className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-tg-hover text-left transition-colors disabled:opacity-60"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isCustomAv ? (
                    <img src={c.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                  ) : (
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 ${
                        c.type === 'channel' ? 'bg-[#2B5278]' : 'bg-[#3A4D3F]'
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
                <span className="h-7 px-3 rounded-lg glass-btn-accent text-[12px] font-medium flex items-center">
                  {busyId === c.id ? '...' : 'Переслать'}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
};

/* ==================== NEW CHAT / GROUP / CHANNEL ==================== */
export const NewChatModal: React.FC<{
  me: User;
  users: User[];
  onClose: () => void;
  onOpenChat: (chatId: number) => void;
  onToast: (m: string) => void;
}> = ({ me, users, onClose, onOpenChat, onToast }) => {
  const [mode, setMode] = useState<'dm' | 'group' | 'channel'>('dm');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [linkProfile, setLinkProfile] = useState(true);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const others = users.filter((u) => u.id !== me.id);

  const startDm = async (uid: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api<{ chat: Chat }>('/api/chats/dm', { method: 'POST', json: { user_id: uid } });
      onClose();
      onOpenChat(res.chat.id);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  const createGroup = async () => {
    if (busy) return;
    if (!title.trim()) return onToast('Введите название');
    setBusy(true);
    try {
      const res = await api<{ chat: Chat }>('/api/chats/group', {
        method: 'POST',
        json: {
          type: mode,
          title: title.trim(),
          description: desc.trim(),
          member_ids: picked,
          link_to_profile: mode === 'channel' && linkProfile,
        },
      });
      onClose();
      onOpenChat(res.chat.id);
      onToast(mode === 'channel' ? 'Канал создан' : 'Группа создана');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Новый чат" onClose={onClose}>
      <div className="grid grid-cols-3 border-b border-tg-border -mt-1">
        {(
          [
            ['dm', 'Личный'],
            ['group', 'Группа'],
            ['channel', 'Канал'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMode(id)}
            className={`pb-2.5 text-[13px] font-medium border-b-2 transition-colors ${
              mode === id ? 'border-tg-accent text-tg-accent' : 'border-transparent text-tg-muted'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode !== 'dm' && (
        <div className="space-y-2.5">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={mode === 'channel' ? 'Название канала' : 'Название группы'}
            className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
          />
          <input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Описание (необязательно)"
            className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
          />
          {mode === 'channel' && (
            <label className="flex items-center gap-2 text-[13px] text-tg-text cursor-pointer">
              <input
                type="checkbox"
                checked={linkProfile}
                onChange={(e) => setLinkProfile(e.target.checked)}
                className="accent-tg-accent"
              />
              <span>Показать вкладку канала в моём профиле</span>
            </label>
          )}
        </div>
      )}

      <div className="space-y-1 max-h-[240px] overflow-y-auto">
        {others.map((u) => {
          const isPicked = picked.includes(u.id);
          return (
            <button
              key={u.id}
              type="button"
              disabled={busy}
              onClick={() => {
                if (mode === 'dm') startDm(u.id);
                else
                  setPicked((prev) =>
                    prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                  );
              }}
              className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-tg-hover transition-colors text-left disabled:opacity-60"
            >
              <div className="flex items-center gap-2.5">
                <img src={u.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                <div>
                  <div className="text-[13.5px] font-medium text-tg-text flex items-center gap-1">
                    {u.display_name}
                    {u.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent" />}
                  </div>
                  <div className="text-[12px] text-tg-muted">@{u.username}</div>
                </div>
              </div>
              {mode !== 'dm' && (
                <div
                  className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    isPicked ? 'bg-tg-accent border-tg-accent text-white' : 'border-tg-border'
                  }`}
                >
                  {isPicked && <Check className="w-3 h-3" />}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {mode !== 'dm' && (
        <button
          type="button"
          disabled={busy}
          onClick={createGroup}
          className="w-full h-10 rounded-xl glass-btn-accent hover:brightness-105 font-medium text-[13.5px] disabled:opacity-60"
        >
          Создать
        </button>
      )}
    </ModalShell>
  );
};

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
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="text-tg-muted">Дублировать в канал:</span>
          <select
            value={crosspostChannelId}
            onChange={(e) => setCrosspostChannelId(e.target.value)}
            className="h-9 px-2.5 rounded-lg glass-input text-tg-text focus:outline-none"
          >
            <option value="">Не дублировать</option>
            {ownedChannels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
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
      <button
        type="button"
        onClick={() => setCloseFriendsOnly((v) => !v)}
        className={`w-full h-10 px-3 rounded-xl border flex items-center justify-between text-[13px] font-medium transition-colors ${
          closeFriendsOnly
            ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-600 dark:text-emerald-400'
            : 'glass-btn text-tg-muted'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <Star className={`w-4 h-4 ${closeFriendsOnly ? 'fill-current' : ''}`} />
          Только для близких друзей
        </span>
        <span>{closeFriendsOnly ? 'Вкл' : 'Выкл'}</span>
      </button>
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
      <button
        type="button"
        onClick={() => setCfOnly((v) => !v)}
        className={`w-full h-9 px-3 rounded-xl border flex items-center justify-between text-[12.5px] font-medium transition-colors ${
          cfOnly
            ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-600 dark:text-emerald-400'
            : 'glass-btn text-tg-muted'
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <Star className={`w-3.5 h-3.5 ${cfOnly ? 'fill-current' : ''}`} />
          Только близким друзьям
        </span>
        <span>{cfOnly ? 'Вкл' : 'Выкл'}</span>
      </button>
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
            className="h-10 px-4 rounded-xl glass-btn text-[13.5px] text-tg-muted hover:text-tg-text disabled:opacity-60"
          >
            Удалить
          </button>
        )}
      </div>
    </ModalShell>
  );
};

/* ==================== COMMENTS MODAL / NON-BLOCKING QUKIS DRAWER ==================== */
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

  return (
    <ModalShell title="Комментарии" onClose={onClose} drawer={drawer} zIndex="z-[55]">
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

      <form onSubmit={submit} className="flex items-center gap-2 pt-2 border-t border-black/5 dark:border-white/10">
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
    </ModalShell>
  );
};

/* ==================== SHARE POST TO CHAT ==================== */
export const SharePostModal: React.FC<{
  post: Post;
  chats: Chat[];
  onClose: () => void;
  onSent: (chatTitle: string) => void;
  onToast: (m: string) => void;
}> = ({ post, chats, onClose, onSent, onToast }) => {
  const [busyId, setBusyId] = useState<number | null>(null);
  const sendable = chats.filter((c) => !(c.type === 'channel' && !['owner', 'admin'].includes(c.role)));

  const sendTo = async (c: Chat) => {
    if (busyId !== null) return;
    setBusyId(c.id);
    const fd = new FormData();
    fd.append('kind', 'shared_post');
    fd.append('shared_post_id', String(post.id));
    fd.append('text', '');
    try {
      await api(`/api/chats/${c.id}/messages`, { method: 'POST', body: fd });
      onClose();
      onSent(c.title);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModalShell title="Отправить в чат" onClose={onClose} zIndex="z-[55]">
      {sendable.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-tg-muted">Нет доступных чатов</div>
      ) : (
        <div className="space-y-1 max-h-[300px] overflow-y-auto">
          {sendable.map((c) => {
            const isCustomAv =
              c.type === 'dm' || (c.avatar_url && !c.avatar_url.includes('quki-logo'));
            return (
              <button
                key={c.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => sendTo(c)}
                className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-tg-hover text-left transition-colors disabled:opacity-60"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isCustomAv ? (
                    <img src={c.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                  ) : (
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 ${
                        c.type === 'channel' ? 'bg-[#2B5278]' : 'bg-[#3A4D3F]'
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
                <span className="h-7 px-3 rounded-lg glass-btn-accent text-[12px] font-medium flex items-center">
                  {busyId === c.id ? '...' : 'Отправить'}
                </span>
              </button>
            );
          })}
        </div>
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
      const res = await api<{ user: User }>('/api/users/me', { method: 'PATCH', body: fd });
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
}> = ({ notifications, onClose, onMarkAllRead, onOpenProfile, onOpenChatId }) => {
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
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                onClose();
                if (n.kind === 'story_reply' && n.entity_id) {
                  onOpenChatId(n.entity_id);
                } else if (n.actor) {
                  onOpenProfile(n.actor.username);
                }
              }}
              className="w-full flex items-center gap-3 p-2.5 rounded-2xl glass-card hover:brightness-105 text-left transition"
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
            </button>
          ))}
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
