import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { listClients, listPresets } from '../db/index.js';
import type { ClientRecord, PresetRecord, PresetRuntimeStatus } from '../db/types.js';
import { env } from '../env.js';
import { createLogger } from '../logger.js';
import {
  buildServerConfig,
  isClientActive,
  serverFullFingerprint,
  serverRestartFingerprint,
} from './config.js';
import { fetchMitaMetrics, type MitaMetricsSnapshot } from './stats.js';

const execFileAsync = promisify(execFile);
const log = createLogger('MitaManager');

interface ManagedProcess {
  presetId: number;
  presetName: string;
  child: ChildProcess | null;
  configPath: string;
  udsPath: string;
  restartFp: string;
  fullFp: string;
  startedAt: string | null;
  lastError: string | null;
  restarts: number;
  activeUsers: number;
  stopping: boolean;
  restartTimer: NodeJS.Timeout | null;
}

class MitaManager {
  private readonly procs = new Map<number, ManagedProcess>();
  private readonly configDir = path.join(env.dataDir, 'mita');
  private reconciling = false;
  private pendingReconcile = false;
  private shuttingDown = false;

  private configPathFor(presetId: number): string {
    return path.join(this.configDir, `preset-${presetId}.json`);
  }

  private udsPathFor(presetId: number): string {
    return path.join(env.runDir, `mita-${presetId}.sock`);
  }

  async init(): Promise<void> {
    await fs.mkdir(this.configDir, { recursive: true });
    await fs.mkdir(env.runDir, { recursive: true });
    await this.reconcile();
  }

  async reconcile(): Promise<void> {
    if (this.shuttingDown) return;
    if (this.reconciling) {
      this.pendingReconcile = true;
      return;
    }
    this.reconciling = true;
    try {
      const presets = listPresets();
      const allClients = listClients();
      const byPreset = new Map<number, ClientRecord[]>();
      for (const c of allClients) {
        const list = byPreset.get(c.presetId) ?? [];
        list.push(c);
        byPreset.set(c.presetId, list);
      }

      const desiredIds = new Set(presets.map((p) => p.id));

      // Stop removed presets
      for (const id of [...this.procs.keys()]) {
        if (!desiredIds.has(id)) {
          await this.stopPreset(id);
          await fs.rm(this.configPathFor(id), { force: true });
          this.procs.delete(id);
        }
      }

      // Sync each preset
      for (const preset of presets) {
        const clients = byPreset.get(preset.id) ?? [];
        await this.syncPreset(preset, clients);
      }
    } finally {
      this.reconciling = false;
      if (this.pendingReconcile) {
        this.pendingReconcile = false;
        void this.reconcile();
      }
    }
  }

  private async syncPreset(preset: PresetRecord, clients: ClientRecord[]): Promise<void> {
    const activeUsers = clients.filter((c) => isClientActive(c)).length;
    const configPath = this.configPathFor(preset.id);
    const udsPath = this.udsPathFor(preset.id);
    const restartFp = serverRestartFingerprint(preset);
    const fullFp = serverFullFingerprint(preset, clients);
    const serverConfig = buildServerConfig(preset, clients);

    // Always write latest JSON config so inspection/debug stays in sync
    await fs.mkdir(this.configDir, { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(serverConfig, null, 2), { mode: 0o600 });

    const existing = this.procs.get(preset.id);

    // Stop if preset disabled or has no active users
    if (!preset.enabled || activeUsers === 0) {
      if (existing) {
        existing.activeUsers = activeUsers;
        existing.restartFp = restartFp;
        existing.fullFp = fullFp;
        existing.lastError = null;
        if (existing.child) {
          log.info(
            `Stopping preset "${preset.name}" (#${preset.id}): ${!preset.enabled ? 'disabled' : 'no active clients'}`,
          );
          await this.stopPreset(preset.id);
        }
      }
      return;
    }

    // Running with identical config
    if (existing && existing.child && existing.fullFp === fullFp) {
      existing.activeUsers = activeUsers;
      return;
    }

    // Running, only users/loggingLevel changed -> try hot reload first
    if (existing && existing.child && existing.restartFp === restartFp) {
      existing.activeUsers = activeUsers;
      existing.presetName = preset.name;
      const reloaded = await this.hotReload(existing);
      if (reloaded) {
        existing.fullFp = fullFp;
        log.info(`Hot-reloaded preset "${preset.name}" (#${preset.id}) without dropping connections`);
        return;
      }
      log.warn(`Hot-reload failed for preset "${preset.name}" (#${preset.id}), restarting process`);
    }

    // Otherwise restart / start
    if (existing && existing.child) {
      await this.stopPreset(preset.id);
    }
    await this.startPreset(preset, configPath, udsPath, restartFp, fullFp, activeUsers);
  }

  private async hotReload(proc: ManagedProcess): Promise<boolean> {
    try {
      await execFileAsync(env.mitaBin, ['reload'], {
        timeout: 5000,
        env: {
          ...process.env,
          MITA_CONFIG_JSON_FILE: proc.configPath,
          MITA_UDS_PATH: proc.udsPath,
          MITA_INSECURE_UDS: '1',
        },
      });
      return true;
    } catch (err) {
      log.warn(`mita reload error (${proc.presetName}): ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  private async startPreset(
    preset: PresetRecord,
    configPath: string,
    udsPath: string,
    restartFp: string,
    fullFp: string,
    activeUsers: number,
  ): Promise<void> {
    const prev = this.procs.get(preset.id);
    if (prev?.restartTimer) {
      clearTimeout(prev.restartTimer);
      prev.restartTimer = null;
    }

    // Remove stale socket file if present
    await fs.rm(udsPath, { force: true }).catch(() => {});

    const presetLog = createLogger(`mita:${preset.name}`);
    const entry: ManagedProcess = prev ?? {
      presetId: preset.id,
      presetName: preset.name,
      child: null,
      configPath,
      udsPath,
      restartFp,
      fullFp,
      startedAt: null,
      lastError: null,
      restarts: 0,
      activeUsers,
      stopping: false,
      restartTimer: null,
    };

    entry.presetName = preset.name;
    entry.configPath = configPath;
    entry.udsPath = udsPath;
    entry.restartFp = restartFp;
    entry.fullFp = fullFp;
    entry.activeUsers = activeUsers;
    entry.stopping = false;
    entry.lastError = null;
    this.procs.set(preset.id, entry);

    let child: ChildProcess;
    try {
      child = spawn(env.mitaBin, ['run'], {
        env: {
          ...process.env,
          MITA_CONFIG_JSON_FILE: configPath,
          MITA_UDS_PATH: udsPath,
          MITA_INSECURE_UDS: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      entry.lastError = err instanceof Error ? err.message : String(err);
      presetLog.error(`Failed to spawn mita: ${entry.lastError}`);
      return;
    }

    entry.child = child;
    entry.startedAt = new Date().toISOString();
    log.info(`Started preset "${preset.name}" (#${preset.id}) PID=${child.pid} users=${activeUsers}`);

    child.stdout?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) presetLog.info(line.trim());
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) presetLog.warn(line.trim());
      }
    });

