import { Router } from 'express';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { getDb, getDefaultPreset, getPresetById, listPresets } from '../db/index.js';
import { mitaManager } from '../mita/manager.js';
import { fetchMitaConnectionsText, fetchMitaQuotasText, fetchMitaUsersText } from '../mita/stats.js';
import { requireAuth } from '../services/auth.js';

export const presetsRouter = Router();
presetsRouter.use(requireAuth);

const portBindingSchema = z
  .object({
    port: z.number().int().min(1).max(65535).optional(),
    portRange: z
      .string()
      .trim()
      .regex(/^\d{1,5}-\d{1,5}$/, 'Use format like 2012-2022')
      .optional(),
    protocol: z.enum(['TCP', 'UDP']),
  })
  .refine(
    (b) => {
      if (b.portRange) {
        const [a, c] = b.portRange.split('-').map(Number);
        return a! >= 1 && c! <= 65535 && a! <= c!;
      }
      return b.port !== undefined;
    },
    { message: 'Provide valid port or portRange' },
  );

const trafficPatternSchema = z
  .object({
    seed: z.number().int().optional(),
    unlockAll: z.boolean().optional(),
    tcpFragment: z
      .object({
        enable: z.boolean().optional(),
        maxSleepMs: z.number().int().min(0).max(100).optional(),
        target: z.enum(['TCP_FRAGMENT_TARGET_FIRST_WRITE', 'TCP_FRAGMENT_TARGET_SESSION']).optional(),
        minLen: z.number().int().min(0).max(1024).optional(),
        maxLen: z.number().int().min(0).max(1024).optional(),
        maxFragments: z
          .number()
          .int()
          .refine((v) => v === 0 || (v >= 2 && v <= 16), 'Must be 0 or 2..16')
          .optional(),
      })
      .optional(),
    nonce: z
      .object({
        type: z
          .enum([
            'NONCE_TYPE_RANDOM',
            'NONCE_TYPE_FIXED',
            'NONCE_TYPE_PRINTABLE',
            'NONCE_TYPE_PRINTABLE_SUBSET',
          ])
          .optional(),
        applyToAllUDPPacket: z.boolean().optional(),
        minLen: z.number().int().min(0).max(12).optional(),
        maxLen: z.number().int().min(0).max(12).optional(),
        customHexStrings: z.array(z.string().regex(/^[0-9a-fA-F]+$/)).optional(),
      })
      .optional(),
    padding: z
      .object({
        maxMiddlePaddingLen: z.number().int().min(0).max(255).optional(),
        maxEndPaddingLen: z.number().int().min(0).max(255).optional(),
      })
      .optional(),
    lowEntropy: z
      .object({
        mode: z
          .enum([
            'LOW_ENTROPY_MODE_OFF',
            'LOW_ENTROPY_MODE_32',
            'LOW_ENTROPY_MODE_40',
            'LOW_ENTROPY_MODE_48',
            'LOW_ENTROPY_MODE_56',
          ])
          .optional(),
        maskRotation: z.string().optional(),
      })
      .optional(),
  })
  .nullable()
  .optional();

const presetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(48)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, digits, dot, underscore, hyphen'),
  description: z.string().max(300).optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  portBindings: z.array(portBindingSchema).min(1).max(16),
  mtu: z.number().int().min(1280).max(1500).optional(),
  multiplexing: z
    .enum(['MULTIPLEXING_OFF', 'MULTIPLEXING_LOW', 'MULTIPLEXING_MIDDLE', 'MULTIPLEXING_HIGH'])
    .optional(),
  handshakeMode: z.enum(['HANDSHAKE_STANDARD', 'HANDSHAKE_NO_WAIT']).optional(),
  dualStack: z.enum(['PREFER_IPv4', 'PREFER_IPv6', 'ONLY_IPv4', 'ONLY_IPv6', 'USE_FIRST_IP']).optional(),
  loggingLevel: z.enum(['OFF', 'FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE']).optional(),
  trafficPattern: trafficPatternSchema,
  clientSocks5Port: z.number().int().min(1).max(65535).optional(),
  clientHttpProxyPort: z.number().int().min(1).max(65535).optional(),
  clientRpcPort: z.number().int().min(1).max(65535).optional(),
});

