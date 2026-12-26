import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { env } from '../env.js';
import { randomToken } from '../crypto.js';
import { createLogger } from '../logger.js';
import type {
  AdminUser,
  AppSettings,
  ClientRecord,
  InstallTokenRecord,
  PortBinding,
  PresetRecord,
  TrafficPatternConfig,
  UserQuota,
} from './types.js';

const log = createLogger('DB');

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!db) {
    throw new Error('Database is not initialized');
  }
  return db;
}

export function initDatabase(): Database.Database {
  fs.mkdirSync(env.dataDir, { recursive: true });
  const dbPath = path.join(env.dataDir, 'deimos.db');
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_user (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_secret TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      totp_verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ip TEXT,
      user_agent TEXT,
      FOREIGN KEY (admin_id) REFERENCES admin_user(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      port_bindings_json TEXT NOT NULL,
      mtu INTEGER NOT NULL DEFAULT 1400,
      multiplexing TEXT NOT NULL DEFAULT 'MULTIPLEXING_MIDDLE',
      handshake_mode TEXT NOT NULL DEFAULT 'HANDSHAKE_STANDARD',
      dual_stack TEXT NOT NULL DEFAULT 'PREFER_IPv4',
      logging_level TEXT NOT NULL DEFAULT 'INFO',
      traffic_pattern_json TEXT,
      client_socks5_port INTEGER NOT NULL DEFAULT 1080,
      client_http_proxy_port INTEGER NOT NULL DEFAULT 8080,
      client_rpc_port INTEGER NOT NULL DEFAULT 8964,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL,
      password TEXT NOT NULL,
      preset_id INTEGER NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      quotas_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      sub_token TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (preset_id, username),
      FOREIGN KEY (preset_id) REFERENCES presets(id)
    );

    CREATE TABLE IF NOT EXISTS install_tokens (
      token TEXT PRIMARY KEY,
      client_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_count INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_clients_preset ON clients(preset_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_install_tokens_expires ON install_tokens(expires_at);
  `);

  // Migrate existing clients table to include sub_token if upgrading from <= v1.5.0
  const clientCols = db.prepare('PRAGMA table_info(clients)').all() as Array<{ name: string }>;
  if (!clientCols.some((c) => c.name === 'sub_token')) {
    db.exec('ALTER TABLE clients ADD COLUMN sub_token TEXT');
    log.info('Migrated clients table: added sub_token column');
  }
  const missingSubTokens = db
    .prepare("SELECT id FROM clients WHERE sub_token IS NULL OR sub_token = ''")
    .all() as Array<{ id: number }>;
  if (missingSubTokens.length > 0) {
    const upd = db.prepare('UPDATE clients SET sub_token = ? WHERE id = ?');
    for (const row of missingSubTokens) {
      upd.run(randomToken(18), row.id);
    }
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_sub_token ON clients(sub_token)');

  seedDefaults(db);
  invalidateSessionsOnVersionChange(db);
  log.info(`Database ready at ${dbPath}`);
  return db;
}

function invalidateSessionsOnVersionChange(database: Database.Database): void {
  const row = database.prepare("SELECT value FROM settings WHERE key = 'lastAppVersion'").get() as
    | { value: string }
    | undefined;
  const previous = row?.value ?? '';
  if (previous !== env.appVersion) {
    const info = database.prepare('DELETE FROM sessions').run();
    database
      .prepare(
        "INSERT INTO settings (key, value) VALUES ('lastAppVersion', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(env.appVersion);
    if (previous) {
      log.info(
        `Panel version updated (${previous} -> ${env.appVersion}): invalidated ${info.changes} session(s), re-login required`,
      );
    }
  }
}

function seedDefaults(database: Database.Database): void {
  const existingSettings = database.prepare('SELECT COUNT(*) as c FROM settings').get() as { c: number };
  if (existingSettings.c === 0) {
    const defaults: Record<string, string> = {
      publicHost: env.publicHostOverride || '',
      panelTitle: 'Deimos',
      defaultLang: 'ru',
      metricsToken: randomToken(24),
      accessMode: 'public',
      clientApiEnabled: 'false',
      clientApiPort: String(env.port < 65535 ? env.port + 1 : env.port - 1),
      tlsEnabled: 'false',
      tlsMode: 'off',
    };
    const stmt = database.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(defaults)) {
      stmt.run(k, v);
    }
  }

  const presetCount = database.prepare('SELECT COUNT(*) as c FROM presets').get() as { c: number };
  if (presetCount.c === 0) {
    const now = new Date().toISOString();
    const defaultBindings: PortBinding[] = [
      { portRange: '2012-2022', protocol: 'TCP' },
      { portRange: '2012-2022', protocol: 'UDP' },
    ];
    database
      .prepare(
        `INSERT INTO presets (
          name, description, is_default, enabled, port_bindings_json,
          mtu, multiplexing, handshake_mode, dual_stack, logging_level,
          traffic_pattern_json, client_socks5_port, client_http_proxy_port, client_rpc_port,
          created_at, updated_at
        ) VALUES (?, ?, 1, 1, ?, 1400, 'MULTIPLEXING_MIDDLE', 'HANDSHAKE_STANDARD', 'PREFER_IPv4', 'INFO', NULL, 1080, 8080, 8964, ?, ?)`,
      )
      .run('default', 'Основной TCP + UDP пресет (порты 2012–2022)', JSON.stringify(defaultBindings), now, now);
    log.info('Seeded default Mieru preset (TCP+UDP 2012-2022)');
  }
}

// --- Settings helpers ---

export function normalizeQuotas(raw: unknown): UserQuota[] {
  if (!Array.isArray(raw)) return [];
  const out: UserQuota[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.days === 'number' && typeof obj.megabytes === 'number' && obj.days > 0 && obj.megabytes > 0) {
      out.push({ days: Math.round(obj.days), megabytes: Math.round(obj.megabytes) });
      continue;
    }
    // Migrate legacy { limit: "10GB", interval: "24h" } format to official mita { days, megabytes }
    if (typeof obj.limit === 'string' && typeof obj.interval === 'string') {
      const lm = obj.limit.trim().match(/^(\d+(?:\.\d+)?)(B|KB|MB|GB|TB)$/i);
      const im = obj.interval.trim().match(/^(\d+)(m|h|d)$/i);
      if (lm && im) {
        const val = Number(lm[1]);
        const unit = lm[2]!.toUpperCase();
        const mult = unit === 'TB' ? 1024 * 1024 : unit === 'GB' ? 1024 : unit === 'MB' ? 1 : 1 / 1024;
        const megabytes = Math.max(1, Math.round(val * mult));
        const iv = Number(im[1]);
        const iu = im[2]!.toLowerCase();
        const days = Math.max(1, Math.round(iu === 'd' ? iv : iu === 'h' ? iv / 24 : iv / 1440));
        out.push({ days, megabytes });
      }
    }
  }
  return out;
}

export function getSettings(): AppSettings {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawMode = map.get('tlsMode') ?? 'off';
  const tlsMode = (['off', 'self-signed', 'custom', 'custom-path'].includes(rawMode)
    ? rawMode
    : 'off') as AppSettings['tlsMode'];

  let defaultClientQuotas: UserQuota[] = [];
  try {
    defaultClientQuotas = normalizeQuotas(JSON.parse(map.get('defaultClientQuotas') ?? '[]'));
  } catch {
    defaultClientQuotas = [];
  }

  const rawTimeout = Number(map.get('sessionTimeoutMinutes') ?? '10080');
  const sessionTimeoutMinutes =
    Number.isFinite(rawTimeout) && rawTimeout >= 5 && rawTimeout <= 43200 ? Math.round(rawTimeout) : 10080;

  const rawAccessMode = map.get('accessMode') ?? 'public';
  const accessMode = (rawAccessMode === 'local' ? 'local' : 'public') as AppSettings['accessMode'];

  const defaultClientApiPort = env.port < 65535 ? env.port + 1 : env.port - 1;
  const rawClientApiPort = Number(map.get('clientApiPort') ?? String(defaultClientApiPort));
  const clientApiPort =
    Number.isInteger(rawClientApiPort) && rawClientApiPort >= 1 && rawClientApiPort <= 65535 && rawClientApiPort !== env.port
      ? rawClientApiPort
      : defaultClientApiPort;

  return {
    publicHost: map.get('publicHost') ?? '',
    panelTitle: map.get('panelTitle') ?? 'Deimos',
    defaultLang: (map.get('defaultLang') === 'en' ? 'en' : 'ru') as 'ru' | 'en',
    metricsToken: map.get('metricsToken') ?? '',
    accessMode,
    clientApiEnabled: map.get('clientApiEnabled') === 'true',
    clientApiPort,
    tlsEnabled: map.get('tlsEnabled') === 'true',
    tlsMode,
    tlsCertPath: map.get('tlsCertPath') ?? '',
    tlsKeyPath: map.get('tlsKeyPath') ?? '',
    defaultClientExpiryDays: Math.max(0, Number(map.get('defaultClientExpiryDays') ?? '0') || 0),
    defaultClientQuotas,
    sessionTimeoutMinutes,
  };
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const stmt = getDb().prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  const tx = getDb().transaction(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      if (k === 'defaultClientQuotas') {
        stmt.run(k, JSON.stringify(v));
      } else {
        stmt.run(k, String(v));
      }
    }
  });
  tx();
  return getSettings();
}

// --- Admin helpers ---

interface AdminRow {
  id: number;
  username: string;
  password_hash: string;
  totp_enabled: number;
  totp_secret: string | null;
  created_at: string;
  updated_at: string;
}

export function getAdminUser(): AdminUser | null {
  const row = getDb().prepare('SELECT * FROM admin_user WHERE id = 1').get() as AdminRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    totpEnabled: row.totp_enabled === 1,
    totpSecret: row.totp_secret,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// --- Preset helpers ---

interface PresetRow {
  id: number;
  name: string;
  description: string;
  is_default: number;
  enabled: number;
  port_bindings_json: string;
  mtu: number;
  multiplexing: PresetRecord['multiplexing'];
  handshake_mode: PresetRecord['handshakeMode'];
  dual_stack: PresetRecord['dualStack'];
  logging_level: PresetRecord['loggingLevel'];
  traffic_pattern_json: string | null;
  client_socks5_port: number;
  client_http_proxy_port: number;
  client_rpc_port: number;
  created_at: string;
  updated_at: string;
}

function mapPreset(row: PresetRow): PresetRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isDefault: row.is_default === 1,
    enabled: row.enabled === 1,
    portBindings: JSON.parse(row.port_bindings_json) as PortBinding[],
    mtu: row.mtu,
    multiplexing: row.multiplexing,
    handshakeMode: row.handshake_mode,
    dualStack: row.dual_stack,
    loggingLevel: row.logging_level,
    trafficPattern: row.traffic_pattern_json ? (JSON.parse(row.traffic_pattern_json) as TrafficPatternConfig) : null,
    clientSocks5Port: row.client_socks5_port,
    clientHttpProxyPort: row.client_http_proxy_port,
    clientRpcPort: row.client_rpc_port,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listPresets(): PresetRecord[] {
  const rows = getDb().prepare('SELECT * FROM presets ORDER BY is_default DESC, id ASC').all() as PresetRow[];
  return rows.map(mapPreset);
}

export function getPresetById(id: number): PresetRecord | null {
  const row = getDb().prepare('SELECT * FROM presets WHERE id = ?').get(id) as PresetRow | undefined;
  return row ? mapPreset(row) : null;
}

export function getDefaultPreset(): PresetRecord {
  const row = getDb().prepare('SELECT * FROM presets WHERE is_default = 1 LIMIT 1').get() as PresetRow | undefined;
  if (!row) {
    const first = getDb().prepare('SELECT * FROM presets ORDER BY id ASC LIMIT 1').get() as PresetRow | undefined;
    if (!first) throw new Error('No presets found');
    return mapPreset(first);
  }
  return mapPreset(row);
}

// --- Client helpers ---

interface ClientRow {
  id: number;
  name: string;
  username: string;
  password: string;
  preset_id: number;
  enabled: number;
  expires_at: string | null;
  quotas_json: string;
  notes: string;
  sub_token: string | null;
  created_at: string;
  updated_at: string;
}

function mapClient(row: ClientRow): ClientRecord {
  let quotas: UserQuota[] = [];
  try {
    quotas = normalizeQuotas(JSON.parse(row.quotas_json || '[]'));
  } catch {
    quotas = [];
  }
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    password: row.password,
    presetId: row.preset_id,
    enabled: row.enabled === 1,
    expiresAt: row.expires_at,
    quotas,
    notes: row.notes,
    subToken: row.sub_token || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getClientBySubToken(token: string): ClientRecord | null {
  const row = getDb().prepare('SELECT * FROM clients WHERE sub_token = ?').get(token) as ClientRow | undefined;
  return row ? mapClient(row) : null;
}

export function listClients(presetId?: number): ClientRecord[] {
  if (presetId !== undefined) {
    const rows = getDb()
      .prepare('SELECT * FROM clients WHERE preset_id = ? ORDER BY id DESC')
      .all(presetId) as ClientRow[];
    return rows.map(mapClient);
  }
  const rows = getDb().prepare('SELECT * FROM clients ORDER BY id DESC').all() as ClientRow[];
  return rows.map(mapClient);
}

export function getClientById(id: number): ClientRecord | null {
  const row = getDb().prepare('SELECT * FROM clients WHERE id = ?').get(id) as ClientRow | undefined;
  return row ? mapClient(row) : null;
}

export function getInstallToken(token: string): InstallTokenRecord | null {
  const row = getDb().prepare('SELECT * FROM install_tokens WHERE token = ?').get(token) as
    | { token: string; client_id: number; created_at: string; expires_at: string; used_count: number }
    | undefined;
  if (!row) return null;
  return {
    token: row.token,
    clientId: row.client_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedCount: row.used_count,
  };
}
