import { useEffect, useState, type FormEvent } from 'react';
import { Activity, Pencil, Plus, RefreshCw, RotateCw, Shuffle, Star, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { Dict } from '../i18n';
import type {
  DualStackMode,
  HandshakeMode,
  MitaLogLevel,
  MultiplexingLevel,
  PortBinding,
  Preset,
  TransportProtocol,
} from '../types';
import { Modal } from './Modal';

export function PresetsView({ t }: { t: Dict }) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Preset | 'new' | null>(null);
  const [diagPreset, setDiagPreset] = useState<Preset | null>(null);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const res = await api<Preset[]>('/api/presets');
      setPresets(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function restart(preset: Preset) {
    try {
      await api(`/api/presets/${preset.id}/restart`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function setDefault(preset: Preset) {
    try {
      await api(`/api/presets/${preset.id}/set-default`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function randomizePorts(preset: Preset) {
    try {
      await api(`/api/presets/${preset.id}/regenerate-port`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function remove(preset: Preset) {
    if (!window.confirm(t.deletePresetConfirm)) return;
    try {
      await api(`/api/presets/${preset.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{t.navPresets}</h2>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="btn-secondary">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={() => setEditing('new')} className="btn-primary">
            <Plus className="h-4 w-4" />
            {t.newPreset}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {presets.map((p) => (
          <div key={p.id} className="card flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{p.name}</h3>
                    {p.isDefault && (
                      <span className="rounded bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                        {t.defaultBadge}
                      </span>
                    )}
                  </div>
                  {p.description && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{p.description}</p>}
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    p.status.state === 'running'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : p.status.state === 'error'
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      p.status.state === 'running'
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : p.status.state === 'error'
                          ? 'bg-red-500 dark:bg-red-400'
                          : 'bg-slate-400'
                    }`}
                  />
                  {p.status.state === 'running'
                    ? t.running
                    : p.status.state === 'error'
                      ? t.error
                      : t.stopped}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {p.portBindings.map((b, idx) => (
                  <span
                    key={idx}
                    className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-xs text-sky-700 dark:text-sky-300"
                  >
                    {b.protocol} {b.portRange || b.port}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <div>
                  MTU: <span className="font-mono text-slate-800 dark:text-slate-200">{p.mtu}</span>
                </div>
                <div>
                  Users: <span className="font-mono text-slate-800 dark:text-slate-200">{p.status.activeUsers}</span>
                </div>
                <div>
                  MUX: <span className="font-mono text-slate-800 dark:text-slate-200">{p.multiplexing.replace('MULTIPLEXING_', '')}</span>
                </div>
                <div>
                  Handshake:{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {p.handshakeMode === 'HANDSHAKE_NO_WAIT' ? '0-RTT' : '1-RTT'}
                  </span>
                </div>
              </div>

              {p.status.lastError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-700 dark:text-red-300">
                  {p.status.lastError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setDiagPreset(p)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                <Activity className="h-3.5 w-3.5" />
                {t.diagnostics}
              </button>
              <button
                type="button"
                onClick={() => void restart(p)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {t.restartPreset}
              </button>
              <button
                type="button"
                onClick={() => void randomizePorts(p)}
                className="btn-secondary px-2.5 py-1.5 text-xs"
                title={t.randomizePorts}
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>
              {!p.isDefault && (
                <button
                  type="button"
                  onClick={() => void setDefault(p)}
                  className="btn-secondary px-2.5 py-1.5 text-xs"
                  title={t.setDefaultPreset}
                >
                  <Star className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditing(p)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t.edit}
              </button>
              {!p.isDefault && (
                <button
                  type="button"
                  onClick={() => void remove(p)}
                  className="btn-danger ml-auto px-2.5 py-1.5 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <PresetFormModal
          preset={editing === 'new' ? null : editing}
          t={t}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}

      {diagPreset && (
        <DiagnosticsModal preset={diagPreset} t={t} onClose={() => setDiagPreset(null)} />
      )}
    </div>
  );
}

function PresetFormModal({
  preset,
  t,
  onClose,
  onSaved,
}: {
  preset: Preset | null;
  t: Dict;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(preset?.name ?? '');
  const [description, setDescription] = useState(preset?.description ?? '');
  const [enabled, setEnabled] = useState(preset?.enabled ?? true);
  const [isDefault, setIsDefault] = useState(preset?.isDefault ?? false);
  const [bindings, setBindings] = useState<Array<{ value: string; protocol: TransportProtocol }>>(
    preset?.portBindings.map((b) => ({
      value: b.portRange ?? String(b.port ?? ''),
      protocol: b.protocol,
    })) ?? [{ value: '2030-2040', protocol: 'TCP' }],
  );
  const [mtu, setMtu] = useState(preset?.mtu ?? 1400);
  const [multiplexing, setMultiplexing] = useState<MultiplexingLevel>(
    preset?.multiplexing ?? 'MULTIPLEXING_MIDDLE',
  );
  const [handshakeMode, setHandshakeMode] = useState<HandshakeMode>(
    preset?.handshakeMode ?? 'HANDSHAKE_STANDARD',
  );
  const [dualStack, setDualStack] = useState<DualStackMode>(preset?.dualStack ?? 'PREFER_IPv4');
  const [loggingLevel, setLoggingLevel] = useState<MitaLogLevel>(preset?.loggingLevel ?? 'INFO');
  const [socks5Port, setSocks5Port] = useState(preset?.clientSocks5Port ?? 1080);
  const [httpPort, setHttpPort] = useState(preset?.clientHttpProxyPort ?? 8080);
  const [rpcPort, setRpcPort] = useState(preset?.clientRpcPort ?? 8964);
  const [trafficPatternText, setTrafficPatternText] = useState(
    preset?.trafficPattern ? JSON.stringify(preset.trafficPattern, null, 2) : '',
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const portBindings: PortBinding[] = bindings
        .map((b) => ({ value: b.value.trim(), protocol: b.protocol }))
        .filter((b) => b.value)
        .map((b) =>
          b.value.includes('-')
            ? { portRange: b.value, protocol: b.protocol }
            : { port: Number(b.value), protocol: b.protocol },
        );

      let trafficPattern: Record<string, unknown> | null = null;
      if (trafficPatternText.trim()) {
        trafficPattern = JSON.parse(trafficPatternText) as Record<string, unknown>;
      }

      const payload = {
        name,
        description,
        enabled,
        isDefault,
        portBindings,
        mtu: Number(mtu),
        multiplexing,
        handshakeMode,
        dualStack,
        loggingLevel,
        trafficPattern,
        clientSocks5Port: Number(socks5Port),
        clientHttpProxyPort: Number(httpPort),
        clientRpcPort: Number(rpcPort),
      };

      if (preset) {
        await api(`/api/presets/${preset.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await api('/api/presets', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={preset ? `${t.edit}: ${preset.name}` : t.newPreset} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t.clientName}</label>
            <input
              className="input font-mono"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="udp-fast"
              required
            />
          </div>
          <div>
            <label className="label">{t.notes}</label>
            <input
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="label mb-0">{t.portBindings}</label>
            <button
              type="button"
              onClick={() => setBindings([...bindings, { value: '2050-2060', protocol: 'UDP' }])}
              className="text-xs font-medium text-accent hover:underline"
            >
              + {t.addBinding}
            </button>
          </div>
          <div className="space-y-2">
            {bindings.map((b, idx) => (
              <div key={idx} className="flex gap-2">
                <input
                  className="input font-mono"
                  placeholder="2012-2022 or 2027"
                  value={b.value}
                  onChange={(e) =>
                    setBindings(
                      bindings.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)),
                    )
                  }
                  required
                />
                <select
                  className="input w-28"
                  value={b.protocol}
                  onChange={(e) =>
                    setBindings(
                      bindings.map((x, i) =>
                        i === idx ? { ...x, protocol: e.target.value as TransportProtocol } : x,
                      ),
                    )
                  }
                >
                  <option value="TCP">TCP</option>
                  <option value="UDP">UDP</option>
                </select>
                {bindings.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setBindings(bindings.filter((_, i) => i !== idx))}
                    className="btn-danger px-2.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="label">MTU</label>
            <input
              type="number"
              className="input font-mono"
              min={1280}
              max={1500}
              value={mtu}
              onChange={(e) => setMtu(Number(e.target.value))}
            />
          </div>
          <div>
            <label className="label">{t.multiplexing}</label>
            <select
              className="input"
              value={multiplexing}
              onChange={(e) => setMultiplexing(e.target.value as MultiplexingLevel)}
            >
              <option value="MULTIPLEXING_OFF">OFF</option>
              <option value="MULTIPLEXING_LOW">LOW</option>
              <option value="MULTIPLEXING_MIDDLE">MIDDLE</option>
              <option value="MULTIPLEXING_HIGH">HIGH</option>
            </select>
          </div>
          <div>
            <label className="label">{t.handshakeMode}</label>
            <select
              className="input"
              value={handshakeMode}
              onChange={(e) => setHandshakeMode(e.target.value as HandshakeMode)}
            >
              <option value="HANDSHAKE_STANDARD">STANDARD (1-RTT)</option>
              <option value="HANDSHAKE_NO_WAIT">NO_WAIT (0-RTT)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">DNS DualStack</label>
            <select
              className="input"
              value={dualStack}
              onChange={(e) => setDualStack(e.target.value as DualStackMode)}
            >
              <option value="PREFER_IPv4">PREFER_IPv4</option>
              <option value="PREFER_IPv6">PREFER_IPv6</option>
              <option value="ONLY_IPv4">ONLY_IPv4</option>
              <option value="ONLY_IPv6">ONLY_IPv6</option>
              <option value="USE_FIRST_IP">USE_FIRST_IP</option>
            </select>
          </div>
          <div>
            <label className="label">{t.logLevel}</label>
            <select
              className="input"
              value={loggingLevel}
              onChange={(e) => setLoggingLevel(e.target.value as MitaLogLevel)}
            >
              {['OFF', 'FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'].map((lv) => (
                <option key={lv} value={lv}>
                  {lv}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label">{t.localPorts}</label>
          <div className="grid grid-cols-3 gap-3">
            <input
              type="number"
              className="input font-mono"
              value={socks5Port}
              onChange={(e) => setSocks5Port(Number(e.target.value))}
              placeholder="SOCKS5 1080"
            />
            <input
              type="number"
              className="input font-mono"
              value={httpPort}
              onChange={(e) => setHttpPort(Number(e.target.value))}
              placeholder="HTTP 8080"
            />
            <input
              type="number"
              className="input font-mono"
              value={rpcPort}
              onChange={(e) => setRpcPort(Number(e.target.value))}
              placeholder="RPC 8964"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <label className="label mb-0">{t.trafficPatternJson}</label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setTrafficPatternText(
                    JSON.stringify(
                      {
                        tcpFragment: {
                          enable: true,
                          maxSleepMs: 10,
                          target: 'TCP_FRAGMENT_TARGET_FIRST_WRITE',
                          minLen: 8,
                          maxLen: 16,
                          maxFragments: 2,
                        },
                      },
                      null,
                      2,
                    ),
                  )
                }
                className="rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-slate-700 hover:border-slate-400 dark:text-slate-300 dark:hover:border-slate-500"
              >
                {t.tpTcpFrag}
              </button>
              <button
                type="button"
                onClick={() =>
                  setTrafficPatternText(
                    JSON.stringify(
                      {
                        nonce: {
                          type: 'NONCE_TYPE_PRINTABLE',
                          applyToAllUDPPacket: true,
                          minLen: 6,
                          maxLen: 8,
                        },
                        padding: {
                          maxMiddlePaddingLen: 64,
                          maxEndPaddingLen: 128,
                        },
                      },
                      null,
                      2,
                    ),
                  )
                }
                className="rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-sky-700 hover:border-sky-500/60 dark:text-sky-300"
              >
                {t.tpUdpNonce}
              </button>
              <button
                type="button"
                onClick={() =>
                  setTrafficPatternText(
                    JSON.stringify(
                      {
                        tcpFragment: {
                          enable: true,
                          maxSleepMs: 10,
                          target: 'TCP_FRAGMENT_TARGET_FIRST_WRITE',
                          minLen: 8,
                          maxLen: 16,
                          maxFragments: 2,
                        },
                        nonce: {
                          type: 'NONCE_TYPE_PRINTABLE',
                          applyToAllUDPPacket: true,
                          minLen: 6,
                          maxLen: 8,
                        },
                        padding: {
                          maxMiddlePaddingLen: 64,
                          maxEndPaddingLen: 128,
                        },
                      },
                      null,
                      2,
                    ),
                  )
                }
                className="rounded border border-line bg-elevated px-2 py-0.5 text-[11px] text-indigo-700 hover:border-indigo-500/60 dark:text-indigo-300"
              >
                {t.tpHybrid}
              </button>
              {trafficPatternText && (
                <button
                  type="button"
                  onClick={() => setTrafficPatternText('')}
                  className="rounded border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-500/20 dark:text-red-300"
                >
                  {t.tpClear}
                </button>
              )}
            </div>
          </div>
          <textarea
            rows={5}
            className="input font-mono text-xs"
            value={trafficPatternText}
            onChange={(e) => setTrafficPatternText(e.target.value)}
            placeholder='{"nonce": {"type": "NONCE_TYPE_PRINTABLE", "applyToAllUDPPacket": true}}'
          />
          <p className="mt-1 text-[11px] text-slate-500">{t.tpHint}</p>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-sm text-slate-700 dark:text-slate-300">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-line bg-canvas text-accent focus:ring-accent"
            />
            {t.enabled}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="rounded border-line bg-canvas text-accent focus:ring-accent"
            />
            {t.defaultBadge}
          </label>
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

function DiagnosticsModal({
  preset,
  t,
  onClose,
}: {
  preset: Preset;
  t: Dict;
  onClose: () => void;
}) {
  const [data, setData] = useState<{
    metrics: { rawText: string } | null;
    usersText: string | null;
    quotasText: string | null;
    connectionsText: string | null;
    configText: string | null;
  } | null>(null);

  useEffect(() => {
    api<{
      metrics: { rawText: string } | null;
      usersText: string | null;
      quotasText: string | null;
      connectionsText: string | null;
      configText: string | null;
    }>(`/api/presets/${preset.id}/diagnostics`)
      .then(setData)
      .catch(() => {});
  }, [preset.id]);

  return (
    <Modal title={`${t.diagnostics} — ${preset.name}`} onClose={onClose} wide>
      {!data ? (
        <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">{t.loading}</p>
      ) : (
        <div className="space-y-4">
          <DiagBlock title="mita get metrics" text={data.metrics?.rawText} empty={t.noData} />
          <DiagBlock title="mita get users" text={data.usersText} empty={t.noData} />
          <DiagBlock title="mita get quotas" text={data.quotasText} empty={t.noData} />
          <DiagBlock title="mita get connections" text={data.connectionsText} empty={t.noData} />
          <DiagBlock title="server config.json" text={data.configText} empty={t.noData} />
        </div>
      )}
    </Modal>
  );
}

function DiagBlock({
  title,
  text,
  empty,
}: {
  title: string;
  text: string | null | undefined;
  empty: string;
}) {
  return (
    <div>
      <p className="label">{title}</p>
      <pre className="max-h-56 overflow-auto rounded-xl border border-line bg-canvas p-3 font-mono text-xs text-slate-800 dark:text-slate-200">
        {text?.trim() ? text : empty}
      </pre>
    </div>
  );
}
