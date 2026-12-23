import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Check,
  ChevronRight,
  KeyRound,
  Lock,
  LogOut,
  Megaphone,
  Mic,
  Palette,
  Shield,
  Sparkles,
  Star,
  Trash2,
  UserX,
  Video,
  Volume2,
} from 'lucide-react';
import { api, setToken } from '../lib/api';
import {
  ACCENT_PALETTES,
  type AccentKey,
  type FontSizeKey,
  type GlassMode,
  type QukiPrefs,
  type ThemeMode,
  type VideoQualityKey,
  type WallpaperKey,
} from '../lib/prefs';
import type { Chat, User } from '../types';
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
  onLogout: () => void;
  onToast: (msg: string) => void;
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
  onLogout,
  onToast,
}) => {
  const [blockedUsers, setBlockedUsers] = useState<User[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(false);

  // Change password state
  const [pwOpen, setPwOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Mic & Camera self-test state
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [testingMedia, setTestingMedia] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const testStreamRef = useRef<MediaStream | null>(null);
  const testVideoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | null>(null);
  const testCtxRef = useRef<AudioContext | null>(null);
  const mountedRef = useRef(true);
  const startingTestRef = useRef(false);

  const ownedChannels = chats.filter((c) => c.type === 'channel' && c.role === 'owner');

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

    navigator.mediaDevices?.enumerateDevices?.().then((list) => {
      if (mountedRef.current) setDevices(list);
    }).catch(() => {});

    return () => {
      mountedRef.current = false;
      stopMediaTest();
    };
  }, []);

  useEffect(() => {
    if (testingMedia && testVideoRef.current && testStreamRef.current) {
      testVideoRef.current.srcObject = testStreamRef.current;
      testVideoRef.current.play().catch(() => {});
    }
  }, [testingMedia]);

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
    setTestingMedia(false);
  };

  const toggleMediaTest = async () => {
    if (testingMedia) {
      stopMediaTest();
      return;
    }
    if (startingTestRef.current) return;
    startingTestRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: prefs.preferredMicId ? { deviceId: { ideal: prefs.preferredMicId } } : true,
        video: prefs.preferredCamId
          ? { deviceId: { ideal: prefs.preferredCamId }, width: { ideal: 480 } }
          : { width: { ideal: 480 } },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      testStreamRef.current = stream;
      setTestingMedia(true);

      // Refresh labeled device list after permission granted
      navigator.mediaDevices?.enumerateDevices?.().then((list) => {
        if (mountedRef.current) setDevices(list);
      }).catch(() => {});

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

  const handlePrivacyChange = async (
    patch: { privacy_last_seen?: 'everyone' | 'close_friends' | 'nobody'; privacy_read_receipts?: boolean }
  ) => {
    const fd = new FormData();
    if (patch.privacy_last_seen !== undefined) fd.append('privacy_last_seen', patch.privacy_last_seen);
    if (patch.privacy_read_receipts !== undefined) fd.append('privacy_read_receipts', String(patch.privacy_read_receipts));
    try {
      const res = await api<{ user: User }>('/api/users/me', { method: 'PATCH', body: fd });
      onUserUpdated(res.user);
      onToast('Приватность обновлена');
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwBusy) return;
    setPwBusy(true);
    try {
      const res = await api<{ ok: boolean; token?: string }>('/api/auth/change-password', {
        method: 'POST',
        json: { current_password: curPw, new_password: newPw },
      });
      if (res.token) setToken(res.token);
      setCurPw('');
      setNewPw('');
      setPwOpen(false);
      onToast('Пароль изменён');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setPwBusy(false);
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

  const mics = devices.filter((d) => d.kind === 'audioinput');
  const cams = devices.filter((d) => d.kind === 'videoinput');
  const lsMode = me.privacy_last_seen || 'everyone';
  const readReceipts = me.privacy_read_receipts !== false;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-transparent">
      <header className="sticky top-0 z-10 pt-[env(safe-area-inset-top)] px-4 glass-bar border-b">
        <div className="max-w-[680px] mx-auto h-[56px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Назад"
                className="md:hidden w-8 h-8 rounded-full flex items-center justify-center text-tg-muted hover:text-tg-text hover:bg-tg-hover"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <h1 className="text-[17px] font-semibold text-tg-text">Настройки</h1>
          </div>
          <span className="text-[12px] text-tg-muted">@{me.username}</span>
        </div>
      </header>

      <div className="max-w-[680px] mx-auto px-3 sm:px-5 py-4 space-y-4 pb-8">
        {/* 1. АККАУНТ */}
        <div className="glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <img src={me.avatar_url} alt="" className="w-14 h-14 rounded-full object-cover shrink-0 border border-tg-border" />
              <div className="min-w-0">
                <div className="text-[15.5px] font-semibold text-tg-text truncate">{me.display_name}</div>
                <div className="text-[13px] text-tg-accent truncate">@{me.username}</div>
                {me.bio && <div className="text-[12px] text-tg-muted truncate mt-0.5">{me.bio}</div>}
              </div>
            </div>
            <button
              type="button"
              onClick={onEditProfile}
              className="h-9 px-3.5 rounded-xl glass-btn hover:brightness-105 text-[13px] font-medium text-tg-text shrink-0"
            >
              Изменить
            </button>
          </div>

          <div className="pt-2 border-t border-black/5 dark:border-white/10">
            <button
              type="button"
              onClick={() => setPwOpen((v) => !v)}
              className="w-full flex items-center justify-between py-1.5 text-[13.5px] text-tg-text hover:opacity-80"
            >
              <span className="inline-flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 text-tg-accent" />
                Сменить пароль
              </span>
              <ChevronRight className={`w-4 h-4 text-tg-muted transition-transform ${pwOpen ? 'rotate-90' : ''}`} />
            </button>

            {pwOpen && (
              <form onSubmit={submitPassword} className="mt-2.5 space-y-2">
                <input
                  type="password"
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  placeholder="Текущий пароль"
                  className="w-full h-9 px-3 rounded-xl glass-input text-[13px] text-tg-text focus:outline-none"
                />
                <input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="Новый пароль (от 6 символов)"
                  className="w-full h-9 px-3 rounded-xl glass-input text-[13px] text-tg-text focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={pwBusy || !curPw || newPw.length < 6}
                  className="h-9 px-4 rounded-xl glass-btn-accent text-[13px] font-medium disabled:opacity-50"
                >
                  {pwBusy ? 'Сохраняю...' : 'Обновить пароль'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* 2. ОФОРМЛЕНИЕ */}
        <div className="glass-card rounded-3xl p-4 space-y-4">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-tg-text">
            <Palette className="w-4 h-4 text-tg-accent" />
            <span>Оформление и стекло</span>
          </div>

          {/* Theme */}
          <div className="space-y-1.5">
            <div className="text-[12px] text-tg-muted">Тема приложения</div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl glass-input">
              {([
                { id: 'dark', label: 'Тёмная' },
                { id: 'light', label: 'Светлая' },
                { id: 'system', label: 'Система' },
              ] as Array<{ id: ThemeMode; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdatePrefs({ themeMode: opt.id })}
                  className={`h-8 rounded-xl text-[12.5px] font-medium transition ${
                    prefs.themeMode === opt.id
                      ? 'glass-btn-accent'
                      : 'text-tg-muted hover:text-tg-text'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-1.5">
            <div className="text-[12px] text-tg-muted">Акцентный цвет</div>
            <div className="flex items-center gap-2.5 flex-wrap">
              {ACCENT_PALETTES.map((p) => {
                const active = prefs.accent === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    title={p.label}
                    onClick={() => handleAccentChange(p.id)}
                    style={{ backgroundColor: p.hex }}
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-white transition-transform hover:scale-110 ${
                      active ? 'ring-2 ring-offset-2 ring-tg-text ring-offset-tg-sidebar scale-105' : ''
                    }`}
                  >
                    {active && <Check className="w-4 h-4 stroke-[2.8]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wallpaper */}
          <div className="space-y-1.5">
            <div className="text-[12px] text-tg-muted">Фон чатов</div>
            <div className="grid grid-cols-4 gap-1.5">
              {([
                { id: 'ambient', label: 'Свечение' },
                { id: 'dots', label: 'Точки' },
                { id: 'aurora', label: 'Аврора' },
                { id: 'clean', label: 'Чистый' },
              ] as Array<{ id: WallpaperKey; label: string }>).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onUpdatePrefs({ wallpaper: w.id })}
                  className={`h-8 rounded-xl text-[12px] font-medium transition ${
                    prefs.wallpaper === w.id
                      ? 'glass-btn-accent'
                      : 'glass-btn text-tg-muted hover:text-tg-text'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          {/* Font Size & Glass Intensity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[12px] text-tg-muted">Размер текста в чатах</div>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl glass-input">
                {([
                  { id: 'sm', label: 'S' },
                  { id: 'md', label: 'M' },
                  { id: 'lg', label: 'L' },
                ] as Array<{ id: FontSizeKey; label: string }>).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ fontSize: f.id })}
                    className={`h-7 rounded-xl text-[12.5px] font-medium ${
                      prefs.fontSize === f.id ? 'glass-btn-accent' : 'text-tg-muted hover:text-tg-text'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] text-tg-muted flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" /> Эффект стекла
              </div>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl glass-input">
                {([
                  { id: 'full', label: 'Полный' },
                  { id: 'soft', label: 'Мягкий' },
                  { id: 'eco', label: 'Эконом' },
                ] as Array<{ id: GlassMode; label: string }>).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ glassMode: g.id })}
                    className={`h-7 rounded-xl text-[12px] font-medium ${
                      prefs.glassMode === g.id ? 'glass-btn-accent' : 'text-tg-muted hover:text-tg-text'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <SettingSwitch
            label="Отправка по Enter (Shift+Enter — перенос)"
            checked={prefs.enterToSend}
            onToggle={() => onUpdatePrefs({ enterToSend: !prefs.enterToSend })}
          />
        </div>

        {/* 3. ПРИВАТНОСТЬ И СОЦСЕТЬ */}
        <div className="glass-card rounded-3xl p-4 space-y-3.5">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-tg-text">
            <Shield className="w-4 h-4 text-tg-accent" />
            <span>Приватность и соцсеть</span>
          </div>

          <div className="space-y-1.5">
            <div className="text-[12px] text-tg-muted">Кто видит статус «в сети» и время входа</div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl glass-input">
              {([
                { id: 'everyone', label: 'Все' },
                { id: 'close_friends', label: 'Близкие' },
                { id: 'nobody', label: 'Никто' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handlePrivacyChange({ privacy_last_seen: opt.id })}
                  className={`h-8 rounded-xl text-[12px] font-medium ${
                    lsMode === opt.id ? 'glass-btn-accent' : 'text-tg-muted hover:text-tg-text'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <SettingSwitch
            label="Отправлять отчёты о прочтении (двойные галочки)"
            checked={readReceipts}
            onToggle={() => handlePrivacyChange({ privacy_read_receipts: !readReceipts })}
          />

          <div className="pt-1 border-t border-black/5 dark:border-white/10 space-y-1">
            <button
              type="button"
              onClick={onOpenCloseFriends}
              className="w-full py-2 flex items-center justify-between text-[13.5px] text-tg-text hover:opacity-80"
            >
              <span className="inline-flex items-center gap-2.5">
                <Star className="w-4 h-4 text-emerald-500" />
                Близкие друзья (приватные Сторис и Заметки)
              </span>
              <ChevronRight className="w-4 h-4 text-tg-muted" />
            </button>

            <button
              type="button"
              onClick={onOpenSavedTab}
              className="w-full py-2 flex items-center justify-between text-[13.5px] text-tg-text hover:opacity-80"
            >
              <span className="inline-flex items-center gap-2.5">
                <Bookmark className="w-4 h-4 text-tg-accent" />
                Сохранённые публикации
              </span>
              <ChevronRight className="w-4 h-4 text-tg-muted" />
            </button>
          </div>

          {/* Linked Channels in Profile */}
          {ownedChannels.length > 0 && (
            <div className="pt-2 border-t border-black/5 dark:border-white/10 space-y-2">
              <div className="text-[12px] text-tg-muted flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5" /> Каналы в вашем профиле
              </div>
              {ownedChannels.map((ch) => {
                const linked = ch.linked_user_id === me.id;
                return (
                  <div key={ch.id} className="flex items-center justify-between text-[13px]">
                    <span className="text-tg-text truncate pr-2">{ch.title}</span>
                    <button
                      type="button"
                      onClick={() => toggleLinkChannel(ch.id)}
                      className={`h-7 px-3 rounded-lg text-[12px] font-medium shrink-0 ${
                        linked ? 'glass-btn-accent' : 'glass-btn text-tg-text'
                      }`}
                    >
                      {linked ? 'В профиле' : 'Закрепить'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Blocked Users */}
          <div className="pt-2 border-t border-black/5 dark:border-white/10 space-y-2">
            <div className="text-[12px] text-tg-muted flex items-center gap-1.5">
              <UserX className="w-3.5 h-3.5" /> Чёрный список ({blockedUsers.length})
            </div>
            {loadingBlocks ? (
              <div className="text-[12px] text-tg-muted">Загрузка...</div>
            ) : blockedUsers.length === 0 ? (
              <div className="text-[12.5px] text-tg-muted">Заблокированных пользователей нет</div>
            ) : (
              <div className="space-y-1.5">
                {blockedUsers.map((u) => (
                  <div key={u.id} className="flex items-center justify-between py-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <img src={u.avatar_url} alt="" className="w-7 h-7 rounded-full object-cover" />
                      <span className="text-[13px] text-tg-text truncate">
                        {u.display_name} (@{u.username})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => unblock(u.id)}
                      className="h-7 px-2.5 rounded-lg glass-btn text-[11.5px] text-tg-text shrink-0"
                    >
                      Разблокировать
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4. УВЕДОМЛЕНИЯ И ЗВУКИ */}
        <div className="glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-tg-text">
            <Bell className="w-4 h-4 text-tg-accent" />
            <span>Уведомления и звуки</span>
          </div>
          <SettingSwitch
            label="Звуки входящих и исходящих сообщений"
            checked={prefs.messageSounds}
            onToggle={() => onUpdatePrefs({ messageSounds: !prefs.messageSounds })}
          />
          <SettingSwitch
            label="Рингтоны и звуковые сигналы звонков"
            checked={prefs.callSounds}
            onToggle={() => onUpdatePrefs({ callSounds: !prefs.callSounds })}
          />
          <SettingSwitch
            label="Push-уведомления браузера (когда вкладка свернута)"
            checked={prefs.webNotifications}
            onToggle={toggleWebNotifications}
          />
        </div>

        {/* 5. МЕДИА И ЗВОНКИ */}
        <div className="glass-card rounded-3xl p-4 space-y-3.5">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-tg-text">
            <Video className="w-4 h-4 text-tg-accent" />
            <span>Медиа, Qukis и звонки</span>
          </div>

          <div className="space-y-1.5">
            <div className="text-[12px] text-tg-muted">Качество видео в звонках</div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl glass-input">
              {([
                { id: 'auto', label: 'Авто' },
                { id: 'hd', label: 'HD 720p' },
                { id: 'eco', label: 'Эконом' },
              ] as Array<{ id: VideoQualityKey; label: string }>).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onUpdatePrefs({ videoQuality: q.id })}
                  className={`h-8 rounded-xl text-[12px] font-medium ${
                    prefs.videoQuality === q.id ? 'glass-btn-accent' : 'text-tg-muted hover:text-tg-text'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <SettingSwitch
            label="Автовоспроизведение видео в Qukis"
            checked={prefs.autoplayMedia}
            onToggle={() => onUpdatePrefs({ autoplayMedia: !prefs.autoplayMedia })}
          />
          <SettingSwitch
            label="Включать звук в Qukis по умолчанию"
            checked={prefs.qukisUnmuted}
            onToggle={() => onUpdatePrefs({ qukisUnmuted: !prefs.qukisUnmuted })}
          />

          {(mics.length > 0 || cams.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {mics.length > 0 && (
                <div>
                  <label className="text-[11.5px] text-tg-muted block mb-1">Микрофон</label>
                  <select
                    value={prefs.preferredMicId}
                    onChange={(e) => onUpdatePrefs({ preferredMicId: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-xl glass-input text-[12.5px] text-tg-text focus:outline-none"
                  >
                    <option value="" className="bg-tg-sidebar text-tg-text">По умолчанию</option>
                    {mics.map((m, idx) => (
                      <option key={m.deviceId || idx} value={m.deviceId} className="bg-tg-sidebar text-tg-text">
                        {m.label || `Микрофон ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {cams.length > 0 && (
                <div>
                  <label className="text-[11.5px] text-tg-muted block mb-1">Камера</label>
                  <select
                    value={prefs.preferredCamId}
                    onChange={(e) => onUpdatePrefs({ preferredCamId: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-xl glass-input text-[12.5px] text-tg-text focus:outline-none"
                  >
                    <option value="" className="bg-tg-sidebar text-tg-text">По умолчанию</option>
                    {cams.map((c, idx) => (
                      <option key={c.deviceId || idx} value={c.deviceId} className="bg-tg-sidebar text-tg-text">
                        {c.label || `Камера ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Live Mic & Camera Test */}
          <div className="pt-1 space-y-2.5">
            <button
              type="button"
              onClick={toggleMediaTest}
              className={`h-9 px-4 rounded-xl text-[13px] font-medium inline-flex items-center gap-2 ${
                testingMedia ? 'bg-rose-500 text-white' : 'glass-btn text-tg-text hover:brightness-105'
              }`}
            >
              <Mic className="w-4 h-4" />
              {testingMedia ? 'Остановить тест' : 'Проверить микрофон и камеру'}
            </button>

            {testingMedia && (
              <div className="flex items-center gap-3 p-3 rounded-2xl glass-input">
                <video
                  ref={testVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-24 h-24 rounded-2xl object-cover bg-black -scale-x-100 shrink-0"
                />
                <div className="flex-1 space-y-1.5">
                  <div className="text-[12.5px] font-medium text-tg-text flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-tg-accent" /> Уровень микрофона
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-black/15 dark:bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-tg-accent transition-all duration-75"
                      style={{ width: `${micLevel}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-tg-muted">Скажите что-нибудь — шкала должна двигаться</div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 6. ДАННЫЕ И ВЫХОД */}
        <div className="glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <QukiLogo size={28} className="rounded-lg" />
              <div>
                <div className="text-[13.5px] font-semibold text-tg-text">Quki Messenger v3.5</div>
                <div className="text-[11.5px] text-tg-muted">Telegram + Instagram + Qukis · Liquid Glass</div>
              </div>
            </div>
            <Lock className="w-4 h-4 text-tg-muted" />
          </div>

          <div className="pt-2 border-t border-black/5 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClearDrafts}
              className="h-9 px-3.5 rounded-xl glass-btn text-[12.5px] font-medium text-tg-muted hover:text-tg-text inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Очистить черновики
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="h-9 px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 text-[13px] font-semibold inline-flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" /> Выйти из аккаунта
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

const SettingSwitch: React.FC<{ label: string; checked: boolean; onToggle: () => void }> = ({
  label,
  checked,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className="w-full flex items-center justify-between gap-3 py-1 text-left"
  >
    <span className="text-[13.5px] text-tg-text">{label}</span>
    <span
      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
        checked ? 'bg-tg-accent' : 'bg-black/15 dark:bg-white/20'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);
