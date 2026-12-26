import express, { type Request } from 'express';
import { getSettings } from '../db/index.js';
import type { AppSettings } from '../db/types.js';
import { env } from '../env.js';
import { createLogger } from '../logger.js';
import { installRouter } from '../routes/install.js';
import { subRouter } from '../routes/sub.js';
import { resolveClientHost } from './ip.js';
import { PanelServer } from './panelServer.js';
import { loadTlsPair, recommendTlsHost, type TlsPair } from './tls.js';

const log = createLogger('ClientAPI');

let clientApiServer: PanelServer | null = null;

function createClientApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, service: 'deimos-client-api' });
  });

  app.use('/api/install', installRouter);
  app.use('/api/sub', subRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}

export function getClientApiServer(): PanelServer | null {
  return clientApiServer;
}

export async function syncClientApiServer(
  settings: AppSettings = getSettings(),
  tlsPairOverride?: TlsPair | null,
): Promise<void> {
  if (!settings.clientApiEnabled) {
    if (clientApiServer?.isListening()) {
      await clientApiServer.stop();
      log.info('Client API listener stopped');
    }
    return;
  }

  let tlsPair: TlsPair | null = null;
  if (tlsPairOverride !== undefined) {
    tlsPair = tlsPairOverride;
  } else if (settings.tlsEnabled) {
    tlsPair = await loadTlsPair();
  }

  if (!clientApiServer) {
    clientApiServer = new PanelServer(createClientApiApp(), tlsPair, (certPem, hostHeader) =>
      recommendTlsHost(certPem, hostHeader, getSettings().publicHost),
    );
  } else {
    clientApiServer.applyTls(tlsPair);
  }

  const bindHost = env.host;
  const targetPort = settings.clientApiPort;
  try {
    await clientApiServer.rebind(targetPort, bindHost);
    const scheme = clientApiServer.isTlsEnabled() ? 'https' : 'http';
    log.info(`Client API listening on ${scheme}://${bindHost}:${targetPort} (/api/install, /api/sub only)`);
  } catch (err) {
    log.error(
      `Failed to bind Client API on ${bindHost}:${targetPort}: ${err instanceof Error ? err.message : String(err)}`,
    );
    throw err;
  }
}

export function applyClientApiTls(pair: TlsPair | null): void {
  clientApiServer?.applyTls(pair);
}

export async function stopClientApiServer(): Promise<void> {
  if (clientApiServer) {
    await clientApiServer.stop();
  }
}

export function resolvePublicApiBaseUrl(req: Request): string {
  const settings = getSettings();
  if (settings.clientApiEnabled && settings.clientApiPort > 0) {
    const host = resolveClientHost(req.headers.host);
    const scheme = settings.tlsEnabled ? 'https' : 'http';
    return `${scheme}://${host}:${settings.clientApiPort}`;
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const hostHeader = req.headers.host || `${resolveClientHost()}:${env.port}`;
  return `${proto}://${hostHeader}`;
}
