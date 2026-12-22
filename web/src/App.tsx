import { useEffect, useState } from 'react';
import {
  Activity,
  Layers,
  LogOut,
  ScrollText,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { api } from './api';
import { ClientsView } from './components/ClientsView';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { LogsView } from './components/LogsView';
import { PresetsView } from './components/PresetsView';
import { SettingsView } from './components/SettingsView';
import { SetupWizard } from './components/SetupWizard';
import { getDict } from './i18n';
import type { AuthStatus, Lang } from './types';

type Page = 'dashboard' | 'clients' | 'presets' | 'logs' | 'settings';

export function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('deimos_lang');
    return saved === 'en' ? 'en' : 'ru';
  });
  const [page, setPage] = useState<Page>('dashboard');

  const t = getDict(lang);

  function changeLang(next: Lang) {
    setLang(next);
    localStorage.setItem('deimos_lang', next);
  }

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

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    await refreshAuth();
  }

  if (!auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-slate-400">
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
        defaultHost={auth.publicHost}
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
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">{auth.panelTitle || 'Deimos'}</div>
              <div className="text-[11px] text-slate-400">Mieru Panel</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => changeLang(lang === 'ru' ? 'en' : 'ru')}
            className="rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-500"
          >
            {lang === 'ru' ? 'EN' : 'RU'}
          </button>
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
                  : 'text-slate-300 hover:bg-elevated hover:text-white'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="hidden border-t border-line p-3 md:block">
          <div className="mb-2 flex items-center justify-between px-2 text-xs text-slate-500">
            <span className="truncate">{auth.user?.username}</span>
            {auth.version && (
              <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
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
          {page === 'dashboard' && <DashboardView t={t} />}
          {page === 'clients' && <ClientsView t={t} />}
          {page === 'presets' && <PresetsView t={t} />}
          {page === 'logs' && <LogsView t={t} />}
          {page === 'settings' && (
            <SettingsView
              t={t}
              lang={lang}
              auth={auth}
              onChangeLang={changeLang}
              onAuthRefresh={() => void refreshAuth()}
            />
          )}
        </div>
      </main>
    </div>
  );
}
