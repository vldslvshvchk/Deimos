import { env } from '../env.js';

const REPO = 'vldslvshvchk/Deimos';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const UPDATE_COMMAND = `curl -fsSL https://raw.githubusercontent.com/${REPO}/main/deploy.sh | sudo bash`;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const ERROR_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  updateCommand: string;
  checkedAt: string;
  error?: string;
}

let cached: { value: UpdateCheckResult; expiresAt: number } | null = null;

function parseSemver(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(cleaned);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  if (!a || !b) return false;
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] > b[1];
  return a[2] > b[2];
}

export async function checkForUpdates(force = false): Promise<UpdateCheckResult> {
  const now = Date.now();
  if (!force && cached && cached.expiresAt > now) {
    return cached.value;
  }

  const checkedAt = new Date(now).toISOString();
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Deimos/${env.appVersion}`,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      published_at?: string;
    };

    const latestRaw = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';
    const latestVersion = latestRaw ? latestRaw.replace(/^v/i, '') : null;
    const updateAvailable = latestVersion ? isNewerVersion(latestVersion, env.appVersion) : false;

    const value: UpdateCheckResult = {
      currentVersion: env.appVersion,
      latestVersion,
      updateAvailable,
      releaseUrl: typeof payload.html_url === 'string' ? payload.html_url : `https://github.com/${REPO}/releases`,
      releaseName: typeof payload.name === 'string' ? payload.name : latestRaw || null,
      publishedAt: typeof payload.published_at === 'string' ? payload.published_at : null,
      updateCommand: UPDATE_COMMAND,
      checkedAt,
    };
    cached = { value, expiresAt: now + CACHE_TTL_MS };
    return value;
  } catch (err) {
    const value: UpdateCheckResult = {
      currentVersion: env.appVersion,
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: `https://github.com/${REPO}/releases`,
      releaseName: null,
      publishedAt: null,
      updateCommand: UPDATE_COMMAND,
      checkedAt,
      error: err instanceof Error ? err.message : String(err),
    };
    cached = { value, expiresAt: now + ERROR_CACHE_TTL_MS };
    return value;
  }
}
