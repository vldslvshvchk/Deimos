import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cookieParser from 'cookie-parser';
import { initDatabase, getSettings } from './db/index.js';
import { env } from './env.js';
import { createLogger } from './logger.js';
import { mitaManager } from './mita/manager.js';
import { trafficTracker } from './mita/trafficTracker.js';
import { authRouter } from './routes/auth.js';
import { clientsRouter } from './routes/clients.js';
import { installRouter } from './routes/install.js';
import { metricsRouter } from './routes/metrics.js';
import { presetsRouter } from './routes/presets.js';
import { settingsRouter } from './routes/settings.js';
import { subRouter } from './routes/sub.js';
import { purgeExpiredSessions } from './services/auth.js';
import { applyClientApiTls, stopClientApiServer, syncClientApiServer } from './services/clientApi.js';
import { ensurePublicHost } from './services/ip.js';
import { PanelServer } from './services/panelServer.js';
import {
  checkWatchedTlsRenewal,
  loadTlsPair,
  recommendTlsHost,
  renewExpiringSelfSignedIfNeeded,
} from './services/tls.js';

const log = createLogger('Server');

export let activePanelServer: PanelServer | null = null;

async function main() {
  initDatabase();
  await ensurePublicHost();
  await mitaManager.init();
  trafficTracker.start();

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

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.get('/healthz', (_req, res) => {
    const statuses = mitaManager.getAllStatuses();
    const s = getSettings();
    res.json({
      ok: true,
      version: env.appVersion,
      uptimeSec: Math.floor(process.uptime()),
      tls: activePanelServer?.isTlsEnabled() ?? false,
      accessMode: s.accessMode,
      bindHost: activePanelServer?.getBindHost() ?? env.host,
      clientApiEnabled: s.clientApiEnabled,
      clientApiPort: s.clientApiEnabled ? s.clientApiPort : null,
      presets: statuses.length,
      runningPresets: statuses.filter((st) => st.state === 'running').length,
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/clients', clientsRouter);
  app.use('/api/presets', presetsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/install', installRouter);
  app.use('/api/sub', subRouter);
  app.use('/metrics', metricsRouter);

  // Serve built frontend SPA in production
  const indexHtml = path.join(env.webDistDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(env.webDistDir));
    app.get(/^\/(?!api\/|metrics|healthz).*/, (_req, res) => {
      res.sendFile(indexHtml);
    });
    log.info(`Serving web UI from ${env.webDistDir}`);
  } else {
    log.warn(`Web UI dist not found at ${env.webDistDir}`);
  }

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    log.error(`Unhandled error: ${err.message}`);
    res.status(500).json({ error: 'Internal server error' });
  });

  const settings = getSettings();
  const isLocalMode = settings.accessMode === 'local';
  let loadedTls = null;
  if (settings.tlsEnabled) {
    loadedTls = await loadTlsPair();
    if (loadedTls) {
      log.info(`TLS certificate loaded (mode=${settings.tlsMode})`);
    } else {
      log.warn('TLS enabled in settings but certificate files are missing or invalid — serving HTTP');
    }
  }
  const initialTls = isLocalMode ? null : loadedTls;

  const panelServer = new PanelServer(app, initialTls, (certPem, hostHeader) =>
    recommendTlsHost(certPem, hostHeader, getSettings().publicHost),
  );
  activePanelServer = panelServer;

  // Periodic housekeeping: expire sessions/tokens, reconcile expired clients, check TLS watcher
  const housekeepingTimer = setInterval(() => {
    try {
      purgeExpiredSessions();
      void mitaManager.reconcile();
      void checkWatchedTlsRenewal().then((pair) => {
        if (!pair) return;
        if (getSettings().accessMode !== 'local') {
          panelServer.applyTls(pair);
        }
        applyClientApiTls(pair);
      });
    } catch (err) {
      log.warn(`Scheduler error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, 60_000);
  housekeepingTimer.unref();

  // Check self-signed certificate renewal every 6 hours
  const renewTimer = setInterval(() => {
    void renewExpiringSelfSignedIfNeeded().then((pair) => {
      if (!pair) return;
      if (getSettings().accessMode !== 'local') {
        panelServer.applyTls(pair);
      }
      applyClientApiTls(pair);
    });
  }, 6 * 60 * 60 * 1000);
  renewTimer.unref();

  const bindHost = isLocalMode ? '127.0.0.1' : env.host;
  panelServer.listen(env.port, bindHost, () => {
    const scheme = panelServer.isTlsEnabled() ? 'https' : 'http';
    log.info(`Deimos listening on ${scheme}://${bindHost}:${env.port} (accessMode=${settings.accessMode})`);
  });

  if (settings.clientApiEnabled) {
    try {
      await syncClientApiServer(settings, loadedTls);
    } catch (err) {
      log.error(`Client API failed to start: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const shutdown = async (signal: string) => {
    log.info(`Received ${signal}, shutting down gracefully...`);
    clearInterval(housekeepingTimer);
    clearInterval(renewTimer);
    trafficTracker.stop();
    await mitaManager.shutdown();
    await stopClientApiServer();
    panelServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
