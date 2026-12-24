import { listClients, listPresets } from '../db/index.js';
import { isClientActive } from '../mita/config.js';
import { mitaManager } from '../mita/manager.js';
import { trafficTracker } from '../mita/trafficTracker.js';

function escLabel(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

export async function collectMetricsSummary() {
  const presets = listPresets();
  const clients = listClients();
  const now = Date.now();

  const presetStats = await Promise.all(
    presets.map(async (preset) => {
      const status = mitaManager.getStatus(preset.id);
      const mitaMetrics = await mitaManager.getPresetMetrics(preset.id);
      const presetClients = clients.filter((c) => c.presetId === preset.id);
      const activeClients = presetClients.filter((c) => isClientActive(c, now)).length;
      return {
        presetId: preset.id,
        name: preset.name,
        isDefault: preset.isDefault,
        enabled: preset.enabled,
        state: status.state,
        pid: status.pid,
        startedAt: status.startedAt,
        restarts: status.restarts,
        totalClients: presetClients.length,
        activeClients,
        mita: mitaMetrics,
      };
    }),
  );

  const totalClients = clients.length;
  const activeClients = clients.filter((c) => isClientActive(c, now)).length;
  const expiredClients = clients.filter(
    (c) => c.expiresAt && !Number.isNaN(Date.parse(c.expiresAt)) && Date.parse(c.expiresAt) <= now,
  ).length;
  const disabledClients = clients.filter((c) => !c.enabled).length;

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      presets: presets.length,
      runningPresets: presetStats.filter((p) => p.state === 'running').length,
      clients: totalClients,
      activeClients,
      disabledClients,
      expiredClients,
    },
    presets: presetStats,
  };
}

export async function renderPrometheusMetrics(): Promise<string> {
  const summary = await collectMetricsSummary();
  const lines: string[] = [
    '# HELP deimos_clients_total Total number of configured Mieru clients',
    '# TYPE deimos_clients_total gauge',
    `deimos_clients_total ${summary.totals.clients}`,
    '# HELP deimos_clients_active Number of currently active clients',
    '# TYPE deimos_clients_active gauge',
    `deimos_clients_active ${summary.totals.activeClients}`,
    '# HELP deimos_presets_total Total number of configured presets',
    '# TYPE deimos_presets_total gauge',
    `deimos_presets_total ${summary.totals.presets}`,
    '# HELP deimos_presets_running Number of currently running mita preset processes',
    '# TYPE deimos_presets_running gauge',
    `deimos_presets_running ${summary.totals.runningPresets}`,
    '# HELP deimos_preset_up Whether a preset mita process is running (1) or not (0)',
    '# TYPE deimos_preset_up gauge',
    '# HELP deimos_preset_restarts Number of unexpected restarts for a preset',
    '# TYPE deimos_preset_restarts counter',
    '# HELP deimos_preset_active_clients Active clients assigned to preset',
    '# TYPE deimos_preset_active_clients gauge',
    '# HELP deimos_mita_connections_established Currently established proxy connections',
    '# TYPE deimos_mita_connections_established gauge',
    '# HELP deimos_mita_connections_max Peak concurrent proxy connections',
    '# TYPE deimos_mita_connections_max gauge',
    '# HELP deimos_mita_cipher_direct_decrypt Successful direct decryptions',
    '# TYPE deimos_mita_cipher_direct_decrypt counter',
    '# HELP deimos_mita_cipher_failed_direct_decrypt Failed direct decryptions',
    '# TYPE deimos_mita_cipher_failed_direct_decrypt counter',
  ];

  for (const p of summary.presets) {
    const lbl = `preset="${escLabel(p.name)}",preset_id="${p.presetId}"`;
    lines.push(`deimos_preset_up{${lbl}} ${p.state === 'running' ? 1 : 0}`);
    lines.push(`deimos_preset_restarts{${lbl}} ${p.restarts}`);
    lines.push(`deimos_preset_active_clients{${lbl}} ${p.activeClients}`);
    if (p.mita) {
      lines.push(`deimos_mita_connections_established{${lbl}} ${p.mita.connections.currEstablished}`);
      lines.push(`deimos_mita_connections_max{${lbl}} ${p.mita.connections.maxConn}`);
      lines.push(`deimos_mita_cipher_direct_decrypt{${lbl}} ${p.mita.cipher.directDecrypt}`);
      lines.push(`deimos_mita_cipher_failed_direct_decrypt{${lbl}} ${p.mita.cipher.failedDirectDecrypt}`);
    }
  }

  lines.push('# HELP deimos_client_online Whether a client was active recently (1) or offline (0)');
  lines.push('# TYPE deimos_client_online gauge');
  lines.push('# HELP deimos_client_download_bytes Total downloaded bytes for client');
  lines.push('# TYPE deimos_client_download_bytes counter');
  lines.push('# HELP deimos_client_upload_bytes Total uploaded bytes for client');
  lines.push('# TYPE deimos_client_upload_bytes counter');

  const clientStats = trafficTracker.getAllClientStats();
  const presetNameById = new Map(summary.presets.map((p) => [p.presetId, p.name]));
  for (const st of Object.values(clientStats)) {
    const pName = presetNameById.get(st.presetId) ?? String(st.presetId);
    const lbl = `client_id="${st.clientId}",username="${escLabel(st.username)}",preset="${escLabel(pName)}"`;
    lines.push(`deimos_client_online{${lbl}} ${st.online ? 1 : 0}`);
    lines.push(`deimos_client_download_bytes{${lbl}} ${st.downloadBytes}`);
    lines.push(`deimos_client_upload_bytes{${lbl}} ${st.uploadBytes}`);
  }

  return lines.join('\n') + '\n';
}
