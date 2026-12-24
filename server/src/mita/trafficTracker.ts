import { listClients, listPresets } from '../db/index.js';
import { fetchMitaUsersGrpc } from './grpcMetrics.js';
import { mitaManager } from './manager.js';

export interface SpeedPoint {
  t: number; // unix ms
  downBps: number;
  upBps: number;
}

export interface ClientLiveStat {
  clientId: number;
  username: string;
  presetId: number;
  online: boolean;
  lastActiveAt: string | null;
  downloadBytes: number;
  uploadBytes: number;
  downBps: number;
  upBps: number;
  history: SpeedPoint[];
}

interface TrackedState {
  lastSampleMs: number;
  downloadBytes: number;
  uploadBytes: number;
  lastActiveMs: number;
  downBps: number;
  upBps: number;
  history: SpeedPoint[];
}

const SAMPLE_INTERVAL_MS = 3000;
const ONLINE_WINDOW_MS = 60_000; // active within last 60s
const MAX_HISTORY_POINTS = 30; // ~90s rolling sparkline

class TrafficTracker {
  private readonly states = new Map<string, TrackedState>();
  private timer: NodeJS.Timeout | null = null;
  private sampling = false;

  private keyFor(presetId: number, username: string): string {
    return `${presetId}:${username}`;
  }

  start(): void {
    if (this.timer) return;
    void this.sampleOnce();
    this.timer = setInterval(() => void this.sampleOnce(), SAMPLE_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async sampleOnce(): Promise<void> {
    if (this.sampling) return;
    this.sampling = true;
    try {
      const presets = listPresets();
      const now = Date.now();

      await Promise.all(
        presets.map(async (preset) => {
          const status = mitaManager.getStatus(preset.id);
          if (status.state !== 'running') return;
          try {
            const users = await fetchMitaUsersGrpc(status.udsPath, 2000);
            for (const u of users) {
              const key = this.keyFor(preset.id, u.username);
              const prev = this.states.get(key);
              let downBps = 0;
              let upBps = 0;

              if (prev) {
                const dtSec = (now - prev.lastSampleMs) / 1000;
                if (dtSec > 0.2) {
                  const dDown = u.downloadBytes >= prev.downloadBytes ? u.downloadBytes - prev.downloadBytes : 0;
                  const dUp = u.uploadBytes >= prev.uploadBytes ? u.uploadBytes - prev.uploadBytes : 0;
                  downBps = Math.round(dDown / dtSec);
                  upBps = Math.round(dUp / dtSec);
                }
              }

              const lastActiveMs = Math.max(u.lastActiveMs, prev?.lastActiveMs ?? 0);
              const history = prev ? prev.history : [];
              history.push({ t: now, downBps, upBps });
              if (history.length > MAX_HISTORY_POINTS) {
                history.splice(0, history.length - MAX_HISTORY_POINTS);
              }

              this.states.set(key, {
                lastSampleMs: now,
                downloadBytes: u.downloadBytes,
                uploadBytes: u.uploadBytes,
                lastActiveMs: downBps > 0 || upBps > 0 ? now : lastActiveMs,
                downBps,
                upBps,
                history,
              });
            }
          } catch {
            // Preset may be starting/reloading — keep previous values until next tick
          }
        }),
      );
    } finally {
      this.sampling = false;
    }
  }

  getAllClientStats(): Record<number, ClientLiveStat> {
    const now = Date.now();
    const out: Record<number, ClientLiveStat> = {};
    for (const c of listClients()) {
      const st = this.states.get(this.keyFor(c.presetId, c.username));
      if (!st) {
        out[c.id] = {
          clientId: c.id,
          username: c.username,
          presetId: c.presetId,
          online: false,
          lastActiveAt: null,
          downloadBytes: 0,
          uploadBytes: 0,
          downBps: 0,
          upBps: 0,
          history: [],
        };
        continue;
      }
      const isFresh = now - st.lastSampleMs < 15_000;
      const downBps = isFresh ? st.downBps : 0;
      const upBps = isFresh ? st.upBps : 0;
      const online =
        downBps > 0 ||
        upBps > 0 ||
        (st.lastActiveMs > 0 && now - st.lastActiveMs <= ONLINE_WINDOW_MS);

      out[c.id] = {
        clientId: c.id,
        username: c.username,
        presetId: c.presetId,
        online,
        lastActiveAt: st.lastActiveMs > 0 ? new Date(st.lastActiveMs).toISOString() : null,
        downloadBytes: st.downloadBytes,
        uploadBytes: st.uploadBytes,
        downBps,
        upBps,
        history: st.history,
      };
    }
    return out;
  }
}

export const trafficTracker = new TrafficTracker();
