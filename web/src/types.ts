export type Lang = 'ru' | 'en';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type AccessMode = 'public' | 'local';
export type TransportProtocol = 'TCP' | 'UDP';
export type MultiplexingLevel =
  | 'MULTIPLEXING_OFF'
  | 'MULTIPLEXING_LOW'
  | 'MULTIPLEXING_MIDDLE'
  | 'MULTIPLEXING_HIGH';
export type HandshakeMode = 'HANDSHAKE_STANDARD' | 'HANDSHAKE_NO_WAIT';
export type DualStackMode =
  | 'PREFER_IPv4'
  | 'PREFER_IPv6'
  | 'ONLY_IPv4'
  | 'ONLY_IPv6'
  | 'USE_FIRST_IP';
export type MitaLogLevel = 'OFF' | 'FATAL' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'TRACE';

export interface PortBinding {
  port?: number;
  portRange?: string;
  protocol: TransportProtocol;
}

export interface UserQuota {
  days: number;
  megabytes: number;
}

export interface TrafficPatternConfig {
  seed?: number;
  unlockAll?: boolean;
  tcpFragment?: {
    enable?: boolean;
    maxSleepMs?: number;
    target?: 'TCP_FRAGMENT_TARGET_FIRST_WRITE' | 'TCP_FRAGMENT_TARGET_SESSION';
    minLen?: number;
    maxLen?: number;
    maxFragments?: number;
  };
  nonce?: {
    type?: 'NONCE_TYPE_RANDOM' | 'NONCE_TYPE_FIXED' | 'NONCE_TYPE_PRINTABLE' | 'NONCE_TYPE_PRINTABLE_SUBSET';
    applyToAllUDPPacket?: boolean;
    minLen?: number;
    maxLen?: number;
    customHexStrings?: string[];
  };
  padding?: {
    maxMiddlePaddingLen?: number;
    maxEndPaddingLen?: number;
  };
  lowEntropy?: {
    mode?:
      | 'LOW_ENTROPY_MODE_OFF'
      | 'LOW_ENTROPY_MODE_32'
      | 'LOW_ENTROPY_MODE_40'
      | 'LOW_ENTROPY_MODE_48'
      | 'LOW_ENTROPY_MODE_56';
    maskRotation?: string;
  };
}

export interface PresetRuntimeStatus {
  presetId: number;
  state: 'running' | 'stopped' | 'error';
  pid: number | null;
  startedAt: string | null;
  lastError: string | null;
  restarts: number;
  activeUsers: number;
  udsPath: string;
  configPath: string;
}

export interface Preset {
  id: number;
  name: string;
  description: string;
  isDefault: boolean;
  enabled: boolean;
  portBindings: PortBinding[];
  mtu: number;
  multiplexing: MultiplexingLevel;
  handshakeMode: HandshakeMode;
  dualStack: DualStackMode;
  loggingLevel: MitaLogLevel;
  trafficPattern: TrafficPatternConfig | null;
  clientSocks5Port: number;
  clientHttpProxyPort: number;
  clientRpcPort: number;
  createdAt: string;
  updatedAt: string;
  status: PresetRuntimeStatus;
}

export interface SpeedPoint {
  t: number;
  downBps: number;
  upBps: number;
}

export interface ClientLiveStat {
  clientId: number;
  username: string;
  presetId: number;
  online: boolean;
  lastActiveAt: string | null;
  downloadBytes: number;
  uploadBytes: number;
  downBps: number;
  upBps: number;
  history: SpeedPoint[];
}

export interface Client {
  id: number;
  name: string;
  username: string;
  password: string;
  presetId: number;
  enabled: boolean;
  expiresAt: string | null;
  quotas: UserQuota[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  active: boolean;
  expired?: boolean;
}

export interface ClientExport {
  host: string;
  presetName: string;
  clientName: string;
  mieruLink: string | null;
  mierusLink: string;
  trafficPatternEncoded: string | null;
  clientJson: Record<string, unknown>;
  mihomoYaml: string;
  singboxJson: string;
  subToken: string;
  subUrls: {
    mierus: string;
    mieru: string;
    mihomo: string;
    singbox: string;
    json: string;
  };
  filename: string;
}

export interface InstallTokenResponse {
  token: string;
  expiresAt: string;
  url: string;
  command: string;
  uninstallCommand: string;
}

export interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
  totpRequired: boolean;
  version?: string;
  user?: {
    username: string;
    totpEnabled: boolean;
  };
  defaultLang: Lang;
  panelTitle: string;
  publicHost?: string;
  panelPort?: number;
  accessMode?: AccessMode;
  clientApiEnabled?: boolean;
  clientApiPort?: number;
}

export interface MetricsSummary {
  generatedAt: string;
  totals: {
    presets: number;
    runningPresets: number;
    clients: number;
    activeClients: number;
    disabledClients: number;
    expiredClients: number;
  };
  presets: Array<{
    presetId: number;
    name: string;
    isDefault: boolean;
    enabled: boolean;
    state: 'running' | 'stopped' | 'error';
    pid: number | null;
    startedAt: string | null;
    restarts: number;
    totalClients: number;
    activeClients: number;
    mita: {
      cipher: {
        directDecrypt: number;
        failedDirectDecrypt: number;
        hintMatchDecrypt: number;
        failedHintMatchDecrypt: number;
        iterateDecrypt: number;
        failedIterateDecrypt: number;
      };
      connections: {
        activeOpens: number;
        currEstablished: number;
        maxConn: number;
        passiveOpens: number;
      };
      rawText: string;
    } | null;
  }>;
}

export interface LogEntry {
  id: number;
  ts: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  source: string;
  message: string;
}

export type TlsMode = 'off' | 'self-signed' | 'custom' | 'custom-path';

export interface TlsCertInfo {
  enabled: boolean;
  mode: TlsMode;
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  subjectAltName: string;
  fingerprint256: string;
  expired: boolean;
  expiringSoon: boolean;
  certPath: string | null;
  keyPath: string | null;
}

export interface SettingsData {
  appVersion?: string;
  publicHost: string;
  panelTitle: string;
  defaultLang: Lang;
  metricsToken: string;
  accessMode: AccessMode;
  clientApiEnabled?: boolean;
  clientApiPort?: number;
  panelPort?: number;
  bindHost?: string;
  tlsEnabled: boolean;
  tlsMode: TlsMode;
  tlsCertPath: string;
  tlsKeyPath: string;
  defaultClientExpiryDays: number;
  defaultClientQuotas: UserQuota[];
  sessionTimeoutMinutes: number;
  tlsInfo?: TlsCertInfo;
  mitaVersion: string | null;
  nodeVersion: string;
  uptimeSec: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  updateCommand: string;
  checkedAt: string;
  error?: string;
}
