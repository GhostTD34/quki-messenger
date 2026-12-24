import React from 'react';
import { Check, CheckCheck, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { SwitchRow } from '../ui';
import type { BubbleThemeKey, DensityKey, TimeFormatKey, WallpaperKey } from '../../lib/prefs';
import { WALLPAPERS } from './settingsData';
export const SettingsGroup: React.FC<{
  title?: string;
  footer?: string;
  allowOverflow?: boolean;
  children: React.ReactNode;
}> = ({ title, footer, allowOverflow = false, children }) => (
  <div>
    {title && (
      <div className="px-3.5 pb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.045em] text-tg-muted">
        {title}
      </div>
    )}
    <div
      className={`settings-group rounded-2xl divide-y divide-black/[0.06] dark:divide-white/[0.06] ${
        allowOverflow ? 'overflow-visible' : 'overflow-hidden focus-within:overflow-visible'
      }`}
    >
      {children}
    </div>
    {footer && (
      <div className="px-3.5 pt-1.5 text-[12px] text-tg-muted leading-snug">{footer}</div>
    )}
  </div>
);



export const SettingNavRow: React.FC<{
  icon?: React.ReactNode;
  label: string;
  description?: string;
  value?: string;
  onClick: () => void;
}> = ({ icon, label, description, value, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left settings-row-interactive"
  >
    <span className="flex items-center gap-3 min-w-0">
      {icon && (
        <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
          {icon}
        </span>
      )}
      <span className="min-w-0">
        <span className="block text-[14px] font-medium text-tg-text leading-[1.3] truncate">
          {label}
        </span>
        {description && (
          <span className="block text-[12px] text-tg-muted leading-[1.35] mt-0.5 truncate">
            {description}
          </span>
        )}
      </span>
    </span>
    <span className="flex items-center gap-1.5 shrink-0">
      {value && <span className="text-[12.5px] text-tg-muted">{value}</span>}
      <ChevronRight className="w-4 h-4 text-tg-muted" />
    </span>
  </button>
);

export const PasswordField: React.FC<{
  id: string;
  label: string;
  hint?: string;
  error?: string;
  value: string;
  show: boolean;
  onToggleShow: () => void;
  onChange: (val: string) => void;
  autoComplete?: string;
}> = ({ id, label, hint, error, value, show, onToggleShow, onChange, autoComplete }) => (
  <div className="space-y-1">
    <label htmlFor={id} className="block text-[12px] font-medium text-tg-muted">
      {label}
    </label>
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-10 pl-3 pr-10 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
      />
      <button
        type="button"
        onClick={onToggleShow}
        aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-tg-muted hover:text-tg-text"
      >
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
    {error ? (
      <div className="text-[11.5px] text-rose-500">{error}</div>
    ) : hint ? (
      <div className="text-[11.5px] text-tg-subtle">{hint}</div>
    ) : null}
  </div>
);

export const ChatAppearancePreview: React.FC<{
  wallpaper: WallpaperKey;
  customWallpaper: string;
  wallpaperDim: number;
  wallpaperBlur: number;
  bubbleTheme: BubbleThemeKey;
  bubbleRadius: number;
  density: DensityKey;
  quickReaction: string;
  timeFormat: TimeFormatKey;
}> = ({
  wallpaper,
  customWallpaper,
  wallpaperDim,
  wallpaperBlur,
  bubbleTheme,
  bubbleRadius,
  density,
  quickReaction,
  timeFormat,
}) => {
  const t1 = timeFormat === '12h' ? '2:12 PM' : '14:12';
  const t2 = timeFormat === '12h' ? '2:13 PM' : '14:13';
  const pad = density === 'compact' ? 'px-2.5 py-1.5' : 'px-3 py-2';
  return (
    <div
      className={`chat-theme-${bubbleTheme} rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.09] bg-tg-bg/85 select-none`}
    >
      <div className="glass-bar border-b px-3.5 py-2 flex items-center gap-2.5 relative z-10">
        <div className="w-7 h-7 rounded-full bg-tg-accent/20 text-tg-accent text-[11.5px] font-semibold flex items-center justify-center shrink-0">
          ДQ
        </div>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-tg-text leading-tight">
            Дизайн Quki
          </div>
          <div className="text-[11px] text-tg-accent leading-tight">в сети</div>
        </div>
      </div>

      <div className={`relative ${customWallpaper ? '' : `wp-${wallpaper}`} px-3.5 py-4 space-y-2.5 overflow-hidden`}>
        {customWallpaper && (
          <>
            <img
              src={customWallpaper}
              alt=""
              className="absolute inset-0 w-full h-full object-cover"
              style={wallpaperBlur > 0 ? { filter: `blur(${wallpaperBlur}px)`, transform: 'scale(1.06)' } : undefined}
            />
            <div
              className="absolute inset-0"
              style={{ backgroundColor: `rgba(0,0,0,${wallpaperDim / 100})` }}
            />
          </>
        )}

        <div className="relative z-10 flex justify-start">
          <div
            className={`glass-bubble-in max-w-[82%] ${pad}`}
            style={{ borderRadius: `${bubbleRadius}px` }}
          >
            <div className="chat-msg-text text-tg-text leading-[1.35]">
              Привет! Как выглядит чат сейчас?
            </div>
            <div className="text-[10.5px] text-tg-muted text-right mt-1 leading-none">
              {t1}
            </div>
          </div>
        </div>

        <div className="relative z-10 flex flex-col items-end gap-1">
          <div
            className={`glass-bubble-out max-w-[82%] ${pad}`}
            style={{ borderRadius: `${bubbleRadius}px` }}
          >
            <div
              className="chat-msg-text leading-[1.35]"
              style={{ color: 'var(--tg-bubble-out-text)' }}
            >
              Чисто, быстро и удобно на телефоне
            </div>
            <div className="flex items-center justify-end gap-1 mt-1 leading-none">
              <span
                className="text-[10.5px] opacity-65"
                style={{ color: 'var(--tg-bubble-out-text)' }}
              >
                {t2}
              </span>
              <CheckCheck className="w-3.5 h-3.5" style={{ color: 'var(--tg-tick-read)' }} />
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tg-accent/15 border border-tg-accent/25 text-[11px] text-tg-text">
            {quickReaction} <span className="text-[10px] opacity-75">1</span>
          </span>
        </div>
      </div>
    </div>
  );
};

export const WallpaperPicker: React.FC<{
  value: WallpaperKey;
  hasCustom: boolean;
  onChange: (w: WallpaperKey) => void;
}> = ({ value, hasCustom, onChange }) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
    {WALLPAPERS.map((w) => {
      const active = !hasCustom && value === w.id;
      return (
        <button
          key={w.id}
          type="button"
          onClick={() => onChange(w.id)}
          aria-pressed={active}
          className="text-left group focus-visible:outline-none"
        >
          <div
            className={`relative h-[64px] rounded-xl overflow-hidden bg-tg-bg border transition-all ${
              active
                ? 'border-tg-accent ring-2 ring-tg-accent/40'
                : 'border-black/10 dark:border-white/10 group-hover:border-black/20 dark:group-hover:border-white/25'
            }`}
          >
            <div className={`wp-${w.id} absolute inset-0 p-2 flex flex-col justify-center gap-1.5`}>
              <div className="h-2.5 w-10 rounded-full glass-bubble-in opacity-90" />
              <div className="h-2.5 w-12 rounded-full glass-bubble-out self-end opacity-95" />
            </div>
            {active && (
              <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-tg-accent text-white flex items-center justify-center shadow-sm">
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
            )}
          </div>
          <div
            className={`mt-1.5 text-center text-[12px] font-medium ${
              active ? 'text-tg-accent' : 'text-tg-muted group-hover:text-tg-text'
            }`}
          >
            {w.label}
          </div>
        </button>
      );
    })}
  </div>
);
