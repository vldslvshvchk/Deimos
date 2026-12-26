import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  buildTotpUri,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotp,
} from '../crypto.js';
import { getAdminUser, getDb, getSettings, updateSettings } from '../db/index.js';
import { env } from '../env.js';
import { createLogger } from '../logger.js';
import { mitaManager } from '../mita/manager.js';
import {
  SESSION_COOKIE,
  checkLoginRateLimit,
  clearFailedLogins,
  clearSessionCookie,
  createSession,
  deleteAllSessions,
  deleteSession,
  getSession,
  markSessionTotpVerified,
  recordFailedLogin,
  requireAuth,
  setSessionCookie,
  type SessionInfo,
} from '../services/auth.js';

import { syncClientApiServer } from '../services/clientApi.js';
import {
  generateSelfSignedCert,
  importTlsFromPath,
  recommendTlsHost,
  saveCustomTls,
} from '../services/tls.js';
import { activePanelServer } from '../index.js';

const log = createLogger('Auth');
export const authRouter = Router();

const setupSchema = z.object({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(8).max(200),
  publicHost: z.string().trim().max(255).optional(),
  panelTitle: z.string().trim().min(1).max(64).optional(),
  defaultLang: z.enum(['ru', 'en']).optional(),
  portRange: z.string().trim().optional(),
  protocol: z.enum(['TCP', 'UDP', 'BOTH']).optional(),
  accessMode: z.enum(['public', 'local']).optional(),
  clientApiEnabled: z.boolean().optional(),
  clientApiPort: z.number().int().min(1).max(65535).optional(),
  tlsMode: z.enum(['off', 'self-signed', 'custom', 'custom-path']).optional(),
  certPem: z.string().optional(),
  keyPem: z.string().optional(),
  certPath: z.string().optional(),
  keyPath: z.string().optional(),
});

authRouter.get('/status', (req, res) => {
  const admin = getAdminUser();
  const settings = getSettings();
  if (!admin) {
    res.json({
      setupRequired: true,
      authenticated: false,
      totpRequired: false,
      version: env.appVersion,
      defaultLang: settings.defaultLang,
      panelTitle: settings.panelTitle,
      publicHost: settings.publicHost,
      panelPort: env.port,
      accessMode: settings.accessMode,
      clientApiEnabled: settings.clientApiEnabled,
      clientApiPort: settings.clientApiPort,
    });
    return;
  }

  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  const session = getSession(token);
  if (!session) {
    res.json({
      setupRequired: false,
      authenticated: false,
      totpRequired: false,
      version: env.appVersion,
      defaultLang: settings.defaultLang,
      panelTitle: settings.panelTitle,
      panelPort: env.port,
      accessMode: settings.accessMode,
      clientApiEnabled: settings.clientApiEnabled,
      clientApiPort: settings.clientApiPort,
    });
    return;
  }

  res.json({
    setupRequired: false,
    authenticated: !admin.totpEnabled || session.totpVerified,
    totpRequired: admin.totpEnabled && !session.totpVerified,
    version: env.appVersion,
    user: {
      username: admin.username,
      totpEnabled: admin.totpEnabled,
    },
    defaultLang: settings.defaultLang,
    panelTitle: settings.panelTitle,
    panelPort: env.port,
    accessMode: settings.accessMode,
    clientApiEnabled: settings.clientApiEnabled,
    clientApiPort: settings.clientApiPort,
  });
});

