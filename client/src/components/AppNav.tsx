import React from 'react';
import { Bell, Clapperboard, Compass, Home, MessageCircle, Plus, Settings } from 'lucide-react';
import type { MainTab, User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  me: User;
  activeTab: MainTab;
  isOwnProfile?: boolean;
  totalUnread: number;
  unreadNotifs: number;
  hideOnMobile?: boolean;
  onSelectTab: (tab: MainTab) => void;
  onOpenCreate: () => void;
  onOpenNotifications: () => void;
}

/**
 * ONE Unified Primary Navigation across the entire app:
 * - Mobile (< md): Constant docked 5-slot bar [Чаты | Лента | + | Qukis | Профиль] (never morphs!)
 * - Desktop (md+): Constant left vertical rail with logo + 5 main slots + Activity Bell + Settings gear.
 */
export const AppNav = React.memo<Props>(({
  me,
  activeTab,
  isOwnProfile = true,
  totalUnread,
  unreadNotifs,
  hideOnMobile = false,
  onSelectTab,
  onOpenCreate,
  onOpenNotifications,
}) => {
  const isClips = activeTab === 'clips';
  const isFeedActiveDesktop = activeTab === 'feed';
  const isExploreActive = activeTab === 'explore';
  const isFeedActiveMobile = activeTab === 'feed' || activeTab === 'explore';
  const isProfileActive = activeTab === 'profile' && isOwnProfile;

  const badgeText = totalUnread > 99 ? '99+' : String(totalUnread);

  return (
    <>
      {/* ==================== DESKTOP LEFT RAIL (md+) ==================== */}
      <aside
        aria-label="Основная навигация"
        className="hidden md:flex w-[72px] shrink-0 h-full glass-sidebar flex-col items-center py-3.5 px-1.5 gap-1.5 z-20 select-none"
      >
        <button
          type="button"
          onClick={() => onSelectTab('chats')}
          title="Quki — Чаты"
          className="mb-2 p-1 rounded-2xl hover:scale-105 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tg-accent"
        >
          <QukiLogo size={34} className="rounded-xl border border-black/10 dark:border-white/15 shadow-sm" />
        </button>

        {/* 1. Чаты */}
        <button
          type="button"
          onClick={() => onSelectTab('chats')}
          title="Чаты"
          className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors relative ${
            activeTab === 'chats'
              ? 'bg-tg-accent/15 text-tg-accent'
              : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
          }`}
        >
          <div className="relative">
            <MessageCircle className="w-[21px] h-[21px]" strokeWidth={activeTab === 'chats' ? 2.3 : 1.8} />
            {totalUnread > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-tg-accent text-white text-[10px] font-semibold flex items-center justify-center shadow-sm">
                {badgeText}
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium">Чаты</span>
        </button>

        {/* 2. Лента */}
        <button
          type="button"
          onClick={() => onSelectTab('feed')}
          title="Лента"
          className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors ${
            isFeedActiveDesktop
              ? 'bg-tg-accent/15 text-tg-accent'
              : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
          }`}
        >
          <Home className="w-[21px] h-[21px]" strokeWidth={isFeedActiveDesktop ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">Лента</span>
        </button>

        {/* 3. Qukis */}
        <button
          type="button"
          onClick={() => onSelectTab('clips')}
          title="Qukis"
          className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors ${
            isClips
              ? 'bg-tg-accent/15 text-tg-accent'
              : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
          }`}
        >
          <Clapperboard className="w-[21px] h-[21px]" strokeWidth={isClips ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">Qukis</span>
        </button>

        {/* 4. Обзор */}
        <button
          type="button"
          onClick={() => onSelectTab('explore')}
          title="Обзор и поиск"
          className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors ${
            isExploreActive
              ? 'bg-tg-accent/15 text-tg-accent'
              : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
          }`}
        >
          <Compass className="w-[21px] h-[21px]" strokeWidth={isExploreActive ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">Обзор</span>
        </button>

        {/* 5. + Создать */}
        <button
          type="button"
          onClick={onOpenCreate}
          aria-label="Создать"
          title="Создать пост, Qukis, сторис или чат"
          className="my-1.5 w-11 h-10 rounded-xl glass-btn-accent hover:brightness-105 flex items-center justify-center transition-transform active:scale-95"
        >
          <Plus className="w-5 h-5 stroke-[2.5]" />
        </button>

        {/* Bottom anchors: События, Профиль & Настройки */}
        <div className="mt-auto w-full flex flex-col items-center gap-1 pt-2 border-t border-tg-border/70">
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Уведомления"
            title="Уведомления"
            className="w-full py-2 rounded-xl flex flex-col items-center gap-0.5 text-tg-muted hover:text-tg-text hover:bg-tg-hover transition-colors relative"
          >
            <div className="relative">
              <Bell className="w-[20px] h-[20px]" strokeWidth={1.8} />
              {unreadNotifs > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold flex items-center justify-center">
                  {unreadNotifs > 99 ? '99+' : unreadNotifs}
                </span>
              )}
            </div>
            <span className="text-[11px] font-medium">События</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('profile')}
            title="Профиль"
            className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors ${
              isProfileActive
                ? 'bg-tg-accent/15 text-tg-accent'
                : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
            }`}
          >
            <img
              src={me.avatar_url}
              alt=""
              className={`w-[22px] h-[22px] rounded-full object-cover ${
                isProfileActive ? 'ring-2 ring-tg-accent' : 'opacity-90'
              }`}
            />
            <span className="text-[11px] font-medium">Профиль</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label="Настройки"
            title="Настройки"
            className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition-colors ${
              activeTab === 'settings'
                ? 'bg-tg-accent/15 text-tg-accent'
                : 'text-tg-muted hover:text-tg-text hover:bg-tg-hover'
            }`}
          >
            <Settings className="w-[20px] h-[20px]" strokeWidth={activeTab === 'settings' ? 2.2 : 1.8} />
            <span className="text-[11px] font-medium">Настройки</span>
          </button>
        </div>
      </aside>

      {/* ==================== MOBILE UNIFIED 5-SLOT BAR (< md) ==================== */}
      <nav
        aria-label="Нижняя навигация"
        className={`${
          hideOnMobile ? 'hidden' : 'grid md:hidden'
        } order-last shrink-0 w-full grid-cols-5 items-center min-h-[60px] px-1.5 pt-1 pb-[max(8px,env(safe-area-inset-bottom))] border-t z-30 select-none transition-colors ${
          isClips
            ? 'bg-[#0B0D12]/95 border-white/10 text-white'
            : 'glass-bar text-tg-text'
        }`}
      >
        {/* 1. Чаты */}
        <button
          type="button"
          onClick={() => onSelectTab('chats')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors ${
            activeTab === 'chats'
              ? isClips
                ? 'text-white'
                : 'text-tg-accent'
              : isClips
              ? 'text-white/70 hover:text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <div className="relative">
            <MessageCircle className="w-[21px] h-[21px]" strokeWidth={activeTab === 'chats' ? 2.3 : 1.8} />
            {totalUnread > 0 && (
              <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-tg-accent text-white text-[10px] font-semibold flex items-center justify-center shadow-sm">
                {badgeText}
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium">Чаты</span>
        </button>

        {/* 2. Лента */}
        <button
          type="button"
          onClick={() => onSelectTab('feed')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors ${
            isFeedActiveMobile
              ? isClips
                ? 'text-white'
                : 'text-tg-accent'
              : isClips
              ? 'text-white/70 hover:text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <Home className="w-[21px] h-[21px]" strokeWidth={isFeedActiveMobile ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">Лента</span>
        </button>

        {/* 3. + (Always stays in the center!) */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenCreate}
            aria-label="Создать"
            title="Создать"
            className={`w-12 h-9 rounded-xl flex items-center justify-center transition-transform active:scale-95 ${
              isClips
                ? 'bg-white text-[#0B0D12] shadow-md'
                : 'glass-btn-accent hover:brightness-105'
            }`}
          >
            <Plus className={`w-5 h-5 stroke-[2.5] ${isClips ? 'text-[#0B0D12]' : ''}`} />
          </button>
        </div>

        {/* 4. Qukis */}
        <button
          type="button"
          onClick={() => onSelectTab('clips')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors ${
            isClips
              ? 'text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <Clapperboard className="w-[21px] h-[21px]" strokeWidth={isClips ? 2.3 : 1.8} />
          <span className="text-[11px] font-medium">Qukis</span>
        </button>

        {/* 5. Профиль */}
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors ${
            isProfileActive
              ? isClips
                ? 'text-white'
                : 'text-tg-accent'
              : isClips
              ? 'text-white/70 hover:text-white'
              : 'text-tg-muted hover:text-tg-text'
          }`}
        >
          <img
            src={me.avatar_url}
            alt=""
            className={`w-[22px] h-[22px] rounded-full object-cover transition-all ${
              isProfileActive
                ? isClips
                  ? 'ring-2 ring-white'
                  : 'ring-2 ring-tg-accent'
                : 'opacity-90'
            }`}
          />
          <span className="text-[11px] font-medium">Профиль</span>
        </button>
      </nav>
    </>
  );
});
