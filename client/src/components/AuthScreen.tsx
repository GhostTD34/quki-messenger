import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api, setToken } from '../lib/api';
import type { User } from '../types';
import { QukiLogo } from './QukiLogo';

interface Props {
  onAuthenticated: (user: User) => void;
  onToast: (msg: string) => void;
}

type ViewMode = 'login' | 'register' | 'forgot';
type LoginStep = 'phone' | 'dev_password' | 'email' | 'code' | 'password';
type RegisterStep = 'phone' | 'email' | 'verify_phone' | 'verify_email' | 'password' | 'profile';
type ForgotStep = 'identify' | 'code' | 'new_password';

interface OtpMeta {
  channel: 'phone' | 'email';
  maskedTarget: string;
  devCode?: string;
  devMode?: boolean;
}

const REG_STEPS: RegisterStep[] = [
  'phone',
  'email',
  'verify_phone',
  'verify_email',
  'password',
  'profile',
];

function validateUsernameLocal(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/^@/, '');
  if (!clean) return 'Введите юзернейм';
  if (clean.length < 5) return 'Минимум 5 символов';
  if (clean.length > 32) return 'Максимум 32 символа';
  if (!/^[a-z]/.test(clean)) return 'Должен начинаться с английской буквы (a–z)';
  if (!/^[a-z0-9]+$/.test(clean)) return 'Только английские буквы и цифры, без точек и символов';
  return '';
}

