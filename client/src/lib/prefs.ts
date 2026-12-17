export type AccentKey = 'blue' | 'violet' | 'pink' | 'cyan' | 'emerald' | 'orange';
export type ThemeMode = 'dark' | 'light' | 'system';
export type WallpaperKey = 'ambient' | 'dots' | 'clean' | 'aurora';
export type GlassMode = 'full' | 'soft' | 'eco';
export type FontSizeKey = 'sm' | 'md' | 'lg';
export type VideoQualityKey = 'auto' | 'hd' | 'eco';

export interface QukiPrefs {
  themeMode: ThemeMode;
  accent: AccentKey;
  wallpaper: WallpaperKey;
  fontSize: FontSizeKey;
  glassMode: GlassMode;
  enterToSend: boolean;
  messageSounds: boolean;
  callSounds: boolean;
  webNotifications: boolean;
  autoplayMedia: boolean;
  qukisUnmuted: boolean;
  videoQuality: VideoQualityKey;
  preferredMicId: string;
  preferredCamId: string;
}

export const ACCENT_PALETTES: Array<{
  id: AccentKey;
  label: string;
  rgb: string;
  hoverRgb: string;
  hex: string;
}> = [
  { id: 'blue', label: 'Сапфир', rgb: '51 144 236', hoverRgb: '39 128 219', hex: '#3390EC' },
  { id: 'violet', label: 'Аметист', rgb: '124 58 237', hoverRgb: '109 40 217', hex: '#7C3AED' },
  { id: 'pink', label: 'Фламинго', rgb: '236 72 153', hoverRgb: '219 39 119', hex: '#EC4899' },
  { id: 'cyan', label: 'Неон', rgb: '6 182 212', hoverRgb: '8 145 178', hex: '#06B6D4' },
  { id: 'emerald', label: 'Изумруд', rgb: '16 185 129', hoverRgb: '5 150 105', hex: '#10B981' },
  { id: 'orange', label: 'Закат', rgb: '249 115 22', hoverRgb: '234 88 12', hex: '#F97316' },
];

const PREFS_KEY = 'quki_prefs_v1';
const DRAFTS_KEY = 'quki_drafts_v1';

const DEFAULT_PREFS: QukiPrefs = {
  themeMode: 'dark',
  accent: 'blue',
  wallpaper: 'ambient',
  fontSize: 'md',
  glassMode: 'full',
  enterToSend: true,
  messageSounds: true,
  callSounds: true,
  webNotifications: false,
  autoplayMedia: true,
  qukisUnmuted: false,
  videoQuality: 'auto',
  preferredMicId: '',
  preferredCamId: '',
};

const listeners = new Set<() => void>();

export function getPrefs(): QukiPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    }
    const legacyTheme = localStorage.getItem('quki_theme');
    if (legacyTheme === 'light' || legacyTheme === 'dark') {
      return { ...DEFAULT_PREFS, themeMode: legacyTheme };
    }
  } catch {}
  return { ...DEFAULT_PREFS };
}

export function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

export function applyPrefsToDom(prefs: QukiPrefs): boolean {
  const isDark = resolveIsDark(prefs.themeMode);
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);

  root.classList.remove('glass-soft', 'glass-eco');
  if (prefs.glassMode === 'soft') root.classList.add('glass-soft');
  if (prefs.glassMode === 'eco') root.classList.add('glass-eco');

  root.classList.remove('font-sm', 'font-md', 'font-lg');
  root.classList.add(`font-${prefs.fontSize}`);

  const palette = ACCENT_PALETTES.find((p) => p.id === prefs.accent) || ACCENT_PALETTES[0];
  root.style.setProperty('--tg-accent', palette.rgb);
  root.style.setProperty('--tg-accent-hover', palette.hoverRgb);
  root.style.setProperty('--tg-accent-hex', palette.hex);

  const meta = document.getElementById('meta-theme-color');
  if (meta) {
    meta.setAttribute('content', isDark ? '#080A10' : '#EAF0F8');
  }
  try {
    localStorage.setItem('quki_theme', isDark ? 'dark' : 'light');
  } catch {}
  return isDark;
}

export function updatePrefs(patch: Partial<QukiPrefs>): QukiPrefs {
  const next = { ...getPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {}
  applyPrefsToDom(next);
  listeners.forEach((fn) => fn());
  return next;
}

export function subscribePrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* ==================== PER-CHAT DRAFTS ==================== */
export function getAllDrafts(): Record<number, string> {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getDraft(chatId: number): string {
  return getAllDrafts()[chatId] || '';
}

export function setDraft(chatId: number, text: string): Record<number, string> {
  const all = getAllDrafts();
  if (text.trim()) {
    all[chatId] = text;
  } else {
    delete all[chatId];
  }
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
  } catch {}
  return all;
}

export function clearAllDrafts(): Record<number, string> {
  try {
    localStorage.removeItem(DRAFTS_KEY);
  } catch {}
  return {};
}
