import React from 'react';
import {
  BadgeCheck,
  Bookmark,
  Check,
  CheckCheck,
  Megaphone,
  MessageCirclePlus,
  Pin,
  Search,
  Settings,
  SquarePen,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import type { Chat, ChatFolder, MainTab, Note, StoryGroup, User } from '../types';
import { formatTime, messagePreview } from '../lib/format';
import { StoriesStrip } from './StoriesStrip';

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
  storyGroups: StoryGroup[];
  notes: Note[];
  onSelectChat: (id: number) => void;
  onOpenSettings: () => void;
  onOpenSaved: () => void;
  onFolderChange: (f: ChatFolder) => void;
  onSearchChange: (q: string) => void;
  onNewChat: () => void;
  onCreateStory: () => void;
  onEditNote: () => void;
  onInspectNote: (note: Note) => void;
  onOpenStory: (groupIdx: number) => void;
  onOpenProfile: (username: string) => void;
}

const FOLDERS: Array<{ id: ChatFolder; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'dm', label: 'Личные' },
  { id: 'group', label: 'Группы' },
  { id: 'channel', label: 'Каналы' },
];

export const ChatSidebar: React.FC<Props> = ({
  me,
  chats,
  activeChatId,
  activeTab,
  folder,
  search,
  onlineUsers,
  typingByChat,
  draftsByChat,
  storyGroups,
  notes,
  onSelectChat,
  onOpenSettings,
  onOpenSaved,
  onFolderChange,
  onSearchChange,
  onNewChat,
  onCreateStory,
  onEditNote,
  onInspectNote,
  onOpenStory,
  onOpenProfile,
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
      {/* Clean Telegram Top Bar: Settings gear + Search + Saved Messages + New Chat */}
      <div className="pt-[env(safe-area-inset-top)] shrink-0">
        <div className="h-[54px] px-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Настройки"
            title="Настройки"
            className="md:hidden w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
          >
            <Settings className="w-[19px] h-[19px]" />
          </button>

          <div className="flex-1 h-9 rounded-full glass-input flex items-center gap-2 px-3">
            <Search className="w-4 h-4 text-tg-subtle shrink-0" />
            <input
              type="text"
              aria-label="Поиск чатов"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Поиск чатов"
              className="w-full bg-transparent text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Очистить поиск"
                onClick={() => onSearchChange('')}
                className="text-tg-subtle hover:text-tg-text"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenSaved}
            aria-label="Избранное"
            title="Избранное (Сохранённые сообщения)"
            className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-accent hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
          >
            <Bookmark className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onClick={onNewChat}
            aria-label="Новый чат"
            title="Новый чат / Группа / Канал"
            className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
          >
            <SquarePen className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>

      {/* Compact Telegram-style Stories & Notes Strip */}
      <StoriesStrip
        me={me}
        storyGroups={storyGroups}
        notes={notes}
        variant="sidebar"
        onOpenStory={onOpenStory}
        onCreateStory={onCreateStory}
        onEditNote={onEditNote}
        onInspectNote={onInspectNote}
        onOpenProfile={onOpenProfile}
      />

      {/* Liquid Glass Folder Pills with Unread Counters */}
      <div className="flex items-center gap-1 px-2.5 py-1.5 border-b border-black/5 dark:border-white/10 shrink-0">
        {FOLDERS.map((f) => {
          const active = folder === f.id;
          const cnt = f.id === 'all' ? 0 : unreadByFolder(f.id);
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onFolderChange(f.id)}
              className={`flex-1 py-1.5 rounded-lg text-[12.5px] font-medium relative transition-all flex items-center justify-center gap-1 ${
                active
                  ? 'glass-btn text-tg-accent shadow-sm'
                  : 'text-tg-muted hover:text-tg-text hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <span>{f.label}</span>
              {cnt > 0 && (
                <span
                  className={`min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-semibold flex items-center justify-center ${
                    active ? 'bg-tg-accent text-white' : 'bg-tg-surface text-tg-muted'
                  }`}
                >
                  {cnt}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Dense Telegram Chat List */}
      <div className="flex-1 overflow-y-auto px-1.5 py-1.5">
        {filtered.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl glass-btn mx-auto flex items-center justify-center text-tg-muted">
              <MessageCirclePlus className="w-5 h-5" />
            </div>
            <div className="text-[13.5px] font-medium text-tg-text">Чаты не найдены</div>
            <button
              type="button"
              onClick={onNewChat}
              className="h-8 px-3.5 rounded-xl glass-btn-accent text-[12.5px] font-medium"
            >
              Начать диалог
            </button>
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
                          ? 'bg-[#2B5278] text-white'
                          : 'bg-[#3A4D3F] text-white'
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
                        isSelected ? 'border-tg-activeRow' : 'border-tg-sidebar'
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
};
