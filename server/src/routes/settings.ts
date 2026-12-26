import { Router } from 'express';
import { z } from 'zod';
import { randomToken } from '../crypto.js';
import { getDb, getSettings, listClients, listPresets, updateSettings } from '../db/index.js';
import { env } from '../env.js';
import { clearLogs, createLogger, getLogs } from '../logger.js';
import { mitaManager } from '../mita/manager.js';
import { fetchMitaVersion } from '../mita/stats.js';
import { capExistingSessionsExpiry, requireAuth } from '../services/auth.js';
import { applyClientApiTls, syncClientApiServer } from '../services/clientApi.js';
import { detectPublicIp } from '../services/ip.js';
import { checkForUpdates } from '../services/updates.js';
import {
  generateSelfSignedCert,
  getActiveTlsInfo,
  importTlsFromPath,
  recommendTlsHost,
  removeTlsFiles,
  saveCustomTls,
} from '../services/tls.js';
import { activePanelServer } from '../index.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);
const log = createLogger('Settings');

settingsRouter.get('/', async (_req, res) => {
  const settings = getSettings();
  const [mitaVersion, tlsInfo] = await Promise.all([fetchMitaVersion(), getActiveTlsInfo()]);
  res.json({
    ...settings,
    appVersion: env.appVersion,
    panelPort: env.port,
    bindHost: activePanelServer?.getBindHost() ?? (settings.accessMode === 'local' ? '127.0.0.1' : env.host),
    tlsInfo,
    mitaVersion,
    nodeVersion: process.version,
    uptimeSec: Math.floor(process.uptime()),
  });
});

const quotaSchema = z.object({
  days: z.number().int().min(1).max(3650),
  megabytes: z.number().int().min(1).max(100_000_000),
});

const patchSchema = z.object({
  publicHost: z.string().trim().max(255).optional(),
  panelTitle: z.string().trim().min(1).max(64).optional(),
  defaultLang: z.enum(['ru', 'en']).optional(),
  rotateMetricsToken: z.boolean().optional(),
  defaultClientExpiryDays: z.number().int().min(0).max(3650).optional(),
  defaultClientQuotas: z.array(quotaSchema).max(5).optional(),
  sessionTimeoutMinutes: z.number().int().min(5).max(43200).optional(),
});

settingsRouter.patch('/', (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings', details: parsed.error.flatten() });
    return;
  }
  const updated = updateSettings({
    ...(parsed.data.publicHost !== undefined ? { publicHost: parsed.data.publicHost } : {}),
    ...(parsed.data.panelTitle ? { panelTitle: parsed.data.panelTitle } : {}),
    ...(parsed.data.defaultLang ? { defaultLang: parsed.data.defaultLang } : {}),
    ...(parsed.data.rotateMetricsToken ? { metricsToken: randomToken(24) } : {}),
    ...(parsed.data.defaultClientExpiryDays !== undefined
      ? { defaultClientExpiryDays: parsed.data.defaultClientExpiryDays }
      : {}),
    ...(parsed.data.defaultClientQuotas !== undefined
      ? { defaultClientQuotas: parsed.data.defaultClientQuotas }
      : {}),
    ...(parsed.data.sessionTimeoutMinutes !== undefined
      ? { sessionTimeoutMinutes: parsed.data.sessionTimeoutMinutes }
      : {}),
  });
  if (parsed.data.sessionTimeoutMinutes !== undefined) {
    capExistingSessionsExpiry();
  }
  res.json(updated);
});

settingsRouter.post('/detect-ip', async (_req, res) => {
  const ip = await detectPublicIp();
  if (!ip) {
    res.status(502).json({ error: 'Could not detect public IP' });
    return;
  }
  const updated = updateSettings({ publicHost: ip });
  res.json({ ip, settings: updated });
});

settingsRouter.get('/check-update', async (req, res) => {
  const force = req.query.force === '1' || req.query.force === 'true';
  res.json(await checkForUpdates(force));
});