    child.on('error', (err) => {
      entry.lastError = err.message;
      entry.child = null;
      presetLog.error(`Process error: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      const wasStopping = entry.stopping || this.shuttingDown;
      entry.child = null;
      entry.startedAt = null;
      if (!wasStopping) {
        entry.restarts += 1;
        entry.lastError = `Exited unexpectedly (code=${code}, signal=${signal})`;
        presetLog.error(entry.lastError);
        const delayMs = Math.min(2000 * Math.pow(1.5, Math.min(entry.restarts - 1, 5)), 15000);
        entry.restartTimer = setTimeout(() => {
          entry.restartTimer = null;
          void this.reconcile();
        }, delayMs);
      } else {
        presetLog.info(`Stopped cleanly (code=${code}, signal=${signal})`);
      }
    });
  }

  async stopPreset(presetId: number): Promise<void> {
    const entry = this.procs.get(presetId);
    if (!entry) return;
    if (entry.restartTimer) {
      clearTimeout(entry.restartTimer);
      entry.restartTimer = null;
    }
    const child = entry.child;
    if (!child) return;

    entry.stopping = true;
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        child.kill('SIGTERM');
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
    entry.child = null;
    entry.startedAt = null;
    await fs.rm(entry.udsPath, { force: true }).catch(() => {});
  }

  async restartPreset(presetId: number): Promise<void> {
    await this.stopPreset(presetId);
    const entry = this.procs.get(presetId);
    if (entry) {
      entry.fullFp = '';
      entry.restartFp = '';
      entry.restarts = 0;
    }
    await this.reconcile();
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    const ids = [...this.procs.keys()];
    await Promise.all(ids.map((id) => this.stopPreset(id)));
  }

  getStatus(presetId: number): PresetRuntimeStatus {
    const entry = this.procs.get(presetId);
    const clients = listClients(presetId);
    const activeUsers = clients.filter((c) => isClientActive(c)).length;

    if (!entry) {
      return {
        presetId,
        state: 'stopped',
        pid: null,
        startedAt: null,
        lastError: null,
        restarts: 0,
        activeUsers,
        udsPath: this.udsPathFor(presetId),
        configPath: this.configPathFor(presetId),
      };
    }

    const state: PresetRuntimeStatus['state'] = entry.child
      ? 'running'
      : entry.lastError
        ? 'error'
        : 'stopped';

    return {
      presetId,
      state,
      pid: entry.child?.pid ?? null,
      startedAt: entry.startedAt,
      lastError: entry.lastError,
      restarts: entry.restarts,
      activeUsers,
      udsPath: entry.udsPath,
      configPath: entry.configPath,
    };
  }

  getAllStatuses(): PresetRuntimeStatus[] {
    return listPresets().map((p) => this.getStatus(p.id));
  }

  async getPresetMetrics(presetId: number): Promise<MitaMetricsSnapshot | null> {
    const status = this.getStatus(presetId);
    if (status.state !== 'running') return null;
    return fetchMitaMetrics(status.udsPath);
  }

  async getPresetConfigText(presetId: number): Promise<string | null> {
    try {
      return await fs.readFile(this.configPathFor(presetId), 'utf8');
    } catch {
      return null;
    }
  }
}

export const mitaManager = new MitaManager();
