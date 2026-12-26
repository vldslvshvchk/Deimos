import { useEffect, useState } from 'react';
import {
  Activity,
  Layers,
  LogOut,
  ScrollText,
  Settings,
  Users,
} from 'lucide-react';
import { api } from './api';
import { ClientsView } from './components/ClientsView';
import { DashboardView } from './components/DashboardView';
import { DeimosLogo } from './components/DeimosLogo';
import { LoginView } from './components/LoginView';
import { LogsView } from './components/LogsView';
import { PresetsView } from './components/PresetsView';
import { SettingsView } from './components/SettingsView';
import { SetupWizard } from './components/SetupWizard';
import { ThemeToggle } from './components/ThemeToggle';
import { UpdateBanner } from './components/UpdateBanner';
import { getDict } from './i18n';
import { applyTheme, getSavedThemeMode, saveThemeMode } from './theme';
import type { AuthStatus, Lang, ThemeMode, UpdateCheckResult } from './types';

type Page = 'dashboard' | 'clients' | 'presets' | 'logs' | 'settings';
const DISMISSED_UPDATE_KEY = 'deimos_dismissed_update';

export function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('deimos_lang');
    return saved === 'en' ? 'en' : 'ru';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedThemeMode());
  const [page, setPage] = useState<Page>('dashboard');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => {
    try {
      return localStorage.getItem(DISMISSED_UPDATE_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const t = getDict(lang);

  function changeLang(next: Lang) {
    setLang(next);
    localStorage.setItem('deimos_lang', next);
  }

  function changeTheme(next: ThemeMode) {
    setTheme(next);
    saveThemeMode(next);
  }

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('auto');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  async function refreshAuth() {
    try {
      const res = await api<AuthStatus>('/api/auth/status');
      setAuth(res);
      if (!localStorage.getItem('deimos_lang') && res.defaultLang) {
        setLang(res.defaultLang);
      }
    } catch {
      setAuth({
        setupRequired: false,
        authenticated: false,
        totpRequired: false,
        defaultLang: 'ru',
        panelTitle: 'Deimos',
      });
    }
  }

  useEffect(() => {
    void refreshAuth();
  }, []);

  useEffect(() => {
    if (!auth?.authenticated) {
      setUpdateInfo(null);
      return;
    }
    let active = true;
    api<UpdateCheckResult>('/api/settings/check-update')
      .then((res) => {
        if (active) setUpdateInfo(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [auth?.authenticated]);

  function dismissUpdate() {
    if (!updateInfo?.latestVersion) return;
    setDismissedVersion(updateInfo.latestVersion);
    try {
      localStorage.setItem(DISMISSED_UPDATE_KEY, updateInfo.latestVersion);
    } catch {
      // ignore storage errors
    }
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    await refreshAuth();
  }

  if (!auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-500 dark:text-slate-400">
        {t.loading}
      </div>
    );
  }

  if (auth.setupRequired) {
    return (
      <SetupWizard
        t={t}
        lang={lang}
        onChangeLang={changeLang}
        theme={theme}
        onChangeTheme={changeTheme}
        defaultHost={auth.publicHost}
        panelPort={auth.panelPort}
        onDone={() => void refreshAuth()}
      />
    );
  }

  if (!auth.authenticated) {
    return (
      <LoginView
        t={t}
        lang={lang}
        onChangeLang={changeLang}
        theme={theme}
        onChangeTheme={changeTheme}
        initialTotpRequired={auth.totpRequired}
        onDone={() => void refreshAuth()}
      />
    );
  }

  const navItems: Array<{ id: Page; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: t.navDashboard, icon: <Activity className="h-4 w-4" /> },
    { id: 'clients', label: t.navClients, icon: <Users className="h-4 w-4" /> },
    { id: 'presets', label: t.navPresets, icon: <Layers className="h-4 w-4" /> },
    { id: 'logs', label: t.navLogs, icon: <ScrollText className="h-4 w-4" /> },
    { id: 'settings', label: t.navSettings, icon: <Settings className="h-4 w-4" /> },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-canvas md:flex-row">
      <aside className="flex w-full shrink-0 flex-col border-b border-line bg-surface md:w-60 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2.5">
            <DeimosLogo className="h-9 w-9 shrink-0" />
            <div className="text-sm font-bold text-slate-900 dark:text-white">{auth.panelTitle || 'Deimos'}</div>
          </div>
          <div className="flex items-center gap-2">
            <div className="md:hidden">
              <ThemeToggle mode={theme} onChange={changeTheme} t={t} />
            </div>
            <button
              type="button"
              onClick={() => changeLang(lang === 'ru' ? 'en' : 'ru')}
              className="rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-slate-700 hover:border-slate-400 dark:text-slate-300 dark:hover:border-slate-500"
            >
              {lang === 'ru' ? 'EN' : 'RU'}
            </button>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible md:py-2">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPage(item.id)}
              className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                page === item.id
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-slate-600 hover:bg-elevated hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="hidden space-y-2.5 border-t border-line p-3 md:block">
          <ThemeToggle mode={theme} onChange={changeTheme} t={t} fullWidth />
          <div className="flex items-center justify-between px-2 text-xs text-slate-500">
            <span className="truncate">{auth.user?.username}</span>
            {auth.version && (
              <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                v{auth.version}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="btn-secondary w-full justify-start"
          >
            <LogOut className="h-4 w-4" />
            {t.logout}
          </button>
        </div>
      </aside>

      <main className="flex-1 p-5 md:p-8">
        <div className="mx-auto max-w-6xl">
          {updateInfo?.updateAvailable &&
            updateInfo.latestVersion &&
            updateInfo.latestVersion !== dismissedVersion && (
              <UpdateBanner update={updateInfo} t={t} onDismiss={dismissUpdate} />
            )}
          {page === 'dashboard' && <DashboardView t={t} />}
          {page === 'clients' && <ClientsView t={t} />}
          {page === 'presets' && <PresetsView t={t} />}
          {page === 'logs' && <LogsView t={t} />}
          {page === 'settings' && (
            <SettingsView
              t={t}
              lang={lang}
              theme={theme}
              auth={auth}
              onChangeLang={changeLang}
              onChangeTheme={changeTheme}
              onAuthRefresh={() => void refreshAuth()}
            />
          )}
        </div>
      </main>
    </div>
  );
}
