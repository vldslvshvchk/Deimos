import { Router } from 'express';
import { z } from 'zod';
import { generateClientPassword, generateClientUsername, randomShortToken } from '../crypto.js';
import { getClientById, getDb, getDefaultPreset, getPresetById, getSettings, listClients } from '../db/index.js';
import {
  buildClientJsonConfig,
  buildMierusLink,
  buildMihomoYaml,
  isClientActive,
} from '../mita/config.js';
import { mitaManager } from '../mita/manager.js';
import { env } from '../env.js';
import { requireAuth } from '../services/auth.js';
import { resolveClientHost } from '../services/ip.js';

export const clientsRouter = Router();
clientsRouter.use(requireAuth);

const quotaSchema = z.object({
  limit: z
    .string()
    .trim()
    .regex(/^\d+(B|KB|MB|GB|TB)$/i, 'Example: 10GB or 500MB'),
  interval: z
    .string()
    .trim()
    .regex(/^\d+(m|h|d)$/i, 'Example: 24h or 720h'),
});

const createClientSchema = z.object({
  name: z.string().trim().min(1).max(80),
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{3,48}$/)
    .optional(),
  password: z.string().min(8).max(128).optional(),
  presetId: z.number().int().positive().optional(),
  enabled: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  quotas: z.array(quotaSchema).max(5).optional(),
  notes: z.string().max(500).optional(),
});

const updateClientSchema = createClientSchema.partial();

clientsRouter.get('/', (req, res) => {
  const presetIdRaw = req.query.presetId;
  const presetId = presetIdRaw ? Number(presetIdRaw) : undefined;
  const rows = listClients(Number.isFinite(presetId) ? presetId : undefined);
  const now = Date.now();
  res.json(
    rows.map((c) => ({
      ...c,
      active: isClientActive(c, now),
      expired: Boolean(c.expiresAt && !Number.isNaN(Date.parse(c.expiresAt)) && Date.parse(c.expiresAt) <= now),
    })),
  );
});

clientsRouter.post('/', async (req, res) => {
  const parsed = createClientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid client data', details: parsed.error.flatten() });
    return;
  }

  const preset = parsed.data.presetId ? getPresetById(parsed.data.presetId) : getDefaultPreset();
  if (!preset) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }

  const now = new Date().toISOString();
  const settings = getSettings();
  const username = parsed.data.username || generateClientUsername();
  const password = parsed.data.password || generateClientPassword();

  // Apply global client defaults (Phobos userconfig parity) when omitted
  const defaultExpiry =
    settings.defaultClientExpiryDays > 0
      ? new Date(Date.now() + settings.defaultClientExpiryDays * 86_400_000).toISOString()
      : null;
  const expiresAt = parsed.data.expiresAt !== undefined ? parsed.data.expiresAt : defaultExpiry;
  const quotas =
    parsed.data.quotas !== undefined ? parsed.data.quotas : settings.defaultClientQuotas;

  try {
    const info = getDb()
      .prepare(
        `INSERT INTO clients (
          name, username, password, preset_id, enabled, expires_at, quotas_json, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        parsed.data.name,
        username,
        password,
        preset.id,
        parsed.data.enabled === false ? 0 : 1,
        expiresAt,
        JSON.stringify(quotas),
        parsed.data.notes ?? '',
        now,
        now,
      );

    await mitaManager.reconcile();
    const created = getClientById(Number(info.lastInsertRowid))!;
    res.status(201).json({ ...created, active: isClientActive(created) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Username already exists in this preset' });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

clientsRouter.patch('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getClientById(id);
  if (!existing) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }

  const parsed = updateClientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid client data', details: parsed.error.flatten() });
    return;
  }

  const nextPresetId = parsed.data.presetId ?? existing.presetId;
  if (!getPresetById(nextPresetId)) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }

  const now = new Date().toISOString();
  try {
    getDb()
      .prepare(
        `UPDATE clients SET
          name = ?, username = ?, password = ?, preset_id = ?, enabled = ?,
          expires_at = ?, quotas_json = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        parsed.data.name ?? existing.name,
        parsed.data.username ?? existing.username,
        parsed.data.password ?? existing.password,
        nextPresetId,
        parsed.data.enabled !== undefined ? (parsed.data.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
        parsed.data.expiresAt !== undefined ? parsed.data.expiresAt : existing.expiresAt,
        JSON.stringify(parsed.data.quotas ?? existing.quotas),
        parsed.data.notes ?? existing.notes,
        now,
        id,
      );

    await mitaManager.reconcile();
    const updated = getClientById(id)!;
    res.json({ ...updated, active: isClientActive(updated) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Username already exists in target preset' });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

clientsRouter.post('/:id/regenerate-password', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getClientById(id);
  if (!existing) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }
  const newPassword = generateClientPassword();
  getDb()
    .prepare('UPDATE clients SET password = ?, updated_at = ? WHERE id = ?')
    .run(newPassword, new Date().toISOString(), id);
  await mitaManager.reconcile();
  res.json(getClientById(id));
});

clientsRouter.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = getClientById(id);
  if (!existing) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }
  getDb().prepare('DELETE FROM clients WHERE id = ?').run(id);
  await mitaManager.reconcile();
  res.json({ ok: true });
});

clientsRouter.get('/:id/export', (req, res) => {
  const id = Number(req.params.id);
  const client = getClientById(id);
  if (!client) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }
  const preset = getPresetById(client.presetId);
  if (!preset) {
    res.status(404).json({ error: 'Preset not found' });
    return;
  }

  const host = resolveClientHost(req.headers.host);
  const clientJson = buildClientJsonConfig(preset, client, host);
  const mierusLink = buildMierusLink(preset, client, host);
  const mihomoYaml = buildMihomoYaml(preset, client, host);

  res.json({
    host,
    presetName: preset.name,
    clientName: client.name,
    mierusLink,
    clientJson,
    mihomoYaml,
    filename: `deimos-${preset.name}-${client.name}`.replace(/[^a-zA-Z0-9._-]/g, '_'),
  });
});

clientsRouter.post('/:id/install-token', (req, res) => {
  const id = Number(req.params.id);
  const client = getClientById(id);
  if (!client) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }
  const token = randomShortToken(18);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString(); // 10 min TTL
  getDb()
    .prepare(
      'INSERT INTO install_tokens (token, client_id, created_at, expires_at, used_count) VALUES (?, ?, ?, ?, 0)',
    )
    .run(token, id, now.toISOString(), expiresAt);

  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const hostHeader = req.headers.host || `${resolveClientHost()}:${env.port}`;
  const url = `${proto}://${hostHeader}/api/install/${token}`;
  const uninstallUrl = `${proto}://${hostHeader}/api/install/${token}/uninstall`;

  res.json({
    token,
    expiresAt,
    url,
    command: `curl -fsSL "${url}" | sudo sh`,
    uninstallCommand: `curl -fsSL "${uninstallUrl}" | sudo sh`,
  });
});
