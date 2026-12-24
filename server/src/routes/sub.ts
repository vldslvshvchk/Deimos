import { Router } from 'express';
import { getClientBySubToken, getPresetById } from '../db/index.js';
import {
  buildClientJsonConfig,
  buildMierusLink,
  buildMihomoYaml,
  buildSingboxOutbounds,
  isClientActive,
} from '../mita/config.js';
import { exportViaMieruCli } from '../mita/exportCli.js';
import { resolveClientHost } from '../services/ip.js';

export const subRouter = Router();

/**
 * Persistent subscription endpoint compatible with awg-manager, Karing, Exclave,
 * FlClash, Clash Verge, and Mihomo.
 *
 * Query param `format`:
 * - mierus (default): plain-text mierus:// link (or base64 if ?b64=1)
 * - mieru: standard mieru:// protobuf link (falls back to mierus://)
 * - mihomo: Clash / Mihomo YAML proxies fragment
 * - singbox: sing-box JSON { outbounds: [...] } (direct import into awg-manager)
 * - json: canonical mieru CLI client JSON
 */
subRouter.get('/:token', async (req, res) => {
  const token = String(req.params.token || '').trim();
  const client = getClientBySubToken(token);
  if (!client) {
    res.status(404).type('text/plain').send('Subscription not found\n');
    return;
  }
  if (!isClientActive(client)) {
    res.status(403).type('text/plain').send('Client disabled or expired\n');
    return;
  }
  const preset = getPresetById(client.presetId);
  if (!preset) {
    res.status(404).type('text/plain').send('Preset not found\n');
    return;
  }

  const host = resolveClientHost(req.headers.host);
  const clientJson = buildClientJsonConfig(preset, client, host);
  const hasTp = Boolean(preset.trafficPattern && Object.keys(preset.trafficPattern).length > 0);
  const native = await exportViaMieruCli(clientJson, hasTp);

  const format = String(req.query.format || 'mierus').toLowerCase();
  const profileTitle = `Deimos-${preset.name}-${client.name}`.replace(/[^\w.-]/g, '_');
  res.setHeader('Profile-Title', profileTitle);
  res.setHeader('Profile-Update-Interval', '24');
  res.setHeader('Cache-Control', 'no-store');

  if (format === 'mihomo' || format === 'clash') {
    const yaml = buildMihomoYaml(preset, client, host, native.trafficPatternEncoded);
    res.type('text/yaml; charset=utf-8').send(yaml);
    return;
  }

  if (format === 'singbox' || format === 'awgm') {
    const outbounds = buildSingboxOutbounds(preset, client, host, native.trafficPatternEncoded);
    res.type('application/json; charset=utf-8').send(JSON.stringify({ outbounds }, null, 2) + '\n');
    return;
  }

  if (format === 'json') {
    res.type('application/json; charset=utf-8').send(JSON.stringify(clientJson, null, 2) + '\n');
    return;
  }

  if (format === 'mieru' && native.mieruLink) {
    res.type('text/plain; charset=utf-8').send(native.mieruLink + '\n');
    return;
  }

  const mierus = buildMierusLink(preset, client, host, native.trafficPatternEncoded);
  if (req.query.b64 === '1' || req.query.base64 === '1') {
    res.type('text/plain; charset=utf-8').send(Buffer.from(mierus + '\n', 'utf8').toString('base64'));
    return;
  }
  res.type('text/plain; charset=utf-8').send(mierus + '\n');
});
