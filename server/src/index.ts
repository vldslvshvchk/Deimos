import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cookieParser from 'cookie-parser';
import { initDatabase, getSettings } from './db/index.js';
import { env } from './env.js';
import { createLogger } from './logger.js';
import { mitaManager } from './mita/manager.js';
import { authRouter } from './routes/auth.js';
import { clientsRouter } from './routes/clients.js';
import { installRouter } from './routes/install.js';
import { metricsRouter } from './routes/metrics.js';
import { presetsRouter } from './routes/presets.js';
import { settingsRouter } from './routes/settings.js';
import { purgeExpiredSessions } from './services/auth.js';
import { ensurePublicHost } from './services/ip.js';
import { loadTlsPair } from './services/tls.js';

const log = createLogger('Server');

async function main() {
  initDatabase();
  await ensurePublicHost();
  await mitaManager.init();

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
    res.json({
      ok: true,
      uptimeSec: Math.floor(process.uptime()),
      presets: statuses.length,
      runningPresets: statuses.filter((s) => s.state === 'running').length,
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/clients', clientsRouter);
  app.use('/api/presets', presetsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/install', installRouter);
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
  let server: http.Server | https.Server;
  if (settings.tlsEnabled) {
    const pair = await loadTlsPair();
    if (pair) {
      server = https.createServer({ cert: pair.cert, key: pair.key }, app);
      log.info(`HTTPS enabled (mode=${settings.tlsMode})`);
    } else {
      log.warn('TLS enabled in settings but certificate files are missing — falling back to HTTP');
      server = http.createServer(app);
    }
  } else {
    server = http.createServer(app);
  }

  // Periodic housekeeping: expire sessions/tokens and reconcile expired clients every 60s
  const interval = setInterval(() => {
    try {
      purgeExpiredSessions();
      void mitaManager.reconcile();
    } catch (err) {
      log.warn(`Scheduler error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, 60_000);
  interval.unref();

  server.listen(env.port, env.host, () => {
    const scheme = server instanceof https.Server ? 'https' : 'http';
    log.info(`Deimos listening on ${scheme}://${env.host}:${env.port}`);
  });

  const shutdown = async (signal: string) => {
    log.info(`Received ${signal}, shutting down gracefully...`);
    clearInterval(interval);
    await mitaManager.shutdown();
    server.close(() => {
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
