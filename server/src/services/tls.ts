import { execFile } from 'node:child_process';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getSettings } from '../db/index.js';
import type { AppSettings } from '../db/types.js';
import { env } from '../env.js';
import { createLogger } from '../logger.js';

const execFileAsync = promisify(execFile);
const log = createLogger('TLS');

export const TLS_DIR = path.join(env.dataDir, 'tls');
export const TLS_CERT_PATH = path.join(TLS_DIR, 'cert.pem');
export const TLS_KEY_PATH = path.join(TLS_DIR, 'key.pem');
const SELF_SIGNED_DAYS = 825;
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;

export interface TlsPair {
  cert: Buffer;
  key: Buffer;
}

export interface TlsCertInfo {
  enabled: boolean;
  mode: AppSettings['tlsMode'];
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

export function validateTlsPair(certPem: string, keyPem: string): X509Certificate {
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(certPem);
  } catch (err) {
    throw new Error(`Invalid X.509 certificate: ${err instanceof Error ? err.message : String(err)}`);
  }

  let privateKey;
  try {
    privateKey = createPrivateKey(keyPem);
  } catch (err) {
    throw new Error(`Invalid private key: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (!cert.checkPrivateKey(privateKey)) {
    throw new Error('Certificate and private key do not match');
  }

  return cert;
}

function isIpLiteral(value: string): boolean {
  const v = value.trim();
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(v)) return true;
  if (v.includes(':') && !v.includes(' ')) return true;
  return false;
}

function buildSanList(hosts: string[]): string {
  const unique = new Set<string>();
  for (const raw of hosts) {
    const clean = raw.trim().replace(/^\[|\]$/g, '');
    if (!clean) continue;
    unique.add(isIpLiteral(clean) ? `IP:${clean}` : `DNS:${clean}`);
  }
  unique.add('DNS:localhost');
  unique.add('IP:127.0.0.1');
  return [...unique].join(',');
}

export async function loadTlsPair(): Promise<TlsPair | null> {
  try {
    const [cert, key] = await Promise.all([fs.readFile(TLS_CERT_PATH), fs.readFile(TLS_KEY_PATH)]);
    if (cert.length === 0 || key.length === 0) return null;
    validateTlsPair(cert.toString('utf8'), key.toString('utf8'));
    return { cert, key };
  } catch {
    return null;
  }
}

export function recommendTlsHost(certPem: Buffer | string, currentHostHeader?: string, publicHost?: string): string | null {
  try {
    const cert = new X509Certificate(certPem);
    const currentHost = (currentHostHeader || '').replace(/^\[|\]$/g, '').replace(/:\d+$/, '').trim();

    // If current host already matches the certificate, keep it
    if (currentHost && cert.checkHost(currentHost)) {
      return currentHost;
    }

    // Prefer configured publicHost if the certificate matches it
    const candidate = (publicHost || '').trim();
    if (candidate && cert.checkHost(candidate)) {
      return candidate;
    }

    // Fallback to the first concrete DNS SAN (ignoring localhost and wildcards)
    const san = cert.subjectAltName || '';
    for (const part of san.split(',')) {
      const trimmed = part.trim();
      if (trimmed.startsWith('DNS:')) {
        const dns = trimmed.slice(4).trim();
        if (dns && dns !== 'localhost' && !dns.startsWith('*.')) {
          return dns;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function getActiveTlsInfo(): Promise<TlsCertInfo> {
  const settings = getSettings();
  const base: TlsCertInfo = {
    enabled: settings.tlsEnabled,
    mode: settings.tlsMode,
    subject: '',
    issuer: '',
    validFrom: '',
    validTo: '',
    daysRemaining: 0,
    subjectAltName: '',
    fingerprint256: '',
    expired: false,
    expiringSoon: false,
    certPath: settings.tlsMode === 'custom-path' ? settings.tlsCertPath || null : null,
    keyPath: settings.tlsMode === 'custom-path' ? settings.tlsKeyPath || null : null,
  };

  if (!settings.tlsEnabled || settings.tlsMode === 'off') {
    return base;
  }

  try {
    const certBuf = await fs.readFile(TLS_CERT_PATH);
    const cert = new X509Certificate(certBuf);
    const msLeft = cert.validToDate.getTime() - Date.now();
    const daysRemaining = Math.floor(msLeft / (1000 * 60 * 60 * 24));
    return {
      ...base,
      subject: cert.subject.replace(/\n/g, ', '),
      issuer: cert.issuer.replace(/\n/g, ', '),
      validFrom: cert.validFromDate.toISOString(),
      validTo: cert.validToDate.toISOString(),
      daysRemaining,
      subjectAltName: cert.subjectAltName || '',
      fingerprint256: cert.fingerprint256,
      expired: msLeft <= 0,
      expiringSoon: msLeft > 0 && msLeft <= RENEW_BEFORE_MS,
    };
  } catch {
    return { ...base, enabled: false };
  }
}

async function storePair(certPem: string, keyPem: string): Promise<TlsPair> {
  const certNorm = certPem.trim() + '\n';
  const keyNorm = keyPem.trim() + '\n';
  validateTlsPair(certNorm, keyNorm);
  await fs.mkdir(TLS_DIR, { recursive: true });
  await Promise.all([
    fs.writeFile(TLS_CERT_PATH, certNorm, { mode: 0o644 }),
    fs.writeFile(TLS_KEY_PATH, keyNorm, { mode: 0o600 }),
  ]);
  return { cert: Buffer.from(certNorm), key: Buffer.from(keyNorm) };
}

export async function saveCustomTls(certPem: string, keyPem: string): Promise<TlsPair> {
  const pair = await storePair(certPem, keyPem);
  log.info('Saved and validated custom PEM TLS certificate');
  return pair;
}

async function assertReadableAbsoluteFile(filePath: string, label: string): Promise<void> {
  if (!path.isAbsolute(filePath)) {
    throw new Error(`${label} path must be absolute: ${filePath}`);
  }
  try {
    await fs.access(filePath, constants.R_OK);
  } catch (err) {
    throw new Error(`Cannot read ${label} file at ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function importTlsFromPath(certPath: string, keyPath: string): Promise<TlsPair> {
  const cPath = certPath.trim();
  const kPath = keyPath.trim();
  await assertReadableAbsoluteFile(cPath, 'certificate');
  await assertReadableAbsoluteFile(kPath, 'private key');
  const [certPem, keyPem] = await Promise.all([fs.readFile(cPath, 'utf8'), fs.readFile(kPath, 'utf8')]);
  const pair = await storePair(certPem, keyPem);
  log.info(`Imported TLS certificate from disk (${cPath})`);
  return pair;
}

export async function generateSelfSignedCert(commonName = 'deimos.local', extraHosts: string[] = []): Promise<TlsPair> {
  await fs.mkdir(TLS_DIR, { recursive: true });
  const safeCn = commonName.trim().replace(/[^a-zA-Z0-9._:-]/g, '') || 'deimos.local';
  const san = buildSanList([safeCn, ...extraHosts]);

  await execFileAsync('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    String(SELF_SIGNED_DAYS),
    '-nodes',
    '-keyout',
    TLS_KEY_PATH,
    '-out',
    TLS_CERT_PATH,
    '-subj',
    `/CN=${safeCn.replace(/:/g, '-')}`,
    '-addext',
    `subjectAltName=${san}`,
    '-addext',
    'basicConstraints=critical,CA:FALSE',
    '-addext',
    'keyUsage=critical,digitalSignature,keyEncipherment',
    '-addext',
    'extendedKeyUsage=serverAuth',
  ]);
  await fs.chmod(TLS_KEY_PATH, 0o600);
  const pair = await loadTlsPair();
  if (!pair) throw new Error('Generated certificate failed validation');
  log.info(`Generated self-signed TLS certificate (SAN: ${san})`);
  return pair;
}

export async function removeTlsFiles(): Promise<void> {
  await Promise.all([
    fs.rm(TLS_CERT_PATH, { force: true }),
    fs.rm(TLS_KEY_PATH, { force: true }),
  ]);
}

export async function checkWatchedTlsRenewal(): Promise<TlsPair | null> {
  const settings = getSettings();
  if (!settings.tlsEnabled || settings.tlsMode !== 'custom-path') return null;
  if (!settings.tlsCertPath || !settings.tlsKeyPath) return null;

  try {
    const [diskCert, diskKey, storedCert, storedKey] = await Promise.all([
      fs.readFile(settings.tlsCertPath),
      fs.readFile(settings.tlsKeyPath),
      fs.readFile(TLS_CERT_PATH).catch(() => Buffer.alloc(0)),
      fs.readFile(TLS_KEY_PATH).catch(() => Buffer.alloc(0)),
    ]);
    if (diskCert.equals(storedCert) && diskKey.equals(storedKey)) {
      return null;
    }
    const pair = await storePair(diskCert.toString('utf8'), diskKey.toString('utf8'));
    log.info('Detected updated TLS certificate on disk — hot-reloading');
    return pair;
  } catch (err) {
    log.warn(`TLS watcher check failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function renewExpiringSelfSignedIfNeeded(): Promise<TlsPair | null> {
  const settings = getSettings();
  if (!settings.tlsEnabled || settings.tlsMode !== 'self-signed') return null;
  try {
    const certBuf = await fs.readFile(TLS_CERT_PATH);
    const cert = new X509Certificate(certBuf);
    if (cert.validToDate.getTime() - Date.now() > RENEW_BEFORE_MS) {
      return null;
    }
    log.info('Self-signed certificate expires within 30 days — auto-renewing');
    return await generateSelfSignedCert(settings.publicHost || 'deimos.local');
  } catch {
    return null;
  }
}
