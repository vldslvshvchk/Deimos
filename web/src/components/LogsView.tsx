import { useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { LogEntry } from '../types';

export function LogsView({ t }: { t: Dict }) {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [source, setSource] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const q = source ? `?source=${encodeURIComponent(source)}&limit=300` : '?limit=300';
      const res = await api<{ entries: LogEntry[] }>(`/api/settings/logs${q}`);
      setEntries(res.entries);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    if (!autoRefresh) return;
    const id = setInterval(() => void load(), 3000);
    return () => clearInterval(id);
  }, [source, autoRefresh]);

  async function clear() {
    const q = source ? `?source=${encodeURIComponent(source)}` : '';
    await api(`/api/settings/logs${q}`, { method: 'DELETE' });
    await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{t.navLogs}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="input w-auto"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">{t.allSources}</option>
            <option value="mita">mita</option>
            <option value="MitaManager">MitaManager</option>
            <option value="Auth">Auth</option>
            <option value="Server">Server</option>
            <option value="TLS">TLS</option>
          </select>
          <label className="flex items-center gap-2 rounded-lg border border-line bg-elevated px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="rounded border-line bg-canvas text-accent"
            />
            {t.autoRefresh}
          </label>
          <button type="button" onClick={() => void load()} className="btn-secondary">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={() => void clear()} className="btn-danger">
            <Trash2 className="h-4 w-4" />
            {t.clearLogs}
          </button>
        </div>
      </div>

      <div className="card max-h-[70vh] overflow-auto bg-canvas p-4 font-mono text-xs">
        {entries.length === 0 ? (
          <div className="py-8 text-center text-slate-500">{t.noData}</div>
        ) : (
          <div className="space-y-1">
            {entries.map((e) => (
              <div key={e.id} className="flex gap-2 leading-relaxed">
                <span className="shrink-0 text-slate-500">{e.ts.slice(11, 19)}</span>
                <span
                  className={`shrink-0 w-12 uppercase ${
                    e.level === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : e.level === 'warn'
                        ? 'text-amber-600 dark:text-amber-300'
                        : 'text-sky-600 dark:text-sky-400'
                  }`}
                >
                  {e.level}
                </span>
                <span className="shrink-0 text-indigo-600 dark:text-indigo-300">[{e.source}]</span>
                <span className="break-all text-slate-800 dark:text-slate-200">{e.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