export const AuthScreen: React.FC<Props> = ({ onAuthenticated, onToast }) => {
  const [view, setView] = useState<ViewMode>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [showPass, setShowPass] = useState(false);
  const [showPass2, setShowPass2] = useState(false);

  // Login state
  const [loginStep, setLoginStep] = useState<LoginStep>('phone');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginChannel, setLoginChannel] = useState<'email' | 'phone'>('email');
  const [loginOtpMeta, setLoginOtpMeta] = useState<OtpMeta | null>(null);
  const [loginCode, setLoginCode] = useState('');
  const [loginProof, setLoginProof] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register state
  const [regStep, setRegStep] = useState<RegisterStep>('phone');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhoneOtp, setRegPhoneOtp] = useState<OtpMeta | null>(null);
  const [regEmailOtp, setRegEmailOtp] = useState<OtpMeta | null>(null);
  const [regPhoneCode, setRegPhoneCode] = useState('');
  const [regEmailCode, setRegEmailCode] = useState('');
  const [regPhoneProof, setRegPhoneProof] = useState('');
  const [regEmailProof, setRegEmailProof] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regBio, setRegBio] = useState('');
  const [regAvatarFile, setRegAvatarFile] = useState<File | null>(null);
  const [regAvatarPreview, setRegAvatarPreview] = useState<string>('');
  const [usernameStatus, setUsernameStatus] = useState<{
    state: 'idle' | 'checking' | 'available' | 'taken' | 'invalid';
    message: string;
  }>({ state: 'idle', message: '' });

  // Forgot password state
  const [forgotStep, setForgotStep] = useState<ForgotStep>('identify');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotTarget, setForgotTarget] = useState('');
  const [forgotOtpMeta, setForgotOtpMeta] = useState<OtpMeta | null>(null);
  const [forgotCode, setForgotCode] = useState('');
  const [forgotProof, setForgotProof] = useState('');
  const [forgotNewPass, setForgotNewPass] = useState('');
  const [forgotNewPassConfirm, setForgotNewPassConfirm] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    return () => {
      if (regAvatarPreview) URL.revokeObjectURL(regAvatarPreview);
    };
  }, [regAvatarPreview]);

  // Debounced live username check in registration profile step
  useEffect(() => {
    if (view !== 'register' || regStep !== 'profile') return;
    const clean = regUsername.trim().toLowerCase().replace(/^@/, '');
    if (!clean) {
      setUsernameStatus({ state: 'idle', message: '' });
      return;
    }
    const localErr = validateUsernameLocal(clean);
    if (localErr) {
      setUsernameStatus({ state: 'invalid', message: localErr });
      return;
    }
    setUsernameStatus({ state: 'checking', message: 'Проверяем...' });
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api<{ valid: boolean; available: boolean; reason: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`
        );
        if (cancelled) return;
        if (!res.valid) {
          setUsernameStatus({ state: 'invalid', message: res.reason });
        } else if (res.available) {
          setUsernameStatus({ state: 'available', message: 'Юзернейм свободен' });
        } else {
          setUsernameStatus({ state: 'taken', message: 'Этот юзернейм уже занят' });
        }
      } catch {
        if (!cancelled) setUsernameStatus({ state: 'idle', message: '' });
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [regUsername, view, regStep]);

  const switchView = (next: ViewMode) => {
    setError('');
    setShowPass(false);
    setShowPass2(false);
    setCooldown(0);
    setView(next);
    if (next === 'login') {
      setLoginStep('phone');
      setLoginCode('');
      setLoginPassword('');
      setLoginProof('');
    } else if (next === 'register') {
      setRegStep('phone');
    } else if (next === 'forgot') {
      setForgotStep('identify');
      setForgotCode('');
      setForgotNewPass('');
      setForgotNewPassConfirm('');
      setForgotProof('');
    }
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Выберите изображение (JPG, PNG, WebP)');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Файл слишком большой (макс. 10 МБ)');
      return;
    }
    if (regAvatarPreview) URL.revokeObjectURL(regAvatarPreview);
    setRegAvatarFile(file);
    setRegAvatarPreview(URL.createObjectURL(file));
    setError('');
  };

  const clearAvatar = () => {
    if (regAvatarPreview) URL.revokeObjectURL(regAvatarPreview);
    setRegAvatarFile(null);
    setRegAvatarPreview('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // -------------------- LOGIN HANDLERS --------------------
  const handleLoginStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    const raw = loginIdentifier.trim();
    if (!raw) return setError('Введите номер телефона');
    setLoading(true);
    try {
      const res = await api<{ mode: 'dev' | 'standard'; email?: string; phone?: string }>(
        '/api/auth/login/start',
        { method: 'POST', json: { identifier: raw } }
      );
      if (res.mode === 'dev') {
        setLoginEmail(res.email || raw);
        setLoginPassword('');
        setShowPass(false);
        setLoginStep('dev_password');
      } else {
        setLoginPhone(res.phone || raw);
        setLoginStep('email');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDevLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!loginPassword) return setError('Введите пароль');
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        json: { email: loginEmail, password: loginPassword },
      });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const sendLoginCode = async (channel: 'email' | 'phone' = loginChannel) => {
    setError('');
    if (!loginEmail.trim()) return setError('Введите почту');
    setLoading(true);
    try {
      const res = await api<{
        channel: 'email' | 'phone';
        masked_target: string;
        cooldown: number;
        dev_mode?: boolean;
        dev_code?: string;
      }>('/api/auth/login/email', {
        method: 'POST',
        json: { phone: loginPhone, email: loginEmail.trim(), channel },
      });
      setLoginOtpMeta({
        channel: res.channel,
        maskedTarget: res.masked_target,
        devMode: res.dev_mode,
        devCode: res.dev_code,
      });
      setCooldown(res.cooldown || 30);
      setLoginCode('');
      setLoginStep('code');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLoginEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    await sendLoginCode(loginChannel);
  };

  const handleLoginVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    const digits = loginCode.replace(/\D/g, '');
    if (digits.length !== 6) return setError('Введите 6-значный код');
    setLoading(true);
    try {
      const res = await api<{ verified: boolean; login_proof: string }>(
        '/api/auth/login/verify-code',
        {
          method: 'POST',
          json: {
            phone: loginPhone,
            email: loginEmail.trim(),
            channel: loginChannel,
            code: digits,
          },
        }
      );
      setLoginProof(res.login_proof);
      setLoginPassword('');
      setShowPass(false);
      setLoginStep('password');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLoginComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!loginPassword) return setError('Введите пароль');
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>('/api/auth/login/complete', {
        method: 'POST',
        json: { login_proof: loginProof, password: loginPassword },
      });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // -------------------- REGISTER HANDLERS --------------------
  const handleRegPhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!regPhone.trim()) return setError('Введите номер телефона');
    setLoading(true);
    try {
      const res = await api<{ ok: boolean; phone: string }>('/api/auth/register/check-phone', {
        method: 'POST',
        json: { phone: regPhone.trim() },
      });
      setRegPhone(res.phone);
      setRegStep('email');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const sendRegPhoneCode = async (targetPhone = regPhone) => {
    const res = await api<{
      channel: 'phone';
      masked_target: string;
      cooldown: number;
      dev_mode?: boolean;
      dev_code?: string;
    }>('/api/auth/register/send-phone-code', {
      method: 'POST',
      json: { phone: targetPhone },
    });
    setRegPhoneOtp({
      channel: 'phone',
      maskedTarget: res.masked_target,
      devMode: res.dev_mode,
      devCode: res.dev_code,
    });
    setCooldown(res.cooldown || 30);
  };

  const sendRegEmailCode = async (targetEmail = regEmail) => {
    const res = await api<{
      channel: 'email';
      masked_target: string;
      cooldown: number;
      dev_mode?: boolean;
      dev_code?: string;
    }>('/api/auth/register/send-email-code', {
      method: 'POST',
      json: { email: targetEmail },
    });
    setRegEmailOtp({
      channel: 'email',
      maskedTarget: res.masked_target,
      devMode: res.dev_mode,
      devCode: res.dev_code,
    });
    setCooldown(res.cooldown || 30);
  };

  const handleRegEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!regEmail.trim()) return setError('Введите почту');
    setLoading(true);
    try {
      const res = await api<{ ok: boolean; email: string }>('/api/auth/register/check-email', {
        method: 'POST',
        json: { email: regEmail.trim() },
      });
      setRegEmail(res.email);
      setRegPhoneCode('');
      setRegStep('verify_phone');
      await sendRegPhoneCode(regPhone);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegVerifyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    const digits = regPhoneCode.replace(/\D/g, '');
    if (digits.length !== 6) return setError('Введите 6-значный код из SMS');
    setLoading(true);
    try {
      const res = await api<{ verified: boolean; phone: string; phone_proof: string }>(
        '/api/auth/register/verify-phone-code',
        { method: 'POST', json: { target: regPhone, code: digits } }
      );
      setRegPhoneProof(res.phone_proof);
      setRegEmailCode('');
      setCooldown(0);
      setRegStep('verify_email');
      try {
        await sendRegEmailCode(regEmail);
      } catch (err: any) {
        setError(err.message);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    const digits = regEmailCode.replace(/\D/g, '');
    if (digits.length !== 6) return setError('Введите 6-значный код с почты');
    setLoading(true);
    try {
      const res = await api<{ verified: boolean; email: string; email_proof: string }>(
        '/api/auth/register/verify-email-code',
        { method: 'POST', json: { target: regEmail, code: digits } }
      );
      setRegEmailProof(res.email_proof);
      setShowPass(false);
      setShowPass2(false);
      setRegStep('password');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegPasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (regPassword.length < 6) return setError('Пароль должен быть не короче 6 символов');
    if (regPassword !== regPasswordConfirm) return setError('Пароли не совпадают');
    setRegStep('profile');
  };

  const handleRegComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    const fn = regFirstName.trim();
    const ln = regLastName.trim();
    const cleanUser = regUsername.trim().toLowerCase().replace(/^@/, '');
    if (!fn) return setError('Введите имя');
    const uErr = validateUsernameLocal(cleanUser);
    if (uErr) return setError(uErr);
    if (usernameStatus.state === 'taken') return setError('Этот юзернейм уже занят');

    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('phone', regPhone);
      fd.append('email', regEmail);
      fd.append('phone_proof', regPhoneProof);
      fd.append('email_proof', regEmailProof);
      fd.append('password', regPassword);
      fd.append('first_name', fn);
      fd.append('last_name', ln);
      fd.append('username', cleanUser);
      fd.append('bio', regBio.trim());
      if (regAvatarFile) fd.append('avatar', regAvatarFile);

      const res = await api<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: fd,
      });
      setToken(res.token);
      onToast('Добро пожаловать в Quki!');
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendRegPhone = async () => {
    if (loading || cooldown > 0) return;
    setError('');
    setLoading(true);
    try {
      await sendRegPhoneCode(regPhone);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendRegEmail = async () => {
    if (loading || cooldown > 0) return;
    setError('');
    setLoading(true);
    try {
      await sendRegEmailCode(regEmail);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // -------------------- FORGOT PASSWORD HANDLERS --------------------
  const sendForgotCode = async (ident = forgotIdentifier.trim()) => {
    setError('');
    if (!ident) return setError('Введите номер телефона или почту');
    setLoading(true);
    try {
      const res = await api<{
        channel: 'phone' | 'email';
        target: string;
        masked_target: string;
        cooldown: number;
        dev_mode?: boolean;
        dev_code?: string;
      }>('/api/auth/forgot/send-code', {
        method: 'POST',
        json: { identifier: ident },
      });
      setForgotTarget(res.target);
      setForgotOtpMeta({
        channel: res.channel,
        maskedTarget: res.masked_target,
        devMode: res.dev_mode,
        devCode: res.dev_code,
      });
      setCooldown(res.cooldown || 30);
      setForgotCode('');
      setForgotStep('code');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotIdentify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    await sendForgotCode();
  };

  const handleForgotVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !forgotOtpMeta) return;
    setError('');
    const digits = forgotCode.replace(/\D/g, '');
    if (digits.length !== 6) return setError('Введите 6-значный код');
    setLoading(true);
    try {
      const res = await api<{ verified: boolean; reset_proof: string }>(
        '/api/auth/forgot/verify-code',
        {
          method: 'POST',
          json: {
            target: forgotTarget,
            channel: forgotOtpMeta.channel,
            code: digits,
          },
        }
      );
      setForgotProof(res.reset_proof);
      setShowPass(false);
      setShowPass2(false);
      setForgotStep('new_password');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (forgotNewPass.length < 6) return setError('Пароль должен быть не короче 6 символов');
    if (forgotNewPass !== forgotNewPassConfirm) return setError('Пароли не совпадают');
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>('/api/auth/forgot/reset', {
        method: 'POST',
        json: { reset_proof: forgotProof, new_password: forgotNewPass },
      });
      setToken(res.token);
      onToast('Пароль успешно обновлён');
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // -------------------- UI HELPERS --------------------
  const goBack = () => {
    setError('');
    setCooldown(0);
    if (view === 'login') {
      if (loginStep === 'dev_password' || loginStep === 'email') setLoginStep('phone');
      else if (loginStep === 'code') setLoginStep('email');
      else if (loginStep === 'password') setLoginStep('email');
    } else if (view === 'register') {
      const idx = REG_STEPS.indexOf(regStep);
      if (idx > 0) setRegStep(REG_STEPS[idx - 1]);
      else switchView('login');
    } else if (view === 'forgot') {
      if (forgotStep === 'code') setForgotStep('identify');
      else if (forgotStep === 'new_password') setForgotStep('identify');
      else switchView('login');
    }
  };

  const showBack =
    (view === 'login' && loginStep !== 'phone') ||
    (view === 'register' && regStep !== 'phone') ||
    view === 'forgot';

  const regStepIndex = REG_STEPS.indexOf(regStep);

  const initials =
    ((regFirstName.trim()[0] || '') + (regLastName.trim()[0] || '')).toUpperCase() ||
    (regUsername.trim().replace(/^@/, '')[0] || 'Q').toUpperCase();

  const renderDevCodeBadge = (meta: OtpMeta | null, onFill: (code: string) => void) => {
    if (!meta?.devMode || !meta.devCode) return null;
    return (
      <button
        type="button"
        onClick={() => onFill(meta.devCode!)}
        className="w-full px-3 py-2 rounded-xl glass-card text-[12px] text-tg-muted flex items-center justify-between gap-2 hover:brightness-105 transition"
      >
        <span>Дев-режим · тестовый код</span>
        <span className="font-mono font-semibold text-tg-accent tracking-[0.2em]">
          {meta.devCode}
        </span>
      </button>
    );
  };

  const renderError = () =>
    error ? (
      <div className="w-full px-3.5 py-2.5 rounded-xl bg-red-500/12 border border-red-500/25 text-red-500 dark:text-red-400 text-[12.5px] leading-snug">
        {error}
      </div>
    ) : null;

  const renderSubmitBtn = (label: string, disabled = false) => (
    <button
      type="submit"
      disabled={loading || disabled}
      className="w-full h-11 rounded-xl glass-btn-accent hover:brightness-105 active:scale-[0.99] font-medium text-[14px] transition disabled:opacity-60 flex items-center justify-center gap-2"
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      <span>{label}</span>
    </button>
  );

  const renderResend = (onClick: () => void) => (
    <div className="text-center text-[12.5px] text-tg-muted pt-1">
      {cooldown > 0 ? (
        <span>Отправить код снова через {cooldown} сек.</span>
      ) : (
        <button
          type="button"
          onClick={onClick}
          disabled={loading}
          className="text-tg-accent hover:underline font-medium disabled:opacity-60"
        >
          Отправить код снова
        </button>
      )}
    </div>
  );

  const title =
    view === 'login'
      ? loginStep === 'phone'
        ? 'Вход в Quki'
        : loginStep === 'dev_password'
          ? 'Вход разработчика'
          : loginStep === 'email'
            ? 'Подтвердите почту'
            : loginStep === 'code'
              ? 'Введите код'
              : 'Введите пароль'
      : view === 'register'
        ? regStep === 'phone'
          ? 'Регистрация'
          : regStep === 'email'
            ? 'Укажите почту'
            : regStep === 'verify_phone'
              ? 'Подтвердите телефон'
              : regStep === 'verify_email'
                ? 'Подтвердите почту'
                : regStep === 'password'
                  ? 'Придумайте пароль'
                  : 'Ваш профиль'
        : forgotStep === 'identify'
          ? 'Восстановление доступа'
          : forgotStep === 'code'
            ? 'Код подтверждения'
            : 'Новый пароль';

  const subtitle =
    view === 'login'
      ? loginStep === 'phone'
        ? 'Введите номер телефона, чтобы продолжить'
        : loginStep === 'dev_password'
          ? 'Введите пароль для входа без кода'
          : loginStep === 'email'
            ? 'Укажите почту, привязанную к аккаунту'
            : loginStep === 'code'
              ? `Мы отправили 6-значный код на ${loginOtpMeta?.maskedTarget || ''}`
              : 'Последний шаг — введите ваш пароль'
      : view === 'register'
        ? regStep === 'phone'
          ? 'Шаг 1 · укажите номер телефона'
          : regStep === 'email'
            ? 'Шаг 2 · укажите вашу почту'
            : regStep === 'verify_phone'
              ? `Шаг 3 · код отправлен на ${regPhoneOtp?.maskedTarget || regPhone}`
              : regStep === 'verify_email'
                ? `Шаг 4 · код отправлен на ${regEmailOtp?.maskedTarget || regEmail}`
                : regStep === 'password'
                  ? 'Шаг 5 · защитите свой аккаунт'
                  : 'Шаг 6 · расскажите немного о себе'
        : forgotStep === 'identify'
          ? 'Введите номер телефона или почту от аккаунта'
          : forgotStep === 'code'
            ? `Код отправлен на ${forgotOtpMeta?.maskedTarget || ''}`
            : 'Придумайте новый пароль от 6 символов';

  return (
    <div className="h-full w-full overflow-y-auto quki-ambient flex flex-col p-4 sm:p-5">
      <div className="w-full max-w-[400px] mx-auto my-auto glass-modal rounded-3xl p-6 flex flex-col items-center relative">
        {showBack && (
          <button
            type="button"
            onClick={goBack}
            disabled={loading}
            aria-label="Назад"
            className="absolute top-5 left-5 w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-tg-muted hover:text-tg-text transition disabled:opacity-50"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}

        <div className="p-1 rounded-[22px] glass-card mb-3.5">
          <QukiLogo size={64} className="rounded-[18px]" />
        </div>

        <h1 className="text-[22px] font-semibold tracking-tight text-tg-text text-center">
          {title}
        </h1>
        <p className="text-[13px] text-tg-muted mt-1 text-center leading-snug max-w-[300px]">
          {subtitle}
        </p>

        {/* Registration progress bar */}
        {view === 'register' && (
          <div className="w-full grid grid-cols-6 gap-1.5 mt-4">
            {REG_STEPS.map((s, idx) => (
              <div
                key={s}
                className={`h-1 rounded-full transition-all duration-300 ${
                  idx <= regStepIndex ? 'bg-tg-accent' : 'bg-black/10 dark:bg-white/12'
                }`}
              />
            ))}
          </div>
        )}

        <div className="w-full mt-5">
          {/* ==================== LOGIN ==================== */}
          {view === 'login' && loginStep === 'phone' && (
            <form onSubmit={handleLoginStart} noValidate className="space-y-3">
              <div className="relative">
                <Phone className="w-4 h-4 text-tg-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Номер телефона"
                  value={loginIdentifier}
                  onChange={(e) => {
                    setLoginIdentifier(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="tel"
                  autoFocus
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
              </div>
              {renderError()}
              {renderSubmitBtn('Продолжить')}
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchView('forgot')}
                  className="text-[12.5px] text-tg-muted hover:text-tg-accent transition"
                >
                  Забыли пароль?
                </button>
              </div>
            </form>
          )}

          {view === 'login' && loginStep === 'dev_password' && (
            <form onSubmit={handleDevLogin} noValidate className="space-y-3">
              <div className="px-3.5 py-2.5 rounded-xl glass-card flex items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2 text-tg-text font-medium truncate">
                  <ShieldCheck className="w-4 h-4 text-tg-accent shrink-0" />
                  <span className="truncate">{loginEmail}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLoginStep('phone');
                    setError('');
                  }}
                  className="text-tg-accent hover:underline text-[12px] shrink-0"
                >
                  Изменить
                </button>
              </div>

              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  placeholder="Пароль"
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="current-password"
                  autoFocus
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Показать пароль"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-tg-subtle hover:text-tg-text transition"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {renderError()}
              {renderSubmitBtn('Войти')}
            </form>
          )}

          {view === 'login' && loginStep === 'email' && (
            <form onSubmit={handleLoginEmailSubmit} noValidate className="space-y-3">
              <div className="px-3.5 py-2 rounded-xl glass-card flex items-center justify-between gap-2 text-[12.5px]">
                <span className="flex items-center gap-2 text-tg-text truncate">
                  <Phone className="w-3.5 h-3.5 text-tg-muted shrink-0" />
                  <span className="truncate">{loginPhone}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLoginStep('phone');
                    setError('');
                  }}
                  className="text-tg-accent hover:underline text-[12px] shrink-0"
                >
                  Изменить
                </button>
              </div>

              <div className="relative">
                <Mail className="w-4 h-4 text-tg-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  placeholder="Почта (name@gmail.com)"
                  value={loginEmail}
                  onChange={(e) => {
                    setLoginEmail(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="email"
                  autoFocus
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
              </div>

              <div>
                <div className="text-[11.5px] text-tg-muted mb-1.5 px-0.5">
                  Куда отправить код подтверждения
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl glass-input">
                  <button
                    type="button"
                    onClick={() => setLoginChannel('email')}
                    className={`py-1.5 text-[12.5px] font-medium rounded-lg transition ${
                      loginChannel === 'email'
                        ? 'glass-btn text-tg-text shadow-sm'
                        : 'text-tg-muted hover:text-tg-text'
                    }`}
                  >
                    На почту
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoginChannel('phone')}
                    className={`py-1.5 text-[12.5px] font-medium rounded-lg transition ${
                      loginChannel === 'phone'
                        ? 'glass-btn text-tg-text shadow-sm'
                        : 'text-tg-muted hover:text-tg-text'
                    }`}
                  >
                    По SMS
                  </button>
                </div>
              </div>

              {renderError()}
              {renderSubmitBtn('Получить код')}
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchView('forgot')}
                  className="text-[12.5px] text-tg-muted hover:text-tg-accent transition"
                >
                  Забыли пароль?
                </button>
              </div>
            </form>
          )}

          {view === 'login' && loginStep === 'code' && (
            <form onSubmit={handleLoginVerifyCode} noValidate className="space-y-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={loginCode}
                onChange={(e) => {
                  setLoginCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError('');
                }}
                autoComplete="one-time-code"
                autoFocus
                className="w-full h-12 px-4 rounded-xl glass-input text-[20px] font-mono font-semibold text-center tracking-[0.45em] text-tg-text placeholder:text-tg-subtle focus:outline-none"
              />
              {renderDevCodeBadge(loginOtpMeta, (c) => {
                setLoginCode(c);
                setError('');
              })}
              {renderError()}
              {renderSubmitBtn('Подтвердить', loginCode.length !== 6)}
              {renderResend(() => sendLoginCode(loginChannel))}
            </form>
          )}

          {view === 'login' && loginStep === 'password' && (
            <form onSubmit={handleLoginComplete} noValidate className="space-y-3">
              <div className="px-3.5 py-2 rounded-xl glass-card flex items-center gap-2 text-[12.5px] text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">Код подтверждён · {loginEmail}</span>
              </div>

              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  placeholder="Пароль"
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="current-password"
                  autoFocus
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Показать пароль"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-tg-subtle hover:text-tg-text transition"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {renderError()}
              {renderSubmitBtn('Войти')}
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => switchView('forgot')}
                  className="text-[12.5px] text-tg-muted hover:text-tg-accent transition"
                >
                  Забыли пароль?
                </button>
              </div>
            </form>
          )}

          {/* ==================== REGISTER ==================== */}
          {view === 'register' && regStep === 'phone' && (
            <form onSubmit={handleRegPhoneSubmit} noValidate className="space-y-3">
              <div className="relative">
                <Phone className="w-4 h-4 text-tg-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="tel"
                  placeholder="+7 999 000 00 00"
                  value={regPhone}
                  onChange={(e) => {
                    setRegPhone(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="tel"
                  autoFocus
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
              </div>
              {renderError()}
              {renderSubmitBtn('Далее')}
            </form>
          )}

          {view === 'register' && regStep === 'email' && (
            <form onSubmit={handleRegEmailSubmit} noValidate className="space-y-3">
              <div className="relative">
                <Mail className="w-4 h-4 text-tg-subtle absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  placeholder="name@gmail.com"
                  value={regEmail}
                  onChange={(e) => {
                    setRegEmail(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="email"
                  autoFocus
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
              </div>
              {renderError()}
              {renderSubmitBtn('Получить код на телефон')}
            </form>
          )}

          {view === 'register' && regStep === 'verify_phone' && (
            <form onSubmit={handleRegVerifyPhone} noValidate className="space-y-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={regPhoneCode}
                onChange={(e) => {
                  setRegPhoneCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError('');
                }}
                autoComplete="one-time-code"
                autoFocus
                className="w-full h-12 px-4 rounded-xl glass-input text-[20px] font-mono font-semibold text-center tracking-[0.45em] text-tg-text placeholder:text-tg-subtle focus:outline-none"
              />
              {renderDevCodeBadge(regPhoneOtp, (c) => {
                setRegPhoneCode(c);
                setError('');
              })}
              {renderError()}
              {renderSubmitBtn('Подтвердить телефон', regPhoneCode.length !== 6)}
              {renderResend(handleResendRegPhone)}
            </form>
          )}

          {view === 'register' && regStep === 'verify_email' && (
            <form onSubmit={handleRegVerifyEmail} noValidate className="space-y-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={regEmailCode}
                onChange={(e) => {
                  setRegEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError('');
                }}
                autoComplete="one-time-code"
                autoFocus
                className="w-full h-12 px-4 rounded-xl glass-input text-[20px] font-mono font-semibold text-center tracking-[0.45em] text-tg-text placeholder:text-tg-subtle focus:outline-none"
              />
              {renderDevCodeBadge(regEmailOtp, (c) => {
                setRegEmailCode(c);
                setError('');
              })}
              {renderError()}
              {renderSubmitBtn('Подтвердить почту', regEmailCode.length !== 6)}
              {renderResend(handleResendRegEmail)}
            </form>
          )}

          {view === 'register' && regStep === 'password' && (
            <form onSubmit={handleRegPasswordSubmit} noValidate className="space-y-3">
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  placeholder="Новый пароль"
                  value={regPassword}
                  onChange={(e) => {
                    setRegPassword(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="new-password"
                  autoFocus
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Показать пароль"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-tg-subtle hover:text-tg-text transition"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPass2 ? 'text' : 'password'}
                  placeholder="Повторите пароль"
                  value={regPasswordConfirm}
                  onChange={(e) => {
                    setRegPasswordConfirm(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="new-password"
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass2((v) => !v)}
                  aria-label="Показать пароль"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-tg-subtle hover:text-tg-text transition"
                >
                  {showPass2 ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="space-y-1 px-1 text-[12px]">
                <div
                  className={`flex items-center gap-1.5 ${
                    regPassword.length >= 6 ? 'text-emerald-600 dark:text-emerald-400' : 'text-tg-muted'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Минимум 6 символов</span>
                </div>
                <div
                  className={`flex items-center gap-1.5 ${
                    regPasswordConfirm && regPassword === regPasswordConfirm
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-tg-muted'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Пароли совпадают</span>
                </div>
              </div>

              {renderError()}
              {renderSubmitBtn('Далее')}
            </form>
          )}

          {view === 'register' && regStep === 'profile' && (
            <form onSubmit={handleRegComplete} noValidate className="space-y-3">
              {/* Avatar picker */}
              <div className="flex flex-col items-center pb-1">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-20 h-20 rounded-full overflow-hidden glass-card flex items-center justify-center relative group ring-2 ring-white/20"
                  >
                    {regAvatarPreview ? (
                      <img src={regAvatarPreview} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-tg-accent to-violet-600 flex items-center justify-center text-white text-[26px] font-semibold">
                        {initials}
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                      <Camera className="w-5 h-5 text-white" />
                    </div>
                  </button>
                  {regAvatarPreview && (
                    <button
                      type="button"
                      onClick={clearAvatar}
                      aria-label="Убрать фото"
                      className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center shadow"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[12px] text-tg-accent hover:underline mt-2 font-medium"
                >
                  {regAvatarPreview ? 'Сменить фото' : 'Добавить фото (необязательно)'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Имя *"
                  value={regFirstName}
                  maxLength={40}
                  onChange={(e) => {
                    setRegFirstName(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="given-name"
                  className="w-full h-11 px-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Фамилия"
                  value={regLastName}
                  maxLength={40}
                  onChange={(e) => setRegLastName(e.target.value)}
                  autoComplete="family-name"
                  className="w-full h-11 px-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
              </div>

              <div>
                <div className="relative">
                  <span className="text-[14px] text-tg-subtle absolute left-3.5 top-1/2 -translate-y-1/2 select-none">
                    @
                  </span>
                  <input
                    type="text"
                    placeholder="username"
                    value={regUsername}
                    maxLength={32}
                    onChange={(e) => {
                      setRegUsername(e.target.value.replace(/^@/, '').toLowerCase());
                      if (error) setError('');
                    }}
                    autoComplete="username"
                    className="w-full h-11 pl-8 pr-9 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                  />
                  {usernameStatus.state === 'checking' && (
                    <Loader2 className="w-4 h-4 text-tg-muted animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {usernameStatus.state === 'available' && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {(usernameStatus.state === 'taken' || usernameStatus.state === 'invalid') && (
                    <XCircle className="w-4 h-4 text-red-500 absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                <div
                  className={`text-[11.5px] mt-1 px-1 ${
                    usernameStatus.state === 'available'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : usernameStatus.state === 'taken' || usernameStatus.state === 'invalid'
                        ? 'text-red-500 dark:text-red-400'
                        : 'text-tg-subtle'
                  }`}
                >
                  {usernameStatus.message ||
                    'От 5 символов · только английские буквы и цифры · начинается с буквы'}
                </div>
              </div>

              <textarea
                placeholder="О себе (необязательно)"
                value={regBio}
                maxLength={240}
                rows={2}
                onChange={(e) => setRegBio(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl glass-input text-[13.5px] text-tg-text placeholder:text-tg-subtle focus:outline-none resize-none"
              />

              {renderError()}
              {renderSubmitBtn(
                'Создать аккаунт',
                usernameStatus.state === 'taken' ||
                  usernameStatus.state === 'invalid' ||
                  usernameStatus.state === 'checking'
              )}
            </form>
          )}

          {/* ==================== FORGOT PASSWORD ==================== */}
          {view === 'forgot' && forgotStep === 'identify' && (
            <form onSubmit={handleForgotIdentify} noValidate className="space-y-3">
              <input
                type="text"
                placeholder="Номер телефона или почта"
                value={forgotIdentifier}
                onChange={(e) => {
                  setForgotIdentifier(e.target.value);
                  if (error) setError('');
                }}
                autoFocus
                className="w-full h-11 px-3.5 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
              />
              {renderError()}
              {renderSubmitBtn('Отправить код')}
            </form>
          )}

          {view === 'forgot' && forgotStep === 'code' && (
            <form onSubmit={handleForgotVerify} noValidate className="space-y-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={forgotCode}
                onChange={(e) => {
                  setForgotCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (error) setError('');
                }}
                autoComplete="one-time-code"
                autoFocus
                className="w-full h-12 px-4 rounded-xl glass-input text-[20px] font-mono font-semibold text-center tracking-[0.45em] text-tg-text placeholder:text-tg-subtle focus:outline-none"
              />
              {renderDevCodeBadge(forgotOtpMeta, (c) => {
                setForgotCode(c);
                setError('');
              })}
              {renderError()}
              {renderSubmitBtn('Подтвердить код', forgotCode.length !== 6)}
              {renderResend(() => sendForgotCode(forgotTarget))}
            </form>
          )}

          {view === 'forgot' && forgotStep === 'new_password' && (
            <form onSubmit={handleForgotReset} noValidate className="space-y-3">
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  placeholder="Новый пароль"
                  value={forgotNewPass}
                  onChange={(e) => {
                    setForgotNewPass(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="new-password"
                  autoFocus
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Показать пароль"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-tg-subtle hover:text-tg-text transition"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPass2 ? 'text' : 'password'}
                  placeholder="Повторите новый пароль"
                  value={forgotNewPassConfirm}
                  onChange={(e) => {
                    setForgotNewPassConfirm(e.target.value);
                    if (error) setError('');
                  }}
                  autoComplete="new-password"
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl glass-input text-[14px] text-tg-text placeholder:text-tg-subtle focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass2((v) => !v)}
                  aria-label="Показать пароль"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-tg-subtle hover:text-tg-text transition"
                >
                  {showPass2 ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {renderError()}
              {renderSubmitBtn('Сохранить и войти')}
            </form>
          )}
        </div>

        {/* Bottom footer link */}
        <div className="w-full mt-6 pt-4 border-t border-black/8 dark:border-white/10 text-center text-[13px] text-tg-muted">
          {view === 'login' ? (
            <>
              Нет аккаунта?{' '}
              <button
                type="button"
                onClick={() => switchView('register')}
                className="text-tg-accent font-medium hover:underline"
              >
                Зарегистрируйтесь
              </button>
            </>
          ) : view === 'register' ? (
            <>
              Уже есть аккаунт?{' '}
              <button
                type="button"
                onClick={() => switchView('login')}
                className="text-tg-accent font-medium hover:underline"
              >
                Войти
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => switchView('login')}
              className="text-tg-accent font-medium hover:underline"
            >
              Вернуться ко входу
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
