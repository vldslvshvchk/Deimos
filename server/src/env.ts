import path from 'node:path';

export const env = {
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 51832),
  publicHostOverride: (process.env.DEIMOS_HOST || '').trim(),
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  runDir: path.resolve(process.env.RUN_DIR || '/var/run/deimos'),
  mitaBin: process.env.MITA_BIN || '/usr/local/bin/mita',
  mieruVersion: process.env.MIERU_VERSION || '3.41.0',
  trustProxy: (process.env.TRUST_PROXY || 'true').toLowerCase() === 'true',
  cookieSecure: (process.env.COOKIE_SECURE || 'auto').toLowerCase(),
  webDistDir: path.resolve(process.env.WEB_DIST_DIR || path.join(process.cwd(), '..', 'web', 'dist')),
};
