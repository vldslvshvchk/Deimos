import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from '../env.js';
import { createLogger } from '../logger.js';

const execFileAsync = promisify(execFile);
const log = createLogger('TLS');

export const TLS_DIR = path.join(env.dataDir, 'tls');
export const TLS_CERT_PATH = path.join(TLS_DIR, 'cert.pem');
export const TLS_KEY_PATH = path.join(TLS_DIR, 'key.pem');

export interface TlsPair {
  cert: Buffer;
  key: Buffer;
}

export async function loadTlsPair(): Promise<TlsPair | null> {
  try {
    const [cert, key] = await Promise.all([fs.readFile(TLS_CERT_PATH), fs.readFile(TLS_KEY_PATH)]);
    if (cert.length === 0 || key.length === 0) return null;
    return { cert, key };
  } catch {
    return null;
  }
}

export async function saveCustomTls(certPem: string, keyPem: string): Promise<void> {
  if (!certPem.includes('BEGIN CERTIFICATE') || !keyPem.includes('PRIVATE KEY')) {
    throw new Error('Invalid PEM certificate or private key');
  }
  await fs.mkdir(TLS_DIR, { recursive: true });
  await Promise.all([
    fs.writeFile(TLS_CERT_PATH, certPem.trim() + '\n', { mode: 0o644 }),
    fs.writeFile(TLS_KEY_PATH, keyPem.trim() + '\n', { mode: 0o600 }),
  ]);
  log.info('Saved custom TLS certificate and key');
}

export async function generateSelfSignedCert(commonName = 'deimos.local'): Promise<void> {
  await fs.mkdir(TLS_DIR, { recursive: true });
  const safeCn = commonName.replace(/[^a-zA-Z0-9._-]/g, '') || 'deimos.local';
  const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(safeCn);
  const san = isIp ? `IP:${safeCn},DNS:localhost` : `DNS:${safeCn},DNS:localhost`;

  await execFileAsync('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    '825',
    '-nodes',
    '-keyout',
    TLS_KEY_PATH,
    '-out',
    TLS_CERT_PATH,
    '-subj',
    `/CN=${safeCn}`,
    '-addext',
    `subjectAltName=${san}`,
  ]);
  await fs.chmod(TLS_KEY_PATH, 0o600);
  log.info(`Generated self-signed TLS certificate for ${safeCn}`);
}

export async function removeTlsFiles(): Promise<void> {
  await Promise.all([
    fs.rm(TLS_CERT_PATH, { force: true }),
    fs.rm(TLS_KEY_PATH, { force: true }),
  ]);
}
