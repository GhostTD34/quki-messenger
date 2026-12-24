import React, { useState } from 'react';
import { BadgeCheck, Bookmark, Check, LogOut, Megaphone, Pencil, Trash2, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { SearchInput, SegmentedTabs, Switch } from '../ui';
import { api } from '../../lib/api';
import type { Chat, Message, User } from '../../types';
import { ConfirmModal, ModalShell } from './ModalShell';
/* ==================== GROUP / CHANNEL INFO MODAL ==================== */
export const GroupInfoModal: React.FC<{
  me: User;
  chat: Chat;
  users?: User[];
  onClose: () => void;
  onOpenProfile: (username: string) => void;
  onRefreshChats: () => void;
  onLeftChat?: (chatId: number) => void;
  onToast: (m: string) => void;
}> = ({ me, chat, users = [], onClose, onOpenProfile, onRefreshChats, onLeftChat, onToast }) => {
  const isChannel = chat.type === 'channel';
  const isOwner = chat.role === 'owner';
  const canManage = chat.role === 'owner' || chat.role === 'admin';
  const isLinked = chat.linked_user_id === me.id;

  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title || '');
  const [description, setDescription] = useState(chat.description || '');
  const [savingMeta, setSavingMeta] = useState(false);

  const [addingOpen, setAddingOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [busyUid, setBusyUid] = useState<number | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const memberIds = new Set(chat.members.map((m) => m.id));
  const candidates = users
    .filter((u) => !memberIds.has(u.id))
    .filter((u) => {
      const q = addQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        (u.display_name || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q)
      );
    });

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

  const saveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return onToast('Введите название');
    setSavingMeta(true);
    try {
      await api(`/api/chats/${chat.id}`, {
        method: 'PATCH',
        json: { title: cleanTitle, description: description.trim() },
      });
      setEditing(false);
      onRefreshChats();
      onToast(isChannel ? 'Канал обновлён' : 'Группа обновлена');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setSavingMeta(false);
    }
  };

  const addMember = async (u: User) => {
    if (busyUid !== null) return;
    setBusyUid(u.id);
    try {
      await api(`/api/chats/${chat.id}/members`, {
        method: 'POST',
        json: { user_id: u.id },
      });
      onRefreshChats();
      onToast(`@${u.username} добавлен(а)`);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusyUid(null);
    }
  };

  const removeMember = async (m: User) => {
    if (busyUid !== null) return;
    setBusyUid(m.id);
    try {
      await api(`/api/chats/${chat.id}/members/${m.id}`, { method: 'DELETE' });
      onRefreshChats();
      onToast(`@${m.username} удалён(а)`);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setBusyUid(null);
    }
  };

  const handleLeave = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await api(`/api/chats/${chat.id}/leave`, { method: 'POST' });
      setLeaveConfirmOpen(false);
      onClose();
      onLeftChat?.(chat.id);
      onToast(isChannel ? 'Вы отписались от канала' : 'Вы покинули группу');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setLeaving(false);
    }
  };

  return (
    <ModalShell title={isChannel ? 'О канале' : 'О группе'} onClose={onClose}>
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-tg-border">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-12 h-12 rounded-full flex items-center justify-center text-white shrink-0 ${
              isChannel ? 'bg-tg-accent/90' : 'bg-emerald-600/90'
            }`}
          >
            {isChannel ? <Megaphone className="w-5 h-5" /> : <Users className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-tg-text truncate">{chat.title}</div>
            <div className="text-[12.5px] text-tg-muted">
              {isChannel
                ? `${chat.members_count} подписчиков`
                : `${chat.members_count} участников`}
            </div>
          </div>
        </div>
        {canManage && !editing && (
          <button
            type="button"
            onClick={() => {
              setTitle(chat.title || '');
              setDescription(chat.description || '');
              setEditing(true);
            }}
            aria-label="Редактировать"
            title="Редактировать название и описание"
            className="w-9 h-9 rounded-xl glass-btn hover:bg-tg-hover flex items-center justify-center text-tg-muted hover:text-tg-text shrink-0"
          >
            <Pencil className="w-4 h-4" />
          </button>
        )}
      </div>

      {editing ? (
        <form onSubmit={saveMeta} className="space-y-2.5 p-3 rounded-2xl glass-card">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={60}
            placeholder="Название"
            className="w-full h-9 px-3 rounded-xl glass-input text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={200}
            rows={2}
            placeholder="Описание (необязательно)"
            className="w-full px-3 py-2 rounded-xl glass-input text-[13px] text-tg-text placeholder:text-tg-subtle focus:outline-none resize-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-8 px-3 rounded-xl glass-btn text-[12.5px] font-medium text-tg-text"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={savingMeta || !title.trim()}
              className="h-8 px-3 rounded-xl glass-btn-accent text-[12.5px] font-medium disabled:opacity-50"
            >
              {savingMeta ? 'Сохранение...' : 'Сохранить'}
            </button>
          </div>
        </form>
      ) : (
        chat.description && (
          <p className="text-[13.5px] text-tg-text/90 leading-snug">{chat.description}</p>
        )
      )}

      {isChannel && isOwner && (
        <button
          type="button"
          onClick={toggleLink}
          className="w-full h-9 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text"
        >
          {isLinked ? 'Отвязать канал от профиля' : 'Показать канал в моём профиле'}
        </button>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="text-[11.5px] font-medium uppercase tracking-wider text-tg-muted">
            Участники ({chat.members.length})
          </div>
          {canManage && users.length > 0 && (
            <button
              type="button"
              onClick={() => setAddingOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-tg-accent hover:underline"
            >
              {addingOpen ? <X className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>{addingOpen ? 'Закрыть' : 'Добавить'}</span>
            </button>
          )}
        </div>

        {addingOpen && (
          <div className="p-2.5 rounded-2xl glass-card space-y-2">
            <SearchInput
              value={addQuery}
              onChange={setAddQuery}
              placeholder="Найти пользователя..."
              ariaLabel="Поиск пользователя для добавления"
            />
            {candidates.length === 0 ? (
              <div className="py-3 text-center text-[12px] text-tg-muted">Нет доступных пользователей</div>
            ) : (
              <div className="max-h-[150px] overflow-y-auto space-y-1">
                {candidates.slice(0, 20).map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-tg-hover">
                    <div className="flex items-center gap-2 min-w-0">
                      <img src={u.avatar_url} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-tg-text truncate">{u.display_name}</div>
                        <div className="text-[11px] text-tg-muted truncate">@{u.username}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyUid === u.id}
                      onClick={() => addMember(u)}
                      className="h-7 px-2.5 rounded-lg bg-tg-accent/15 text-tg-accent text-[11.5px] font-medium shrink-0 disabled:opacity-50"
                    >
                      {busyUid === u.id ? '...' : 'Добавить'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1 max-h-[220px] overflow-y-auto">
          {chat.members.map((m) => (
            <div
              key={m.id}
              className="flex items-center gap-2 p-2 rounded-xl hover:bg-tg-hover transition-colors"
            >
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(m.username);
                }}
                className="flex-1 flex items-center gap-2.5 min-w-0 text-left"
              >
                <img src={m.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-tg-text flex items-center gap-1 truncate">
                    <span className="truncate">{m.display_name}</span>
                    {m.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />}
                  </div>
                  <div className="text-[12px] text-tg-muted truncate">@{m.username}</div>
                </div>
              </button>
              {canManage && m.id !== me.id && (
                <button
                  type="button"
                  disabled={busyUid === m.id}
                  onClick={() => removeMember(m)}
                  aria-label={`Удалить @${m.username}`}
                  title="Удалить из чата"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-tg-muted hover:text-rose-500 hover:bg-rose-500/10 shrink-0 disabled:opacity-50"
                >
                  <UserMinus className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setLeaveConfirmOpen(true)}
        className="w-full h-9 rounded-xl bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[13px] font-medium flex items-center justify-center gap-2 transition-colors"
      >
        <LogOut className="w-4 h-4" />
        <span>{isChannel ? 'Отписаться от канала' : 'Покинуть группу'}</span>
      </button>

      <ConfirmModal
        open={leaveConfirmOpen}
        title={isChannel ? 'Отписаться от канала?' : 'Покинуть группу?'}
        description={`Вы действительно хотите ${isChannel ? 'отписаться от канала' : 'выйти из группы'} «${chat.title}»?`}
        confirmLabel={isChannel ? 'Отписаться' : 'Покинуть'}
        cancelLabel="Отмена"
        danger
        onCancel={() => setLeaveConfirmOpen(false)}
        onConfirm={handleLeave}
      />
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

