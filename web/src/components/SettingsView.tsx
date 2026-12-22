import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { AuthStatus, Lang, SettingsData } from '../types';
import { QrCode } from './QrCode';

export function SettingsView({
  t,
  lang,
  auth,
  onChangeLang,
  onAuthRefresh,
}: {
  t: Dict;
  lang: Lang;
  auth: AuthStatus;
  onChangeLang: (lang: Lang) => void;
  onAuthRefresh: () => void;
}) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [publicHost, setPublicHost] = useState('');
  const [panelTitle, setPanelTitle] = useState('Deimos');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Password form
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // 2FA setup
  const [totpSetup, setTotpSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePass, setDisablePass] = useState('');

  // TLS
  const [tlsMode, setTlsMode] = useState<'off' | 'self-signed' | 'custom'>('off');
  const [certPem, setCertPem] = useState('');
  const [keyPem, setKeyPem] = useState('');

  async function load() {
    try {
      const s = await api<SettingsData>('/api/settings');
      setSettings(s);
      setPublicHost(s.publicHost);
      setPanelTitle(s.panelTitle);
      setTlsMode(s.tlsMode);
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
    try {
      const payload =
        tlsMode === 'custom'
          ? { mode: 'custom', certPem, keyPem }
          : tlsMode === 'self-signed'
            ? { mode: 'self-signed', commonName: publicHost || 'deimos.local' }
            : { mode: 'off' };
      await api('/api/settings/tls', { method: 'POST', body: JSON.stringify(payload) });
      setMsg(t.tlsHint);
      await load();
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
      <h2 className="text-xl font-semibold text-white">{t.navSettings}</h2>

      {msg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {msg}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={saveGeneral} className="card space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">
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
          {settings && (
            <div className="rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-slate-400">
              mita: {settings.mitaVersion || 'not found'} · node: {settings.nodeVersion} · uptime:{' '}
              {settings.uptimeSec}s
            </div>
          )}
          <button type="submit" className="btn-primary">
            {t.save}
          </button>
        </form>

        <div className="card space-y-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">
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

          <div className="border-t border-line pt-4">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <ShieldCheck className="h-4 w-4 text-accent" />
              {t.twoFactor}
              <span
                className={`ml-auto rounded-full px-2 py-0.5 text-xs ${
                  auth.user?.totpEnabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-700/50 text-slate-400'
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
                    <div className="space-y-2 text-xs text-slate-300">
                      <div>Secret:</div>
                      <code className="block break-all rounded bg-canvas px-2 py-1 font-mono text-amber-300">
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
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">{t.tlsTitle}</h3>
          <select
            className="input"
            value={tlsMode}
            onChange={(e) => setTlsMode(e.target.value as 'off' | 'self-signed' | 'custom')}
          >
            <option value="off">HTTP (Reverse Proxy / Off)</option>
            <option value="self-signed">Self-signed HTTPS</option>
            <option value="custom">Custom PEM Certificate</option>
          </select>
          {tlsMode === 'custom' && (
            <div className="space-y-3">
              <textarea
                rows={4}
                className="input font-mono text-xs"
                placeholder="-----BEGIN CERTIFICATE-----"
                value={certPem}
                onChange={(e) => setCertPem(e.target.value)}
              />
              <textarea
                rows={4}
                className="input font-mono text-xs"
                placeholder="-----BEGIN PRIVATE KEY-----"
                value={keyPem}
                onChange={(e) => setKeyPem(e.target.value)}
              />
            </div>
          )}
          <p className="text-xs text-slate-400">{t.tlsHint}</p>
          <button type="submit" className="btn-primary">
            {t.save}
          </button>
        </form>

        <div className="card space-y-5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">
              {t.prometheusTitle}
            </h3>
            <div className="mt-3 flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-slate-200">
                /metrics?token={settings?.metricsToken || ''}
              </code>
              <button type="button" onClick={() => void rotateMetrics()} className="btn-secondary shrink-0">
                <RefreshCw className="h-4 w-4" />
                {t.rotateToken}
              </button>
            </div>
          </div>

          <div className="border-t border-line pt-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">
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
  );
}
