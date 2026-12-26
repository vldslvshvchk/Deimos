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
  days: number; // positive integer, e.g. 1, 7, 30
  megabytes: number; // positive integer in MB, e.g. 1024, 10240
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

export interface PresetRecord {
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
}

export interface ClientRecord {
  id: number;
  name: string;
  username: string;
  password: string;
  presetId: number;
  enabled: boolean;
  expiresAt: string | null;
  quotas: UserQuota[];
  notes: string;
  subToken: string;
  createdAt: string;
  updatedAt: string;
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

export interface AdminUser {
  id: number;
  username: string;
  passwordHash: string;
  totpEnabled: boolean;
  totpSecret: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AccessMode = 'public' | 'local';

export interface AppSettings {
  publicHost: string;
  panelTitle: string;
  defaultLang: 'ru' | 'en';
  metricsToken: string;
  accessMode: AccessMode;
  clientApiEnabled: boolean;
  clientApiPort: number;
  tlsEnabled: boolean;
  tlsMode: 'off' | 'self-signed' | 'custom' | 'custom-path';
  tlsCertPath: string;
  tlsKeyPath: string;
  defaultClientExpiryDays: number;
  defaultClientQuotas: UserQuota[];
  sessionTimeoutMinutes: number;
}

export interface InstallTokenRecord {
  token: string;
  clientId: number;
  createdAt: string;
  expiresAt: string;
  usedCount: number;
}