authRouter.post('/setup', async (req, res) => {
  if (getAdminUser()) {
    res.status(409).json({ error: 'Setup already completed' });
    return;
  }
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
    return;
  }

  const {
    username,
    password,
    publicHost,
    panelTitle,
    defaultLang,
    portRange,
    protocol,
    accessMode,
    clientApiEnabled,
    clientApiPort,
    tlsMode,
    certPem,
    keyPem,
    certPath,
    keyPath,
  } = parsed.data;

  const nextAccessMode: 'public' | 'local' = accessMode === 'local' ? 'local' : 'public';
  const nextClientApiEnabled = Boolean(clientApiEnabled);
  const nextClientApiPort = clientApiPort ?? getSettings().clientApiPort;
  if (nextClientApiEnabled && nextClientApiPort === env.port) {
    res.status(400).json({ error: 'Client API port cannot be the same as the panel port' });
    return;
  }

  // Validate and apply TLS choice (in local mode, TLS applies only to the optional Client API port)
  const tlsApplies = nextAccessMode === 'public' || nextClientApiEnabled;
  let appliedTlsPair = null;
  let nextTlsMode: 'off' | 'self-signed' | 'custom' | 'custom-path' =
    tlsApplies ? tlsMode || 'off' : 'off';
  let nextCertPath = '';
  let nextKeyPath = '';
  try {
    if (nextTlsMode === 'self-signed') {
      const cn = publicHost || getSettings().publicHost || 'deimos.local';
      appliedTlsPair = await generateSelfSignedCert(cn, publicHost ? [publicHost] : []);
    } else if (nextTlsMode === 'custom') {
      if (!certPem || !keyPem) {
        res.status(400).json({ error: 'Both certificate and private key PEM are required' });
        return;
      }
      appliedTlsPair = await saveCustomTls(certPem, keyPem);
    } else if (nextTlsMode === 'custom-path') {
      if (!certPath || !keyPath) {
        res.status(400).json({ error: 'Both certificate and private key file paths are required' });
        return;
      }
      appliedTlsPair = await importTlsFromPath(certPath, keyPath);
      nextCertPath = certPath.trim();
      nextKeyPath = keyPath.trim();
    }
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }

  const now = new Date().toISOString();
  const hash = hashPassword(password);

  getDb()
    .prepare(
      `INSERT INTO admin_user (id, username, password_hash, totp_enabled, totp_secret, created_at, updated_at)
       VALUES (1, ?, ?, 0, NULL, ?, ?)`,
    )
    .run(username, hash, now, now);

  const nextSettings = updateSettings({
    ...(publicHost ? { publicHost } : {}),
    ...(panelTitle ? { panelTitle } : {}),
    ...(defaultLang ? { defaultLang } : {}),
    accessMode: nextAccessMode,
    clientApiEnabled: nextClientApiEnabled,
    clientApiPort: nextClientApiPort,
    tlsEnabled: nextTlsMode !== 'off',
    tlsMode: nextTlsMode,
    tlsCertPath: nextCertPath,
    tlsKeyPath: nextKeyPath,
  });

  if (nextAccessMode === 'public' && appliedTlsPair) {
    activePanelServer?.applyTls(appliedTlsPair);
  }

  try {
    await syncClientApiServer(nextSettings, appliedTlsPair);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }

  if (portRange && /^(\d{1,5})(-\d{1,5})?$/.test(portRange)) {
    const isRange = portRange.includes('-');
    const makeBinding = (proto: 'TCP' | 'UDP') =>
      isRange ? { portRange, protocol: proto } : { port: Number(portRange), protocol: proto };
    const bindings =
      protocol === 'BOTH'
        ? [makeBinding('TCP'), makeBinding('UDP')]
        : [makeBinding(protocol || 'TCP')];
    getDb()
      .prepare('UPDATE presets SET port_bindings_json = ?, updated_at = ? WHERE is_default = 1')
      .run(JSON.stringify(bindings), now);
    await mitaManager.reconcile();
  }

  const session = createSession(1, true, req);
  setSessionCookie(req, res, session.token);
  const recommendedHost = appliedTlsPair
    ? recommendTlsHost(appliedTlsPair.cert, req.headers.host, publicHost || getSettings().publicHost)
    : null;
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
  }

  log.info(
    `Initial setup completed by admin "${username}" (accessMode=${nextAccessMode}, clientApi=${nextClientApiEnabled ? nextClientApiPort : 'off'}, tls=${nextTlsMode})`,
  );
  res.json({
    ok: true,
    accessMode: nextAccessMode,
    bindHost: nextBindHost,
    panelPort: env.port,
    clientApiEnabled: nextClientApiEnabled,
    clientApiPort: nextClientApiPort,
    tlsEnabled: nextAccessMode === 'public' && nextTlsMode !== 'off',
    recommendedHost,
    user: { username, totpEnabled: false },
  });
});

const loginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

