import React, { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { api, setToken } from '../lib/api';
import type { User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  demoAccounts: User[];
  onAuthenticated: (user: User) => void;
  onToast: (msg: string) => void;
}

export const AuthScreen: React.FC<Props> = ({ demoAccounts, onAuthenticated, onToast }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const path = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register'
          ? { username: username.trim(), display_name: displayName.trim(), password }
          : { username: username.trim(), password };
      const res = await api<{ token: string; user: User }>(path, { method: 'POST', json: payload });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (uname: string) => {
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        json: { username: uname, password: 'quki1234' },
      });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-tg-bg flex flex-col p-5">
      <div className="w-full max-w-[360px] mx-auto my-auto flex flex-col items-center py-4">
        <div className="p-0.5 rounded-[20px] ring-1 ring-black/10 dark:ring-white/15 shadow-lg mb-5">
          <QukiLogo size={72} className="rounded-[18px]" />
        </div>

        <h1 className="text-[26px] font-semibold tracking-tight text-tg-text">Quki</h1>
        <p className="text-[13.5px] text-tg-muted mt-1 text-center">
          Чаты как в Telegram · Лента как в Instagram
        </p>

        {/* Minimal underline tabs */}
        <div className="w-full grid grid-cols-2 border-b border-tg-border mt-6 mb-5">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`pb-2.5 text-[14px] font-medium transition-colors border-b-2 ${
              mode === 'login'
                ? 'border-tg-accent text-tg-text'
                : 'border-transparent text-tg-muted hover:text-tg-text'
            }`}
          >
            Вход
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`pb-2.5 text-[14px] font-medium transition-colors border-b-2 ${
              mode === 'register'
                ? 'border-tg-accent text-tg-text'
                : 'border-transparent text-tg-muted hover:text-tg-text'
            }`}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit} className="w-full space-y-3">
          <input
            type="text"
            placeholder="Логин (@username)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            autoComplete="username"
            className="w-full h-11 px-3.5 rounded-xl bg-tg-surface border border-tg-border text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none focus:border-tg-accent transition-colors"
          />
          {mode === 'register' && (
            <input
              type="text"
              placeholder="Имя"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full h-11 px-3.5 rounded-xl bg-tg-surface border border-tg-border text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none focus:border-tg-accent transition-colors"
            />
          )}
          <input
            type="password"
            placeholder="Пароль"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            className="w-full h-11 px-3.5 rounded-xl bg-tg-surface border border-tg-border text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none focus:border-tg-accent transition-colors"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-xl bg-tg-accent hover:bg-tg-accentHover active:scale-[0.99] text-white font-medium text-[14px] transition disabled:opacity-60"
          >
            {mode === 'login' ? 'Продолжить' : 'Создать аккаунт'}
          </button>
        </form>

        {demoAccounts.length > 0 && (
          <div className="w-full mt-7">
            <div className="flex items-center gap-3 mb-3">
              <div className="h-px flex-1 bg-tg-border" />
              <span className="text-[11px] uppercase tracking-wider text-tg-subtle">
                Быстрый вход
              </span>
              <div className="h-px flex-1 bg-tg-border" />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={loading}
                  onClick={() => quickLogin(acc.username)}
                  className="flex items-center gap-2.5 p-2 rounded-xl bg-tg-sidebar hover:bg-tg-surface border border-tg-border text-left transition-colors"
                >
                  <img
                    src={acc.avatar_url}
                    alt=""
                    className="w-8 h-8 rounded-full object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-tg-text truncate flex items-center gap-1">
                      <span className="truncate">{acc.display_name.split(' ')[0]}</span>
                      {acc.is_verified && <BadgeCheck className="w-3.5 h-3.5 text-tg-accent shrink-0" />}
                    </div>
                    <div className="text-[11px] text-tg-muted truncate">@{acc.username}</div>
                  </div>
                </button>
              ))}
            </div>
            <p className="text-[11.5px] text-tg-subtle text-center mt-3">
              Откройте две вкладки под разными аккаунтами для теста реалтайм-чата
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
