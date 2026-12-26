import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  KeyRound,
  Pencil,
  Plus,
  QrCode as QrIcon,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type { Client, ClientLiveStat, Preset, UserQuota } from '../types';
import { ClientExportModal } from './ClientExportModal';
import { Modal } from './Modal';
import { formatAgo, formatBytes, formatSpeed, TrafficSparkline } from './TrafficSparkline';

export function ClientsView({ t }: { t: Dict }) {
  const [clients, setClients] = useState<Client[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [stats, setStats] = useState<Record<number, ClientLiveStat>>({});
  const [search, setSearch] = useState('');
  const [presetFilter, setPresetFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Client | 'new' | null>(null);
  const [exporting, setExporting] = useState<Client | null>(null);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const [c, p, s] = await Promise.all([
        api<Client[]>('/api/clients'),
        api<Preset[]>('/api/presets'),
        api<Record<number, ClientLiveStat>>('/api/clients/stats').catch(() => ({})),
      ]);
      setClients(c);
      setPresets(p);
      setStats(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      api<Record<number, ClientLiveStat>>('/api/clients/stats')
        .then(setStats)
        .catch(() => {});
    }, 3000);
    return () => clearInterval(id);
  }, []);

  const presetMap = useMemo(() => new Map(presets.map((p) => [p.id, p])), [presets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (presetFilter !== 'all' && String(c.presetId) !== presetFilter) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.username.toLowerCase().includes(q);
    });
  }, [clients, search, presetFilter]);

  async function toggleEnabled(client: Client) {
    try {
      await api(`/api/clients/${client.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !client.enabled }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function rotatePassword(client: Client) {
    try {
      await api(`/api/clients/${client.id}/regenerate-password`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function remove(client: Client) {
    if (!window.confirm(t.deleteClientConfirm)) return;
    try {
      await api(`/api/clients/${client.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{t.navClients}</h2>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void load()} className="btn-secondary">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={() => setEditing('new')} className="btn-primary">
            <Plus className="h-4 w-4" />
            {t.newClient}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            className="input pl-9"
            placeholder={t.searchClients}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input w-auto min-w-[180px]"
          value={presetFilter}
          onChange={(e) => setPresetFilter(e.target.value)}
        >
          <option value="all">{t.allPresets}</option>
          {presets.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">{loading ? t.loading : t.noData}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-elevated/40 text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3">{t.clientName}</th>
                  <th className="px-4 py-3">{t.preset}</th>
                  <th className="px-4 py-3">{t.status}</th>
                  <th className="px-4 py-3">{t.trafficCol}</th>
                  <th className="px-4 py-3">{t.graphCol}</th>
                  <th className="px-4 py-3">{t.expiry}</th>
                  <th className="px-4 py-3 text-right">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {filtered.map((c) => {
                  const preset = presetMap.get(c.presetId);
                  const st = stats[c.id];
                  const isOnline = Boolean(st?.online && c.active);
                  return (
                    <tr key={c.id} className={`hover:bg-elevated/30 ${!c.enabled ? 'opacity-60' : ''}`}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              !c.enabled || c.expired
                                ? 'bg-slate-400 dark:bg-slate-600'
                                : isOnline
                                  ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)] dark:bg-emerald-400 dark:shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                                  : 'bg-slate-400 dark:bg-slate-500'
                            }`}
                          />
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">{c.name}</div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{c.username}</div>
                            {c.notes && <div className="text-[11px] text-slate-500">{c.notes}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-elevated px-2 py-0.5 text-xs text-slate-700 dark:text-slate-200">
                          {preset?.name ?? `#${c.presetId}`}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={c.enabled}
                            title={c.enabled ? t.enabled : t.disabled}
                            onClick={() => void toggleEnabled(c)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-accent/50 ${
                              c.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform"
                              style={{ transform: c.enabled ? 'translateX(18px)' : 'translateX(3px)' }}
                            />
                          </button>
                          <div className="flex flex-col items-start gap-0.5">
                            <span
                              className={`text-xs font-medium ${
                                c.expired
                                  ? 'text-amber-600 dark:text-amber-300'
                                  : !c.enabled
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : isOnline
                                      ? 'text-emerald-600 dark:text-emerald-300'
                                      : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {c.expired
                                ? t.expired
                                : !c.enabled
                                  ? t.disabled
                                  : isOnline
                                    ? t.online
                                    : t.offline}
                            </span>
                            {c.enabled && !c.expired && !isOnline && (
                              <span className="text-[10px] text-slate-500">
                                {formatAgo(st?.lastActiveAt ?? null, t.neverConnected)}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                          <span>↓ {formatSpeed(st?.downBps ?? 0)}</span>
                        </div>
                        <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
                          <span>↑ {formatSpeed(st?.upBps ?? 0)}</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          ↓ {formatBytes(st?.downloadBytes ?? 0)} · ↑ {formatBytes(st?.uploadBytes ?? 0)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <TrafficSparkline points={st?.history ?? []} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : t.noExpiry}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExporting(c)}
                            className="btn-secondary px-2.5 py-1.5 text-xs"
                            title={t.exportConnect}
                          >
                            <QrIcon className="h-3.5 w-3.5" />
                            {t.exportConnect}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(c)}
                            className="btn-secondary px-2 py-1.5"
                            title={t.edit}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void rotatePassword(c)}
                            className="btn-secondary px-2 py-1.5"
                            title={t.regenPass}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void remove(c)}
                            className="btn-danger px-2 py-1.5"
                            title={t.delete}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <ClientFormModal
          client={editing === 'new' ? null : editing}
          presets={presets}
          t={t}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}

      {exporting && <ClientExportModal client={exporting} t={t} onClose={() => setExporting(null)} />}
    </div>
  );
}

function ClientFormModal({
  client,
  presets,
  t,
  onClose,
  onSaved,
}: {
  client: Client | null;
  presets: Preset[];
  t: Dict;
  onClose: () => void;
  onSaved: () => void;
}) {
  const defaultPresetId = presets.find((p) => p.isDefault)?.id ?? presets[0]?.id ?? 1;
  const [name, setName] = useState(client?.name ?? '');
  const [username, setUsername] = useState(client?.username ?? '');
  const [presetId, setPresetId] = useState(client?.presetId ?? defaultPresetId);
  const [expiresDate, setExpiresDate] = useState(client?.expiresAt ? client.expiresAt.slice(0, 10) : '');
  const [quotas, setQuotas] = useState<UserQuota[]>(client?.quotas ?? []);
  const [notes, setNotes] = useState(client?.notes ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Prefill global client defaults when creating a new client
  useEffect(() => {
    if (client) return;
    api<{ defaultClientExpiryDays?: number; defaultClientQuotas?: UserQuota[] }>('/api/settings')
      .then((s) => {
        if (s.defaultClientExpiryDays && s.defaultClientExpiryDays > 0) {
          const d = new Date(Date.now() + s.defaultClientExpiryDays * 86_400_000);
          setExpiresDate(d.toISOString().slice(0, 10));
        }
        if (Array.isArray(s.defaultClientQuotas) && s.defaultClientQuotas.length > 0) {
          setQuotas(s.defaultClientQuotas);
        }
      })
      .catch(() => {});
  }, [client]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload = {
        name,
        ...(username.trim() ? { username: username.trim() } : {}),
        presetId,
        expiresAt: expiresDate ? new Date(`${expiresDate}T23:59:59Z`).toISOString() : null,
        quotas: quotas
          .filter((q) => Number(q.days) > 0 && Number(q.megabytes) > 0)
          .map((q) => ({ days: Math.round(Number(q.days)), megabytes: Math.round(Number(q.megabytes)) })),
        notes,
      };
      if (client) {
        await api(`/api/clients/${client.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await api('/api/clients', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={client ? `${t.edit}: ${client.name}` : t.newClient} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label">{t.clientName}</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t.username} (optional)</label>
            <input
              className="input font-mono"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="auto-generated"
            />
          </div>
          <div>
            <label className="label">{t.preset}</label>
            <select
              className="input"
              value={presetId}
              onChange={(e) => setPresetId(Number(e.target.value))}
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label">{t.expiry}</label>
          <input
            type="date"
            className="input"
            value={expiresDate}
            onChange={(e) => setExpiresDate(e.target.value)}
          />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="label mb-0">{t.quotas} (days / MB)</label>
            <button
              type="button"
              onClick={() => setQuotas([...quotas, { days: 1, megabytes: 1024 }])}
              className="text-xs font-medium text-accent hover:underline"
            >
              + {t.addQuota}
            </button>
          </div>
          <div className="space-y-2">
            {quotas.map((q, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={3650}
                  className="input font-mono"
                  placeholder="Days (e.g. 1)"
                  value={q.days}
                  onChange={(e) =>
                    setQuotas(
                      quotas.map((x, i) => (i === idx ? { ...x, days: Number(e.target.value) } : x)),
                    )
                  }
                />
                <input
                  type="number"
                  min={1}
                  className="input font-mono"
                  placeholder="MB (e.g. 1024)"
                  value={q.megabytes}
                  onChange={(e) =>
                    setQuotas(
                      quotas.map((x, i) =>
                        i === idx ? { ...x, megabytes: Number(e.target.value) } : x,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() => setQuotas(quotas.filter((_, i) => i !== idx))}
                  className="btn-danger px-2.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
        <div>
          <label className="label">{t.notes}</label>
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            {t.cancel}
          </button>
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? t.loading : t.save}
          </button>
        </div>
      </form>
    </Modal>
  );
}
