import http2 from 'node:http2';
import net from 'node:net';

export interface RawUserMetric {
  username: string;
  downloadBytes: number;
  uploadBytes: number;
  lastActiveMs: number;
}

const GET_USERS_PATH = '/mieru.appctl.ServerManagementService/GetUsers';
const EMPTY_GRPC_FRAME = Buffer.from([0, 0, 0, 0, 0]);

// --- Minimal protobuf wire decoder for mieru UserWithMetricsList ---

function readVarint(buf: Buffer, offset: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++]!;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return [result, pos];
    shift += 7n;
    if (shift > 70n) throw new Error('varint too long');
  }
  throw new Error('unexpected EOF reading varint');
}

function skipField(buf: Buffer, offset: number, wireType: number): number {
  switch (wireType) {
    case 0: {
      const [, next] = readVarint(buf, offset);
      return next;
    }
    case 1:
      return offset + 8;
    case 2: {
      const [len, next] = readVarint(buf, offset);
      return next + Number(len);
    }
    case 5:
      return offset + 4;
    default:
      throw new Error(`unsupported protobuf wire type: ${wireType}`);
  }
}

function parseHistory(buf: Buffer): { timeUnixMilli: number; delta: number } {
  let pos = 0;
  let timeUnixMilli = 0;
  let delta = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNo = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    pos = afterTag;
    if (fieldNo === 1 && wireType === 0) {
      const [val, next] = readVarint(buf, pos);
      timeUnixMilli = Number(val);
      pos = next;
    } else if (fieldNo === 2 && wireType === 0) {
      const [val, next] = readVarint(buf, pos);
      delta = Number(val);
      pos = next;
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }
  return { timeUnixMilli, delta };
}

function parseMetric(buf: Buffer): { name: string; value: number; lastMs: number } {
  let pos = 0;
  let name = '';
  let value = 0;
  let lastMs = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNo = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    pos = afterTag;
    if (fieldNo === 1 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      name = buf.subarray(next, next + Number(len)).toString('utf8');
      pos = next + Number(len);
    } else if (fieldNo === 3 && wireType === 0) {
      const [val, next] = readVarint(buf, pos);
      value = Number(val);
      pos = next;
    } else if (fieldNo === 4 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      const h = parseHistory(buf.subarray(next, next + Number(len)));
      if (h.delta > 0 && h.timeUnixMilli > lastMs) {
        lastMs = h.timeUnixMilli;
      }
      pos = next + Number(len);
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }
  return { name, value, lastMs };
}

function parseUserName(buf: Buffer): string {
  let pos = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNo = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    pos = afterTag;
    if (fieldNo === 1 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      return buf.subarray(next, next + Number(len)).toString('utf8');
    }
    pos = skipField(buf, pos, wireType);
  }
  return '';
}

function parseUserWithMetrics(buf: Buffer): RawUserMetric | null {
  let pos = 0;
  let username = '';
  let downloadBytes = 0;
  let uploadBytes = 0;
  let lastActiveMs = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNo = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    pos = afterTag;
    if (fieldNo === 1 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      username = parseUserName(buf.subarray(next, next + Number(len)));
      pos = next + Number(len);
    } else if (fieldNo === 2 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      const m = parseMetric(buf.subarray(next, next + Number(len)));
      if (m.name === 'DownloadBytes') {
        downloadBytes = m.value;
        if (m.lastMs > lastActiveMs) lastActiveMs = m.lastMs;
      } else if (m.name === 'UploadBytes') {
        uploadBytes = m.value;
        if (m.lastMs > lastActiveMs) lastActiveMs = m.lastMs;
      }
      pos = next + Number(len);
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }
  if (!username) return null;
  return { username, downloadBytes, uploadBytes, lastActiveMs };
}

function parseUserWithMetricsList(buf: Buffer): RawUserMetric[] {
  const items: RawUserMetric[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    const fieldNo = Number(tag >> 3n);
    const wireType = Number(tag & 7n);
    pos = afterTag;
    if (fieldNo === 1 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      const item = parseUserWithMetrics(buf.subarray(next, next + Number(len)));
      if (item) items.push(item);
      pos = next + Number(len);
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }
  return items;
}

/**
 * Queries mita's ServerManagementService/GetUsers directly over its Unix domain socket
 * using Node's built-in http2 module (exact 1-byte counters, zero external dependencies).
 */
export function fetchMitaUsersGrpc(udsPath: string, timeoutMs = 2500): Promise<RawUserMetric[]> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, res?: RawUserMetric[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        session.destroy();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(res ?? []);
    };

    const session = http2.connect('http://localhost', {
      createConnection: () => net.connect(udsPath),
    });

    const timer = setTimeout(() => finish(new Error('gRPC GetUsers timeout')), timeoutMs);
    session.on('error', (err) => finish(err));

    const req = session.request({
      ':method': 'POST',
      ':path': GET_USERS_PATH,
      'content-type': 'application/grpc',
      te: 'trailers',
    });

    const chunks: Buffer[] = [];
    let grpcStatus = '0';

    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('trailers', (trailers) => {
      if (trailers['grpc-status'] !== undefined) {
        grpcStatus = String(trailers['grpc-status']);
      }
    });
    req.on('error', (err) => finish(err));
    req.on('end', () => {
      if (grpcStatus !== '0') {
        finish(new Error(`gRPC error status=${grpcStatus}`));
        return;
      }
      try {
        const body = Buffer.concat(chunks);
        if (body.length < 5) {
          finish(null, []);
          return;
        }
        const msgLen = body.readUInt32BE(1);
        const payload = body.subarray(5, 5 + msgLen);
        finish(null, parseUserWithMetricsList(payload));
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
      }
    });

    req.end(EMPTY_GRPC_FRAME);
  });
}
