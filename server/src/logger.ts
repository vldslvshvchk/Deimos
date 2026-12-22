export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  ts: string;
  level: LogLevel;
  source: string;
  message: string;
}

const MAX_ENTRIES = 1200;
let seq = 1;
const buffer: LogEntry[] = [];

function push(level: LogLevel, source: string, message: string): void {
  const entry: LogEntry = {
    id: seq++,
    ts: new Date().toISOString(),
    level,
    source,
    message: message.slice(0, 4000),
  };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) {
    buffer.splice(0, buffer.length - MAX_ENTRIES);
  }
  const line = `[${entry.ts}] [${level.toUpperCase()}] [${source}] ${entry.message}`;
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function createLogger(source: string) {
  return {
    debug: (msg: string) => push('debug', source, msg),
    info: (msg: string) => push('info', source, msg),
    warn: (msg: string) => push('warn', source, msg),
    error: (msg: string) => push('error', source, msg),
  };
}

export function getLogs(options?: { source?: string; limit?: number; sinceId?: number }): LogEntry[] {
  let items = buffer;
  if (options?.source) {
    const src = options.source.toLowerCase();
    items = items.filter((e) => e.source.toLowerCase() === src || e.source.toLowerCase().startsWith(`${src}:`));
  }
  if (options?.sinceId) {
    items = items.filter((e) => e.id > options.sinceId!);
  }
  const limit = Math.min(Math.max(options?.limit ?? 200, 1), MAX_ENTRIES);
  return items.slice(-limit);
}

export function clearLogs(source?: string): void {
  if (!source) {
    buffer.length = 0;
    return;
  }
  const src = source.toLowerCase();
  for (let i = buffer.length - 1; i >= 0; i--) {
    const cur = buffer[i]!.source.toLowerCase();
    if (cur === src || cur.startsWith(`${src}:`)) {
      buffer.splice(i, 1);
    }
  }
}
