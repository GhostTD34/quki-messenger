import React from 'react';
import { Bell, HardDrive, Keyboard, Palette, Shield, User as UserIcon, Video } from 'lucide-react';
import type {
  BubbleThemeKey,
  FontSizeKey,
  NotifToneKey,
  RingtoneKey,
  ThemeMode,
  VideoQualityKey,
  WallpaperKey,
} from '../../lib/prefs';
export type SettingsSectionId =
  | 'account'
  | 'appearance'
  | 'privacy'
  | 'notifications'
  | 'media'
  | 'data'
  | 'shortcuts';

export type PrivacyRule4 = 'everyone' | 'followers' | 'close_friends' | 'nobody';
export type PrivacyRule3 = 'everyone' | 'close_friends' | 'nobody';
export type StoryRule = 'everyone' | 'followers' | 'close_friends';

export interface SectionMeta {
  id: SettingsSectionId;
  title: string;
  shortTitle: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const SECTIONS: SectionMeta[] = [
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

export interface SearchItem {
  id: string;
  section: SettingsSectionId;
  label: string;
  keywords: string;
}

export const SEARCH_INDEX: SearchItem[] = [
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
  { id: 'qukis', section: 'media', label: 'Qukis: автовоспроизведение и звук', keywords: 'qukis автовоспроизведение звук mute' },

  { id: 'storage', section: 'data', label: 'Локальное хранилище и черновики', keywords: 'память черновики очистить размер обои' },
  { id: 'reset', section: 'data', label: 'Сбросить настройки', keywords: 'сброс заводские default reset' },
  { id: 'export', section: 'data', label: 'Экспорт данных (JSON)', keywords: 'экспорт скачать архив json backup' },
  { id: 'logout', section: 'data', label: 'Выйти из аккаунта', keywords: 'выход сессия logout' },

  { id: 'keys', section: 'shortcuts', label: 'Горячие клавиши и жесты', keywords: 'клавиши ctrl alt esc жесты pwa приложение телефон' },
];

export const THEME_LABELS: Record<ThemeMode, string> = {
  dark: 'Тёмная',
  light: 'Светлая',
  system: 'Система',
};

export const FONT_LABELS: Record<FontSizeKey, string> = {
  sm: '13.5 px',
  md: '15 px',
  lg: '16.5 px',
};

export const VIDEO_LABELS: Record<VideoQualityKey, string> = {
  auto: 'Авто',
  hd: 'HD 720p',
  eco: 'Эконом',
};

export const RULE4_OPTIONS: Array<{ id: PrivacyRule4; label: string }> = [
  { id: 'everyone', label: 'Все' },
  { id: 'followers', label: 'Подписчики' },
  { id: 'close_friends', label: 'Близкие' },
  { id: 'nobody', label: 'Никто' },
];

export const RULE3_OPTIONS: Array<{ id: PrivacyRule3; label: string }> = [
  { id: 'everyone', label: 'Все' },
  { id: 'close_friends', label: 'Близкие' },
  { id: 'nobody', label: 'Никто' },
];

export const STORY_RULE_OPTIONS: Array<{ id: StoryRule; label: string }> = [
  { id: 'everyone', label: 'Все' },
  { id: 'followers', label: 'Подписчики' },
  { id: 'close_friends', label: 'Близкие' },
];

export const BUBBLE_THEMES: Array<{ id: BubbleThemeKey; label: string; color: string }> = [
  { id: 'obsidian', label: 'Базовый', color: '#2B5278' },
  { id: 'neon', label: 'Индиго', color: '#5A4E9E' },
  { id: 'aurora', label: 'Хвойный', color: '#225444' },
  { id: 'sunset', label: 'Графит', color: '#4B5563' },
];

export const QUICK_EMOJIS = ['❤️', '🔥', '👍', '😂', '😮', '🙏'];

export const NOTIF_TONES: Array<{ id: NotifToneKey; label: string }> = [
  { id: 'chime', label: 'Перезвон' },
  { id: 'pop', label: 'Поп' },
  { id: 'bell', label: 'Колокольчик' },
  { id: 'crystal', label: 'Кристалл' },
];

export const RINGTONES: Array<{ id: RingtoneKey; label: string }> = [
  { id: 'arpeggio', label: 'Арпеджио' },
  { id: 'classic', label: 'Классика' },
  { id: 'minimal', label: 'Минимал' },
  { id: 'pulse', label: 'Пульс' },
];

export const LOCK_TIMEOUTS = [
  { value: '0', label: 'Только вручную' },
  { value: '1', label: 'Через 1 минуту' },
  { value: '5', label: 'Через 5 минут' },
  { value: '15', label: 'Через 15 минут' },
  { value: '30', label: 'Через 30 минут' },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export const WALLPAPERS: Array<{ id: WallpaperKey; label: string }> = [
  { id: 'ambient', label: 'Свечение' },
  { id: 'dots', label: 'Точки' },
  { id: 'aurora', label: 'Аврора' },
  { id: 'clean', label: 'Чистый' },
];
