import type { Chat } from '../../types';

export const CHAT_THEMES: Array<{
  id: Chat['theme'];
  label: string;
  darkColor: string;
  lightColor: string;
}> = [
  { id: 'obsidian', label: 'Классический', darkColor: '#2B5278', lightColor: '#DFF7CE' },
  { id: 'neon', label: 'Индиго', darkColor: '#5A4E9E', lightColor: '#DDD6FE' },
  { id: 'aurora', label: 'Изумруд', darkColor: '#225444', lightColor: '#BBF7D0' },
  { id: 'sunset', label: 'Монохром', darkColor: '#36363A', lightColor: '#D1D5DB' },
];

export const QUICK_REACTIONS = ['❤️', '🔥', '👍', '😂'];
export const EXTRA_REACTIONS = ['❤️', '🔥', '👍', '😂', '😮', '😢', '👏', '🎉', '🙏', '💯', '🤩', '🫡'];
export const COMPOSER_EMOJIS = [
  '😀', '😂', '🥹', '😍', '🤩', '😎', '🥳', '🤔',
  '😴', '😭', '🤯', '🫡', '❤️', '🧡', '💙', '🔥',
  '✨', '💯', '👍', '👎', '👏', '🙏', '🤝', '🎉',
  '🚀', '🎧', '☕', '🌙', '⚡', '💎', '📍', '👀',
];

export function isBigEmojiText(t: string): boolean {
  const s = t.trim();
  if (!s || s.length > 14 || /[a-zA-Zа-яА-ЯёЁ0-9\s]/.test(s)) return false;
  return /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D){1,3}$/u.test(s);
}

export const SENDER_COLORS = [
  'text-sky-600 dark:text-sky-400',
  'text-emerald-600 dark:text-emerald-400',
  'text-amber-600 dark:text-amber-400',
  'text-violet-600 dark:text-violet-400',
  'text-rose-600 dark:text-rose-400',
  'text-cyan-600 dark:text-cyan-400',
];

export function senderColor(userId: number): string {
  return SENDER_COLORS[userId % SENDER_COLORS.length];
}
