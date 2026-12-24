import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function readAppVersion(): string {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(dir, '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export const env = {
  appVersion: readAppVersion(),
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 9443),
  publicHostOverride: (process.env.DEIMOS_HOST || '').trim(),
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  runDir: path.resolve(process.env.RUN_DIR || '/var/run/deimos'),
  mitaBin: process.env.MITA_BIN || '/usr/local/bin/mita',
  mieruBin: process.env.MIERU_BIN || '/usr/local/bin/mieru',
  mieruVersion: process.env.MIERU_VERSION || '3.41.0',
  trustProxy: (process.env.TRUST_PROXY || 'true').toLowerCase() === 'true',
  cookieSecure: (process.env.COOKIE_SECURE || 'auto').toLowerCase(),
  webDistDir: path.resolve(process.env.WEB_DIST_DIR || path.join(process.cwd(), '..', 'web', 'dist')),
};
