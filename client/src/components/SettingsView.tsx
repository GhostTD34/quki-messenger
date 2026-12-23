import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  ImagePlus,
  KeyRound,
  Keyboard,
  Lock,
  LogOut,
  Megaphone,
  Mic,
  MonitorSmartphone,
  Moon,
  Palette,
  Play,
  RotateCcw,
  Search,
  Shield,
  Smartphone,
  Star,
  Trash2,
  User as UserIcon,
  UserX,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { api, setToken } from '../lib/api';
import {
  playSpeakerTest,
  previewNotifTone,
  previewRingtone,
} from '../lib/callSounds';
import { formatRelative } from '../lib/format';
import {
  ACCENT_PALETTES,
  getStorageBreakdown,
  isDndActive,
  type AccentKey,
  type BubbleThemeKey,
  type DensityKey,
  type FontSizeKey,
  type GlassMode,
  type MediaAutoDownloadKey,
  type NotifToneKey,
  type QukiPrefs,
  type RingtoneKey,
  type SurfaceStyle,
  type ThemeMode,
  type TimeFormatKey,
  type UploadQualityKey,
  type VideoQualityKey,
  type WallpaperKey,
} from '../lib/prefs';
import type { Chat, SessionItem, User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  me: User;
  prefs: QukiPrefs;
  chats: Chat[];
  onBack?: () => void;
  onUpdatePrefs: (patch: Partial<QukiPrefs>) => void;
  onUserUpdated: (user: User) => void;
  onEditProfile: () => void;
  onOpenCloseFriends: () => void;
  onOpenSavedTab: () => void;
  onRefreshChats: () => void;
  onClearDrafts: () => void;
  onResetPrefs?: () => void;
  onLockApp?: () => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

type SettingsSectionId =
  | 'account'
  | 'appearance'
  | 'privacy'
  | 'notifications'
  | 'media'
  | 'data'
  | 'shortcuts';

type PrivacyRule4 = 'everyone' | 'followers' | 'close_friends' | 'nobody';
type PrivacyRule3 = 'everyone' | 'close_friends' | 'nobody';
type StoryRule = 'everyone' | 'followers' | 'close_friends';

interface SectionMeta {
  id: SettingsSectionId;
  title: string;
  shortTitle: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SECTIONS: SectionMeta[] = [
  {
    id: 'account',
    title: 'Аккаунт',
    shortTitle: 'Аккаунт',
    description: 'Профиль, контакты, сохранённые публикации и каналы.',
    icon: UserIcon,
  },
  {
    id: 'appearance',
    title: 'Оформление и чаты',
    shortTitle: 'Оформление',
    description: 'Стиль интерфейса, тема, пузыри сообщений и фон чатов.',
    icon: Palette,
  },
  {
    id: 'privacy',
    title: 'Приватность и безопасность',
    shortTitle: 'Приватность',
    description: 'Видимость, доступ, код-пароль, пароль и активные сеансы.',
    icon: Shield,
  },
  {
    id: 'notifications',
    title: 'Уведомления и звуки',
    shortTitle: 'Уведомления',
    description: 'Не беспокоить, громкость, мелодии и фильтры уведомлений.',
    icon: Bell,
  },
  {
    id: 'media',
    title: 'Звонки и медиа',
    shortTitle: 'Звонки и медиа',
    description: 'Видео, обработка звука, устройства и воспроизведение Qukis.',
    icon: Video,
  },
  {
    id: 'data',
    title: 'Данные и память',
    shortTitle: 'Данные и память',
    description: 'Локальное хранилище, экспорт архива и сессия.',
    icon: HardDrive,
  },
  {
    id: 'shortcuts',
    title: 'Клавиши и жесты',
    shortTitle: 'Клавиши и жесты',
    description: 'Быстрые сочетания для десктопа, жесты и установка на телефон.',
    icon: Keyboard,
  },
];

interface SearchItem {
  id: string;
  section: SettingsSectionId;
  label: string;
  keywords: string;
}

const SEARCH_INDEX: SearchItem[] = [
  { id: 'profile', section: 'account', label: 'Профиль и фото', keywords: 'имя аватар био профиль аккаунт' },
  { id: 'contacts', section: 'account', label: 'Юзернейм, телефон и email', keywords: 'username логин телефон почта email контакт' },
  { id: 'saved', section: 'account', label: 'Сохранённые публикации', keywords: 'закладки посты saved' },
  { id: 'channels', section: 'account', label: 'Каналы в профиле', keywords: 'канал закрепить' },
  { id: 'delete-acc', section: 'account', label: 'Удалить аккаунт', keywords: 'удалить аккаунт навсегда опасная зона' },

  { id: 'surface', section: 'appearance', label: 'Стиль интерфейса (Стекло / Чистый)', keywords: 'стиль плоский чистый стекло градиент пятна' },
  { id: 'theme', section: 'appearance', label: 'Тема приложения', keywords: 'тёмная светлая система theme dark light' },
  { id: 'accent', section: 'appearance', label: 'Акцентный цвет', keywords: 'цвет палитра сапфир аметист фламинго неон изумруд закат' },
  { id: 'glass', section: 'appearance', label: 'Интенсивность стекла', keywords: 'стекло блюр эконом мягкий полный' },
  { id: 'bubble', section: 'appearance', label: 'Стиль и скругление пузырей', keywords: 'пузыри сообщения углы скругление obsidian neon aurora sunset' },
  { id: 'density', section: 'appearance', label: 'Плотность интерфейса', keywords: 'компактный обычный плотность' },
  { id: 'font', section: 'appearance', label: 'Размер текста в чатах', keywords: 'шрифт размер текст font s m l' },
  { id: 'wallpaper', section: 'appearance', label: 'Фон чатов и своё фото', keywords: 'обои фон фото картинка размытие затемнение' },
  { id: 'enter', section: 'appearance', label: 'Отправка по Enter', keywords: 'enter shift ввод клавиатура' },
  { id: 'timefmt', section: 'appearance', label: 'Формат времени (24ч / 12ч)', keywords: 'время часы 24 12 am pm' },
  { id: 'quickreact', section: 'appearance', label: 'Быстрая реакция двойным кликом', keywords: 'реакция эмодзи лайк двойной клик' },
  { id: 'motion', section: 'appearance', label: 'Уменьшить анимации', keywords: 'анимации motion лаги производительность' },

  { id: 'lastseen', section: 'privacy', label: 'Статус «в сети»', keywords: 'онлайн время входа last seen' },
  { id: 'stories-priv', section: 'privacy', label: 'Кто видит сторис', keywords: 'сторис приватность видимость' },
  { id: 'receipts', section: 'privacy', label: 'Отчёты о прочтении', keywords: 'галочки прочитано read receipts' },
  { id: 'typing-priv', section: 'privacy', label: 'Статус «печатает…»', keywords: 'печатает typing набор текста' },
  { id: 'msg-priv', section: 'privacy', label: 'Кто может писать и звонить', keywords: 'писать звонить группы приглашать' },
  { id: 'friends', section: 'privacy', label: 'Близкие друзья', keywords: 'близкие друзья сторис заметки' },
  { id: 'blocks', section: 'privacy', label: 'Чёрный список', keywords: 'блокировка заблокировать бан разблокировать' },
  { id: 'applock', section: 'privacy', label: 'Код-пароль (App Lock)', keywords: 'pin код пароль блокировка автоблокировка' },
  { id: 'password', section: 'privacy', label: 'Сменить пароль', keywords: 'пароль безопасность вход password' },
  { id: 'sessions', section: 'privacy', label: 'Активные сеансы и устройства', keywords: 'сессии сеансы устройства выйти везде logout all' },

  { id: 'dnd', section: 'notifications', label: 'Режим «Не беспокоить»', keywords: 'dnd тишина расписание ночь' },
  { id: 'volume', section: 'notifications', label: 'Громкость и мелодии', keywords: 'громкость звук мелодия рингтон прослушать' },
  { id: 'notif-types', section: 'notifications', label: 'Типы уведомлений', keywords: 'личные группы каналы лайки комментарии подписки' },
  { id: 'web-push', section: 'notifications', label: 'Push-уведомления и предпросмотр', keywords: 'push браузер скрыть текст счётчик' },

  { id: 'quality', section: 'media', label: 'Качество видео в звонках', keywords: 'hd 720p авто эконом качество видео' },
  { id: 'audio-proc', section: 'media', label: 'Шумоподавление и эхоподавление', keywords: 'шумоподавление эхо автоусиление микрофон' },
  { id: 'devices', section: 'media', label: 'Микрофон, камера и динамики', keywords: 'микрофон камера динамик тест проверка' },
  { id: 'autodl', section: 'media', label: 'Автозагрузка и качество медиа', keywords: 'автозагрузка фото видео качество wi-fi' },
  { id: 'qukis', section: 'media', label: 'Qukis: автовоспроизведение и звук', keywords: 'qukis автовоспроизведение звук mute' },

  { id: 'storage', section: 'data', label: 'Локальное хранилище и черновики', keywords: 'память черновики очистить размер обои' },
  { id: 'reset', section: 'data', label: 'Сбросить настройки', keywords: 'сброс заводские default reset' },
  { id: 'export', section: 'data', label: 'Экспорт данных (JSON)', keywords: 'экспорт скачать архив json backup' },
  { id: 'logout', section: 'data', label: 'Выйти из аккаунта', keywords: 'выход сессия logout' },

  { id: 'keys', section: 'shortcuts', label: 'Горячие клавиши и жесты', keywords: 'клавиши ctrl alt esc жесты pwa приложение телефон' },
];

const THEME_LABELS: Record<ThemeMode, string> = {
  dark: 'Тёмная',
  light: 'Светлая',
  system: 'Система',
};

const FONT_LABELS: Record<FontSizeKey, string> = {
  sm: '13.5 px',
  md: '15 px',
  lg: '16.5 px',
};

const VIDEO_LABELS: Record<VideoQualityKey, string> = {
  auto: 'Авто',
  hd: 'HD 720p',
  eco: 'Эконом',
};

const RULE4_OPTIONS: Array<{ id: PrivacyRule4; label: string }> = [
  { id: 'everyone', label: 'Все' },
  { id: 'followers', label: 'Подписчики' },
  { id: 'close_friends', label: 'Близкие' },
  { id: 'nobody', label: 'Никто' },
];

const RULE3_OPTIONS: Array<{ id: PrivacyRule3; label: string }> = [
  { id: 'everyone', label: 'Все' },
  { id: 'close_friends', label: 'Близкие' },
  { id: 'nobody', label: 'Никто' },
];

const STORY_RULE_OPTIONS: Array<{ id: StoryRule; label: string }> = [
  { id: 'everyone', label: 'Все' },
  { id: 'followers', label: 'Подписчики' },
  { id: 'close_friends', label: 'Близкие' },
];

const BUBBLE_THEMES: Array<{ id: BubbleThemeKey; label: string; color: string }> = [
  { id: 'obsidian', label: 'Базовый', color: '#2B5278' },
  { id: 'neon', label: 'Индиго', color: '#5A4E9E' },
  { id: 'aurora', label: 'Хвойный', color: '#225444' },
  { id: 'sunset', label: 'Графит', color: '#4B5563' },
];

const QUICK_EMOJIS = ['❤️', '🔥', '👍', '😂', '😮', '🙏'];

const NOTIF_TONES: Array<{ id: NotifToneKey; label: string }> = [
  { id: 'chime', label: 'Перезвон' },
  { id: 'pop', label: 'Поп' },
  { id: 'bell', label: 'Колокольчик' },
  { id: 'crystal', label: 'Кристалл' },
];

const RINGTONES: Array<{ id: RingtoneKey; label: string }> = [
  { id: 'arpeggio', label: 'Арпеджио' },
  { id: 'classic', label: 'Классика' },
  { id: 'minimal', label: 'Минимал' },
  { id: 'pulse', label: 'Пульс' },
];

const LOCK_TIMEOUTS = [
  { value: '0', label: 'Только вручную' },
  { value: '1', label: 'Через 1 минуту' },
  { value: '5', label: 'Через 5 минут' },
  { value: '15', label: 'Через 15 минут' },
  { value: '30', label: 'Через 30 минут' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export const SettingsView: React.FC<Props> = ({
  me,
  prefs,
  chats,
  onBack,
  onUpdatePrefs,
  onUserUpdated,
  onEditProfile,
  onOpenCloseFriends,
  onOpenSavedTab,
  onRefreshChats,
  onClearDrafts,
  onResetPrefs,
  onLockApp,
  onLogout,
  onToast,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('account');
  const [mobileSection, setMobileSection] = useState<SettingsSectionId | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Contact form state
  const [editUsername, setEditUsername] = useState(me.username || '');
  const [editPhone, setEditPhone] = useState(me.phone || '');
  const [editEmail, setEditEmail] = useState(me.email || '');
  const [contactBusy, setContactBusy] = useState(false);

  // Blocked users + search to block
  const [blockedUsers, setBlockedUsers] = useState<User[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(false);
  const [blockSearch, setBlockSearch] = useState('');
  const [blockCandidates, setBlockCandidates] = useState<User[]>([]);

  // Active sessions
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionsBusy, setSessionsBusy] = useState(false);

  // Change password state
  const [pwOpen, setPwOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showCurPw, setShowCurPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);

  // App Lock PIN setup
  const [pinSetupOpen, setPinSetupOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');

  // Delete account state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePw, setDeletePw] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Confirmations
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [storageStats, setStorageStats] = useState(() => getStorageBreakdown());

  // Custom wallpaper upload ref
  const wpFileRef = useRef<HTMLInputElement>(null);

  // Mic & Camera self-test state
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [testingMedia, setTestingMedia] = useState(false);
  const [testHasVideo, setTestHasVideo] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const testStreamRef = useRef<MediaStream | null>(null);
  const testVideoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | null>(null);
  const testCtxRef = useRef<AudioContext | null>(null);
  const mountedRef = useRef(true);
  const startingTestRef = useRef(false);

  const ownedChannels = chats.filter((c) => c.type === 'channel' && c.role === 'owner');
  const activePalette = useMemo(
    () => ACCENT_PALETTES.find((p) => p.id === prefs.accent) || ACCENT_PALETTES[0],
    [prefs.accent]
  );

  const dndActive = isDndActive(prefs);

  useEffect(() => {
    setEditUsername(me.username || '');
    setEditPhone(me.phone || '');
    setEditEmail(me.email || '');
  }, [me.username, me.phone, me.email]);

  useEffect(() => {
    setStorageStats(getStorageBreakdown());
  }, [prefs.customWallpaper, prefs.accent, prefs.themeMode, activeSection, mobileSection]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_INDEX.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const loadSessions = () => {
    setLoadingSessions(true);
    api<{ sessions: SessionItem[] }>('/api/auth/sessions')
      .then((res) => {
        if (mountedRef.current) setSessions(res.sessions || []);
      })
      .catch(() => {})
      .finally(() => {
        if (mountedRef.current) setLoadingSessions(false);
      });
  };

  const stopMediaTest = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (testCtxRef.current) {
      testCtxRef.current.close().catch(() => {});
      testCtxRef.current = null;
    }
    if (testStreamRef.current) {
      testStreamRef.current.getTracks().forEach((t) => t.stop());
      testStreamRef.current = null;
    }
    if (testVideoRef.current) {
      testVideoRef.current.srcObject = null;
    }
    setMicLevel(0);
    setTestHasVideo(false);
    setTestingMedia(false);
  };

  useEffect(() => {
    mountedRef.current = true;
    setLoadingBlocks(true);
    api<{ users: User[] }>('/api/blocks')
      .then((res) => {
        if (mountedRef.current) setBlockedUsers(res.users || []);
      })
      .catch(() => {})
      .finally(() => {
        if (mountedRef.current) setLoadingBlocks(false);
      });

    loadSessions();

    navigator.mediaDevices?.enumerateDevices?.()
      .then((list) => {
        if (mountedRef.current) setDevices(list);
      })
      .catch(() => {});

    return () => {
      mountedRef.current = false;
      stopMediaTest();
    };
  }, []);

  useEffect(() => {
    if (testingMedia && testHasVideo && testVideoRef.current && testStreamRef.current) {
      testVideoRef.current.srcObject = testStreamRef.current;
      testVideoRef.current.play().catch(() => {});
    }
  }, [testingMedia, testHasVideo]);

  // Debounced user search for blocking inside Settings
  useEffect(() => {
    const q = blockSearch.trim();
    if (!q) {
      setBlockCandidates([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      api<{ users: User[] }>(`/api/users?q=${encodeURIComponent(q)}`)
        .then((res) => {
          if (cancelled) return;
          const blockedIds = new Set(blockedUsers.map((u) => u.id));
          setBlockCandidates(
            (res.users || []).filter((u) => u.id !== me.id && !blockedIds.has(u.id)).slice(0, 5)
          );
        })
        .catch(() => {});
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [blockSearch, blockedUsers, me.id]);

  const selectDesktopSection = (id: SettingsSectionId) => {
    if (id !== 'media') stopMediaTest();
    if (id !== 'data') {
      setLogoutConfirmOpen(false);
      setResetConfirmOpen(false);
    }
    if (id === 'privacy') loadSessions();
    setActiveSection(id);
  };

  const selectMobileSection = (id: SettingsSectionId | null) => {
    if (id !== 'media') stopMediaTest();
    if (id !== 'data') {
      setLogoutConfirmOpen(false);
      setResetConfirmOpen(false);
    }
    if (id === 'privacy') loadSessions();
    setMobileSection(id);
  };

  const jumpToSearchResult = (item: SearchItem, isMobile: boolean) => {
    if (isMobile) selectMobileSection(item.section);
    else selectDesktopSection(item.section);
    if (item.id === 'password') setPwOpen(true);
    if (item.id === 'applock') setPinSetupOpen(true);
    if (item.id === 'delete-acc') setDeleteOpen(true);
    setSearchQuery('');
  };

  const handleCopyUsername = async () => {
    try {
      await navigator.clipboard.writeText(`@${me.username}`);
      onToast(`@${me.username} скопирован`);
    } catch {
      onToast(`@${me.username}`);
    }
  };

  const handleSaveContacts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactBusy) return;
    setContactBusy(true);
    const fd = new FormData();
    fd.append('username', editUsername.trim().replace(/^@/, ''));
    fd.append('phone', editPhone.trim());
    fd.append('email', editEmail.trim());
    try {
      const res = await api<{ user: User; token?: string }>('/api/users/me', {
        method: 'PATCH',
        body: fd,
      });
      if (res.token) setToken(res.token);
      onUserUpdated(res.user);
      onRefreshChats();
      onToast('Контакты обновлены');
    } catch (err: any) {
      onToast(err.message || 'Не удалось сохранить контакты');
    } finally {
      setContactBusy(false);
    }
  };

  const handleAccentChange = async (accent: AccentKey) => {
    onUpdatePrefs({ accent });
    const fd = new FormData();
    fd.append('theme_accent', accent);
    try {
      const res = await api<{ user: User }>('/api/users/me', { method: 'PATCH', body: fd });
      onUserUpdated(res.user);
    } catch (err: any) {
      onToast(err.message || 'Не удалось сохранить цвет акцента');
    }
  };

  const handlePrivacyChange = async (patch: {
    privacy_last_seen?: PrivacyRule3;
    privacy_read_receipts?: boolean;
    privacy_messages?: PrivacyRule4;
    privacy_calls?: PrivacyRule4;
    privacy_groups?: PrivacyRule4;
    privacy_stories?: StoryRule;
    privacy_typing?: boolean;
  }) => {
    const fd = new FormData();
    Object.entries(patch).forEach(([k, v]) => {
      if (v !== undefined) fd.append(k, String(v));
    });
    try {
      const res = await api<{ user: User }>('/api/users/me', { method: 'PATCH', body: fd });
      onUserUpdated(res.user);
      onToast('Приватность обновлена');
    } catch (err: any) {
      onToast(err.message || 'Ошибка сохранения приватности');
    }
  };

  const handleWallpaperUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Выберите изображение (JPG, PNG, WebP)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 900;
        let { width, height } = img;
        if (Math.max(width, height) > maxSide) {
          const ratio = maxSide / Math.max(width, height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        onUpdatePrefs({ customWallpaper: dataUrl });
        onToast('Свой фон установлен');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleMediaTest = async () => {
    if (testingMedia) {
      stopMediaTest();
      return;
    }
    if (startingTestRef.current) return;
    startingTestRef.current = true;
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: prefs.preferredMicId ? { ideal: prefs.preferredMicId } : undefined,
            echoCancellation: prefs.echoCancellation,
            noiseSuppression: prefs.noiseSuppression,
            autoGainControl: prefs.autoGainControl,
          },
          video: prefs.preferredCamId
            ? { deviceId: { ideal: prefs.preferredCamId }, width: { ideal: 640 } }
            : { width: { ideal: 640 } },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: prefs.preferredMicId ? { ideal: prefs.preferredMicId } : undefined,
            echoCancellation: prefs.echoCancellation,
            noiseSuppression: prefs.noiseSuppression,
            autoGainControl: prefs.autoGainControl,
          },
          video: false,
        });
      }

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      testStreamRef.current = stream;
      setTestHasVideo(stream.getVideoTracks().length > 0);
      setTestingMedia(true);

      navigator.mediaDevices?.enumerateDevices?.()
        .then((list) => {
          if (mountedRef.current) setDevices(list);
        })
        .catch(() => {});

      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (AC && stream.getAudioTracks().length > 0) {
        const ctx = new AC();
        testCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!mountedRef.current || !testCtxRef.current) return;
          analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i] - 128) / 128;
            if (v > peak) peak = v;
          }
          setMicLevel(Math.min(100, Math.round(peak * 220)));
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }
    } catch {
      onToast('Нет доступа к микрофону или камере');
    } finally {
      startingTestRef.current = false;
    }
  };

  const resetPasswordForm = () => {
    setCurPw('');
    setNewPw('');
    setConfirmPw('');
    setShowCurPw(false);
    setShowNewPw(false);
    setShowConfirmPw(false);
    setPwOpen(false);
  };

  const passwordsMismatch = confirmPw.length > 0 && newPw !== confirmPw;
  const canSubmitPw = !pwBusy && curPw.length > 0 && newPw.length >= 6 && confirmPw === newPw;

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitPw) return;
    setPwBusy(true);
    try {
      const res = await api<{ ok: boolean; token?: string }>('/api/auth/change-password', {
        method: 'POST',
        json: { current_password: curPw, new_password: newPw },
      });
      if (res.token) setToken(res.token);
      resetPasswordForm();
      loadSessions();
      onToast('Пароль изменён');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setPwBusy(false);
    }
  };

  const handleBlockUser = async (target: User) => {
    try {
      await api(`/api/blocks/${target.id}`, { method: 'POST' });
      setBlockedUsers((prev) => [target, ...prev.filter((u) => u.id !== target.id)]);
      setBlockSearch('');
      setBlockCandidates([]);
      onToast(`${target.display_name} заблокирован`);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const unblock = async (uid: number) => {
    try {
      await api(`/api/blocks/${uid}`, { method: 'DELETE' });
      setBlockedUsers((prev) => prev.filter((u) => u.id !== uid));
      onToast('Пользователь разблокирован');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      const res = await api<{ ok: boolean; is_current?: boolean }>(
        `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' }
      );
      if (res.is_current) {
        onLogout();
        return;
      }
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      onToast('Сеанс завершён');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const handleLogoutOthers = async () => {
    if (sessionsBusy) return;
    setSessionsBusy(true);
    try {
      const res = await api<{ ok: boolean; token?: string }>('/api/auth/logout-all', {
        method: 'POST',
        json: { keep_current: true },
      });
      if (res.token) setToken(res.token);
      loadSessions();
      onToast('Все остальные сеансы завершены');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setSessionsBusy(false);
    }
  };

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pinInput)) {
      return onToast('Код-пароль должен состоять из 4 цифр');
    }
    if (pinInput !== pinConfirm) {
      return onToast('Коды не совпадают');
    }
    onUpdatePrefs({ appLockPin: pinInput });
    setPinInput('');
    setPinConfirm('');
    setPinSetupOpen(false);
    onToast('Код-пароль установлен');
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePw || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await api('/api/users/me/delete', {
        method: 'POST',
        json: { password: deletePw },
      });
      onToast('Аккаунт удалён');
      onLogout();
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleExportData = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const data = await api<Record<string, any>>('/api/users/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quki-export-${me.username}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Архив данных скачан');
    } catch (err: any) {
      onToast(err.message || 'Не удалось экспортировать данные');
    } finally {
      setExportBusy(false);
    }
  };

  const toggleLinkChannel = async (chatId: number) => {
    try {
      const res = await api<{ linked?: boolean; linked_to_profile?: boolean }>(
        `/api/chats/${chatId}/link-profile`,
        { method: 'POST' }
      );
      const isLinked = Boolean(res.linked ?? res.linked_to_profile);
      onRefreshChats();
      onToast(isLinked ? 'Канал закреплён в профиле' : 'Канал откреплён');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const toggleWebNotifications = async () => {
    if (prefs.webNotifications) {
      onUpdatePrefs({ webNotifications: false });
      return;
    }
    if (typeof Notification === 'undefined') {
      return onToast('Браузер не поддерживает системные уведомления');
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      onUpdatePrefs({ webNotifications: true });
      onToast('Системные уведомления включены');
    } else {
      onToast('Разрешение на уведомления не выдано');
    }
  };

  const setDndPreset = (mode: 'off' | '1h' | '8h' | 'morning') => {
    if (mode === 'off') {
      onUpdatePrefs({ dndUntil: 0, dndScheduleEnabled: false });
      return;
    }
    if (mode === '1h') {
      onUpdatePrefs({ dndUntil: Date.now() + 3600_000 });
      onToast('Не беспокоить: 1 час');
      return;
    }
    if (mode === '8h') {
      onUpdatePrefs({ dndUntil: Date.now() + 8 * 3600_000 });
      onToast('Не беспокоить: 8 часов');
      return;
    }
    const target = new Date();
    target.setHours(8, 0, 0, 0);
    if (target.getTime() <= Date.now()) target.setDate(target.getDate() + 1);
    onUpdatePrefs({ dndUntil: target.getTime() });
    onToast('Не беспокоить до 08:00');
  };

  // Deduplicate devices and ignore empty placeholders before permission granted
  const { micOptions, camOptions, speakerOptions, hasHiddenDeviceLabels } = useMemo(() => {
    const seenMics = new Set<string>();
    const seenCams = new Set<string>();
    const seenSpk = new Set<string>();
    const mOpts: Array<{ value: string; label: string }> = [{ value: '', label: 'По умолчанию' }];
    const cOpts: Array<{ value: string; label: string }> = [{ value: '', label: 'По умолчанию' }];
    const sOpts: Array<{ value: string; label: string }> = [{ value: '', label: 'По умолчанию' }];
    let hiddenLabels = false;
    let micIdx = 1;
    let camIdx = 1;
    let spkIdx = 1;

    for (const d of devices) {
      if (d.kind === 'audioinput') {
        if (!d.deviceId) { hiddenLabels = true; continue; }
        if (seenMics.has(d.deviceId)) continue;
        seenMics.add(d.deviceId);
        if (!d.label) hiddenLabels = true;
        mOpts.push({ value: d.deviceId, label: d.label || `Микрофон ${micIdx++}` });
      } else if (d.kind === 'videoinput') {
        if (!d.deviceId) { hiddenLabels = true; continue; }
        if (seenCams.has(d.deviceId)) continue;
        seenCams.add(d.deviceId);
        if (!d.label) hiddenLabels = true;
        cOpts.push({ value: d.deviceId, label: d.label || `Камера ${camIdx++}` });
      } else if (d.kind === 'audiooutput') {
        if (!d.deviceId || seenSpk.has(d.deviceId)) continue;
        seenSpk.add(d.deviceId);
        sOpts.push({ value: d.deviceId, label: d.label || `Динамики ${spkIdx++}` });
      }
    }
    return {
      micOptions: mOpts,
      camOptions: cOpts,
      speakerOptions: sOpts,
      hasHiddenDeviceLabels: hiddenLabels,
    };
  }, [devices]);

  const lsMode: PrivacyRule3 = me.privacy_last_seen || 'everyone';
  const readReceipts = me.privacy_read_receipts !== false;
  const typingVisible = me.privacy_typing !== false;
  const msgRule: PrivacyRule4 = me.privacy_messages || 'everyone';
  const callRule: PrivacyRule4 = me.privacy_calls || 'everyone';
  const groupRule: PrivacyRule4 = me.privacy_groups || 'everyone';
  const storyRule: StoryRule = me.privacy_stories || 'everyone';
  const isNotifDenied = typeof Notification !== 'undefined' && Notification.permission === 'denied';
  const isDarkDom = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const otherSessionsCount = sessions.filter((s) => !s.is_current).length;

  const getSectionSummary = (id: SettingsSectionId): string => {
    switch (id) {
      case 'account':
        return `@${me.username}${ownedChannels.length ? ` · Каналы: ${ownedChannels.length}` : ''}`;
      case 'appearance':
        return `${THEME_LABELS[prefs.themeMode]} · ${prefs.surfaceStyle === 'clean' ? 'Чистый' : 'Стекло'} · ${activePalette.label}`;
      case 'privacy':
        return `Сеансов: ${sessions.length || 1}${prefs.appLockPin ? ' · PIN вкл.' : ''}`;
      case 'notifications':
        return dndActive ? 'Не беспокоить' : `Громкость ${prefs.soundVolume}%`;
      case 'media':
        return `Видео: ${VIDEO_LABELS[prefs.videoQuality]}`;
      case 'data':
        return `Занято: ${formatBytes(storageStats.totalBytes)}`;
      case 'shortcuts':
        return 'Шорткаты и PWA';
    }
  };

  const renderSectionContent = (sectionId: SettingsSectionId, isMobilePane: boolean) => {
    if (sectionId === 'account') {
      const contactDirty =
        editUsername.trim().replace(/^@/, '') !== (me.username || '') ||
        editPhone.trim() !== (me.phone || '') ||
        editEmail.trim() !== (me.email || '');

      return (
        <div className="space-y-6">
          <SettingsGroup title="Профиль">
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={me.avatar_url}
                    alt=""
                    className="w-14 h-14 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
                  />
                  <div className="min-w-0">
                    <div className="text-[16px] font-semibold text-tg-text truncate leading-tight">
                      {me.display_name}
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyUsername}
                      className="mt-0.5 inline-flex items-center gap-1 text-[13px] text-tg-accent hover:opacity-80"
                    >
                      <span>@{me.username}</span>
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onEditProfile}
                  className="h-9 px-3.5 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text shrink-0 transition"
                >
                  Изменить
                </button>
              </div>
              {me.bio && (
                <p className="text-[13px] text-tg-muted leading-relaxed pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                  {me.bio}
                </p>
              )}
            </div>
          </SettingsGroup>

          <SettingsGroup title="Контакты и юзернейм">
            <form onSubmit={handleSaveContacts} className="p-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-medium text-tg-muted mb-1">
                    Имя пользователя (@username)
                  </label>
                  <input
                    type="text"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    placeholder="username"
                    className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-tg-muted mb-1">
                    Телефон
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="+7 999 000-00-00"
                    className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-tg-muted mb-1">
                    Email
                  </label>
                  <input
                    type="text"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11.5px] text-tg-subtle">
                  {contactDirty ? 'Есть несохранённые изменения' : 'Все контакты актуальны'}
                </span>
                <button
                  type="submit"
                  disabled={!contactDirty || contactBusy}
                  className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium disabled:opacity-40 disabled:shadow-none shrink-0"
                >
                  {contactBusy ? 'Сохраняю...' : 'Сохранить'}
                </button>
              </div>
            </form>
          </SettingsGroup>

          <SettingsGroup title="Контент и каналы">
            <SettingNavRow
              icon={<Bookmark className="w-[18px] h-[18px]" />}
              label="Сохранённые публикации"
              description="Закладки и сохранённые посты"
              onClick={onOpenSavedTab}
            />
            {ownedChannels.map((ch) => {
              const linked = ch.linked_user_id === me.id;
              return (
                <div
                  key={ch.id}
                  className="min-h-[56px] px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                      <Megaphone className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-tg-text truncate">
                        {ch.title}
                      </div>
                      <div className="text-[12px] text-tg-muted leading-snug">
                        Отображать ссылку в вашем профиле
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleLinkChannel(ch.id)}
                    className={`h-8 px-3 rounded-lg text-[12.5px] font-medium shrink-0 transition ${
                      linked
                        ? 'bg-tg-accent/15 text-tg-accent hover:bg-tg-accent/20'
                        : 'glass-btn text-tg-text hover:brightness-105'
                    }`}
                  >
                    {linked ? 'В профиле' : 'Закрепить'}
                  </button>
                </div>
              );
            })}
          </SettingsGroup>

          {!me.is_dev && (
            <SettingsGroup title="Опасная зона">
              <button
                type="button"
                onClick={() => setDeleteOpen((v) => !v)}
                className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left settings-row-interactive"
              >
                <div>
                  <div className="text-[14px] font-medium text-rose-600 dark:text-rose-400">
                    Удалить аккаунт
                  </div>
                  <div className="text-[12px] text-tg-muted">
                    Необратимое удаление профиля и всех сообщений
                  </div>
                </div>
                <ChevronRight
                  className={`w-4 h-4 text-tg-muted transition-transform ${
                    deleteOpen ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {deleteOpen && (
                <form onSubmit={handleDeleteAccount} className="px-4 py-3.5 space-y-3">
                  <div className="text-[12.5px] text-rose-600 dark:text-rose-400">
                    Введите текущий пароль для подтверждения удаления аккаунта @{me.username}:
                  </div>
                  <input
                    type="password"
                    value={deletePw}
                    onChange={(e) => setDeletePw(e.target.value)}
                    placeholder="Текущий пароль"
                    className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text focus:outline-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteOpen(false);
                        setDeletePw('');
                      }}
                      className="h-9 px-3.5 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={!deletePw || deleteBusy}
                      className="h-9 px-3.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-[13px] font-medium disabled:opacity-45"
                    >
                      {deleteBusy ? 'Удаляю...' : 'Удалить навсегда'}
                    </button>
                  </div>
                </form>
              )}
            </SettingsGroup>
          )}
        </div>
      );
    }

    if (sectionId === 'appearance') {
      return (
        <div className="space-y-6">
          <ChatAppearancePreview
            wallpaper={prefs.wallpaper}
            customWallpaper={prefs.customWallpaper}
            wallpaperDim={prefs.wallpaperDim}
            wallpaperBlur={prefs.wallpaperBlur}
            bubbleTheme={prefs.bubbleTheme}
            bubbleRadius={prefs.bubbleRadius}
            density={prefs.density}
            quickReaction={prefs.quickReaction}
            timeFormat={prefs.timeFormat}
          />

          <SettingsGroup title="Поверхность и тема">
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Стиль интерфейса</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  «Чистый» убирает градиентные пятна на фоне
                </div>
              </div>
              <SegmentedControl<SurfaceStyle>
                value={prefs.surfaceStyle}
                onChange={(surfaceStyle) => onUpdatePrefs({ surfaceStyle })}
                options={[
                  { id: 'clean', label: 'Чистый' },
                  { id: 'glass', label: 'Стекло' },
                ]}
              />
            </div>

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Тема приложения</div>
                <div className="text-[12px] text-tg-muted mt-0.5">Цветовая схема интерфейса</div>
              </div>
              <SegmentedControl<ThemeMode>
                value={prefs.themeMode}
                onChange={(themeMode) => onUpdatePrefs({ themeMode })}
                options={[
                  { id: 'dark', label: 'Тёмная' },
                  { id: 'light', label: 'Светлая' },
                  { id: 'system', label: 'Система' },
                ]}
              />
            </div>

            <div className="px-4 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[14px] font-medium text-tg-text">Акцентный цвет</div>
                  <div className="text-[12px] text-tg-muted mt-0.5">Кнопки, ссылки и активные вкладки</div>
                </div>
                <span className="text-[12.5px] font-medium text-tg-muted shrink-0">
                  {activePalette.label}
                </span>
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                {ACCENT_PALETTES.map((p) => {
                  const active = prefs.accent === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-label={p.label}
                      aria-pressed={active}
                      title={p.label}
                      onClick={() => handleAccentChange(p.id)}
                      style={{
                        backgroundColor: p.hex,
                        boxShadow: active
                          ? `0 0 0 2px ${isDarkDom ? '#161922' : '#FFFFFF'}, 0 0 0 4px ${p.hex}`
                          : undefined,
                      }}
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-white transition-transform hover:scale-105 ${
                        active ? 'scale-105' : ''
                      }`}
                    >
                      {active && <Check className="w-4 h-4 stroke-[2.8]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {prefs.surfaceStyle === 'glass' && (
              <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[14px] font-medium text-tg-text">Эффект стекла</div>
                  <div className="text-[12px] text-tg-muted mt-0.5">
                    Снизьте уровень для экономии заряда
                  </div>
                </div>
                <SegmentedControl<GlassMode>
                  value={prefs.glassMode}
                  onChange={(glassMode) => onUpdatePrefs({ glassMode })}
                  options={[
                    { id: 'full', label: 'Полный' },
                    { id: 'soft', label: 'Мягкий' },
                    { id: 'eco', label: 'Эконом' },
                  ]}
                />
              </div>
            )}
          </SettingsGroup>

          <SettingsGroup title="Сообщения и сетка">
            <div className="px-4 py-3.5 space-y-2.5">
              <div className="text-[14px] font-medium text-tg-text">Стиль исходящих пузырей</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {BUBBLE_THEMES.map((bt) => {
                  const active = prefs.bubbleTheme === bt.id;
                  return (
                    <button
                      key={bt.id}
                      type="button"
                      onClick={() => onUpdatePrefs({ bubbleTheme: bt.id })}
                      className={`h-10 px-2.5 rounded-xl flex items-center gap-2 border text-[12.5px] font-medium transition ${
                        active
                          ? 'border-tg-accent bg-tg-accent/10 text-tg-text'
                          : 'border-black/10 dark:border-white/10 text-tg-muted hover:text-tg-text'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                        style={{ backgroundColor: bt.color }}
                      />
                      <span className="truncate">{bt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="px-4 py-3.5 space-y-2">
              <div className="flex items-center justify-between text-[14px]">
                <span className="font-medium text-tg-text">Скругление углов сообщений</span>
                <span className="text-[12.5px] text-tg-muted tabular-nums">
                  {prefs.bubbleRadius} px
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={22}
                value={prefs.bubbleRadius}
                onChange={(e) => onUpdatePrefs({ bubbleRadius: Number(e.target.value) })}
                className="settings-range w-full"
              />
            </div>

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Размер текста</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Сейчас: {FONT_LABELS[prefs.fontSize]}
                </div>
              </div>
              <SegmentedControl<FontSizeKey>
                value={prefs.fontSize}
                onChange={(fontSize) => onUpdatePrefs({ fontSize })}
                options={[
                  { id: 'sm', label: 'S' },
                  { id: 'md', label: 'M' },
                  { id: 'lg', label: 'L' },
                ]}
              />
            </div>

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Плотность</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Отступы внутри сообщений в чатах
                </div>
              </div>
              <SegmentedControl<DensityKey>
                value={prefs.density}
                onChange={(density) => onUpdatePrefs({ density })}
                options={[
                  { id: 'comfortable', label: 'Обычный' },
                  { id: 'compact', label: 'Компактный' },
                ]}
              />
            </div>
          </SettingsGroup>

          <SettingsGroup title="Фон чатов">
            <div className="p-3.5 space-y-3.5">
              <WallpaperPicker
                value={prefs.wallpaper}
                hasCustom={Boolean(prefs.customWallpaper)}
                onChange={(wallpaper) => onUpdatePrefs({ wallpaper, customWallpaper: '' })}
              />

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  ref={wpFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleWallpaperUpload}
                />
                <button
                  type="button"
                  onClick={() => wpFileRef.current?.click()}
                  className="h-9 px-3.5 rounded-xl glass-btn text-[13px] font-medium text-tg-text inline-flex items-center gap-2 hover:brightness-105"
                >
                  <ImagePlus className="w-4 h-4" />
                  Загрузить своё фото
                </button>
                {prefs.customWallpaper && (
                  <button
                    type="button"
                    onClick={() => onUpdatePrefs({ customWallpaper: '' })}
                    className="h-9 px-3.5 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 text-[13px] font-medium hover:bg-rose-500/20"
                  >
                    Убрать фото
                  </button>
                )}
              </div>

              {prefs.customWallpaper && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12px] text-tg-muted">
                      <span>Затемнение</span>
                      <span className="tabular-nums">{prefs.wallpaperDim}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={75}
                      value={prefs.wallpaperDim}
                      onChange={(e) => onUpdatePrefs({ wallpaperDim: Number(e.target.value) })}
                      className="settings-range w-full"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[12px] text-tg-muted">
                      <span>Размытие</span>
                      <span className="tabular-nums">{prefs.wallpaperBlur} px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      value={prefs.wallpaperBlur}
                      onChange={(e) => onUpdatePrefs({ wallpaperBlur: Number(e.target.value) })}
                      className="settings-range w-full"
                    />
                  </div>
                </div>
              )}
            </div>
          </SettingsGroup>

          <SettingsGroup title="Поведение чатов">
            <SettingSwitch
              label="Отправка по Enter"
              description="Shift + Enter — перенос строки"
              checked={prefs.enterToSend}
              onToggle={() => onUpdatePrefs({ enterToSend: !prefs.enterToSend })}
            />

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Формат времени</div>
                <div className="text-[12px] text-tg-muted mt-0.5">Метки времени на сообщениях</div>
              </div>
              <SegmentedControl<TimeFormatKey>
                value={prefs.timeFormat}
                onChange={(timeFormat) => onUpdatePrefs({ timeFormat })}
                options={[
                  { id: '24h', label: '24 часа' },
                  { id: '12h', label: '12 ч (AM/PM)' },
                ]}
              />
            </div>

            <div className="px-4 py-3.5 space-y-2.5">
              <div>
                <div className="text-[14px] font-medium text-tg-text">
                  Быстрая реакция (двойной клик)
                </div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Ставится при двойном тапе или клике по сообщению
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {QUICK_EMOJIS.map((em) => {
                  const active = prefs.quickReaction === em;
                  return (
                    <button
                      key={em}
                      type="button"
                      onClick={() => onUpdatePrefs({ quickReaction: em })}
                      className={`w-10 h-10 rounded-xl text-[19px] flex items-center justify-center transition ${
                        active
                          ? 'bg-tg-accent/18 ring-2 ring-tg-accent scale-105'
                          : 'bg-black/[0.04] dark:bg-white/[0.06] hover:bg-tg-hover'
                      }`}
                    >
                      {em}
                    </button>
                  );
                })}
              </div>
            </div>

            <SettingSwitch
              label="Уменьшить анимации"
              description="Быстрее отклик и экономия батареи на телефоне"
              checked={prefs.reduceMotion}
              onToggle={() => onUpdatePrefs({ reduceMotion: !prefs.reduceMotion })}
            />
          </SettingsGroup>
        </div>
      );
    }

    if (sectionId === 'privacy') {
      return (
        <div className="space-y-6">
          <SettingsGroup title="Видимость">
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Статус «в сети»</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Кто видит, когда вы были онлайн
                </div>
              </div>
              <SegmentedControl<PrivacyRule3>
                value={lsMode}
                onChange={(privacy_last_seen) => handlePrivacyChange({ privacy_last_seen })}
                options={RULE3_OPTIONS}
              />
            </div>

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Кто видит сторис</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Ограничение по умолчанию для всех историй
                </div>
              </div>
              <SegmentedControl<StoryRule>
                value={storyRule}
                onChange={(privacy_stories) => handlePrivacyChange({ privacy_stories })}
                options={STORY_RULE_OPTIONS}
              />
            </div>

            <SettingSwitch
              label="Отчёты о прочтении"
              description="Показывать двойные галочки в переписках"
              checked={readReceipts}
              onToggle={() => handlePrivacyChange({ privacy_read_receipts: !readReceipts })}
            />

            <SettingSwitch
              label="Статус «печатает…»"
              description="Показывать собеседникам, когда вы набираете текст"
              checked={typingVisible}
              onToggle={() => handlePrivacyChange({ privacy_typing: !typingVisible })}
            />
          </SettingsGroup>

          <SettingsGroup title="Связь и группы">
            <div className="px-4 py-3.5 space-y-2">
              <div className="text-[14px] font-medium text-tg-text">Кто может писать первым</div>
              <SegmentedControl<PrivacyRule4>
                value={msgRule}
                onChange={(privacy_messages) => handlePrivacyChange({ privacy_messages })}
                options={RULE4_OPTIONS}
                mobileGrid2
              />
            </div>
            <div className="px-4 py-3.5 space-y-2">
              <div className="text-[14px] font-medium text-tg-text">Кто может звонить</div>
              <SegmentedControl<PrivacyRule4>
                value={callRule}
                onChange={(privacy_calls) => handlePrivacyChange({ privacy_calls })}
                options={RULE4_OPTIONS}
                mobileGrid2
              />
            </div>
            <div className="px-4 py-3.5 space-y-2">
              <div className="text-[14px] font-medium text-tg-text">Кто может добавлять в группы</div>
              <SegmentedControl<PrivacyRule4>
                value={groupRule}
                onChange={(privacy_groups) => handlePrivacyChange({ privacy_groups })}
                options={RULE4_OPTIONS}
                mobileGrid2
              />
            </div>
          </SettingsGroup>

          <SettingsGroup title="Списки доступа">
            <SettingNavRow
              icon={<Star className="w-[18px] h-[18px]" />}
              label="Близкие друзья"
              description="Приватные сторис и заметки"
              onClick={onOpenCloseFriends}
            />

            <div className="px-4 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                    <UserX className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-tg-text">Чёрный список</div>
                    <div className="text-[12px] text-tg-muted">
                      Найдите пользователя, чтобы заблокировать
                    </div>
                  </div>
                </div>
                <span className="min-w-[24px] h-6 px-2 rounded-full bg-black/[0.06] dark:bg-white/[0.09] text-[12px] font-medium text-tg-muted flex items-center justify-center shrink-0">
                  {blockedUsers.length}
                </span>
              </div>

              <div className="h-9 rounded-xl glass-input px-2.5 flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-tg-subtle shrink-0" />
                <input
                  type="text"
                  value={blockSearch}
                  onChange={(e) => setBlockSearch(e.target.value)}
                  placeholder="Найти по @username или имени"
                  className="w-full bg-transparent text-[13px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                {blockSearch && (
                  <button type="button" onClick={() => setBlockSearch('')} className="text-tg-subtle">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {blockCandidates.length > 0 && (
                <div className="space-y-1.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] p-2">
                  {blockCandidates.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-2 px-1 py-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <img src={u.avatar_url} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" />
                        <span className="text-[13px] text-tg-text truncate">
                          {u.display_name} <span className="text-tg-muted">@{u.username}</span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleBlockUser(u)}
                        className="h-7 px-2.5 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400 text-[12px] font-medium shrink-0"
                      >
                        Заблокировать
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {loadingBlocks ? (
                <div className="text-[12.5px] text-tg-muted">Загрузка списка...</div>
              ) : blockedUsers.length === 0 ? (
                <div className="text-[12.5px] text-tg-muted">Нет заблокированных пользователей</div>
              ) : (
                <div className="space-y-2 pt-0.5">
                  {blockedUsers.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img src={u.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-tg-text truncate">{u.display_name}</div>
                          <div className="text-[11.5px] text-tg-muted truncate">@{u.username}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => unblock(u.id)}
                        className="h-8 px-3 rounded-lg glass-btn text-[12px] font-medium text-tg-text hover:brightness-105 shrink-0"
                      >
                        Разблокировать
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SettingsGroup>

          <SettingsGroup title="Код-пароль (App Lock)" allowOverflow>
            <div className="px-4 py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                    <Lock className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-tg-text">
                      {prefs.appLockPin ? 'Код-пароль включён' : 'Код-пароль выключен'}
                    </div>
                    <div className="text-[12px] text-tg-muted">
                      4 цифры для блокировки экрана в браузере и на телефоне
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {prefs.appLockPin && onLockApp && (
                    <button
                      type="button"
                      onClick={onLockApp}
                      className="h-8 px-3 rounded-lg glass-btn text-[12.5px] font-medium text-tg-text"
                    >
                      Заблокировать
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPinSetupOpen((v) => !v)}
                    className="h-8 px-3 rounded-lg bg-tg-accent/15 text-tg-accent text-[12.5px] font-medium"
                  >
                    {prefs.appLockPin ? 'Изменить' : 'Установить'}
                  </button>
                </div>
              </div>

              {prefs.appLockPin && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                  <div className="sm:w-56">
                    <SettingSelect
                      label="Автоблокировка"
                      value={String(prefs.appLockTimeoutMin)}
                      options={LOCK_TIMEOUTS}
                      onChange={(v) => onUpdatePrefs({ appLockTimeoutMin: Number(v) })}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePrefs({ appLockPin: '' });
                      onToast('Код-пароль отключён');
                    }}
                    className="h-9 px-3 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 text-[12.5px] font-medium self-start sm:self-end"
                  >
                    Отключить PIN
                  </button>
                </div>
              )}

              {pinSetupOpen && (
                <form onSubmit={handleSavePin} className="pt-2 border-t border-black/[0.06] dark:border-white/[0.06] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[12px] text-tg-muted mb-1">Новый PIN (4 цифры)</label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="••••"
                        className="w-full h-10 px-3 rounded-xl glass-input text-[15px] tracking-[0.35em] text-tg-text focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] text-tg-muted mb-1">Повторите PIN</label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={pinConfirm}
                        onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="••••"
                        className="w-full h-10 px-3 rounded-xl glass-input text-[15px] tracking-[0.35em] text-tg-text focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPinSetupOpen(false);
                        setPinInput('');
                        setPinConfirm('');
                      }}
                      className="h-9 px-3.5 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      disabled={pinInput.length !== 4 || pinConfirm !== pinInput}
                      className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium disabled:opacity-45 disabled:shadow-none"
                    >
                      Сохранить PIN
                    </button>
                  </div>
                </form>
              )}
            </div>
          </SettingsGroup>

          <SettingsGroup title="Пароль аккаунта">
            <button
              type="button"
              onClick={() => setPwOpen((v) => !v)}
              className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left settings-row-interactive"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                  <KeyRound className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-tg-text">Сменить пароль</div>
                  <div className="text-[12px] text-tg-muted">
                    Рекомендуется периодически обновлять пароль
                  </div>
                </div>
              </div>
              <ChevronRight
                className={`w-4 h-4 text-tg-muted shrink-0 transition-transform ${
                  pwOpen ? 'rotate-90' : ''
                }`}
              />
            </button>

            {pwOpen && (
              <form onSubmit={submitPassword} className="px-4 py-4 space-y-3.5">
                <PasswordField
                  id="settings-cur-pw"
                  label="Текущий пароль"
                  value={curPw}
                  show={showCurPw}
                  onToggleShow={() => setShowCurPw((v) => !v)}
                  onChange={setCurPw}
                  autoComplete="current-password"
                />
                <PasswordField
                  id="settings-new-pw"
                  label="Новый пароль"
                  hint="Минимум 6 символов"
                  value={newPw}
                  show={showNewPw}
                  onToggleShow={() => setShowNewPw((v) => !v)}
                  onChange={setNewPw}
                  autoComplete="new-password"
                />
                <PasswordField
                  id="settings-confirm-pw"
                  label="Повторите новый пароль"
                  error={passwordsMismatch ? 'Пароли не совпадают' : undefined}
                  value={confirmPw}
                  show={showConfirmPw}
                  onToggleShow={() => setShowConfirmPw((v) => !v)}
                  onChange={setConfirmPw}
                  autoComplete="new-password"
                />

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetPasswordForm}
                    className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text"
                  >
                    Отмена
                  </button>
                  <button
                    type="submit"
                    disabled={!canSubmitPw}
                    className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium disabled:opacity-45 disabled:shadow-none"
                  >
                    {pwBusy ? 'Сохраняю...' : 'Обновить пароль'}
                  </button>
                </div>
              </form>
            )}
          </SettingsGroup>

          <SettingsGroup title={`Активные сеансы (${sessions.length || 1})`}>
            <div className="px-4 py-3.5 space-y-3">
              {loadingSessions ? (
                <div className="text-[12.5px] text-tg-muted">Загрузка сеансов...</div>
              ) : (
                <div className="space-y-2.5">
                  {sessions.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                          {s.device_name.includes('iPhone') || s.device_name.includes('Android') ? (
                            <Smartphone className="w-4 h-4" />
                          ) : (
                            <MonitorSmartphone className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-medium text-tg-text truncate">
                              {s.device_name}
                            </span>
                            {s.is_current && (
                              <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                                Текущий
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] text-tg-muted truncate">
                            {s.ip_address ? `${s.ip_address} · ` : ''}
                            {formatRelative(s.last_active_at)}
                          </div>
                        </div>
                      </div>
                      {!s.is_current && (
                        <button
                          type="button"
                          onClick={() => handleRevokeSession(s.id)}
                          className="h-8 px-2.5 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400 text-[12px] font-medium shrink-0"
                        >
                          Завершить
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] text-tg-muted">
                  {otherSessionsCount > 0
                    ? `Других устройств: ${otherSessionsCount}`
                    : 'Вы вошли только на этом устройстве'}
                </span>
                <button
                  type="button"
                  disabled={sessionsBusy}
                  onClick={handleLogoutOthers}
                  className="h-8 px-3.5 rounded-lg glass-btn text-[12.5px] font-medium text-rose-600 dark:text-rose-400 hover:brightness-105 disabled:opacity-50"
                >
                  {sessionsBusy ? 'Завершаю...' : 'Завершить все другие'}
                </button>
              </div>
            </div>
          </SettingsGroup>
        </div>
      );
    }

    if (sectionId === 'notifications') {
      return (
        <div className="space-y-6">
          <SettingsGroup title="Режим «Не беспокоить»">
            <div className="px-4 py-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                    <Moon className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-[14px] font-medium text-tg-text">Не беспокоить</div>
                    <div className="text-[12px] text-tg-muted">
                      {dndActive
                        ? 'Сейчас все звуки и всплывающие уведомления приглушены'
                        : 'Обычный режим уведомлений'}
                    </div>
                  </div>
                </div>
                {dndActive && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                    Активен
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'off', label: 'Выкл' },
                  { id: '1h', label: 'На 1 час' },
                  { id: '8h', label: 'На 8 ч' },
                  { id: 'morning', label: 'До 08:00' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDndPreset(opt.id as any)}
                    className={`h-9 rounded-xl border text-[12.5px] font-medium transition ${
                      opt.id === 'off' && !dndActive
                        ? 'border-tg-accent bg-tg-accent/12 text-tg-accent'
                        : 'border-black/10 dark:border-white/10 text-tg-text hover:bg-tg-hover'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <SettingSwitch
              label="Тихие часы по расписанию"
              description="Автоматически выключать звуки ночью"
              checked={prefs.dndScheduleEnabled}
              onToggle={() => onUpdatePrefs({ dndScheduleEnabled: !prefs.dndScheduleEnabled })}
            />

            {prefs.dndScheduleEnabled && (
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] text-tg-muted mb-1">С</label>
                  <input
                    type="time"
                    value={prefs.dndStart}
                    onChange={(e) => onUpdatePrefs({ dndStart: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-tg-muted mb-1">До</label>
                  <input
                    type="time"
                    value={prefs.dndEnd}
                    onChange={(e) => onUpdatePrefs({ dndEnd: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl glass-input text-[13.5px] text-tg-text"
                  />
                </div>
              </div>
            )}
          </SettingsGroup>

          <SettingsGroup title="Звуки и мелодии">
            <div className="px-4 py-3.5 space-y-2">
              <div className="flex items-center justify-between text-[14px]">
                <span className="font-medium text-tg-text">Громкость звуков</span>
                <span className="text-[12.5px] text-tg-muted tabular-nums">
                  {prefs.soundVolume}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={prefs.soundVolume}
                onChange={(e) => onUpdatePrefs({ soundVolume: Number(e.target.value) })}
                className="settings-range w-full"
              />
            </div>

            <SettingSwitch
              label="Звуки сообщений"
              description="Входящие и исходящие сообщения"
              checked={prefs.messageSounds}
              onToggle={() => onUpdatePrefs({ messageSounds: !prefs.messageSounds })}
            />

            {prefs.messageSounds && (
              <div className="px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-tg-muted">Мелодия сообщений</span>
                  <button
                    type="button"
                    onClick={() => previewNotifTone(prefs.notifTone)}
                    className="h-7 px-2.5 rounded-lg glass-btn text-[12px] font-medium text-tg-accent inline-flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" /> Прослушать
                  </button>
                </div>
                <SegmentedControl<NotifToneKey>
                  value={prefs.notifTone}
                  onChange={(notifTone) => {
                    onUpdatePrefs({ notifTone });
                    previewNotifTone(notifTone);
                  }}
                  options={NOTIF_TONES}
                  mobileGrid2
                />
              </div>
            )}

            <SettingSwitch
              label="Рингтоны и сигналы звонков"
              description="Входящий вызов и системные звуки"
              checked={prefs.callSounds}
              onToggle={() => onUpdatePrefs({ callSounds: !prefs.callSounds })}
            />

            {prefs.callSounds && (
              <div className="px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-tg-muted">Мелодия звонка</span>
                  <button
                    type="button"
                    onClick={() => previewRingtone(prefs.ringtone)}
                    className="h-7 px-2.5 rounded-lg glass-btn text-[12px] font-medium text-tg-accent inline-flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" /> Прослушать
                  </button>
                </div>
                <SegmentedControl<RingtoneKey>
                  value={prefs.ringtone}
                  onChange={(ringtone) => {
                    onUpdatePrefs({ ringtone });
                    previewRingtone(ringtone);
                  }}
                  options={RINGTONES}
                  mobileGrid2
                />
              </div>
            )}
          </SettingsGroup>

          <SettingsGroup title="Типы уведомлений">
            <SettingSwitch
              label="Личные сообщения"
              checked={prefs.notifyDm}
              onToggle={() => onUpdatePrefs({ notifyDm: !prefs.notifyDm })}
            />
            <SettingSwitch
              label="Группы"
              checked={prefs.notifyGroups}
              onToggle={() => onUpdatePrefs({ notifyGroups: !prefs.notifyGroups })}
            />
            <SettingSwitch
              label="Каналы"
              checked={prefs.notifyChannels}
              onToggle={() => onUpdatePrefs({ notifyChannels: !prefs.notifyChannels })}
            />
            <SettingSwitch
              label="Лайки, комментарии и подписки"
              checked={prefs.notifySocial}
              onToggle={() => onUpdatePrefs({ notifySocial: !prefs.notifySocial })}
            />
          </SettingsGroup>

          <SettingsGroup title="Push и счётчики">
            <SettingSwitch
              label="Push-уведомления браузера"
              description={
                isNotifDenied
                  ? 'Заблокировано в настройках браузера'
                  : 'Показывать, когда вкладка свёрнута или неактивна'
              }
              checked={prefs.webNotifications}
              onToggle={toggleWebNotifications}
            />
            <SettingSwitch
              label="Скрывать текст в уведомлениях"
              description="Показывать только имя отправителя без текста сообщения"
              checked={prefs.hideNotifPreview}
              onToggle={() => onUpdatePrefs({ hideNotifPreview: !prefs.hideNotifPreview })}
            />
            <SettingSwitch
              label="Учитывать заглушённые чаты"
              description="Показывать их в общем счётчике непрочитанных"
              checked={prefs.countMutedInBadge}
              onToggle={() => onUpdatePrefs({ countMutedInBadge: !prefs.countMutedInBadge })}
            />
          </SettingsGroup>
        </div>
      );
    }

    if (sectionId === 'media') {
      const showBothSelects = micOptions.length > 1 && camOptions.length > 1;
      return (
        <div className="space-y-6">
          <SettingsGroup title="Видеозвонки">
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Качество видео</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Автоматически адаптируется к скорости сети
                </div>
              </div>
              <SegmentedControl<VideoQualityKey>
                value={prefs.videoQuality}
                onChange={(videoQuality) => onUpdatePrefs({ videoQuality })}
                options={[
                  { id: 'auto', label: 'Авто' },
                  { id: 'hd', label: 'HD 720p' },
                  { id: 'eco', label: 'Эконом' },
                ]}
              />
            </div>

            <SettingSwitch
              label="Зеркалировать свою камеру"
              description="Отображать фронтальное видео как в зеркале"
              checked={prefs.mirrorSelfVideo}
              onToggle={() => onUpdatePrefs({ mirrorSelfVideo: !prefs.mirrorSelfVideo })}
            />
          </SettingsGroup>

          <SettingsGroup title="Обработка звука">
            <SettingSwitch
              label="Шумоподавление"
              description="Фильтровать фоновый шум улицы и клавиатуры"
              checked={prefs.noiseSuppression}
              onToggle={() => onUpdatePrefs({ noiseSuppression: !prefs.noiseSuppression })}
            />
            <SettingSwitch
              label="Эхоподавление"
              description="Убирать обратную связь от динамиков"
              checked={prefs.echoCancellation}
              onToggle={() => onUpdatePrefs({ echoCancellation: !prefs.echoCancellation })}
            />
            <SettingSwitch
              label="Автоусиление микрофона"
              description="Выравнивать громкость вашего голоса"
              checked={prefs.autoGainControl}
              onToggle={() => onUpdatePrefs({ autoGainControl: !prefs.autoGainControl })}
            />
          </SettingsGroup>

          <SettingsGroup
            title="Оборудование"
            allowOverflow
            footer={
              hasHiddenDeviceLabels && !testingMedia
                ? 'Названия всех устройств появятся после запуска проверки и выдачи разрешения.'
                : undefined
            }
          >
            <div className="px-4 py-3.5 space-y-3.5">
              <div className={`grid grid-cols-1 gap-3 ${showBothSelects ? 'sm:grid-cols-2' : ''}`}>
                <SettingSelect
                  label="Микрофон"
                  value={prefs.preferredMicId}
                  options={micOptions}
                  onChange={(preferredMicId) => onUpdatePrefs({ preferredMicId })}
                />
                {camOptions.length > 1 && (
                  <SettingSelect
                    label="Камера"
                    value={prefs.preferredCamId}
                    options={camOptions}
                    onChange={(preferredCamId) => onUpdatePrefs({ preferredCamId })}
                  />
                )}
              </div>

              {speakerOptions.length > 1 && (
                <SettingSelect
                  label="Динамики / выход звука"
                  value={prefs.preferredSpeakerId}
                  options={speakerOptions}
                  onChange={(preferredSpeakerId) => onUpdatePrefs({ preferredSpeakerId })}
                />
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={toggleMediaTest}
                  className={`h-9 px-4 rounded-xl text-[13px] font-medium inline-flex items-center gap-2 shrink-0 transition ${
                    testingMedia
                      ? 'bg-rose-500 text-white hover:bg-rose-600'
                      : 'glass-btn text-tg-text hover:brightness-105'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  {testingMedia ? 'Остановить тест' : 'Проверить микрофон и камеру'}
                </button>
                <button
                  type="button"
                  onClick={() => playSpeakerTest(prefs.preferredSpeakerId)}
                  className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text inline-flex items-center gap-2 hover:brightness-105"
                >
                  <Volume2 className="w-4 h-4" />
                  Проверить звук
                </button>
              </div>

              {testingMedia && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 p-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07]">
                  {testHasVideo && (
                    <video
                      ref={testVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`w-full sm:w-44 aspect-video rounded-xl object-cover bg-black shrink-0 ${
                        prefs.mirrorSelfVideo ? '-scale-x-100' : ''
                      }`}
                    />
                  )}
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center justify-between text-[12.5px] font-medium text-tg-text">
                      <span className="inline-flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-tg-accent" />
                        Уровень микрофона
                      </span>
                      <span className="text-[11.5px] text-tg-muted tabular-nums">{micLevel}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-black/15 dark:bg-white/15 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          micLevel > 82
                            ? 'bg-rose-500'
                            : micLevel > 55
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${micLevel}%` }}
                      />
                    </div>
                    <div className="text-[11.5px] text-tg-muted">
                      {testHasVideo
                        ? 'Скажите что-нибудь — шкала должна двигаться.'
                        : 'Камера не найдена. Проверяем только микрофон.'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </SettingsGroup>

          <SettingsGroup title="Медиа и Qukis">
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Автозагрузка медиа</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Экономия мобильного трафика в браузере
                </div>
              </div>
              <SegmentedControl<MediaAutoDownloadKey>
                value={prefs.mediaAutoDownload}
                onChange={(mediaAutoDownload) => onUpdatePrefs({ mediaAutoDownload })}
                options={[
                  { id: 'always', label: 'Всегда' },
                  { id: 'wifi', label: 'Wi-Fi' },
                  { id: 'never', label: 'Вручную' },
                ]}
              />
            </div>

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-medium text-tg-text">Качество отправки фото</div>
                <div className="text-[12px] text-tg-muted mt-0.5">
                  Сжатие при загрузке в чаты и ленту
                </div>
              </div>
              <SegmentedControl<UploadQualityKey>
                value={prefs.uploadQuality}
                onChange={(uploadQuality) => onUpdatePrefs({ uploadQuality })}
                options={[
                  { id: 'standard', label: 'Стандарт' },
                  { id: 'hd', label: 'HD' },
                ]}
              />
            </div>

            <SettingSwitch
              label="Автовоспроизведение Qukis"
              description="Запускать короткие видео автоматически"
              checked={prefs.autoplayMedia}
              onToggle={() => onUpdatePrefs({ autoplayMedia: !prefs.autoplayMedia })}
            />
            <SettingSwitch
              label="Звук в Qukis по умолчанию"
              description="Воспроизводить ролики сразу со звуком"
              checked={prefs.qukisUnmuted}
              onToggle={() => onUpdatePrefs({ qukisUnmuted: !prefs.qukisUnmuted })}
            />
          </SettingsGroup>
        </div>
      );
    }

    if (sectionId === 'data') {
      return (
        <div className="space-y-6">
          <SettingsGroup title="Локальное хранилище">
            <div className="px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[13.5px]">
                <span className="text-tg-text font-medium">Всего занято в браузере</span>
                <span className="text-tg-accent font-semibold tabular-nums">
                  {formatBytes(storageStats.totalBytes)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[12px]">
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-tg-muted">Черновики</div>
                  <div className="font-semibold text-tg-text mt-0.5 tabular-nums">
                    {formatBytes(storageStats.draftsBytes)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-tg-muted">Обои</div>
                  <div className="font-semibold text-tg-text mt-0.5 tabular-nums">
                    {formatBytes(storageStats.wallpaperBytes)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                  <div className="text-tg-muted">Настройки</div>
                  <div className="font-semibold text-tg-text mt-0.5 tabular-nums">
                    {formatBytes(storageStats.prefsBytes)}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                  <Trash2 className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-tg-text">Черновики сообщений</div>
                  <div className="text-[12px] text-tg-muted mt-0.5">
                    Удалить несохранённый текст во всех чатах
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClearDrafts();
                  window.setTimeout(() => setStorageStats(getStorageBreakdown()), 50);
                }}
                className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text hover:brightness-105 shrink-0 w-full sm:w-auto"
              >
                Очистить
              </button>
            </div>

            {onResetPrefs && (
              <div className="px-4 py-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                      <RotateCcw className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-tg-text">
                        Сбросить настройки
                      </div>
                      <div className="text-[12px] text-tg-muted mt-0.5">
                        Вернуть тему, звуки и оформление к значениям по умолчанию
                      </div>
                    </div>
                  </div>
                  {!resetConfirmOpen && (
                    <button
                      type="button"
                      onClick={() => setResetConfirmOpen(true)}
                      className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text shrink-0 w-full sm:w-auto"
                    >
                      Сбросить
                    </button>
                  )}
                </div>

                {resetConfirmOpen && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span className="text-[13px] font-medium text-tg-text">
                      Сбросить все локальные настройки (включая PIN и обои)?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setResetConfirmOpen(false)}
                        className="flex-1 sm:flex-none h-8 px-3.5 rounded-lg glass-btn text-[12.5px] font-medium text-tg-text"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetConfirmOpen(false);
                          onResetPrefs();
                          window.setTimeout(() => setStorageStats(getStorageBreakdown()), 50);
                        }}
                        className="flex-1 sm:flex-none h-8 px-3.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[12.5px] font-medium"
                      >
                        Сбросить
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </SettingsGroup>

          <SettingsGroup title="Архив данных">
            <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-tg-muted shrink-0">
                  <Download className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-tg-text">
                    Экспортировать мои данные
                  </div>
                  <div className="text-[12px] text-tg-muted mt-0.5">
                    Профиль, приватность, список чатов и публикаций (JSON)
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={exportBusy}
                onClick={handleExportData}
                className="h-9 px-4 rounded-xl glass-btn text-[13px] font-medium text-tg-text hover:brightness-105 shrink-0 w-full sm:w-auto disabled:opacity-50"
              >
                {exportBusy ? 'Готовлю...' : 'Скачать JSON'}
              </button>
            </div>
          </SettingsGroup>

          <SettingsGroup title="Сессия">
            <div className="px-4 py-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-rose-500/10 flex items-center justify-center text-rose-500 shrink-0">
                    <LogOut className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-tg-text">Выйти из аккаунта</div>
                    <div className="text-[12px] text-tg-muted mt-0.5">
                      Вы вошли как @{me.username}
                    </div>
                  </div>
                </div>
                {!logoutConfirmOpen && (
                  <button
                    type="button"
                    onClick={() => setLogoutConfirmOpen(true)}
                    className="h-9 px-4 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[13px] font-medium shrink-0 transition w-full sm:w-auto"
                  >
                    Выйти
                  </button>
                )}
              </div>

              {logoutConfirmOpen && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <span className="text-[13px] font-medium text-tg-text">
                    Выйти из аккаунта @{me.username}?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLogoutConfirmOpen(false)}
                      className="flex-1 sm:flex-none h-8 px-3.5 rounded-lg glass-btn text-[12.5px] font-medium text-tg-text"
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="flex-1 sm:flex-none h-8 px-3.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-[12.5px] font-medium transition"
                    >
                      Да, выйти
                    </button>
                  </div>
                </div>
              )}
            </div>
          </SettingsGroup>

          {isMobilePane && (
            <div className="pt-1 text-center text-[11.5px] text-tg-subtle">
              Quki Messenger · v3.5
            </div>
          )}
        </div>
      );
    }

    // shortcuts
    return (
      <div className="space-y-6">
        <SettingsGroup title="Горячие клавиши (ПК)">
          {[
            { keys: 'Ctrl + K', desc: 'Быстрый переход к поиску чатов' },
            { keys: 'Alt + 1', desc: 'Открыть Чаты' },
            { keys: 'Alt + 2', desc: 'Открыть Ленту' },
            { keys: 'Alt + 3', desc: 'Открыть Qukis' },
            { keys: 'Alt + 4', desc: 'Открыть Профиль' },
            { keys: 'Alt + 5', desc: 'Открыть Настройки' },
            { keys: 'Enter', desc: 'Отправить сообщение (если включено)' },
            { keys: 'Shift + Enter', desc: 'Перенос строки в поле ввода' },
            { keys: 'Двойной клик', desc: `Быстрая реакция (${prefs.quickReaction})` },
          ].map((row) => (
            <div
              key={row.keys}
              className="px-4 py-3 flex items-center justify-between gap-3 text-[13.5px]"
            >
              <span className="text-tg-text">{row.desc}</span>
              <kbd className="px-2 py-1 rounded-lg bg-black/[0.06] dark:bg-white/[0.09] border border-black/10 dark:border-white/10 text-[11.5px] font-mono text-tg-muted shrink-0">
                {row.keys}
              </kbd>
            </div>
          ))}
        </SettingsGroup>

        <SettingsGroup title="На телефоне (iOS / Android)">
          <div className="p-4 space-y-2.5 text-[13px] text-tg-muted leading-relaxed">
            <div className="text-tg-text font-medium">Установите Quki как приложение</div>
            <p>
              <strong className="text-tg-text">iPhone (Safari):</strong> нажмите «Поделиться» → «На экран «Домой»».
            </p>
            <p>
              <strong className="text-tg-text">Android (Chrome):</strong> откройте меню ⋮ → «Установить приложение».
            </p>
            <p>
              После установки Quki откроется на весь экран без адресной строки и с плавными отступами под вырез.
            </p>
          </div>
        </SettingsGroup>
      </div>
    );
  };

  const activeMeta = SECTIONS.find((s) => s.id === activeSection) || SECTIONS[0];
  const mobileMeta = mobileSection ? SECTIONS.find((s) => s.id === mobileSection) || SECTIONS[0] : null;

  return (
    <section className="flex-1 min-h-0 w-full flex overflow-hidden bg-transparent">
      {/* ==================== DESKTOP MASTER-DETAIL (md+) ==================== */}
      <aside className="hidden md:flex w-[280px] lg:w-[300px] shrink-0 h-full glass-sidebar flex-col select-none">
        <div className="px-4 pt-4 pb-2.5">
          <h1 className="text-[18px] font-semibold tracking-[-0.015em] text-tg-text">
            Настройки
          </h1>
          <div className="mt-2.5 h-9 rounded-xl glass-input px-2.5 flex items-center gap-2">
            <Search className="w-4 h-4 text-tg-subtle shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск настроек"
              aria-label="Поиск настроек"
              className="w-full bg-transparent text-[13px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Очистить поиск"
                onClick={() => setSearchQuery('')}
                className="text-tg-subtle hover:text-tg-text"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {!searchQuery.trim() && (
          <button
            type="button"
            onClick={() => selectDesktopSection('account')}
            className={`mx-2.5 mb-2 p-2.5 rounded-xl flex items-center gap-3 text-left transition-colors ${
              activeSection === 'account' ? 'bg-tg-accent/14' : 'hover:bg-tg-hover'
            }`}
          >
            <img
              src={me.avatar_url}
              alt=""
              className="w-10 h-10 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-tg-text truncate leading-tight">
                {me.display_name}
              </div>
              <div className="text-[12px] text-tg-muted truncate mt-0.5">
                @{me.username}
              </div>
            </div>
          </button>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-1 space-y-0.5">
          {searchQuery.trim() ? (
            searchResults.length === 0 ? (
              <div className="px-3 py-6 text-center text-[13px] text-tg-muted">
                Ничего не найдено
              </div>
            ) : (
              searchResults.map((item) => {
                const sec = SECTIONS.find((s) => s.id === item.section)!;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToSearchResult(item, false)}
                    className="w-full px-3 py-2 rounded-xl text-left hover:bg-tg-hover transition-colors"
                  >
                    <div className="text-[13.5px] font-medium text-tg-text">{item.label}</div>
                    <div className="text-[11.5px] text-tg-muted">{sec.shortTitle}</div>
                  </button>
                );
              })
            )
          ) : (
            SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => selectDesktopSection(sec.id)}
                  className={`w-full h-[40px] px-2.5 rounded-xl flex items-center justify-between gap-2.5 text-[13.5px] font-medium transition-colors ${
                    isActive
                      ? 'bg-tg-accent/15 text-tg-accent'
                      : 'text-tg-text/85 hover:bg-tg-hover'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        isActive ? 'text-tg-accent' : 'text-tg-muted'
                      }`}
                    />
                    <span className="truncate">{sec.shortTitle}</span>
                  </span>
                  {sec.id === 'privacy' && blockedUsers.length > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.12] text-[11px] font-medium text-tg-muted flex items-center justify-center">
                      {blockedUsers.length}
                    </span>
                  )}
                  {sec.id === 'notifications' && dndActive && (
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-3 border-t border-black/[0.06] dark:border-white/[0.07] flex items-center gap-2">
          <QukiLogo size={20} className="rounded-md" />
          <span className="text-[12px] font-medium text-tg-muted">Quki Messenger</span>
          <span className="ml-auto text-[11px] text-tg-subtle">v3.5</span>
        </div>
      </aside>

      <div className="hidden md:block flex-1 min-w-0 h-full overflow-y-auto">
        <div className="max-w-[660px] mx-auto px-6 lg:px-8 py-7 pb-14 space-y-6">
          <div>
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-tg-text">
              {activeMeta.title}
            </h2>
            <p className="text-[13px] text-tg-muted mt-1">{activeMeta.description}</p>
          </div>
          {renderSectionContent(activeSection, false)}
        </div>
      </div>

      {/* ==================== MOBILE DRILL-DOWN (< md) ==================== */}
      <div className="flex md:hidden flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
        {mobileSection === null ? (
          <>
            <header className="shrink-0 pt-[env(safe-area-inset-top)] px-3 glass-bar border-b">
              <div className="h-[52px] flex items-center gap-2">
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Назад"
                    className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}
                <h1 className="text-[17px] font-semibold text-tg-text">Настройки</h1>
              </div>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3.5 space-y-4 pb-8">
              <div className="h-10 rounded-xl glass-input px-3 flex items-center gap-2">
                <Search className="w-4 h-4 text-tg-subtle shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Поиск настроек"
                  aria-label="Поиск настроек"
                  className="w-full bg-transparent text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Очистить поиск"
                    onClick={() => setSearchQuery('')}
                    className="text-tg-subtle hover:text-tg-text"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {!searchQuery.trim() && (
                <div className="settings-group rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={me.avatar_url}
                        alt=""
                        className="w-12 h-12 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/10"
                      />
                      <div className="min-w-0">
                        <div className="text-[15.5px] font-semibold text-tg-text truncate leading-tight">
                          {me.display_name}
                        </div>
                        <div className="text-[13px] text-tg-muted truncate mt-0.5">
                          @{me.username}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onEditProfile}
                      className="h-9 px-3.5 rounded-xl glass-btn text-[13px] font-medium text-tg-text shrink-0"
                    >
                      Изменить
                    </button>
                  </div>
                  {me.bio && (
                    <p className="text-[13px] text-tg-muted leading-relaxed">{me.bio}</p>
                  )}
                </div>
              )}

              {searchQuery.trim() ? (
                <SettingsGroup>
                  {searchResults.length === 0 ? (
                    <div className="px-4 py-6 text-center text-[13px] text-tg-muted">
                      Ничего не найдено
                    </div>
                  ) : (
                    searchResults.map((item) => {
                      const sec = SECTIONS.find((s) => s.id === item.section)!;
                      return (
                        <SettingNavRow
                          key={item.id}
                          label={item.label}
                          description={sec.title}
                          onClick={() => jumpToSearchResult(item, true)}
                        />
                      );
                    })
                  )}
                </SettingsGroup>
              ) : (
                <SettingsGroup>
                  {SECTIONS.map((sec) => {
                    const Icon = sec.icon;
                    return (
                      <SettingNavRow
                        key={sec.id}
                        icon={<Icon className="w-[18px] h-[18px]" />}
                        label={sec.title}
                        description={getSectionSummary(sec.id)}
                        onClick={() => selectMobileSection(sec.id)}
                      />
                    );
                  })}
                </SettingsGroup>
              )}

              <div className="pt-1 text-center text-[11.5px] text-tg-subtle">
                Quki Messenger · v3.5
              </div>
            </div>
          </>
        ) : (
          <>
            <header className="shrink-0 pt-[env(safe-area-inset-top)] px-2 glass-bar border-b">
              <div className="h-[52px] grid grid-cols-[1fr_auto_1fr] items-center gap-1">
                <button
                  type="button"
                  onClick={() => selectMobileSection(null)}
                  aria-label="Назад к настройкам"
                  className="justify-self-start h-10 px-2 rounded-xl flex items-center gap-0.5 text-tg-accent hover:bg-tg-hover"
                >
                  <ArrowLeft className="w-5 h-5" />
                  <span className="text-[13.5px] font-medium">Назад</span>
                </button>
                <span className="text-[15.5px] font-semibold text-tg-text truncate max-w-[180px]">
                  {mobileMeta?.shortTitle}
                </span>
                <span />
              </div>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3.5 py-4 pb-8">
              {renderSectionContent(mobileSection, true)}
            </div>
          </>
        )}
      </div>
    </section>
  );
};

/* ==================== INTERNAL PRIMITIVES ==================== */

const SettingsGroup: React.FC<{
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
        allowOverflow ? 'overflow-visible' : 'overflow-hidden'
      }`}
    >
      {children}
    </div>
    {footer && (
      <div className="px-3.5 pt-1.5 text-[12px] text-tg-muted leading-snug">{footer}</div>
    )}
  </div>
);

const SettingSwitch: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
}> = ({ label, description, checked, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-4 text-left settings-row-interactive"
  >
    <span className="min-w-0">
      <span className="block text-[14px] font-medium text-tg-text leading-[1.3]">
        {label}
      </span>
      {description && (
        <span className="block text-[12px] text-tg-muted leading-[1.35] mt-0.5">
          {description}
        </span>
      )}
    </span>
    <span
      className={`w-[44px] h-[26px] rounded-full p-[2px] transition-colors shrink-0 ${
        checked ? 'bg-tg-accent' : 'bg-black/15 dark:bg-white/15'
      }`}
    >
      <span
        className={`block w-[22px] h-[22px] rounded-full shadow transition-transform ${
          checked
            ? 'translate-x-[18px] bg-white'
            : 'translate-x-0 bg-white/90 dark:bg-white/75'
        }`}
      />
    </span>
  </button>
);

const SettingNavRow: React.FC<{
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

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  mobileGrid2 = false,
}: {
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  mobileGrid2?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={`seg-track p-[3px] rounded-[12px] shrink-0 w-full ${
        mobileGrid2
          ? 'grid grid-cols-2 sm:grid-cols-4 gap-0.5'
          : 'inline-grid sm:w-auto'
      }`}
      style={
        mobileGrid2
          ? undefined
          : { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
      }
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.id)}
            className={`min-h-[36px] sm:min-h-[32px] px-2.5 rounded-[9px] text-[12.5px] whitespace-nowrap truncate transition-all ${
              active
                ? 'seg-thumb font-semibold'
                : 'text-tg-muted font-medium hover:text-tg-text'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const SettingSelect: React.FC<{
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (next: string) => void;
}> = ({ label, value, options, onChange }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={wrapRef} className="relative">
      <div className="text-[12px] font-medium text-tg-muted mb-1.5">{label}</div>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[40px] px-3 rounded-xl glass-input flex items-center justify-between gap-2 text-left text-[13px] text-tg-text"
      >
        <span className="truncate">{current?.label || 'По умолчанию'}</span>
        <ChevronDown
          className={`w-4 h-4 text-tg-muted shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 glass-popover rounded-xl p-1 shadow-xl z-30 max-h-56 overflow-y-auto"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value || '__default__'}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-lg text-left text-[13px] flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-tg-accent/14 text-tg-accent font-medium'
                    : 'text-tg-text hover:bg-tg-hover'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const PasswordField: React.FC<{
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

const ChatAppearancePreview: React.FC<{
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

const WALLPAPERS: Array<{ id: WallpaperKey; label: string }> = [
  { id: 'ambient', label: 'Свечение' },
  { id: 'dots', label: 'Точки' },
  { id: 'aurora', label: 'Аврора' },
  { id: 'clean', label: 'Чистый' },
];

const WallpaperPicker: React.FC<{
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
