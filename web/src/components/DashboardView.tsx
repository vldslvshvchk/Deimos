import { useEffect, useState } from 'react';
import { Activity, Layers, RefreshCw, Users, Wifi } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { MetricsSummary } from '../types';

export function DashboardView({ t }: { t: Dict }) {
  const [data, setData] = useState<MetricsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const res = await api<MetricsSummary>('/metrics/json');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 10_000);
    return () => clearInterval(id);
  }, []);

  const totalEstablished =
    data?.presets.reduce((acc, p) => acc + (p.mita?.connections.currEstablished ?? 0), 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{t.navDashboard}</h2>
        <button type="button" onClick={() => void load()} className="btn-secondary">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {t.refresh}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<Users className="h-5 w-5 text-accent" />}
          label={t.totalClients}
          value={data?.totals.clients ?? 0}
        />
        <StatCard
          icon={<Activity className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />}
          label={t.activeClients}
          value={data?.totals.activeClients ?? 0}
        />
        <StatCard
          icon={<Layers className="h-5 w-5 text-sky-600 dark:text-sky-400" />}
          label={t.presetsRunning}
          value={`${data?.totals.runningPresets ?? 0} / ${data?.totals.presets ?? 0}`}
        />
        <StatCard
          icon={<Wifi className="h-5 w-5 text-amber-600 dark:text-amber-400" />}
          label={t.establishedConns}
          value={totalEstablished}
        />
      </div>

      <div className="card">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{t.presetStatus}</h3>
        </div>
        {!data || data.presets.length === 0 ? (
          <p className="text-sm text-slate-500">{t.noData}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="pb-2 pr-4">{t.preset}</th>
                  <th className="pb-2 pr-4">{t.status}</th>
                  <th className="pb-2 pr-4">PID</th>
                  <th className="pb-2 pr-4">{t.activeClients}</th>
                  <th className="pb-2 pr-4">{t.establishedConns}</th>
                  <th className="pb-2">{t.decryptStats}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {data.presets.map((p) => (
                  <tr key={p.presetId} className="hover:bg-elevated/40">
                    <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">
                      {p.name}
                      {p.isDefault && (
                        <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                          {t.defaultBadge}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          p.state === 'running'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : p.state === 'error'
                              ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            p.state === 'running'
                              ? 'bg-emerald-500 dark:bg-emerald-400'
                              : p.state === 'error'
                                ? 'bg-red-500 dark:bg-red-400'
                                : 'bg-slate-400'
                          }`}
                        />
                        {p.state === 'running' ? t.running : p.state === 'error' ? t.error : t.stopped}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">{p.pid ?? '—'}</td>
                    <td className="py-3 pr-4 font-mono text-slate-700 dark:text-slate-200">
                      {p.activeClients} / {p.totalClients}
                    </td>
                    <td className="py-3 pr-4 font-mono text-slate-700 dark:text-slate-200">
                      {p.mita ? `${p.mita.connections.currEstablished} (max ${p.mita.connections.maxConn})` : '—'}
                    </td>
                    <td className="py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {p.mita
                        ? `${p.mita.cipher.directDecrypt} / ${p.mita.cipher.failedDirectDecrypt}`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string;
}) {
  return (
    <div className="card flex items-center gap-4">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-elevated">{icon}</div>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
        <p className="mt-0.5 text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
      </div>
    </div>
  );
}