settingsRouter.post('/access-mode', async (req, res) => {
  const schema = z.object({
    accessMode: z.enum(['public', 'local']),
    clientApiEnabled: z.boolean().optional(),
    clientApiPort: z.number().int().min(1).max(65535).optional(),
    tlsMode: z.enum(['off', 'self-signed', 'custom', 'custom-path']).optional(),
    commonName: z.string().trim().max(255).optional(),
    certPem: z.string().optional(),
    keyPem: z.string().optional(),
    certPath: z.string().optional(),
    keyPath: z.string().optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid access mode config', details: parsed.error.flatten() });
    return;
  }

  try {
    const prev = getSettings();
    const nextAccessMode = parsed.data.accessMode;
    const nextClientApiEnabled = parsed.data.clientApiEnabled ?? prev.clientApiEnabled;
    const nextClientApiPort = parsed.data.clientApiPort ?? prev.clientApiPort;

    if (nextClientApiEnabled && nextClientApiPort === env.port) {
      res.status(400).json({ error: 'Client API port cannot be the same as the panel port' });
      return;
    }

    const tlsApplies = nextAccessMode === 'public' || nextClientApiEnabled;
    const nextTlsMode = tlsApplies ? parsed.data.tlsMode ?? 'off' : 'off';

    let appliedPair = null;
    let nextCertPath = '';
    let nextKeyPath = '';

    if (nextTlsMode === 'off') {
      await removeTlsFiles();
    } else if (nextTlsMode === 'self-signed') {
      const cn = parsed.data.commonName || prev.publicHost || 'deimos.local';
      appliedPair = await generateSelfSignedCert(cn, prev.publicHost ? [prev.publicHost] : []);
    } else if (nextTlsMode === 'custom') {
      if (!parsed.data.certPem || !parsed.data.keyPem) {
        res.status(400).json({ error: 'Both certificate and private key PEM are required' });
        return;
      }
      appliedPair = await saveCustomTls(parsed.data.certPem, parsed.data.keyPem);
    } else {
      if (!parsed.data.certPath || !parsed.data.keyPath) {
        res.status(400).json({ error: 'Both certificate and private key file paths are required' });
        return;
      }
      appliedPair = await importTlsFromPath(parsed.data.certPath, parsed.data.keyPath);
      nextCertPath = parsed.data.certPath.trim();
      nextKeyPath = parsed.data.keyPath.trim();
    }

    const nextSettings = updateSettings({
      accessMode: nextAccessMode,
      clientApiEnabled: nextClientApiEnabled,
      clientApiPort: nextClientApiPort,
      tlsEnabled: nextTlsMode !== 'off',
      tlsMode: nextTlsMode,
      tlsCertPath: nextCertPath,
      tlsKeyPath: nextKeyPath,
    });

    try {
      await syncClientApiServer(nextSettings, appliedPair);
    } catch (syncErr) {
      updateSettings({
        accessMode: prev.accessMode,
        clientApiEnabled: prev.clientApiEnabled,
        clientApiPort: prev.clientApiPort,
        tlsEnabled: prev.tlsEnabled,
        tlsMode: prev.tlsMode,
        tlsCertPath: prev.tlsCertPath,
        tlsKeyPath: prev.tlsKeyPath,
      });
      throw syncErr;
    }

    const nextBindHost = nextAccessMode === 'local' ? '127.0.0.1' : env.host;
    if (nextAccessMode === 'local') {
      res.once('finish', () => {
        setTimeout(() => {
          activePanelServer?.applyTls(null);
          activePanelServer?.rebind(env.port, nextBindHost).catch((err) => {
            log.error(`Failed to rebind panel to ${nextBindHost}:${env.port}: ${err instanceof Error ? err.message : String(err)}`);
          });
        }, 150);
      });
    } else {
      activePanelServer?.applyTls(appliedPair);
      if (activePanelServer && activePanelServer.getBindHost() !== nextBindHost) {
        res.once('finish', () => {
          setTimeout(() => {
            activePanelServer?.rebind(env.port, nextBindHost).catch((err) => {
              log.error(`Failed to rebind panel to ${nextBindHost}:${env.port}: ${err instanceof Error ? err.message : String(err)}`);
            });
          }, 150);
        });
      }
    }

    const tlsInfo = await getActiveTlsInfo();
    const recommendedHost =
      nextAccessMode === 'public' && appliedPair
        ? recommendTlsHost(appliedPair.cert, req.headers.host, nextSettings.publicHost)
        : null;
    log.info(
      `Access mode updated (accessMode=${nextAccessMode}, bind=${nextBindHost}:${env.port}, clientApi=${nextClientApiEnabled ? nextClientApiPort : 'off'}, tls=${nextTlsMode})`,
    );
    res.json({
      ok: true,
      accessMode: nextAccessMode,
      bindHost: nextBindHost,
      panelPort: env.port,
      clientApiEnabled: nextClientApiEnabled,
      clientApiPort: nextClientApiPort,
      tlsEnabled: nextAccessMode === 'public' && nextTlsMode !== 'off',
      clientApiTlsEnabled: nextClientApiEnabled && nextTlsMode !== 'off',
      recommendedHost,
      tlsInfo,
      settings: nextSettings,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

settingsRouter.get('/tls', async (_req, res) => {
  res.json(await getActiveTlsInfo());
});

settingsRouter.post('/tls', async (req, res) => {
  const schema = z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('off') }),
    z.object({ mode: z.literal('self-signed'), commonName: z.string().trim().max(255).optional() }),
    z.object({
      mode: z.literal('custom'),
      certPem: z.string().min(50),
      keyPem: z.string().min(50),
    }),
    z.object({
      mode: z.literal('custom-path'),
      certPath: z.string().trim().min(2),
      keyPath: z.string().trim().min(2),
    }),
  ]);

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid TLS config', details: parsed.error.flatten() });
    return;
  }

  try {
    let appliedPair = null;
    if (parsed.data.mode === 'off') {
      await removeTlsFiles();
      updateSettings({ tlsEnabled: false, tlsMode: 'off', tlsCertPath: '', tlsKeyPath: '' });
      activePanelServer?.applyTls(null);
      applyClientApiTls(null);
    } else if (parsed.data.mode === 'self-signed') {
      const settings = getSettings();
      const cn = parsed.data.commonName || settings.publicHost || 'deimos.local';
      appliedPair = await generateSelfSignedCert(cn, settings.publicHost ? [settings.publicHost] : []);
      updateSettings({ tlsEnabled: true, tlsMode: 'self-signed', tlsCertPath: '', tlsKeyPath: '' });
      if (settings.accessMode !== 'local') activePanelServer?.applyTls(appliedPair);
      applyClientApiTls(appliedPair);
    } else if (parsed.data.mode === 'custom') {
      appliedPair = await saveCustomTls(parsed.data.certPem, parsed.data.keyPem);
      updateSettings({ tlsEnabled: true, tlsMode: 'custom', tlsCertPath: '', tlsKeyPath: '' });
      if (getSettings().accessMode !== 'local') activePanelServer?.applyTls(appliedPair);
      applyClientApiTls(appliedPair);
    } else {
      appliedPair = await importTlsFromPath(parsed.data.certPath, parsed.data.keyPath);
      updateSettings({
        tlsEnabled: true,
        tlsMode: 'custom-path',
        tlsCertPath: parsed.data.certPath,
        tlsKeyPath: parsed.data.keyPath,
      });
      if (getSettings().accessMode !== 'local') activePanelServer?.applyTls(appliedPair);
      applyClientApiTls(appliedPair);
    }

    const tlsInfo = await getActiveTlsInfo();
    const recommendedHost = appliedPair
      ? recommendTlsHost(appliedPair.cert, req.headers.host, getSettings().publicHost)
      : null;
    res.json({
      ok: true,
      restartRequired: false,
      hotReloaded: true,
      recommendedHost,
      tlsInfo,
      settings: getSettings(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

settingsRouter.get('/logs', (req, res) => {
  const source = typeof req.query.source === 'string' ? req.query.source : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 250;
  const sinceId = req.query.sinceId ? Number(req.query.sinceId) : undefined;
  res.json({ entries: getLogs({ source, limit, sinceId }) });
});

settingsRouter.delete('/logs', (req, res) => {
  const source = typeof req.query.source === 'string' ? req.query.source : undefined;
  clearLogs(source);
  res.json({ ok: true });
});

settingsRouter.get('/backup', (_req, res) => {
  res.json({
    exportedAt: new Date().toISOString(),
    version: env.appVersion,
    settings: getSettings(),
    presets: listPresets(),
    clients: listClients(),
  });
});

settingsRouter.post('/backup/restore', async (req, res) => {
  const schema = z.object({
    presets: z.array(z.record(z.unknown())).min(1),
    clients: z.array(z.record(z.unknown())),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid backup payload' });
    return;
  }

  try {
    const database = getDb();
    const now = new Date().toISOString();
    database.transaction(() => {
      database.prepare('DELETE FROM clients').run();
      database.prepare('DELETE FROM presets').run();

      const insertPreset = database.prepare(`
        INSERT INTO presets (
          id, name, description, is_default, enabled, port_bindings_json,
          mtu, multiplexing, handshake_mode, dual_stack, logging_level,
          traffic_pattern_json, client_socks5_port, client_http_proxy_port, client_rpc_port,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of parsed.data.presets as Array<Record<string, unknown>>) {
        insertPreset.run(
          Number(p.id),
          String(p.name),
          String(p.description ?? ''),
          p.isDefault ? 1 : 0,
          p.enabled === false ? 0 : 1,
          JSON.stringify(p.portBindings ?? [{ portRange: '2012-2022', protocol: 'TCP' }]),
          Number(p.mtu ?? 1400),
          String(p.multiplexing ?? 'MULTIPLEXING_MIDDLE'),
          String(p.handshakeMode ?? 'HANDSHAKE_STANDARD'),
          String(p.dualStack ?? 'PREFER_IPv4'),
          String(p.loggingLevel ?? 'INFO'),
          p.trafficPattern ? JSON.stringify(p.trafficPattern) : null,
          Number(p.clientSocks5Port ?? 1080),
          Number(p.clientHttpProxyPort ?? 8080),
          Number(p.clientRpcPort ?? 8964),
          String(p.createdAt ?? now),
          now,
        );
      }

      const insertClient = database.prepare(`
        INSERT INTO clients (
          name, username, password, preset_id, enabled, expires_at, quotas_json, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of parsed.data.clients as Array<Record<string, unknown>>) {
        insertClient.run(
          String(c.name),
          String(c.username),
          String(c.password),
          Number(c.presetId),
          c.enabled === false ? 0 : 1,
          c.expiresAt ? String(c.expiresAt) : null,
          JSON.stringify(c.quotas ?? []),
          String(c.notes ?? ''),
          String(c.createdAt ?? now),
          now,
        );
      }
    })();

    await mitaManager.reconcile();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
