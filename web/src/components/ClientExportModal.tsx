import { useEffect, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Terminal } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { Client, ClientExport, InstallTokenResponse } from '../types';
import { Modal } from './Modal';
import { QrCode } from './QrCode';

type Tab = 'link' | 'sub' | 'singbox' | 'mihomo' | 'json' | 'install';

export function ClientExportModal({
  client,
  t,
  onClose,
}: {
  client: Client;
  t: Dict;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('link');
  const [data, setData] = useState<ClientExport | null>(null);
  const [install, setInstall] = useState<InstallTokenResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [subFormat, setSubFormat] = useState<keyof ClientExport['subUrls']>('mierus');

  async function loadExport() {
    setError('');
    try {
      const res = await api<ClientExport>(`/api/clients/${client.id}/export`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  useEffect(() => {
    void loadExport();
  }, [client.id]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  }

  function downloadFile(content: string, filename: string, type: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function generateInstall() {
    setGenerating(true);
    setError('');
    try {
      const res = await api<InstallTokenResponse>(`/api/clients/${client.id}/install-token`, {
        method: 'POST',
      });
      setInstall(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setGenerating(false);
    }
  }

  async function rotateSub() {
    setRotating(true);
    setError('');
    try {
      await api(`/api/clients/${client.id}/rotate-sub-token`, { method: 'POST' });
      await loadExport();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setRotating(false);
    }
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'link', label: t.shareLinkTab },
    { id: 'sub', label: t.subTab },
    { id: 'singbox', label: t.singboxTab },
    { id: 'mihomo', label: t.mihomoTab },
    { id: 'json', label: t.jsonTab },
    { id: 'install', label: t.installTab },
  ];

  const jsonText = data ? JSON.stringify(data.clientJson, null, 2) : '';

  return (
    <Modal title={`${t.exportConnect} — ${client.name}`} onClose={onClose} wide>
      <div className="mb-5 flex flex-wrap gap-2 border-b border-line pb-3">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              tab === item.id
                ? 'bg-accent text-white'
                : 'bg-elevated text-slate-300 hover:bg-slate-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      {!data ? (
        <p className="py-8 text-center text-sm text-slate-400">{t.loading}</p>
      ) : (
        <>
          {tab === 'link' && (
            <div className="space-y-5">
              <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                <QrCode value={data.mierusLink} size={184} />
                <div className="w-full flex-1 space-y-3">
                  <div>
                    <p className="label">{t.simpleMieruLink}</p>
                    <p className="mb-1.5 text-xs text-slate-400">
                      awg-manager · Karing · Exclave · husi (+ mieru plugin)
                    </p>
                    <textarea
                      readOnly
                      rows={4}
                      value={data.mierusLink}
                      className="input break-all font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void copy(data.mierusLink, 'link')}
                    className="btn-primary"
                  >
                    {copiedKey === 'link' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copiedKey === 'link' ? t.copied : t.copy}
                  </button>
                </div>
              </div>

              {data.mieruLink && (
                <div className="border-t border-line pt-4">
                  <p className="label">{t.fullMieruLink}</p>
                  <p className="mb-1.5 text-xs text-slate-400">
                    <code className="text-slate-200">mieru import config</code> · awg-manager · Karing · Exclave
                  </p>
                  <textarea
                    readOnly
                    rows={3}
                    value={data.mieruLink}
                    className="input break-all font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void copy(data.mieruLink!, 'fullLink')}
                    className="btn-secondary mt-2"
                  >
                    {copiedKey === 'fullLink' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copiedKey === 'fullLink' ? t.copied : t.copy}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'sub' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-400">{t.subHint}</p>

              <div className="flex flex-wrap gap-2">
                {(['mierus', 'mieru', 'singbox', 'mihomo', 'json'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setSubFormat(fmt)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium uppercase transition ${
                      subFormat === fmt
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-elevated text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {fmt === 'singbox' ? 'sing-box / awg' : fmt}
                  </button>
                ))}
              </div>

              <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                <QrCode value={data.subUrls[subFormat]} size={160} />
                <div className="w-full flex-1 space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={data.subUrls[subFormat]}
                      className="input font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void copy(data.subUrls[subFormat], 'sub')}
                      className="btn-primary shrink-0"
                    >
                      {copiedKey === 'sub' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copiedKey === 'sub' ? t.copied : t.copy}
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => void rotateSub()}
                    className="btn-secondary"
                  >
                    <RefreshCw className={`h-4 w-4 ${rotating ? 'animate-spin' : ''}`} />
                    {t.rotateSubToken}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'singbox' && (
            <div className="space-y-3">
              <pre className="max-h-96 overflow-auto rounded-xl border border-line bg-canvas p-4 font-mono text-xs text-slate-200">
                {data.singboxJson}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copy(data.singboxJson, 'singbox')}
                  className="btn-primary"
                >
                  {copiedKey === 'singbox' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedKey === 'singbox' ? t.copied : t.copy}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(data.singboxJson, `${data.filename}-singbox.json`, 'application/json')
                  }
                  className="btn-secondary"
                >
                  <Download className="h-4 w-4" />
                  {t.download} .json
                </button>
              </div>
            </div>
          )}

          {tab === 'mihomo' && (
            <div className="space-y-3">
              <pre className="max-h-96 overflow-auto rounded-xl border border-line bg-canvas p-4 font-mono text-xs text-slate-200">
                {data.mihomoYaml}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copy(data.mihomoYaml, 'yaml')}
                  className="btn-primary"
                >
                  {copiedKey === 'yaml' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedKey === 'yaml' ? t.copied : t.copy}
                </button>
                <button
                  type="button"
                  onClick={() => downloadFile(data.mihomoYaml, `${data.filename}.yaml`, 'text/yaml')}
                  className="btn-secondary"
                >
                  <Download className="h-4 w-4" />
                  {t.download} .yaml
                </button>
              </div>
            </div>
          )}

          {tab === 'json' && (
            <div className="space-y-3">
              <pre className="max-h-96 overflow-auto rounded-xl border border-line bg-canvas p-4 font-mono text-xs text-slate-200">
                {jsonText}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void copy(jsonText, 'json')} className="btn-primary">
                  {copiedKey === 'json' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedKey === 'json' ? t.copied : t.copy}
                </button>
                <button
                  type="button"
                  onClick={() => downloadFile(jsonText, `${data.filename}.json`, 'application/json')}
                  className="btn-secondary"
                >
                  <Download className="h-4 w-4" />
                  {t.download} .json
                </button>
              </div>
            </div>
          )}

          {tab === 'install' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-400">{t.installCmdHint}</p>
              <button
                type="button"
                disabled={generating}
                onClick={() => void generateInstall()}
                className="btn-primary"
              >
                <Terminal className="h-4 w-4" />
                {generating ? t.loading : t.generateCmd}
              </button>

              {install && (
                <div className="space-y-3 rounded-xl border border-line bg-canvas p-4">
                  <div>
                    <p className="label">{t.installTab}</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 overflow-x-auto rounded-lg bg-surface px-3 py-2 font-mono text-xs text-emerald-300">
                        {install.command}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copy(install.command, 'inst')}
                        className="btn-secondary shrink-0"
                      >
                        {copiedKey === 'inst' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="label">{t.uninstallCmd}</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 overflow-x-auto rounded-lg bg-surface px-3 py-2 font-mono text-xs text-slate-300">
                        {install.uninstallCommand}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copy(install.uninstallCommand, 'uninst')}
                        className="btn-secondary shrink-0"
                      >
                        {copiedKey === 'uninst' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
