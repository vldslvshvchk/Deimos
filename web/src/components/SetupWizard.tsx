import { useState, type FormEvent } from 'react';
import { Globe, Terminal } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { AccessMode, Lang, ThemeMode, TlsMode } from '../types';
import { DeimosLogo } from './DeimosLogo';
import { SshTunnelGuide } from './SshTunnelGuide';
import { ThemeToggle } from './ThemeToggle';

type SetupProtocol = 'TCP' | 'UDP' | 'BOTH';

interface SetupWizardProps {
  t: Dict;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  defaultHost?: string;
  panelPort?: number;
  onDone: () => void;
}

export function SetupWizard({
  t,
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  defaultHost = '',
  panelPort,
  onDone,
}: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [publicHost, setPublicHost] = useState(defaultHost);
  const [portRange, setPortRange] = useState('2012-2022');
  const [protocol, setProtocol] = useState<SetupProtocol>('BOTH');

  const resolvedPort = panelPort && panelPort > 0 ? panelPort : Number(window.location.port) || 9443;
  const defaultClientApiPort = resolvedPort < 65535 ? resolvedPort + 1 : resolvedPort - 1;

  const [accessMode, setAccessMode] = useState<AccessMode>('public');
  const [clientApiEnabled, setClientApiEnabled] = useState(false);
  const [clientApiPort, setClientApiPort] = useState(defaultClientApiPort);
  const [tlsMode, setTlsMode] = useState<TlsMode>('off');
  const [certPem, setCertPem] = useState('');
  const [keyPem, setKeyPem] = useState('');
  const [certPath, setCertPath] = useState('');
  const [keyPath, setKeyPath] = useState('');
  const [localDone, setLocalDone] = useState(false);

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step === 1) {
      setError('');
      setStep(2);
      return;
    }

    setError('');
    setBusy(true);
    try {
      const res = await api<{
        ok: boolean;
        accessMode?: AccessMode;
        panelPort?: number;
        tlsEnabled: boolean;
        recommendedHost?: string | null;
      }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          publicHost,
          defaultLang: lang,
          portRange,
          protocol,
          accessMode,
          clientApiEnabled,
          clientApiPort: Number(clientApiPort) || defaultClientApiPort,
          ...(accessMode === 'public' || clientApiEnabled
            ? {
                tlsMode,
                ...(tlsMode === 'custom' ? { certPem, keyPem } : {}),
                ...(tlsMode === 'custom-path' ? { certPath, keyPath } : {}),
              }
            : { tlsMode: 'off' }),
        }),
      });
      if (res.accessMode === 'local') {
        const isLocalHost =
          window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
        if (isLocalHost) {
          if (window.location.protocol === 'https:') {
            window.location.href = `http://127.0.0.1:${res.panelPort || resolvedPort}/`;
            return;
          }
          onDone();
          return;
        }
        setLocalDone(true);
        return;
      }
      if (res.tlsEnabled) {
        const targetHost = res.recommendedHost || window.location.hostname;
        const portPart = window.location.port ? `:${window.location.port}` : '';
        const targetUrl = `https://${targetHost}${portPart}/`;
        if (window.location.protocol === 'http:' || targetHost !== window.location.hostname) {
          window.location.href = targetUrl;
          return;
        }
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-7 shadow-2xl">
        <div className="mb-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <DeimosLogo className="h-10 w-10 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">Deimos</h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {step}/2
            </span>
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

        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          {localDone ? t.sshSetupDoneTitle : step === 1 ? t.setupTitle : t.accessModeTitle}
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {localDone
            ? t.sshSetupDoneHint
            : step === 1
              ? t.setupSubtitle
              : accessMode === 'local'
                ? t.accessModeLocalDesc
                : t.tlsHint}
        </p>

        {localDone ? (
          <div className="mt-6 space-y-4">
            <SshTunnelGuide
              host={publicHost}
              port={resolvedPort}
              clientApiEnabled={clientApiEnabled}
              clientApiPort={Number(clientApiPort) || defaultClientApiPort}
              t={t}
            />
            <a
              href={`http://127.0.0.1:${resolvedPort}`}
              className="btn-primary w-full py-2.5"
            >
              {t.sshOpenLocal} (127.0.0.1:{resolvedPort})
            </a>
          </div>
        ) : (
        <form onSubmit={submit} className="mt-6 space-y-4">
          {step === 1 ? (
            <>
              <div>
                <label className="label">{t.username}</label>
                <input
                  className="input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  minLength={3}
                  required
                />
              </div>
              <div>
                <label className="label">{t.password}</label>
                <input
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  placeholder="min 8 chars"
                  required
                />
              </div>
              <div>
                <label className="label">{t.publicHost}</label>
                <input
                  className="input font-mono"
                  value={publicHost}
                  onChange={(e) => setPublicHost(e.target.value)}
                  placeholder="1.2.3.4 / proxy.example.com"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="label">{t.portOrRange}</label>
                  <input
                    className="input font-mono"
                    value={portRange}
                    onChange={(e) => setPortRange(e.target.value)}
                    placeholder="2012-2022"
                    required
                  />
                </div>
                <div>
                  <label className="label">{t.protocol}</label>
                  <select
                    className="input"
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as SetupProtocol)}
                  >
                    <option value="BOTH">TCP + UDP</option>
                    <option value="TCP">TCP</option>
                    <option value="UDP">UDP</option>
                  </select>
                </div>
              </div>
            </>
          ) : (
            <>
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
                    setClientApiEnabled(true);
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

              {accessMode === 'local' && (
                <SshTunnelGuide
                  host={publicHost}
                  port={resolvedPort}
                  clientApiEnabled={clientApiEnabled}
                  clientApiPort={Number(clientApiPort) || defaultClientApiPort}
                  t={t}
                />
              )}

              {(accessMode === 'public' || clientApiEnabled) && (
                <div className="space-y-3">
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
                </div>
              )}
            </>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            {step === 2 && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep(1);
                }}
                className="btn-secondary flex-1 py-2.5"
              >
                {t.backStep}
              </button>
            )}
            <button type="submit" disabled={busy} className="btn-primary flex-1 py-2.5">
              {busy ? t.loading : step === 1 ? t.nextStep : t.startPanel}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
