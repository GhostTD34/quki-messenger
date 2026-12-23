export type AccentKey = 'blue' | 'violet' | 'pink' | 'cyan' | 'emerald' | 'orange';
export type ThemeMode = 'dark' | 'light' | 'system';
export type SurfaceStyle = 'glass' | 'clean';
export type WallpaperKey = 'ambient' | 'dots' | 'clean' | 'aurora';
export type BubbleThemeKey = 'obsidian' | 'neon' | 'aurora' | 'sunset';
export type DensityKey = 'comfortable' | 'compact';
export type GlassMode = 'full' | 'soft' | 'eco';
export type FontSizeKey = 'sm' | 'md' | 'lg';
export type VideoQualityKey = 'auto' | 'hd' | 'eco';
export type TimeFormatKey = '24h' | '12h';
export type NotifToneKey = 'chime' | 'pop' | 'bell' | 'crystal';
export type RingtoneKey = 'arpeggio' | 'classic' | 'minimal' | 'pulse';
export type MediaAutoDownloadKey = 'always' | 'wifi' | 'never';
export type UploadQualityKey = 'standard' | 'hd';

export interface QukiPrefs {
  themeMode: ThemeMode;
  surfaceStyle: SurfaceStyle;
  accent: AccentKey;
  wallpaper: WallpaperKey;
  bubbleTheme: BubbleThemeKey;
  bubbleRadius: number;
  density: DensityKey;
  customWallpaper: string;
  wallpaperDim: number;
  wallpaperBlur: number;
  fontSize: FontSizeKey;
  glassMode: GlassMode;
  reduceMotion: boolean;
  timeFormat: TimeFormatKey;
  quickReaction: string;
  enterToSend: boolean;
  messageSounds: boolean;
  callSounds: boolean;
  soundVolume: number;
  notifTone: NotifToneKey;
  ringtone: RingtoneKey;
  dndUntil: number;
  dndScheduleEnabled: boolean;
  dndStart: string;
  dndEnd: string;
  notifyDm: boolean;
  notifyGroups: boolean;
  notifyChannels: boolean;
  notifySocial: boolean;
  hideNotifPreview: boolean;
  countMutedInBadge: boolean;
  webNotifications: boolean;
  autoplayMedia: boolean;
  qukisUnmuted: boolean;
  videoQuality: VideoQualityKey;
  preferredMicId: string;
  preferredCamId: string;
  preferredSpeakerId: string;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  mirrorSelfVideo: boolean;
  mediaAutoDownload: MediaAutoDownloadKey;
  uploadQuality: UploadQualityKey;
  appLockPin: string;
  appLockTimeoutMin: number;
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

export const DEFAULT_PREFS: QukiPrefs = {
  themeMode: 'dark',
  surfaceStyle: 'glass',
  accent: 'blue',
  wallpaper: 'ambient',
  bubbleTheme: 'obsidian',
  bubbleRadius: 16,
  density: 'comfortable',
  customWallpaper: '',
  wallpaperDim: 20,
  wallpaperBlur: 0,
  fontSize: 'md',
  glassMode: 'full',
  reduceMotion: false,
  timeFormat: '24h',
  quickReaction: '❤️',
  enterToSend: true,
  messageSounds: true,
  callSounds: true,
  soundVolume: 75,
  notifTone: 'chime',
  ringtone: 'arpeggio',
  dndUntil: 0,
  dndScheduleEnabled: false,
  dndStart: '23:00',
  dndEnd: '08:00',
  notifyDm: true,
  notifyGroups: true,
  notifyChannels: true,
  notifySocial: true,
  hideNotifPreview: false,
  countMutedInBadge: false,
  webNotifications: false,
  autoplayMedia: true,
  qukisUnmuted: false,
  videoQuality: 'auto',
  preferredMicId: '',
  preferredCamId: '',
  preferredSpeakerId: '',
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  mirrorSelfVideo: true,
  mediaAutoDownload: 'always',
  uploadQuality: 'hd',
  appLockPin: '',
  appLockTimeoutMin: 5,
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

export function isDndActive(prefs: QukiPrefs = getPrefs()): boolean {
  const now = Date.now();
  if (prefs.dndUntil && prefs.dndUntil > now) return true;
  if (prefs.dndScheduleEnabled && prefs.dndStart && prefs.dndEnd) {
    const d = new Date(now);
    const curMin = d.getHours() * 60 + d.getMinutes();
    const [sh, sm] = prefs.dndStart.split(':').map((n) => parseInt(n, 10) || 0);
    const [eh, em] = prefs.dndEnd.split(':').map((n) => parseInt(n, 10) || 0);
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    if (startMin === endMin) return false;
    if (startMin < endMin) {
      return curMin >= startMin && curMin < endMin;
    }
    // Overnight window e.g. 23:00 -> 08:00
    return curMin >= startMin || curMin < endMin;
  }
  return false;
}

export function applyPrefsToDom(prefs: QukiPrefs): boolean {
  const isDark = resolveIsDark(prefs.themeMode);
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);

  root.classList.toggle('surface-clean', prefs.surfaceStyle === 'clean');
  root.classList.toggle('density-compact', prefs.density === 'compact');
  root.classList.toggle('reduce-motion', Boolean(prefs.reduceMotion));

  root.classList.remove('glass-soft', 'glass-eco');
  if (prefs.glassMode === 'soft') root.classList.add('glass-soft');
  if (prefs.glassMode === 'eco') root.classList.add('glass-eco');

  root.classList.remove('font-sm', 'font-md', 'font-lg');
  root.classList.add(`font-${prefs.fontSize}`);

  const radius = Math.max(8, Math.min(22, Number(prefs.bubbleRadius) || 16));
  root.style.setProperty('--chat-bubble-radius', `${radius}px`);

  const palette = ACCENT_PALETTES.find((p) => p.id === prefs.accent) || ACCENT_PALETTES[0];
  root.style.setProperty('--tg-accent', palette.rgb);
  root.style.setProperty('--tg-accent-hover', palette.hoverRgb);
  root.style.setProperty('--tg-accent-hex', palette.hex);

  const meta = document.getElementById('meta-theme-color');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0E1117' : '#F4F6FA');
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

export function resetPrefs(): QukiPrefs {
  const next = { ...DEFAULT_PREFS };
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

export function getStorageBreakdown(): {
  draftsBytes: number;
  wallpaperBytes: number;
  prefsBytes: number;
  totalBytes: number;
} {
  try {
    const draftsRaw = localStorage.getItem(DRAFTS_KEY) || '';
    const prefsRaw = localStorage.getItem(PREFS_KEY) || '';
    const wp = getPrefs().customWallpaper || '';
    const draftsBytes = new Blob([draftsRaw]).size;
    const wallpaperBytes = new Blob([wp]).size;
    const prefsTotal = new Blob([prefsRaw]).size;
    const prefsBytes = Math.max(0, prefsTotal - wallpaperBytes);
    return {
      draftsBytes,
      wallpaperBytes,
      prefsBytes,
      totalBytes: draftsBytes + wallpaperBytes + prefsBytes,
    };
  } catch {
    return { draftsBytes: 0, wallpaperBytes: 0, prefsBytes: 0, totalBytes: 0 };
  }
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
