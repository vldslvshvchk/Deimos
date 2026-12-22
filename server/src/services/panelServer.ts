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
  readonly netServer: net.Server;

  constructor(handler: RequestListener, initialTls: TlsPair | null) {
    this.plainHandler = handler;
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
      res.writeHead(308, { location: `https://${host}${req.url || '/'}` }).end();
    });

    if (initialTls) {
      this.secureServer = https.createServer({ cert: initialTls.cert, key: initialTls.key }, handler);
      this.tlsEnabled = true;
    }

    this.netServer = net.createServer((socket: Socket) => this.routeSocket(socket));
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
      log.info('TLS disabled — serving HTTP (hot-switched)');
      return;
    }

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

  listen(port: number, host: string, cb: () => void): void {
    this.netServer.listen(port, host, cb);
  }

  close(cb: () => void): void {
    this.netServer.close(cb);
  }
}
