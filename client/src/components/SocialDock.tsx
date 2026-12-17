import React from 'react';
import { Clapperboard, Home, Plus } from 'lucide-react';
import type { MainTab, User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  me: User;
  activeTab: MainTab;
  isOwnProfile?: boolean;
  totalUnread: number;
  onGoChats: () => void;
  onSelectTab: (tab: MainTab) => void;
  onOpenCreate: () => void;
}

/**
 * 5-slot Floating iOS Liquid Glass Social Mode Dock:
 * [1: Quki → Чаты]  [2: Лента]  [3: + Создать]  [4: Qukis]  [5: Профиль]
 */
export const SocialDock: React.FC<Props> = ({
  me,
  activeTab,
  isOwnProfile = true,
  totalUnread,
  onGoChats,
  onSelectTab,
  onOpenCreate,
}) => {
  const isClips = activeTab === 'clips';
  const isFeedActive = activeTab === 'feed' || activeTab === 'explore';
  const isProfileActive = activeTab === 'profile' && isOwnProfile;

  return (
    <nav
      aria-label="Навигация соцсети"
      className="absolute bottom-0 inset-x-0 z-30 pointer-events-none px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-1"
    >
      <div
        className={`pointer-events-auto max-w-[440px] mx-auto h-[62px] rounded-[26px] grid grid-cols-5 items-center px-2 transition-all ${
          isClips ? 'glass-dark-pill text-white' : 'glass-dock text-tg-text'
        }`}
      >
        {/* 1. Quki button -> back to Telegram Chats */}
        <button
          type="button"
          onClick={onGoChats}
          title="Вернуться в чаты Quki"
          className="flex flex-col items-center justify-center gap-0.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-2xl py-1"
        >
          <div className="relative">
            <QukiLogo
              size={25}
              className={`rounded-lg border transition-transform group-hover:scale-105 ${
                isClips ? 'border-white/25' : 'border-white/40 dark:border-white/15'
              }`}
            />
            {totalUnread > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-tg-accent text-white text-[10px] font-semibold flex items-center justify-center shadow-sm">
                {totalUnread > 99 ? '99+' : totalUnread}
              </span>
            )}
          </div>
          <span
            className={`text-[10px] font-medium ${
              isClips ? 'text-white/75 group-hover:text-white' : 'text-tg-muted group-hover:text-tg-text'
            }`}
          >
            Quki
          </span>
        </button>

        {/* 2. Feed (Лента) */}
        <button
          type="button"
          onClick={() => onSelectTab('feed')}
          className={`flex flex-col items-center justify-center gap-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-2xl py-1 mx-0.5 ${
            isFeedActive
              ? isClips
                ? 'bg-white/15 text-white'
                : 'bg-black/[0.06] dark:bg-white/[0.11] text-tg-text shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
              : isClips
              ? 'text-white/75 hover:text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <Home className="w-[21px] h-[21px]" strokeWidth={isFeedActive ? 2.3 : 1.7} />
          <span className="text-[10px] font-medium">Лента</span>
        </button>

        {/* 3. Center Crystal Plus (+) to publish */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenCreate}
            aria-label="Опубликовать"
            title="Опубликовать пост, Qukis или сторис"
            className={`w-12 h-9 rounded-2xl flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent ${
              isClips
                ? 'bg-white/95 text-black hover:bg-white shadow-[inset_0_1px_0_#fff,0_6px_18px_-4px_rgba(255,255,255,0.35)]'
                : 'glass-btn-accent hover:brightness-105'
            }`}
          >
            <Plus className={`w-5 h-5 stroke-[2.5] ${isClips ? 'text-[#0B0B0D]' : ''}`} />
          </button>
        </div>

        {/* 4. Short Videos (Qukis) */}
        <button
          type="button"
          onClick={() => onSelectTab('clips')}
          className={`flex flex-col items-center justify-center gap-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-2xl py-1 mx-0.5 ${
            isClips
              ? 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <Clapperboard className="w-[21px] h-[21px]" strokeWidth={isClips ? 2.3 : 1.7} />
          <span className="text-[10px] font-medium">Qukis</span>
        </button>

        {/* 5. Profile */}
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          className={`flex flex-col items-center justify-center gap-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-2xl py-1 mx-0.5 ${
            isProfileActive
              ? isClips
                ? 'bg-white/15 text-white'
                : 'bg-black/[0.06] dark:bg-white/[0.11] text-tg-text shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
              : ''
          }`}
        >
          <img
            src={me.avatar_url}
            alt=""
            className={`w-[23px] h-[23px] rounded-full object-cover transition-all ${
              isProfileActive
                ? isClips
                  ? 'ring-2 ring-white'
                  : 'ring-2 ring-tg-text'
                : 'opacity-80 hover:opacity-100'
            }`}
          />
          <span
            className={`text-[10px] font-medium ${
              isProfileActive
                ? isClips
                  ? 'text-white'
                  : 'text-tg-text'
                : isClips
                ? 'text-white/75'
                : 'text-tg-muted'
            }`}
          >
            Профиль
          </span>
        </button>
      </div>
    </nav>
  );
};
