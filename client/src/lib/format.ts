import type { Message } from '../types';
import { getPrefs } from './prefs';

export function formatTime(ts?: number): string {
  if (!ts) return '';
  const is12h = getPrefs().timeFormat === '12h';
  return new Date(ts * 1000).toLocaleTimeString(is12h ? 'en-US' : 'ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: is12h,
  });
}

export function formatRelative(ts?: number): string {
  if (!ts) return '';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (diff < 60) return 'только что';
  if (diff < 3600) return `${Math.floor(diff / 60)} мин`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч`;
  return new Date(ts * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export function formatDateDivider(ts: number): string {
  const d = new Date(ts * 1000);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Сегодня';
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export function ruPlural(n: number, forms: [string, string, string]): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

export function messagePreview(m: Message | null): string {
  if (!m) return 'Нет сообщений';
  if (m.is_deleted) return 'Сообщение удалено';
  if (m.kind === 'secret_image') return m.is_burned ? 'Фото сгорело' : 'Секретное фото (1×)';
  if (m.kind === 'video_note') return `Видеосообщение · ${m.duration_sec || 3}с`;
  if (m.kind === 'image') return m.text ? `Фото · ${m.text}` : 'Фото';
  if (m.kind === 'video') return m.text ? `Видео · ${m.text}` : 'Видео';
  if (m.kind === 'voice') return `Голосовое · ${m.duration_sec || 3}с`;
  if (m.kind === 'shared_post') return 'Публикация из ленты';
  if (m.kind === 'story_reply') return `Ответ на сторис: ${m.text}`;
  return m.text || '';
}
