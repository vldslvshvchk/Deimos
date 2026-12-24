import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from '../env.js';

const execFileAsync = promisify(execFile);

export interface NativeMieruExports {
  /** Standard base64-protobuf `mieru://...` sharing link (full config). */
  mieruLink: string | null;
  /** Encoded base64-protobuf `traffic-pattern` string compatible with mierus://, Mihomo, and sing-box/awg-manager. */
  trafficPatternEncoded: string | null;
}

/**
 * Invokes the official `mieru` binary with MIERU_CONFIG_JSON_FILE to produce
 * 100% upstream-compatible protobuf exports (`mieru://` and `traffic-pattern`).
 * Gracefully returns nulls if the `mieru` binary is unavailable in dev mode.
 */
export async function exportViaMieruCli(
  clientJson: Record<string, unknown>,
  hasTrafficPattern: boolean,
): Promise<NativeMieruExports> {
  let tmpDir: string | null = null;
  try {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deimos-export-'));
    const cfgPath = path.join(tmpDir, 'client.json');
    await fs.writeFile(cfgPath, JSON.stringify(clientJson), { mode: 0o600 });

    const cmdEnv = {
      ...process.env,
      MIERU_CONFIG_JSON_FILE: cfgPath,
    };

    const linkRes = await execFileAsync(env.mieruBin, ['export', 'config'], {
      timeout: 4000,
      env: cmdEnv,
    });
    const linkMatch = linkRes.stdout.match(/mieru:\/\/[A-Za-z0-9+/=_-]+/);
    const mieruLink = linkMatch ? linkMatch[0] : null;

    let trafficPatternEncoded: string | null = null;
    if (hasTrafficPattern) {
      const tpRes = await execFileAsync(env.mieruBin, ['export', 'traffic-pattern'], {
        timeout: 4000,
        env: cmdEnv,
      });
      const candidate = tpRes.stdout
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .pop();
      if (candidate && /^[A-Za-z0-9+/=_-]+$/.test(candidate)) {
        trafficPatternEncoded = candidate;
      }
    }

    return { mieruLink, trafficPatternEncoded };
  } catch {
    return { mieruLink: null, trafficPatternEncoded: null };
  } finally {
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
