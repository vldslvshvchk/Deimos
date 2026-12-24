import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { env } from '../env.js';

const execFileAsync = promisify(execFile);

export interface MitaMetricsSnapshot {
  raw: Record<string, Record<string, number>> | null;
  cipher: {
    directDecrypt: number;
    failedDirectDecrypt: number;
    hintMatchDecrypt: number;
    failedHintMatchDecrypt: number;
    iterateDecrypt: number;
    failedIterateDecrypt: number;
  };
  connections: {
    activeOpens: number;
    currEstablished: number;
    maxConn: number;
    passiveOpens: number;
  };
  rawText: string;
}

export interface MitaUserStat {
  username: string;
  rawLine: string;
}

async function runMitaCommand(udsPath: string, args: string[], timeoutMs = 4000): Promise<string> {
  const { stdout } = await execFileAsync(env.mitaBin, args, {
    timeout: timeoutMs,
    env: {
      ...process.env,
      MITA_UDS_PATH: udsPath,
      MITA_INSECURE_UDS: '1',
    },
  });
  return stdout;
}

function getNum(obj: Record<string, unknown> | undefined, key: string): number {
  if (!obj) return 0;
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

export async function fetchMitaMetrics(udsPath: string): Promise<MitaMetricsSnapshot | null> {
  try {
    const out = await runMitaCommand(udsPath, ['get', 'metrics']);
    const trimmed = out.trim();
    let parsed: Record<string, Record<string, number>> | null = null;
    try {
      const candidate = JSON.parse(trimmed);
      if (candidate && typeof candidate === 'object') {
        parsed = candidate as Record<string, Record<string, number>>;
      }
    } catch {
      // Fallback: leave rawText for display
    }

    const cipher = parsed?.['cipher-server'] as Record<string, unknown> | undefined;
    const conns = parsed?.['connections'] as Record<string, unknown> | undefined;

    return {
      raw: parsed,
      cipher: {
        directDecrypt: getNum(cipher, 'DirectDecrypt'),
        failedDirectDecrypt: getNum(cipher, 'FailedDirectDecrypt'),
        hintMatchDecrypt: getNum(cipher, 'HintMatchDecrypt'),
        failedHintMatchDecrypt: getNum(cipher, 'FailedHintMatchDecrypt'),
        iterateDecrypt: getNum(cipher, 'IterateDecrypt'),
        failedIterateDecrypt: getNum(cipher, 'FailedIterateDecrypt'),
      },
      connections: {
        activeOpens: getNum(conns, 'ActiveOpens'),
        currEstablished: getNum(conns, 'CurrEstablished'),
        maxConn: getNum(conns, 'MaxConn'),
        passiveOpens: getNum(conns, 'PassiveOpens'),
      },
      rawText: trimmed,
    };
  } catch {
    return null;
  }
}

export async function fetchMitaUsersText(udsPath: string): Promise<string | null> {
  try {
    return (await runMitaCommand(udsPath, ['get', 'users'])).trim();
  } catch {
    return null;
  }
}

export async function fetchMitaConnectionsText(udsPath: string): Promise<string | null> {
  try {
    return (await runMitaCommand(udsPath, ['get', 'connections'])).trim();
  } catch {
    return null;
  }
}

export async function fetchMitaQuotasText(udsPath: string): Promise<string | null> {
  try {
    return (await runMitaCommand(udsPath, ['get', 'quotas'])).trim();
  } catch {
    return null;
  }
}

export async function fetchMitaVersion(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(env.mitaBin, ['version'], { timeout: 3000 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}
