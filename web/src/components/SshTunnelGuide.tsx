import { useState } from 'react';
import { Check, Copy, Info, Terminal } from 'lucide-react';
import type { Dict } from '../i18n';

interface SshTunnelGuideProps {
  host?: string;
  port?: number;
  clientApiEnabled?: boolean;
  clientApiPort?: number;
  t: Dict;
}

export function buildSshTunnelCommand(host: string, port: number): string {
  const safeHost = host.trim() || 'YOUR_SERVER_IP';
  return `ssh -N -L ${port}:127.0.0.1:${port} root@${safeHost}`;
}

export function buildSshConfigSnippet(host: string, port: number): string {
  const safeHost = host.trim() || 'YOUR_SERVER_IP';
  return [
    'Host deimos',
    `  HostName ${safeHost}`,
    '  User root',
    `  LocalForward ${port} 127.0.0.1:${port}`,
  ].join('\n');
}

export function SshTunnelGuide({
  host = '',
  port,
  clientApiEnabled = false,
  clientApiPort,
  t,
}: SshTunnelGuideProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const resolvedPort = port && port > 0 ? port : Number(window.location.port) || 9443;
  const fallbackHost =
    host.trim() ||
    (window.location.hostname &&
    window.location.hostname !== '127.0.0.1' &&
    window.location.hostname !== 'localhost'
      ? window.location.hostname
      : 'YOUR_SERVER_IP');

  const sshCmd = buildSshTunnelCommand(fallbackHost, resolvedPort);
  const sshConfig = buildSshConfigSnippet(fallbackHost, resolvedPort);
  const localUrl = `http://127.0.0.1:${resolvedPort}`;
  const ufwCmd = `sudo ufw delete allow ${resolvedPort}/tcp`;
  const clientUfwCmd =
    clientApiEnabled && clientApiPort ? `sudo ufw allow ${clientApiPort}/tcp` : null;

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-accent/30 bg-accent-soft p-3.5 text-xs">
      <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
        <Terminal className="h-4 w-4 shrink-0 text-accent" />
        {t.sshGuideTitle}
      </div>

      <div className="space-y-1.5">
        <p className="text-slate-700 dark:text-slate-300">{t.sshGuideStep1}</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100">
            {sshCmd}
          </code>
          <button
            type="button"
            onClick={() => void copy(sshCmd, 'ssh')}
            className="btn-secondary shrink-0 px-2 py-1.5 text-xs"
            title={t.copy}
          >
            {copiedKey === 'ssh' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-slate-700 dark:text-slate-300">{t.sshGuideStep2}</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
            {localUrl}
          </code>
          <button
            type="button"
            onClick={() => void copy(localUrl, 'url')}
            className="btn-secondary shrink-0 px-2 py-1.5 text-xs"
            title={t.copy}
          >
            {copiedKey === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      <details className="rounded-lg border border-line bg-surface/60 px-2.5 py-2">
        <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-300">
          {t.sshGuideConfigTitle}
        </summary>
        <div className="mt-2 space-y-2">
          <div className="flex items-start gap-2">
            <pre className="min-w-0 flex-1 overflow-x-auto rounded bg-canvas p-2 font-mono text-[11px] text-slate-800 dark:text-slate-200">
              {sshConfig}
            </pre>
            <button
              type="button"
              onClick={() => void copy(sshConfig, 'cfg')}
              className="btn-secondary shrink-0 px-2 py-1.5 text-xs"
              title={t.copy}
            >
              {copiedKey === 'cfg' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {t.sshGuideConfigHint} <code className="font-mono text-slate-800 dark:text-slate-200">ssh -N deimos</code>
          </p>
        </div>
      </details>

      <div className="space-y-1.5 border-t border-line pt-2.5 text-[11px] text-slate-600 dark:text-slate-400">
        <div className="flex items-start gap-1.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
          <span>{t.sshGuideUfwHint}</span>
        </div>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto rounded border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
            {ufwCmd}
          </code>
          <button
            type="button"
            onClick={() => void copy(ufwCmd, 'ufw')}
            className="btn-secondary shrink-0 px-2 py-1 text-xs"
            title={t.copy}
          >
            {copiedKey === 'ufw' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
        {clientUfwCmd ? (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300">{t.sshGuideClientApiOk}</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                {clientUfwCmd}
              </code>
              <button
                type="button"
                onClick={() => void copy(clientUfwCmd, 'cufw')}
                className="btn-secondary shrink-0 px-2 py-1 text-xs"
                title={t.copy}
              >
                {copiedKey === 'cufw' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">{t.sshGuideLimitation}</p>
        )}
      </div>
    </div>
  );
}
