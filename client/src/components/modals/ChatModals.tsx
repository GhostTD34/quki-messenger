import React, { useState } from 'react';
import { BadgeCheck, Bookmark, Check, Megaphone, Trash2, Users } from 'lucide-react';
import { SearchInput, SegmentedTabs, Switch } from '../ui';
import { api } from '../../lib/api';
import type { Chat, Message, User } from '../../types';
import { ModalShell } from './ModalShell';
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
            chat.type === 'channel' ? 'bg-tg-accent/90' : 'bg-emerald-600/90'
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
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const sendable = chats.filter((c) => !(c.type === 'channel' && !['owner', 'admin'].includes(c.role)));
  const fq = query.trim().toLowerCase();
  const filteredSendable = fq
    ? sendable.filter(
        (c) =>
          (c.title || '').toLowerCase().includes(fq) ||
          (c.other_user?.username || '').toLowerCase().includes(fq)
      )
    : sendable;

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
        <>
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Поиск чата..."
            ariaLabel="Поиск чата для пересылки"
          />
          {filteredSendable.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-tg-muted">Ничего не найдено</div>
          ) : (
            <div className="space-y-1 max-h-[300px] overflow-y-auto">
              {filteredSendable.map((c) => {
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
                    <span className="h-7 px-3 rounded-lg glass-btn text-[12px] font-medium text-tg-text flex items-center shrink-0">
                      {busyId === c.id ? '...' : 'Переслать'}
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

/* ==================== NEW CHAT / GROUP / CHANNEL ==================== */
export const NewChatModal: React.FC<{
  me: User;
  users: User[];
  onClose: () => void;
  onOpenSaved?: () => void;
  onOpenChat: (chatId: number) => void;
  onToast: (m: string) => void;
}> = ({ me, users, onClose, onOpenSaved, onOpenChat, onToast }) => {
  const [mode, setMode] = useState<'dm' | 'group' | 'channel'>('dm');
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [linkProfile, setLinkProfile] = useState(true);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const others = users.filter((u) => u.id !== me.id);
  const nq = query.trim().toLowerCase();
  const filteredOthers = nq
    ? others.filter(
        (u) =>
          (u.display_name || '').toLowerCase().includes(nq) ||
          (u.username || '').toLowerCase().includes(nq)
      )
    : others;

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
      <SegmentedTabs
        fullWidth
        size="sm"
        value={mode}
        onChange={setMode}
        options={[
          { id: 'dm', label: 'Личный' },
          { id: 'group', label: 'Группа' },
          { id: 'channel', label: 'Канал' },
        ]}
      />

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
            <div className="flex items-center justify-between gap-3 py-1 px-0.5 text-[13px] text-tg-text">
              <span>Показать вкладку канала в моём профиле</span>
              <Switch
                checked={linkProfile}
                onToggle={() => setLinkProfile((v) => !v)}
                ariaLabel="Показать вкладку канала в моём профиле"
              />
            </div>
          )}
        </div>
      )}

      {others.length > 0 && (
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Поиск по имени или @username..."
          ariaLabel="Поиск пользователей"
        />
      )}

      <div className="space-y-1 max-h-[240px] overflow-y-auto">
        {mode === 'dm' && !query.trim() && onOpenSaved && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onClose();
              onOpenSaved();
            }}
            className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-tg-hover transition-colors text-left"
          >
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0">
              <Bookmark className="w-4 h-4 fill-white" />
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-tg-text">Избранное</div>
              <div className="text-[12px] text-tg-muted">Сохранённые сообщения и заметки</div>
            </div>
          </button>
        )}
        {filteredOthers.length === 0 ? (
          <div className="py-6 text-center text-[13px] text-tg-muted">Никого не найдено</div>
        ) : (
        filteredOthers.map((u) => {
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
        })
        )}
      </div>

      {mode !== 'dm' && (
        <button
          type="button"
          disabled={busy || !title.trim()}
          onClick={createGroup}
          className="w-full h-10 rounded-xl glass-btn-accent hover:brightness-105 font-medium text-[13.5px] disabled:opacity-50"
        >
          Создать
        </button>
      )}
    </ModalShell>
  );
};

