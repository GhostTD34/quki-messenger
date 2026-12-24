import React from 'react';
import {
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  CheckCheck,
  Megaphone,
  MessageCirclePlus,
  Pin,
  SquarePen,
  Users,
  VolumeX,
} from 'lucide-react';
import type { Chat, ChatFolder, MainTab, User } from '../types';
import { formatTime, messagePreview } from '../lib/format';
import { SearchInput, SegmentedTabs } from './ui';

interface Props {
  me: User;
  chats: Chat[];
  activeChatId: number | null;
  activeTab: MainTab;
  folder: ChatFolder;
  search: string;
  onlineUsers: Set<number>;
  typingByChat: Record<number, Record<number, string>>;
  draftsByChat: Record<number, string>;
  unreadNotifs: number;
  onSelectChat: (id: number) => void;
  onOpenNotifications: () => void;
  onOpenSaved: () => void;
  onFolderChange: (f: ChatFolder) => void;
  onSearchChange: (q: string) => void;
  onNewChat: () => void;
}

const FOLDERS: Array<{ id: ChatFolder; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'dm', label: 'Личные' },
  { id: 'group', label: 'Группы' },
  { id: 'channel', label: 'Каналы' },
];

export const ChatSidebar = React.memo<Props>(({
  me,
  chats,
  activeChatId,
  activeTab,
  folder,
  search,
  onlineUsers,
  typingByChat,
  draftsByChat,
  unreadNotifs,
  onSelectChat,
  onOpenNotifications,
  onOpenSaved,
  onFolderChange,
  onSearchChange,
  onNewChat,
}) => {
  const unreadByFolder = (f: ChatFolder) =>
    chats
      .filter((c) => f === 'all' || c.type === f)
      .reduce((acc, c) => acc + (c.unread_count || 0), 0);

  const filtered = chats.filter((c) => {
    if (folder !== 'all' && c.type !== folder) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (c.title || '').toLowerCase().includes(q) ||
        (c.other_user?.username || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <aside className="w-full md:w-[340px] lg:w-[360px] shrink-0 h-full glass-sidebar flex flex-col relative select-none">
      {/* Clean Telegram Top Bar: Search + Mobile Bell + Saved Messages + New Chat */}
      <div className="pt-[env(safe-area-inset-top)] shrink-0">
        <div className="h-[56px] px-3 flex items-center gap-1.5">
          <SearchInput
            id="quki-chat-search"
            value={search}
            onChange={onSearchChange}
            placeholder="Поиск чатов"
            ariaLabel="Поиск чатов"
            className="flex-1 min-w-0"
          />

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Уведомления"
            title="Уведомления"
            className="md:hidden relative w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors shrink-0"
          >
            <Bell className="w-[18px] h-[18px]" />
            {unreadNotifs > 0 && (
              <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold flex items-center justify-center">
                {unreadNotifs > 99 ? '99+' : unreadNotifs}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onNewChat}
            aria-label="Новый чат"
            title="Новый чат / Группа / Канал"
            className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors shrink-0"
          >
            <SquarePen className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>

      {/* Unified Folder Segmented Tabs */}
      <div className="px-2.5 pb-2 border-b border-tg-border/60 shrink-0">
        <SegmentedTabs
          size="sm"
          fullWidth
          value={folder}
          onChange={onFolderChange}
          options={FOLDERS.map((f) => ({
            id: f.id,
            label: f.label,
            badge: f.id === 'all' ? 0 : unreadByFolder(f.id),
          }))}
        />
      </div>

      {/* Dense Telegram Chat List */}
      <div className="flex-1 overflow-y-auto px-1.5 py-1.5">
        {filtered.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl glass-btn mx-auto flex items-center justify-center text-tg-muted">
              <MessageCirclePlus className="w-5 h-5" />
            </div>
            <div className="text-[13.5px] font-medium text-tg-text">
              {search.trim() ? 'Ничего не найдено' : 'Чаты не найдены'}
            </div>
            {search.trim() ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="h-8 px-3.5 rounded-xl glass-btn text-[12.5px] font-medium text-tg-text hover:bg-tg-hover"
              >
                Очистить поиск
              </button>
            ) : (
              <button
                type="button"
                onClick={onNewChat}
                className="h-8 px-3.5 rounded-xl glass-btn-accent text-[12.5px] font-medium"
              >
                Начать диалог
              </button>
            )}
          </div>
        ) : (
          filtered.map((chat) => {
            const isSelected = activeTab === 'chats' && activeChatId === chat.id;
            const isOnline =
              chat.type === 'dm' && !chat.is_saved && chat.other_user && onlineUsers.has(chat.other_user.id);
            const typingNames = Object.values(typingByChat[chat.id] || {});
            const last = chat.last_message;
            const isOutLast = last && last.sender_id === me.id;
            const draft = draftsByChat[chat.id];

            // Distinct visual avatar for Saved Messages / group / channel vs user portrait
            const isCustomAvatar =
              !chat.is_saved &&
              (chat.type === 'dm' || (chat.avatar_url && !chat.avatar_url.includes('quki-logo')));

            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-2xl text-left transition-all border ${
                  isSelected
                    ? 'glass-row-active text-white'
                    : 'border-transparent hover:bg-tg-hover text-tg-text'
                }`}
              >
                <div className="relative shrink-0">
                  {chat.is_saved ? (
                    <div className="w-[48px] h-[48px] rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-sm">
                      <Bookmark className="w-5 h-5 fill-white" />
                    </div>
                  ) : isCustomAvatar ? (
                    <img
                      src={chat.avatar_url || '/assets/quki-logo.png'}
                      alt=""
                      className="w-[48px] h-[48px] rounded-full object-cover"
                    />
                  ) : (
                    <div
                      className={`w-[48px] h-[48px] rounded-full flex items-center justify-center font-semibold text-[16px] ${
                        chat.type === 'channel'
                          ? 'bg-tg-accent/90 text-white'
                          : 'bg-emerald-600/90 text-white'
                      }`}
                    >
                      {chat.type === 'channel' ? (
                        <Megaphone className="w-5 h-5" />
                      ) : (
                        <Users className="w-5 h-5" />
                      )}
                    </div>
                  )}
                  {isOnline && (
                    <span
                      className={`absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 ${
                        isSelected ? 'border-tg-accent' : 'border-tg-sidebar'
                      }`}
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      {chat.type === 'group' && (
                        <Users
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-white/80' : 'text-tg-muted'
                          }`}
                        />
                      )}
                      {chat.type === 'channel' && (
                        <Megaphone
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-white/80' : 'text-tg-muted'
                          }`}
                        />
                      )}
                      <span className="text-[14.5px] font-medium truncate">{chat.title}</span>
                      {chat.is_verified && (
                        <BadgeCheck
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-white' : 'text-tg-accent'
                          }`}
                        />
                      )}
                      {chat.muted && (
                        <VolumeX
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-white/75' : 'text-tg-subtle'
                          }`}
                        />
                      )}
                    </div>
                    <div
                      className={`flex items-center gap-1 text-[11.5px] shrink-0 ${
                        isSelected ? 'text-white/80' : 'text-tg-subtle'
                      }`}
                    >
                      {isOutLast &&
                        (last.is_read ? (
                          <CheckCheck
                            className={`w-3.5 h-3.5 ${
                              isSelected ? 'text-white' : 'text-[var(--tg-tick-read)]'
                            }`}
                          />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        ))}
                      <span>{last ? formatTime(last.created_at) : ''}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <div
                      className={`text-[13px] truncate ${
                        typingNames.length
                          ? isSelected
                            ? 'text-white'
                            : 'text-tg-accent'
                          : draft && !isSelected
                          ? 'text-rose-500'
                          : isSelected
                          ? 'text-white/85'
                          : 'text-tg-muted'
                      }`}
                    >
                      {typingNames.length
                        ? `${typingNames[0]} печатает...`
                        : draft && !isSelected
                        ? `Черновик: ${draft}`
                        : last
                        ? `${
                            chat.type === 'group' && last.sender && last.sender_id !== me.id
                              ? `${last.sender.display_name.split(' ')[0]}: `
                              : ''
                          }${messagePreview(last)}`
                        : 'Нет сообщений'}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {chat.pinned && chat.unread_count === 0 && (
                        <Pin
                          className={`w-3.5 h-3.5 rotate-45 ${
                            isSelected ? 'text-white/75' : 'text-tg-subtle'
                          }`}
                        />
                      )}
                      {chat.unread_count > 0 && (
                        <span
                          className={`min-w-[20px] h-[20px] px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center ${
                            isSelected
                              ? 'bg-white text-tg-activeRow'
                              : chat.type === 'channel'
                              ? 'bg-tg-surface text-tg-muted'
                              : 'bg-tg-accent text-white'
                          }`}
                        >
                          {chat.unread_count > 99 ? '99+' : chat.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
});
