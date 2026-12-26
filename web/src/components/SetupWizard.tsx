import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { Lang, ThemeMode, TlsMode } from '../types';
import { DeimosLogo } from './DeimosLogo';
import { ThemeToggle } from './ThemeToggle';

type SetupProtocol = 'TCP' | 'UDP' | 'BOTH';

interface SetupWizardProps {
  t: Dict;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  defaultHost?: string;
  onDone: () => void;
}

export function SetupWizard({
  t,
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  defaultHost = '',
  onDone,
}: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [publicHost, setPublicHost] = useState(defaultHost);
  const [portRange, setPortRange] = useState('2012-2022');
  const [protocol, setProtocol] = useState<SetupProtocol>('BOTH');

  const [tlsMode, setTlsMode] = useState<TlsMode>('off');
  const [certPem, setCertPem] = useState('');
  const [keyPem, setKeyPem] = useState('');
  const [certPath, setCertPath] = useState('');
  const [keyPath, setKeyPath] = useState('');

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
      const res = await api<{ ok: boolean; tlsEnabled: boolean; recommendedHost?: string | null }>(
        '/api/auth/setup',
        {
          method: 'POST',
          body: JSON.stringify({
            username,
            password,
            publicHost,
            defaultLang: lang,
            portRange,
            protocol,
            tlsMode,
            ...(tlsMode === 'custom' ? { certPem, keyPem } : {}),
            ...(tlsMode === 'custom-path' ? { certPath, keyPath } : {}),
          }),
        },
      );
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

        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{step === 1 ? t.setupTitle : t.tlsTitle}</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{step === 1 ? t.setupSubtitle : t.tlsHint}</p>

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
      </div>
    </div>
  );
}
