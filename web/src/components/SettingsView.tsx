import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, Copy, Download, ExternalLink, Globe, Lock, RefreshCw, ShieldCheck, Terminal, Trash2, Upload } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { AccessMode, AuthStatus, Lang, SettingsData, ThemeMode, TlsCertInfo, TlsMode, UpdateCheckResult, UserQuota } from '../types';
import { QrCode } from './QrCode';
import { SshTunnelGuide } from './SshTunnelGuide';
import { ThemeToggle } from './ThemeToggle';

export function SettingsView({
  t,
  lang,
  theme,
  auth,
  onChangeLang,
  onChangeTheme,
  onAuthRefresh,
}: {
  t: Dict;
  lang: Lang;
  theme: ThemeMode;
  auth: AuthStatus;
  onChangeLang: (lang: Lang) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onAuthRefresh: () => void;
}) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [tlsInfo, setTlsInfo] = useState<TlsCertInfo | null>(null);
  const [publicHost, setPublicHost] = useState('');
  const [panelTitle, setPanelTitle] = useState('Deimos');
  const [defaultExpiryDays, setDefaultExpiryDays] = useState(0);
  const [defaultQuotas, setDefaultQuotas] = useState<UserQuota[]>([]);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState(10080);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Update check
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [copiedUpdate, setCopiedUpdate] = useState(false);

  // Password form
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // 2FA setup
  const [totpSetup, setTotpSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePass, setDisablePass] = useState('');

  // Access mode, Client API & TLS
  const [accessMode, setAccessMode] = useState<AccessMode>('public');
  const [clientApiEnabled, setClientApiEnabled] = useState(false);
  const [clientApiPort, setClientApiPort] = useState(9444);
  const [switchedToLocal, setSwitchedToLocal] = useState(false);
  const [tlsMode, setTlsMode] = useState<TlsMode>('off');
  const [certPem, setCertPem] = useState('');
  const [keyPem, setKeyPem] = useState('');
  const [certPath, setCertPath] = useState('');
  const [keyPath, setKeyPath] = useState('');

  async function load() {
    try {
      const s = await api<SettingsData>('/api/settings');
      setSettings(s);
      setTlsInfo(s.tlsInfo ?? null);
      setPublicHost(s.publicHost);
      setPanelTitle(s.panelTitle);
      setDefaultExpiryDays(s.defaultClientExpiryDays ?? 0);
      setDefaultQuotas(s.defaultClientQuotas ?? []);
      setSessionTimeoutMinutes(s.sessionTimeoutMinutes ?? 10080);
      setAccessMode(s.accessMode === 'local' ? 'local' : 'public');
      setClientApiEnabled(Boolean(s.clientApiEnabled));
      setClientApiPort(
        s.clientApiPort ??
          ((s.panelPort ?? 9443) < 65535 ? (s.panelPort ?? 9443) + 1 : (s.panelPort ?? 9443) - 1),
      );
      setTlsMode(s.tlsMode);
      setCertPath(s.tlsCertPath ?? '');
      setKeyPath(s.tlsKeyPath ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveGeneral(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ publicHost, panelTitle, defaultLang: lang }),
      });
      setMsg(t.save + ' OK');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function saveClientDefaults(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          defaultClientExpiryDays: Math.max(0, Number(defaultExpiryDays) || 0),
          defaultClientQuotas: defaultQuotas
            .filter((q) => Number(q.days) > 0 && Number(q.megabytes) > 0)
            .map((q) => ({ days: Math.round(Number(q.days)), megabytes: Math.round(Number(q.megabytes)) })),
        }),
      });
      setMsg(t.save + ' OK');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function checkUpdatesNow() {
    setCheckingUpdate(true);
    setError('');
    try {
      const res = await api<UpdateCheckResult>('/api/settings/check-update?force=1');
      setUpdateCheck(res);
      if (res.error) {
        setError(res.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function copyUpdateCommand(cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedUpdate(true);
      setTimeout(() => setCopiedUpdate(false), 1800);
    } catch {
      // ignore
    }
  }

  async function detectIp() {
    setError('');
    setMsg('');
    try {
      const res = await api<{ ip: string }>('/api/settings/detect-ip', { method: 'POST' });
      setPublicHost(res.ip);
      setMsg(`IP: ${res.ip}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function saveSessionTimeout(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const minutes = Math.max(5, Math.min(43200, Math.round(Number(sessionTimeoutMinutes) || 10080)));
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ sessionTimeoutMinutes: minutes }),
      });
      setSessionTimeoutMinutes(minutes);
      setMsg(t.save + ' OK');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
      });
      setCurPass('');
      setNewPass('');
      setMsg('Password updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function start2fa() {
    setError('');
    const res = await api<{ secret: string; uri: string }>('/api/auth/2fa/setup', { method: 'POST' });
    setTotpSetup(res);
  }

  async function confirm2fa(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code: totpCode }) });
      setTotpSetup(null);
      setTotpCode('');
      onAuthRefresh();
      setMsg('2FA enabled');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function turnOff2fa(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password: disablePass }) });
      setDisablePass('');
      onAuthRefresh();
      setMsg('2FA disabled');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function saveTls(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    setSwitchedToLocal(false);
    try {
      const tlsApplies = accessMode === 'public' || clientApiEnabled;
      const payload = {
        accessMode,
        clientApiEnabled,
        clientApiPort: Number(clientApiPort) || 9444,
        ...(tlsApplies
          ? tlsMode === 'custom'
            ? { tlsMode: 'custom', certPem, keyPem }
            : tlsMode === 'custom-path'
              ? { tlsMode: 'custom-path', certPath, keyPath }
              : tlsMode === 'self-signed'
                ? { tlsMode: 'self-signed', commonName: publicHost || 'deimos.local' }
                : { tlsMode: 'off' }
          : { tlsMode: 'off' }),
      };
      const res = await api<{
        ok: boolean;
        accessMode: AccessMode;
        panelPort?: number;
        clientApiEnabled?: boolean;
        clientApiPort?: number;
        tlsEnabled: boolean;
        recommendedHost?: string | null;
        tlsInfo: TlsCertInfo;
      }>('/api/settings/access-mode', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setTlsInfo(res.tlsInfo);
      setCertPem('');
      setKeyPem('');

      if (res.accessMode === 'local') {
        const isLocalHost =
          window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
        if (!isLocalHost) {
          setSwitchedToLocal(true);
          setMsg(t.sshSetupDoneTitle);
          setSettings((prev) =>
            prev
              ? {
                  ...prev,
                  accessMode: 'local',
                  clientApiEnabled: Boolean(res.clientApiEnabled),
                  clientApiPort: res.clientApiPort ?? prev.clientApiPort,
                }
              : prev,
          );
          return;
        }
        setMsg(t.sshBadge);
        if (window.location.protocol === 'https:') {
          window.location.href = `http://127.0.0.1:${res.panelPort || window.location.port}/`;
          return;
        }
        await load();
        onAuthRefresh();
        return;
      }

      setMsg('TLS / access mode updated');
      await load();
      onAuthRefresh();
      if (tlsMode !== 'off') {
        const targetHost = res.recommendedHost || window.location.hostname;
        const portPart = window.location.port ? `:${window.location.port}` : '';
        if (window.location.protocol === 'http:' || targetHost !== window.location.hostname) {
          window.location.href = `https://${targetHost}${portPart}${window.location.pathname}`;
        }
      } else if (tlsMode === 'off' && window.location.protocol === 'https:') {
        window.location.href = window.location.href.replace(/^https:/, 'http:');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function rotateMetrics() {
    await api('/api/settings', { method: 'PATCH', body: JSON.stringify({ rotateMetricsToken: true }) });
    await load();
  }

  async function downloadBackup() {
    const data = await api<unknown>('/api/settings/backup');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `deimos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function restoreBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMsg('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await api('/api/settings/backup/restore', { method: 'POST', body: JSON.stringify(parsed) });
      setMsg('Backup restored');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{t.navSettings}</h2>

      {msg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={saveGeneral} className="card space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            {t.generalSettings}
          </h3>
          <div>
            <label className="label">{t.publicHost}</label>
            <div className="flex gap-2">
              <input
                className="input font-mono"
                value={publicHost}
                onChange={(e) => setPublicHost(e.target.value)}
              />
              <button type="button" onClick={() => void detectIp()} className="btn-secondary shrink-0">
                {t.detectIp}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Title</label>
              <input
                className="input"
                value={panelTitle}
                onChange={(e) => setPanelTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Language</label>
              <select
                className="input"
                value={lang}
                onChange={(e) => onChangeLang(e.target.value as Lang)}
              >
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">{t.themeLabel}</label>
            <ThemeToggle mode={theme} onChange={onChangeTheme} t={t} showLabels fullWidth />
          </div>
          {settings && (
            <div className="space-y-2.5 rounded-lg border border-line bg-canvas px-3 py-2.5">
              <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                deimos: v{settings.appVersion || '?'} · mita: {settings.mitaVersion || 'not found'} · node:{' '}
                {settings.nodeVersion} · uptime: {settings.uptimeSec}s
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => void checkUpdatesNow()}
                  className="btn-secondary px-2.5 py-1 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  {checkingUpdate ? t.updateChecking : t.updateCheckBtn}
                </button>
                {updateCheck && !updateCheck.error && !updateCheck.updateAvailable && (
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    {t.updateUpToDate} (v{updateCheck.currentVersion})
                  </span>
                )}
              </div>
              {updateCheck?.updateAvailable && updateCheck.latestVersion && (
                <div className="space-y-2 rounded-lg border border-accent/35 bg-accent-soft p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {t.updateAvailableTitle}: v{updateCheck.latestVersion}
                    </span>
                    {updateCheck.releaseUrl && (
                      <a
                        href={updateCheck.releaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        {t.updateReleaseNotes}
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto rounded bg-surface px-2 py-1 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                      {updateCheck.updateCommand}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyUpdateCommand(updateCheck.updateCommand)}
                      className="btn-secondary shrink-0 px-2 py-1 text-xs"
                    >
                      {copiedUpdate ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <button type="submit" className="btn-primary">
            {t.save}
          </button>
        </form>

        <div className="card space-y-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            {t.securityTitle}
          </h3>
          <form onSubmit={changePassword} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="password"
                className="input"
                placeholder={t.currentPassword}
                value={curPass}
                onChange={(e) => setCurPass(e.target.value)}
                required
              />
              <input
                type="password"
                className="input"
                placeholder={t.newPassword}
                minLength={8}
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn-secondary">
              {t.changePassword}
            </button>
          </form>

          <form onSubmit={saveSessionTimeout} className="space-y-3 border-t border-line pt-4">
            <label className="label mb-0">{t.sessionTimeout}</label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '15m', val: 15 },
                { label: '1h', val: 60 },
                { label: '6h', val: 360 },
                { label: '24h', val: 1440 },
                { label: '7d', val: 10080 },
                { label: '30d', val: 43200 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setSessionTimeoutMinutes(opt.val)}
                  className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                    sessionTimeoutMinutes === opt.val
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-elevated text-slate-700 hover:border-slate-400 dark:text-slate-300 dark:hover:border-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                min={5}
                max={43200}
                className="input font-mono"
                value={sessionTimeoutMinutes}
                onChange={(e) => setSessionTimeoutMinutes(Number(e.target.value))}
              />
              <button type="submit" className="btn-secondary shrink-0">
                {t.save}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.sessionTimeoutHint}</p>
          </form>

          <div className="border-t border-line pt-4">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-accent" />
              {t.twoFactor}
              <span
                className={`ml-auto rounded-full px-2 py-0.5 text-xs ${
                  auth.user?.totpEnabled
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700/50 dark:text-slate-400'
                }`}
              >
                {auth.user?.totpEnabled ? t.enabled : t.disabled}
              </span>
            </div>

            {!auth.user?.totpEnabled ? (
              !totpSetup ? (
                <button type="button" onClick={() => void start2fa()} className="btn-primary mt-3">
                  {t.enable2fa}
                </button>
              ) : (
                <form onSubmit={confirm2fa} className="mt-3 space-y-3">
                  <div className="flex flex-col items-center gap-3 sm:flex-row">
                    <QrCode value={totpSetup.uri} size={140} />
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <div>Secret:</div>
                      <code className="block break-all rounded bg-canvas px-2 py-1 font-mono text-amber-700 dark:text-amber-300">
                        {totpSetup.secret}
                      </code>
                      <input
                        className="input font-mono"
                        placeholder="000000"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                        required
                      />
                      <button type="submit" className="btn-primary">
                        {t.verifyBtn}
                      </button>
                    </div>
                  </div>
                </form>
              )
            ) : (
              <form onSubmit={turnOff2fa} className="mt-3 flex gap-2">
                <input
                  type="password"
                  className="input"
                  placeholder={t.currentPassword}
                  value={disablePass}
                  onChange={(e) => setDisablePass(e.target.value)}
                  required
                />
                <button type="submit" className="btn-danger shrink-0">
                  {t.disable2fa}
                </button>
              </form>
            )}
          </div>
        </div>

        <form onSubmit={saveTls} className="card space-y-4">
          <div className="flex items-center gap-2">
            {accessMode === 'local' ? (
              <Terminal className="h-4 w-4 text-accent" />
            ) : (
              <Lock className="h-4 w-4 text-accent" />
            )}
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              {t.accessModeTitle}
            </h3>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {settings?.clientApiEnabled && settings.clientApiPort && (
                <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[11px] text-sky-700 dark:text-sky-300">
                  {t.clientApiBadge}: :{settings.clientApiPort}
                </span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  settings?.accessMode === 'local'
                    ? 'bg-accent-soft text-accent'
                    : tlsInfo?.enabled
                      ? tlsInfo.expired
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                        : tlsInfo.expiringSoon
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-700/50 dark:text-slate-400'
                }`}
              >
                {settings?.accessMode === 'local'
                  ? t.sshBadge
                  : tlsInfo?.enabled
                    ? tlsInfo.expired
                      ? t.tlsExpired
                      : tlsInfo.expiringSoon
                        ? t.tlsExpiringSoon
                        : `HTTPS · ${tlsInfo.mode}`
                    : 'HTTP'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                setAccessMode('public');
              }}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                accessMode === 'public'
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-canvas hover:border-slate-400 dark:hover:border-slate-500'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Globe className="h-4 w-4 text-accent" />
                {t.accessModePublic}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.accessModePublicDesc}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setAccessMode('local');
              }}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                accessMode === 'local'
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-canvas hover:border-slate-400 dark:hover:border-slate-500'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Terminal className="h-4 w-4 text-accent" />
                {t.accessModeLocal}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.accessModeLocalDesc}
              </span>
            </button>
          </div>

          <div className="space-y-2.5 rounded-xl border border-line bg-canvas p-3">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={clientApiEnabled}
                onChange={(e) => setClientApiEnabled(e.target.checked)}
                className="mt-0.5 rounded border-line bg-surface text-accent focus:ring-accent"
              />
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {t.clientApiTitle}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.clientApiDesc}</p>
              </div>
            </label>
            {clientApiEnabled && (
              <div className="pl-6">
                <label className="label">{t.clientApiPortLabel}</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  className="input font-mono text-xs"
                  value={clientApiPort}
                  onChange={(e) => setClientApiPort(Number(e.target.value))}
                  required
                />
              </div>
            )}
          </div>

          {switchedToLocal && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              {t.sshSetupDoneHint}{' '}
              <code className="font-mono">http://127.0.0.1:{settings?.panelPort || window.location.port || 9443}</code>
            </div>
          )}

          {accessMode === 'local' && (
            <SshTunnelGuide
              host={publicHost}
              port={settings?.panelPort ?? auth.panelPort}
              clientApiEnabled={clientApiEnabled}
              clientApiPort={Number(clientApiPort) || undefined}
              t={t}
            />
          )}

          {(accessMode === 'public' || clientApiEnabled) && (
            <div className="space-y-4">
              {accessMode === 'local' && (
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    {t.clientApiTlsTitle}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {t.clientApiTlsHint}
                  </p>
                </div>
              )}

              {tlsInfo?.enabled && tlsInfo.validTo && (
                <div className="space-y-1 rounded-xl border border-line bg-canvas p-3 text-xs text-slate-600 dark:text-slate-300">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">{t.tlsActiveInfo}</div>
                  <div className="truncate font-mono text-slate-500 dark:text-slate-400">{tlsInfo.subject}</div>
                  <div>
                    {t.tlsIssuer}: <span className="font-mono text-slate-700 dark:text-slate-300">{tlsInfo.issuer}</span>
                  </div>
                  <div>
                    {t.tlsValidUntil}:{' '}
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {new Date(tlsInfo.validTo).toLocaleDateString()} ({tlsInfo.daysRemaining} {t.tlsDaysLeft})
                    </span>
                  </div>
                  {tlsInfo.subjectAltName && (
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      SAN: {tlsInfo.subjectAltName}
                    </div>
                  )}
                  {tlsInfo.certPath && (
                    <div className="truncate font-mono text-[11px] text-sky-600 dark:text-sky-400">
                      {tlsInfo.certPath}
                    </div>
                  )}
                </div>
              )}

              <select
                className="input"
                value={tlsMode}
                onChange={(e) => setTlsMode(e.target.value as TlsMode)}
              >
                <option value="off">{t.tlsModeOff}</option>
                <option value="self-signed">{t.tlsModeSelf}</option>
                <option value="custom">{t.tlsModeCustom}</option>
                <option value="custom-path">{t.tlsModePath}</option>
              </select>

              {tlsMode === 'custom' && (
                <div className="space-y-3">
                  <textarea
                    rows={4}
                    className="input font-mono text-xs"
                    placeholder="-----BEGIN CERTIFICATE-----"
                    value={certPem}
                    onChange={(e) => setCertPem(e.target.value)}
                    required
                  />
                  <textarea
                    rows={4}
                    className="input font-mono text-xs"
                    placeholder="-----BEGIN PRIVATE KEY-----"
                    value={keyPem}
                    onChange={(e) => setKeyPem(e.target.value)}
                    required
                  />
                </div>
              )}

              {tlsMode === 'custom-path' && (
                <div className="space-y-3">
                  <div>
                    <label className="label">{t.tlsCertPathLabel}</label>
                    <input
                      className="input font-mono text-xs"
                      placeholder="/etc/letsencrypt/live/example.com/fullchain.pem"
                      value={certPath}
                      onChange={(e) => setCertPath(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="label">{t.tlsKeyPathLabel}</label>
                    <input
                      className="input font-mono text-xs"
                      placeholder="/etc/letsencrypt/live/example.com/privkey.pem"
                      value={keyPath}
                      onChange={(e) => setKeyPath(e.target.value)}
                      required
                    />
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400">{t.tlsHint}</p>
            </div>
          )}

          <button type="submit" className="btn-primary">
            {t.save}
          </button>
        </form>

        <div className="space-y-6">
          <form onSubmit={saveClientDefaults} className="card space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              {t.clientDefaultsTitle}
            </h3>
            <div>
              <label className="label">{t.defaultExpiryDays}</label>
              <input
                type="number"
                min={0}
                max={3650}
                className="input font-mono"
                value={defaultExpiryDays}
                onChange={(e) => setDefaultExpiryDays(Number(e.target.value))}
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="label mb-0">{t.quotas} (days / MB)</label>
                <button
                  type="button"
                  onClick={() =>
                    setDefaultQuotas([...defaultQuotas, { days: 30, megabytes: 51200 }])
                  }
                  className="text-xs font-medium text-accent hover:underline"
                >
                  + {t.addQuota}
                </button>
              </div>
              <div className="space-y-2">
                {defaultQuotas.map((q, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      className="input font-mono"
                      placeholder="Days (e.g. 30)"
                      value={q.days}
                      onChange={(e) =>
                        setDefaultQuotas(
                          defaultQuotas.map((x, i) =>
                            i === idx ? { ...x, days: Number(e.target.value) } : x,
                          ),
                        )
                      }
                    />
                    <input
                      type="number"
                      min={1}
                      className="input font-mono"
                      placeholder="MB (e.g. 51200)"
                      value={q.megabytes}
                      onChange={(e) =>
                        setDefaultQuotas(
                          defaultQuotas.map((x, i) =>
                            i === idx ? { ...x, megabytes: Number(e.target.value) } : x,
                          ),
                        )
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setDefaultQuotas(defaultQuotas.filter((_, i) => i !== idx))}
                      className="btn-danger px-2.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <button type="submit" className="btn-primary">
              {t.save}
            </button>
          </form>

          <div className="card space-y-5">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                {t.prometheusTitle}
              </h3>
              <div className="mt-3 flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200">
                  /metrics?token={settings?.metricsToken || ''}
                </code>
                <button
                  type="button"
                  onClick={() => void rotateMetrics()}
                  className="btn-secondary shrink-0"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t.rotateToken}
                </button>
              </div>
            </div>

            <div className="border-t border-line pt-4">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                {t.backupTitle}
              </h3>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void downloadBackup()} className="btn-secondary">
                  <Download className="h-4 w-4" />
                  {t.exportBackup}
                </button>
                <label className="btn-secondary cursor-pointer">
                  <Upload className="h-4 w-4" />
                  {t.restoreBackup}
                  <input type="file" accept=".json" className="hidden" onChange={restoreBackup} />
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
