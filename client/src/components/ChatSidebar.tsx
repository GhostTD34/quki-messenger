import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  CheckCheck,
  Clapperboard,
  Image as ImageIcon,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  Moon,
  Pin,
  Plus,
  Search,
  SquarePen,
  Sun,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import type { Chat, ChatFolder, MainTab, Note, StoryGroup, User } from '../types';
import { formatTime, messagePreview } from '../lib/format';
import { QukiLogo } from './QukiLogo';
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
  storyGroups: StoryGroup[];
  notes: Note[];
  dark: boolean;
  totalUnread: number;
  onSelectChat: (id: number) => void;
  onTabChange: (tab: MainTab) => void;
  onFolderChange: (f: ChatFolder) => void;
  onSearchChange: (q: string) => void;
  onToggleTheme: () => void;
  onNewChat: () => void;
  onCreatePost: () => void;
  onCreateStory: () => void;
  onEditNote: () => void;
  onInspectNote: (note: Note) => void;
  onOpenStory: (groupIdx: number) => void;
  onOpenProfile: (username: string) => void;
  onLogout: () => void;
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
  storyGroups,
  notes,
  dark,
  totalUnread,
  onSelectChat,
  onTabChange,
  onFolderChange,
  onSearchChange,
  onToggleTheme,
  onNewChat,
  onCreatePost,
  onCreateStory,
  onEditNote,
  onInspectNote,
  onOpenStory,
  onOpenProfile,
  onLogout,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menuOpen]);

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
    <aside className="w-full md:w-[356px] lg:w-[372px] shrink-0 h-full glass-sidebar flex flex-col relative select-none">
      {/* Telegram Top Bar */}
      <div ref={menuWrapRef} className="pt-[env(safe-area-inset-top)] relative shrink-0">
      <div className="h-[54px] px-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Меню"
          className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
        >
          {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>

        <div className="flex-1 h-9 rounded-full glass-input flex items-center gap-2 px-3">
          <Search className="w-4 h-4 text-tg-subtle shrink-0" />
          <input
            type="text"
            aria-label="Поиск чатов"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Поиск"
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
          onClick={onNewChat}
          aria-label="Новый чат"
          title="Новый чат / Группа / Канал"
          className="w-9 h-9 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
        >
          <SquarePen className="w-[18px] h-[18px]" />
        </button>
      </div>

      {/* Liquid Glass Telegram Menu */}
      {menuOpen && (
          <div className="absolute top-[calc(54px+env(safe-area-inset-top))] left-3 w-[256px] glass-popover rounded-2xl z-40 py-1.5 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenProfile(me.username);
              }}
              className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-tg-hover text-left border-b border-tg-border"
            >
              <img src={me.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-tg-text truncate">{me.display_name}</div>
                <div className="text-[12px] text-tg-muted truncate">@{me.username}</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onCreatePost();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-tg-hover text-[13.5px] text-tg-text"
            >
              <Plus className="w-4 h-4 text-tg-muted" />
              Новая публикация
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onCreateStory();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-tg-hover text-[13.5px] text-tg-text"
            >
              <ImageIcon className="w-4 h-4 text-tg-muted" />
              Добавить сторис
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onToggleTheme();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-tg-hover text-[13.5px] text-tg-text"
            >
              {dark ? <Sun className="w-4 h-4 text-tg-muted" /> : <Moon className="w-4 h-4 text-tg-muted" />}
              {dark ? 'Светлая тема' : 'Тёмная тема'}
            </button>

            <div className="my-1 border-t border-tg-border" />
            <div className="px-3.5 py-1.5 flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] text-tg-subtle">
                <QukiLogo size={18} className="rounded border border-tg-border" /> Quki
              </span>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="flex items-center gap-1.5 text-[12.5px] text-rose-600 dark:text-rose-400 hover:opacity-80"
              >
                <LogOut className="w-3.5 h-3.5" /> Выйти
              </button>
            </div>
          </div>
      )}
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
          <div className="py-16 text-center text-[13px] text-tg-muted">Чаты не найдены</div>
        ) : (
          filtered.map((chat) => {
            const isSelected = activeTab === 'chats' && activeChatId === chat.id;
            const isOnline =
              chat.type === 'dm' && chat.other_user && onlineUsers.has(chat.other_user.id);
            const typingNames = Object.values(typingByChat[chat.id] || {});
            const last = chat.last_message;
            const isOutLast = last && last.sender_id === me.id;

            // Distinct calm visual avatar for group/channel vs user portrait
            const isCustomAvatar =
              chat.type === 'dm' ||
              (chat.avatar_url && !chat.avatar_url.includes('quki-logo'));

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
                  {isCustomAvatar ? (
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
                          : isSelected
                          ? 'text-white/85'
                          : 'text-tg-muted'
                      }`}
                    >
                      {typingNames.length
                        ? `${typingNames[0]} печатает...`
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

      {/* Telegram-Mode Frosted Glass Bottom Tab Bar */}
      <nav className="min-h-[56px] pb-[env(safe-area-inset-bottom)] border-t glass-bar grid grid-cols-4 shrink-0 px-2">
        {[
          { id: 'chats' as MainTab, label: 'Чаты', Icon: MessageCircle, badge: totalUnread },
          { id: 'feed' as MainTab, label: 'Лента', Icon: ImageIcon, badge: 0 },
          { id: 'clips' as MainTab, label: 'Qukis', Icon: Clapperboard, badge: 0 },
          { id: 'profile' as MainTab, label: 'Профиль', Icon: UserIcon, badge: 0 },
        ].map(({ id, label, Icon, badge }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 relative transition-colors ${
                active ? 'text-tg-accent' : 'text-tg-muted hover:text-tg-text'
              }`}
            >
              <div
                className={`relative px-3.5 py-1 rounded-full transition-colors ${
                  active ? 'bg-tg-accent/15' : ''
                }`}
              >
                <Icon className="w-[20px] h-[20px]" strokeWidth={active ? 2.2 : 1.8} />
                {badge > 0 && (
                  <span className="absolute -top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-tg-accent text-white text-[10px] font-semibold flex items-center justify-center shadow-sm">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </div>
              <span className="text-[10.5px] font-medium">{label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
};