presetsRouter.get('/', (_req, res) => {
  const presets = listPresets();
  res.json(
    presets.map((p) => ({
      ...p,
      status: mitaManager.getStatus(p.id),
    })),
  );
});

presetsRouter.post('/', async (req, res) => {
  const parsed = presetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preset data', details: parsed.error.flatten() });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  try {
    const tx = getDb().transaction(() => {
      if (d.isDefault) {
        getDb().prepare('UPDATE presets SET is_default = 0').run();
      }
      const info = getDb()
        .prepare(
          `INSERT INTO presets (
            name, description, is_default, enabled, port_bindings_json,
            mtu, multiplexing, handshake_mode, dual_stack, logging_level,
            traffic_pattern_json, client_socks5_port, client_http_proxy_port, client_rpc_port,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          d.name,
          d.description ?? '',
          d.isDefault ? 1 : 0,
          d.enabled === false ? 0 : 1,
          JSON.stringify(d.portBindings),
          d.mtu ?? 1400,
          d.multiplexing ?? 'MULTIPLEXING_MIDDLE',
          d.handshakeMode ?? 'HANDSHAKE_STANDARD',
          d.dualStack ?? 'PREFER_IPv4',
          d.loggingLevel ?? 'INFO',
          d.trafficPattern ? JSON.stringify(d.trafficPattern) : null,
          d.clientSocks5Port ?? 1080,
          d.clientHttpProxyPort ?? 8080,
          d.clientRpcPort ?? 8964,
          now,
          now,
        );
      return Number(info.lastInsertRowid);
    });
    const id = tx();
    await mitaManager.reconcile();
    const created = getPresetById(id)!;
    res.status(201).json({ ...created, status: mitaManager.getStatus(id) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Preset name already exists' });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

presetsRouter.patch('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getPresetById(id);
  if (!existing) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }

  const parsed = presetSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preset data', details: parsed.error.flatten() });
    return;
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  try {
    const tx = getDb().transaction(() => {
      if (d.isDefault) {
        getDb().prepare('UPDATE presets SET is_default = 0').run();
      }
      const nextIsDefault = d.isDefault ? 1 : existing.isDefault ? 1 : 0;
      getDb()
        .prepare(
          `UPDATE presets SET
            name = ?, description = ?, is_default = ?, enabled = ?, port_bindings_json = ?,
            mtu = ?, multiplexing = ?, handshake_mode = ?, dual_stack = ?, logging_level = ?,
            traffic_pattern_json = ?, client_socks5_port = ?, client_http_proxy_port = ?, client_rpc_port = ?,
            updated_at = ?
           WHERE id = ?`,
        )
        .run(
          d.name ?? existing.name,
          d.description ?? existing.description,
          nextIsDefault,
          d.enabled !== undefined ? (d.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
          JSON.stringify(d.portBindings ?? existing.portBindings),
          d.mtu ?? existing.mtu,
          d.multiplexing ?? existing.multiplexing,
          d.handshakeMode ?? existing.handshakeMode,
          d.dualStack ?? existing.dualStack,
          d.loggingLevel ?? existing.loggingLevel,
          d.trafficPattern !== undefined
            ? d.trafficPattern
              ? JSON.stringify(d.trafficPattern)
              : null
            : existing.trafficPattern
              ? JSON.stringify(existing.trafficPattern)
              : null,
          d.clientSocks5Port ?? existing.clientSocks5Port,
          d.clientHttpProxyPort ?? existing.clientHttpProxyPort,
          d.clientRpcPort ?? existing.clientRpcPort,
          now,
          id,
        );
    });
    tx();
    await mitaManager.reconcile();
    const updated = getPresetById(id)!;
    res.json({ ...updated, status: mitaManager.getStatus(id) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Preset name already exists' });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

presetsRouter.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getPresetById(id);
  if (!existing) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }
  if (existing.isDefault) {
    res.status(400).json({ error: 'Cannot delete the default preset' });
    return;
  }

  const def = getDefaultPreset();
  getDb().transaction(() => {
    // Move clients from deleted preset to default preset, avoiding username collisions
    const moving = getDb().prepare('SELECT id, username FROM clients WHERE preset_id = ?').all(id) as Array<{
      id: number;
      username: string;
    }>;
    for (const row of moving) {
      const conflict = getDb()
        .prepare('SELECT id FROM clients WHERE preset_id = ? AND username = ?')
        .get(def.id, row.username);
      const targetUser = conflict ? `${row.username}_m${row.id}` : row.username;
      getDb()
        .prepare('UPDATE clients SET preset_id = ?, username = ? WHERE id = ?')
        .run(def.id, targetUser, row.id);
    }
    getDb().prepare('DELETE FROM presets WHERE id = ?').run(id);
  })();

  await mitaManager.reconcile();
  res.json({ ok: true, movedToPresetId: def.id });
});

presetsRouter.post('/:id/restart', async (req, res) => {
  const id = Number(req.params.id);
  if (!getPresetById(id)) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }
  await mitaManager.restartPreset(id);
  res.json({ ok: true, status: mitaManager.getStatus(id) });
});

presetsRouter.post('/:id/set-default', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getPresetById(id);
  if (!existing) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }
  getDb().transaction(() => {
    getDb().prepare('UPDATE presets SET is_default = 0').run();
    getDb().prepare('UPDATE presets SET is_default = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  })();
  res.json({ ...getPresetById(id)!, status: mitaManager.getStatus(id) });
});

presetsRouter.post('/:id/regenerate-port', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getPresetById(id);
  if (!existing) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }

  // Pick fresh non-overlapping port ranges keeping the same protocol & span size
  const used = new Set<number>();
  for (const p of listPresets()) {
    if (p.id === id) continue;
    for (const b of p.portBindings) {
      if (b.portRange) {
        const [a, c] = b.portRange.split('-').map(Number);
        for (let x = a!; x <= c!; x++) used.add(x);
      } else if (b.port) {
        used.add(b.port);
      }
    }
  }

  const nextBindings = existing.portBindings.map((b) => {
    let span = 0;
    if (b.portRange) {
      const [a, c] = b.portRange.split('-').map(Number);
      span = Math.max(0, Math.min(c! - a!, 50));
    }
    for (let attempt = 0; attempt < 50; attempt++) {
      const start = randomInt(10000, 58000);
      const end = start + span;
      let free = true;
      for (let x = start; x <= end; x++) {
        if (used.has(x)) {
          free = false;
          break;
        }
      }
      if (free) {
        for (let x = start; x <= end; x++) used.add(x);
        return b.portRange
          ? { portRange: `${start}-${end}`, protocol: b.protocol }
          : { port: start, protocol: b.protocol };
      }
    }
    return b;
  });

  getDb()
    .prepare('UPDATE presets SET port_bindings_json = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(nextBindings), new Date().toISOString(), id);
  await mitaManager.reconcile();
  res.json({ ...getPresetById(id)!, status: mitaManager.getStatus(id) });
});

presetsRouter.get('/:id/diagnostics', async (req, res) => {
  const id = Number(req.params.id);
  if (!getPresetById(id)) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }
  const status = mitaManager.getStatus(id);
  const [metrics, usersText, quotasText, connectionsText, configText] = await Promise.all([
    mitaManager.getPresetMetrics(id),
    status.state === 'running' ? fetchMitaUsersText(status.udsPath) : Promise.resolve(null),
    status.state === 'running' ? fetchMitaQuotasText(status.udsPath) : Promise.resolve(null),
    status.state === 'running' ? fetchMitaConnectionsText(status.udsPath) : Promise.resolve(null),
    mitaManager.getPresetConfigText(id),
  ]);
  res.json({ status, metrics, usersText, quotasText, connectionsText, configText });
});
