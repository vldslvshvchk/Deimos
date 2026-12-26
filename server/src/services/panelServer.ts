import http, { type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http';
import https from 'node:https';
import net, { type Socket } from 'node:net';
import { createLogger } from '../logger.js';
import type { TlsPair } from './tls.js';

const TLS_HANDSHAKE_RECORD = 0x16;
const FIRST_BYTE_TIMEOUT_MS = 10_000;
const log = createLogger('PanelServer');

/**
 * Dual-mode HTTP/HTTPS server inspired by PhobosWG's panelServer.ts.
 * Peeks the first byte on each TCP socket (0x16 = TLS ClientHello) so HTTP <-> HTTPS
 * can be toggled and certificates hot-reloaded at runtime without restarting the container.
 * When HTTPS is active, plain HTTP redirects with 308 to https:// except for /healthz.
 */
export class PanelServer {
  private readonly plainHandler: RequestListener;
  private readonly redirectServer: http.Server;
  private readonly plainServer: http.Server;
  private secureServer: https.Server | null = null;
  private tlsEnabled = false;
  private certPem: Buffer | null = null;
  private readonly resolveRedirectHost?: (certPem: Buffer, currentHostHeader: string | undefined) => string | null;
  private readonly openSockets = new Set<Socket>();
  private currentHost = '0.0.0.0';
  private currentPort = 0;
  readonly netServer: net.Server;

  constructor(
    handler: RequestListener,
    initialTls: TlsPair | null,
    resolveRedirectHost?: (certPem: Buffer, currentHostHeader: string | undefined) => string | null,
  ) {
    this.plainHandler = handler;
    this.resolveRedirectHost = resolveRedirectHost;
    this.plainServer = http.createServer(handler);
    this.redirectServer = http.createServer((req: IncomingMessage, res: ServerResponse) => {
      // Keep /healthz reachable over plain HTTP for Docker healthchecks
      if (req.url === '/healthz' || req.url?.startsWith('/healthz?')) {
        handler(req, res);
        return;
      }
      const host = req.headers.host;
      if (!host) {
        res.writeHead(400).end();
        return;
      }
      let targetHost = host;
      if (this.certPem && this.resolveRedirectHost) {
        const recommended = this.resolveRedirectHost(this.certPem, host);
        if (recommended) {
          const portMatch = host.match(/:(\d+)$/);
          targetHost = portMatch ? `${recommended}:${portMatch[1]}` : recommended;
        }
      }
      res.writeHead(308, { location: `https://${targetHost}${req.url || '/'}` }).end();
    });

    if (initialTls) {
      this.secureServer = https.createServer({ cert: initialTls.cert, key: initialTls.key }, handler);
      this.certPem = initialTls.cert;
      this.tlsEnabled = true;
    }

    this.netServer = net.createServer((socket: Socket) => {
      this.openSockets.add(socket);
      socket.once('close', () => {
        this.openSockets.delete(socket);
      });
      this.routeSocket(socket);
    });
  }

  private routeSocket(socket: Socket): void {
    const drop = () => socket.destroy();
    socket.setTimeout(FIRST_BYTE_TIMEOUT_MS, drop);
    socket.on('error', drop);

    socket.once('readable', () => {
      const head = socket.read(1) as Buffer | null;
      socket.setTimeout(0);
      socket.off('timeout', drop);
      socket.off('error', drop);
      if (!head) {
        socket.destroy();
        return;
      }
      socket.unshift(head);

      if (this.tlsEnabled && this.secureServer) {
        const target = head[0] === TLS_HANDSHAKE_RECORD ? this.secureServer : this.redirectServer;
        target.emit('connection', socket);
      } else {
        this.plainServer.emit('connection', socket);
      }
    });
  }

  applyTls(pair: TlsPair | null): void {
    if (!pair) {
      this.tlsEnabled = false;
      this.secureServer = null;
      this.certPem = null;
      log.info('TLS disabled — serving HTTP (hot-switched)');
      return;
    }

    this.certPem = pair.cert;
    if (this.secureServer) {
      this.secureServer.setSecureContext({ cert: pair.cert, key: pair.key });
      this.tlsEnabled = true;
      log.info('TLS certificate hot-reloaded via setSecureContext');
    } else {
      this.secureServer = https.createServer({ cert: pair.cert, key: pair.key }, this.plainHandler);
      this.tlsEnabled = true;
      log.info('TLS enabled — serving HTTPS with HTTP->HTTPS redirect (hot-switched)');
    }
  }

  isTlsEnabled(): boolean {
    return this.tlsEnabled;
  }

  getBindHost(): string {
    return this.currentHost;
  }

  getBindPort(): number {
    return this.currentPort;
  }

  isListening(): boolean {
    return this.netServer.listening;
  }

  listen(port: number, host: string, cb: () => void): void {
    this.currentPort = port;
    this.currentHost = host;
    this.netServer.listen(port, host, cb);
  }

  async stop(): Promise<void> {
    if (!this.netServer.listening) return;
    await new Promise<void>((resolve) => {
      this.netServer.close(() => resolve());
      for (const sock of this.openSockets) {
        sock.destroy();
      }
      this.openSockets.clear();
    });
  }

  async rebind(port: number, host: string): Promise<void> {
    if (this.currentPort === port && this.currentHost === host && this.netServer.listening) {
      return;
    }
    await this.stop();
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        this.netServer.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        this.netServer.off('error', onError);
        this.currentPort = port;
        this.currentHost = host;
        const scheme = this.tlsEnabled ? 'https' : 'http';
        log.info(`Deimos rebound to ${scheme}://${host}:${port}`);
        resolve();
      };
      this.netServer.once('error', onError);
      this.netServer.once('listening', onListening);
      this.netServer.listen(port, host);
    });
  }

  close(cb: () => void): void {
    for (const sock of this.openSockets) {
      sock.destroy();
    }
    this.openSockets.clear();
    this.netServer.close(cb);
  }
}
