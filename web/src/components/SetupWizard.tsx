import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { Lang, TransportProtocol } from '../types';

interface SetupWizardProps {
  t: Dict;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  defaultHost?: string;
  onDone: () => void;
}

export function SetupWizard({ t, lang, onChangeLang, defaultHost = '', onDone }: SetupWizardProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [publicHost, setPublicHost] = useState(defaultHost);
  const [portRange, setPortRange] = useState('2012-2022');
  const [protocol, setProtocol] = useState<TransportProtocol>('TCP');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          publicHost,
          defaultLang: lang,
          portRange,
          protocol,
        }),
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
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-7 shadow-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Deimos</h1>
              <p className="text-xs text-slate-400">{t.brandSub}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChangeLang(lang === 'ru' ? 'en' : 'ru')}
            className="rounded-lg border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-500"
          >
            {lang === 'ru' ? 'EN' : 'RU'}
          </button>
        </div>

        <h2 className="text-base font-semibold text-white">{t.setupTitle}</h2>
        <p className="mt-1 text-sm text-slate-400">{t.setupSubtitle}</p>

        <form onSubmit={submit} className="mt-6 space-y-4">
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
                onChange={(e) => setProtocol(e.target.value as TransportProtocol)}
              >
                <option value="TCP">TCP</option>
                <option value="UDP">UDP</option>
              </select>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}

          <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
            {busy ? t.loading : t.startPanel}
          </button>
        </form>
      </div>
    </div>
  );
}
