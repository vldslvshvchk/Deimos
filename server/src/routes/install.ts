import { Router } from 'express';
import { getClientById, getDb, getInstallToken, getPresetById } from '../db/index.js';
import { resolveClientHost } from '../services/ip.js';
import { buildInstallScript, buildUninstallScript } from '../services/installScript.js';

export const installRouter = Router();

installRouter.get('/:token', (req, res) => {
  const tokenRec = getInstallToken(String(req.params.token));
  if (!tokenRec) {
    res.status(404).type('text/plain').send('echo "[Deimos] Install token not found." >&2; exit 1\n');
    return;
  }
  if (Date.parse(tokenRec.expiresAt) <= Date.now()) {
    res.status(410).type('text/plain').send('echo "[Deimos] Install token expired." >&2; exit 1\n');
    return;
  }
  const client = getClientById(tokenRec.clientId);
  if (!client) {
    res.status(404).type('text/plain').send('echo "[Deimos] Client not found." >&2; exit 1\n');
    return;
  }
  const preset = getPresetById(client.presetId);
  if (!preset) {
    res.status(404).type('text/plain').send('echo "[Deimos] Preset not found." >&2; exit 1\n');
    return;
  }

  getDb().prepare('UPDATE install_tokens SET used_count = used_count + 1 WHERE token = ?').run(tokenRec.token);
  const host = resolveClientHost(req.headers.host);
  const script = buildInstallScript(preset, client, host);
  res.type('text/x-shellscript').send(script);
});

installRouter.get('/:token/uninstall', (req, res) => {
  const tokenRec = getInstallToken(String(req.params.token));
  if (!tokenRec || Date.parse(tokenRec.expiresAt) <= Date.now()) {
    res.status(404).type('text/plain').send('echo "[Deimos] Token invalid or expired." >&2; exit 1\n');
    return;
  }
  res.type('text/x-shellscript').send(buildUninstallScript());
});
