import { getSettings, updateSettings } from '../db/index.js';
import { env } from '../env.js';
import { createLogger } from '../logger.js';

const log = createLogger('PublicIP');

function isLocalOrEmpty(host: string): boolean {
  const h = host.trim().toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h === '0.0.0.0' || h === '::1') return true;
  if (/^127\./.test(h)) return true;
  return false;
}

export async function detectPublicIp(): Promise<string | null> {
  const endpoints = ['https://api.ipify.org', 'https://ifconfig.me/ip', 'https://icanhazip.com'];
  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const text = (await res.text()).trim();
      if (text && !isLocalOrEmpty(text) && /^[0-9a-fA-F.:]+$/.test(text)) {
        return text;
      }
    } catch {
      // try next
    }
  }
  return null;
}

export async function ensurePublicHost(): Promise<string> {
  const settings = getSettings();
  if (!isLocalOrEmpty(settings.publicHost)) {
    return settings.publicHost;
  }
  if (!isLocalOrEmpty(env.publicHostOverride)) {
    updateSettings({ publicHost: env.publicHostOverride });
    log.info(`Using DEIMOS_HOST=${env.publicHostOverride}`);
    return env.publicHostOverride;
  }
  const detected = await detectPublicIp();
  if (detected) {
    updateSettings({ publicHost: detected });
    log.info(`Auto-detected public IP: ${detected}`);
    return detected;
  }
  log.warn('Could not auto-detect public IP; configure Public Host in Settings.');
  return '';
}

export function resolveClientHost(fallbackHostHeader?: string): string {
  const settings = getSettings();
  if (!isLocalOrEmpty(settings.publicHost)) return settings.publicHost;
  if (!isLocalOrEmpty(env.publicHostOverride)) return env.publicHostOverride;
  if (fallbackHostHeader) {
    const clean = fallbackHostHeader.replace(/:\d+$/, '').trim();
    if (clean && !isLocalOrEmpty(clean)) return clean;
  }
  return 'YOUR_SERVER_IP';
}
