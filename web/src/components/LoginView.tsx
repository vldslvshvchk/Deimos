import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { Lang, ThemeMode } from '../types';
import { DeimosLogo } from './DeimosLogo';
import { ThemeToggle } from './ThemeToggle';

interface LoginViewProps {
  t: Dict;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  initialTotpRequired: boolean;
  onDone: () => void;
}

export function LoginView({
  t,
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  initialTotpRequired,
  onDone,
}: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpStep, setTotpStep] = useState(initialTotpRequired);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; totpRequired: boolean }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      if (res.totpRequired) {
        setTotpStep(true);
      } else {
        onDone();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  async function submitTotp(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/auth/login/2fa', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-7 shadow-2xl">
        <div className="mb-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <DeimosLogo className="h-10 w-10 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">Deimos</h1>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle mode={theme} onChange={onChangeTheme} t={t} />
            <button
              type="button"
              onClick={() => onChangeLang(lang === 'ru' ? 'en' : 'ru')}
              className="rounded-lg border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-400 dark:text-slate-300 dark:hover:border-slate-500"
            >
              {lang === 'ru' ? 'EN' : 'RU'}
            </button>
          </div>
        </div>

        {!totpStep ? (
          <form onSubmit={submitLogin} className="space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t.loginTitle}</h2>
            <div>
              <label className="label">{t.username}</label>
              <input
                className="input"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label">{t.password}</label>
              <input
                type="password"
                className="input"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
              {busy ? t.loading : t.loginBtn}
            </button>
          </form>
        ) : (
          <form onSubmit={submitTotp} className="space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t.totpTitle}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.totpPrompt}</p>
            <div>
              <input
                className="input text-center font-mono text-lg tracking-[0.4em]"
                maxLength={6}
                inputMode="numeric"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                autoFocus
                required
              />
            </div>
            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
              {busy ? t.loading : t.verifyBtn}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