authRouter.post('/login', (req, res) => {
  const admin = getAdminUser();
  if (!admin) {
    res.status(409).json({ error: 'Setup required' });
    return;
  }
  const ip = req.ip || 'unknown';
  const rl = checkLoginRateLimit(ip);
  if (!rl.allowed) {
    res.status(429).json({ error: 'Too many login attempts', retryAfterSec: rl.retryAfterSec });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid credentials' });
    return;
  }

  const { username, password } = parsed.data;
  if (username !== admin.username || !verifyPassword(password, admin.passwordHash)) {
    recordFailedLogin(ip);
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  clearFailedLogins(ip);
  const totpVerified = !admin.totpEnabled;
  const session = createSession(admin.id, totpVerified, req);
  setSessionCookie(req, res, session.token);
  res.json({
    ok: true,
    totpRequired: admin.totpEnabled,
    user: { username: admin.username, totpEnabled: admin.totpEnabled },
  });
});

authRouter.post('/login/2fa', (req, res) => {
  const admin = getAdminUser();
  if (!admin || !admin.totpEnabled || !admin.totpSecret) {
    res.status(400).json({ error: '2FA is not enabled' });
    return;
  }
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  const session = getSession(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired' });
    return;
  }

  const code = String(req.body?.code || '');
  if (!verifyTotp(admin.totpSecret, code)) {
    recordFailedLogin(req.ip || 'unknown');
    res.status(401).json({ error: 'Invalid 2FA code' });
    return;
  }

  markSessionTotpVerified(session.token);
  res.json({ ok: true, user: { username: admin.username, totpEnabled: true } });
});

authRouter.post('/logout', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (token) deleteSession(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.post('/password', requireAuth, (req, res) => {
  const admin = getAdminUser()!;
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(200),
    newUsername: z.string().trim().min(3).max(64).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input' });
    return;
  }
  if (!verifyPassword(parsed.data.currentPassword, admin.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }
  const now = new Date().toISOString();
  getDb()
    .prepare('UPDATE admin_user SET username = ?, password_hash = ?, updated_at = ? WHERE id = 1')
    .run(parsed.data.newUsername || admin.username, hashPassword(parsed.data.newPassword), now);
  const current = (req as Request & { session?: SessionInfo }).session;
  deleteAllSessions(current?.token);
  log.info('Admin credentials updated');
  res.json({ ok: true });
});

authRouter.post('/2fa/setup', requireAuth, (req, res) => {
  const admin = getAdminUser()!;
  const secret = generateTotpSecret(20);
  const now = new Date().toISOString();
  getDb()
    .prepare('UPDATE admin_user SET totp_secret = ?, totp_enabled = 0, updated_at = ? WHERE id = 1')
    .run(secret, now);
  const settings = getSettings();
  const uri = buildTotpUri(secret, admin.username, settings.panelTitle || 'Deimos');
  res.json({ secret, uri });
});

authRouter.post('/2fa/enable', requireAuth, (req, res) => {
  const admin = getAdminUser()!;
  if (!admin.totpSecret) {
    res.status(400).json({ error: 'Call 2fa/setup first' });
    return;
  }
  const code = String(req.body?.code || '');
  if (!verifyTotp(admin.totpSecret, code)) {
    res.status(400).json({ error: 'Invalid TOTP code' });
    return;
  }
  const now = new Date().toISOString();
  getDb().prepare('UPDATE admin_user SET totp_enabled = 1, updated_at = ? WHERE id = 1').run(now);
  const current = (req as Request & { session?: SessionInfo }).session;
  if (current) markSessionTotpVerified(current.token);
  log.info('Admin 2FA enabled');
  res.json({ ok: true });
});

authRouter.post('/2fa/disable', requireAuth, (req, res) => {
  const admin = getAdminUser()!;
  const password = String(req.body?.password || '');
  if (!verifyPassword(password, admin.passwordHash)) {
    res.status(401).json({ error: 'Incorrect password' });
    return;
  }
  const now = new Date().toISOString();
  getDb()
    .prepare('UPDATE admin_user SET totp_enabled = 0, totp_secret = NULL, updated_at = ? WHERE id = 1')
    .run(now);
  log.info('Admin 2FA disabled');
  res.json({ ok: true });
});
