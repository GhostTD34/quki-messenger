import React from 'react';
import { Clapperboard, Home, Plus } from 'lucide-react';
import type { MainTab, User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  me: User;
  activeTab: MainTab;
  totalUnread: number;
  onGoChats: () => void;
  onSelectTab: (tab: MainTab) => void;
  onOpenCreate: () => void;
}

/**
 * 5-slot minimalist Social Mode Dock:
 * [1: Quki → Чаты]  [2: Лента]  [3: + Создать]  [4: Кьюкис]  [5: Профиль]
 */
export const SocialDock: React.FC<Props> = ({
  me,
  activeTab,
  totalUnread,
  onGoChats,
  onSelectTab,
  onOpenCreate,
}) => {
  const isClips = activeTab === 'clips';

  return (
    <nav
      aria-label="Навигация соцсети"
      className={`shrink-0 z-30 border-t transition-colors pb-[env(safe-area-inset-bottom)] ${
        isClips
          ? 'bg-[#0A0A0A]/95 border-white/10 text-white'
          : 'bg-tg-feedBg/95 border-tg-border text-tg-text'
      } backdrop-blur-md`}
    >
      <div className="max-w-[500px] mx-auto h-[58px] grid grid-cols-5 items-center px-2">
        {/* 1. Quki button -> back to Telegram Chats */}
        <button
          type="button"
          onClick={onGoChats}
          title="Вернуться в чаты Quki"
          className="flex flex-col items-center justify-center gap-0.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-lg py-1"
        >
          <div className="relative">
            <QukiLogo
              size={25}
              className={`rounded-lg border transition-transform group-hover:scale-105 ${
                isClips ? 'border-white/20' : 'border-tg-border'
              }`}
            />
            {totalUnread > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-tg-accent text-white text-[10px] font-semibold flex items-center justify-center">
                {totalUnread}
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
          className={`flex flex-col items-center justify-center gap-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-lg py-1 ${
            activeTab === 'feed' || activeTab === 'explore'
              ? isClips
                ? 'text-white'
                : 'text-tg-text'
              : isClips
              ? 'text-white/55 hover:text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <Home
            className="w-[22px] h-[22px]"
            strokeWidth={activeTab === 'feed' || activeTab === 'explore' ? 2.3 : 1.7}
          />
          <span className="text-[10px] font-medium">Лента</span>
        </button>

        {/* 3. Center Plus (+) to publish */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenCreate}
            aria-label="Опубликовать"
            title="Опубликовать пост, Qukis или сторис"
            className={`w-11 h-9 rounded-xl flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent ${
              isClips
                ? 'bg-white text-black hover:bg-white/90'
                : 'bg-tg-text text-tg-feedBg hover:opacity-90'
            }`}
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        {/* 4. Short Videos (Кьюкис) */}
        <button
          type="button"
          onClick={() => onSelectTab('clips')}
          className={`flex flex-col items-center justify-center gap-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-lg py-1 ${
            activeTab === 'clips'
              ? 'text-white'
              : isClips
              ? 'text-white/55 hover:text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <Clapperboard
            className="w-[22px] h-[22px]"
            strokeWidth={activeTab === 'clips' ? 2.3 : 1.7}
          />
          <span className="text-[10px] font-medium">Qukis</span>
        </button>

        {/* 5. Profile */}
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          className="flex flex-col items-center justify-center gap-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent rounded-lg py-1"
        >
          <img
            src={me.avatar_url}
            alt=""
            className={`w-[24px] h-[24px] rounded-full object-cover transition-all ${
              activeTab === 'profile'
                ? isClips
                  ? 'ring-2 ring-white'
                  : 'ring-2 ring-tg-text'
                : 'opacity-80 hover:opacity-100'
            }`}
          />
          <span
            className={`text-[10px] font-medium ${
              activeTab === 'profile'
                ? isClips
                  ? 'text-white'
                  : 'text-tg-text'
                : isClips
                ? 'text-white/55'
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
