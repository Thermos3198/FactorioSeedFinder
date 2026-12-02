import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { RconClient } from './rconClient';
import { stageWorkerEnvironment, type StagedWorkerPaths } from './modStager';
import type { PlanetId } from '../../shared/types/telemetry';
import type { WorkerRuntimeStatus } from '../../shared/types/ipc';

export interface WorkerExtractedSurface {
  surface_name: PlanetId;
  width: number;
  height: number;
  scale: number;
  origin_x: number;
  origin_y: number;
  palette: string[];
  palette_colors: number[];
  palette_categories: number[];
  tiles?: number[];
  tiles_packed?: string;
  tree_packed?: string;
  starter_trees?: number[];
  resources?: Array<{ name: string; x: number; y: number; amount?: number }>;
  resources_packed?: Record<string, number[]>;
  enemies: Array<{ name: string; x: number; y: number }>;
  cliffs: Array<{ x: number; y: number }>;
  landmarks: Array<{ name: string; x: number; y: number }>;
  total_pollution_abs?: number;
  pollution_chunks?: Array<{ cx: number; cy: number; absorption: number }>;
  territories?: Array<{ id: number; unit_name: string; chunks: Array<[number, number]> }>;
}

export interface WorkerMetadataResult {
  ok: boolean;
  planets: Array<{ name: string; is_core: boolean }>;
  default_exchange: string;
  default_mgs_json: string;
  default_map_settings_json: string;
}

export interface WorkerParseExchangeResult {
  ok: boolean;
  error?: string;
  seed: number;
  map_gen_settings_json: string;
  map_settings_json: string;
  cal_ex_a: string;
  cal_ex_b: string;
  canonical_exchange: string;
}

async function getFreeTcpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Could not acquire free TCP port'));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

async function getFreeUdpPort(): Promise<number> {
  // Factorio game server binds UDP; pick high ephemeral port
  const tcpPort = await getFreeTcpPort();
  return Math.min(65000, Math.max(35000, tcpPort));
}

export class FactorioWorkerInstance {
  readonly workerId: number;
  private proc: ChildProcess | null = null;
  private rcon = new RconClient();
  private staged: StagedWorkerPaths | null = null;
  private reqCounter = 0;
  private rconPort = 0;
  private rconPassword = 'fsf_probe_password';
  private busy = false;
  private status: WorkerRuntimeStatus;
  private onStatusChange?: (status: WorkerRuntimeStatus) => void;

  constructor(workerId: number, onStatusChange?: (status: WorkerRuntimeStatus) => void) {
    this.workerId = workerId;
    this.onStatusChange = onStatusChange;
    this.status = { workerId, state: 'stopped' };
  }

  getStatus(): WorkerRuntimeStatus {
    return { ...this.status };
  }

  isBusy(): boolean {
    return this.busy;
  }

  isReady(): boolean {
    return this.proc !== null && this.rcon.isConnected();
  }

  private setStatus(partial: Partial<WorkerRuntimeStatus>): void {
    this.status = { ...this.status, ...partial };
    this.onStatusChange?.(this.getStatus());
  }

  async start(opts: {
    executablePath: string;
    factorioDataPath: string;
    baseStagingDir: string;
    useCustomMods: boolean;
    customModsPath: string;
    totalWorkers?: number;
  }): Promise<void> {
    await this.stop();
    this.setStatus({ state: 'starting', currentSeed: undefined, lastError: undefined });

    this.staged = stageWorkerEnvironment({
      baseStagingDir: opts.baseStagingDir,
      workerId: this.workerId,
      factorioDataPath: opts.factorioDataPath,
      useCustomMods: opts.useCustomMods,
      customModsPath: opts.customModsPath
    });

    this.rconPort = await getFreeTcpPort();
    const gamePort = await getFreeUdpPort();
    const cpuCount = Math.max(1, os.cpus().length);
    const totalWorkers = Math.max(1, opts.totalWorkers ?? 4);
    const threadsPerWorker = Math.max(1, Math.min(4, Math.floor(cpuCount / totalWorkers)));

    const args = [
      '--config',
      this.staged.configPath,
      '--mod-directory',
      this.staged.modsDir,
      '--server-settings',
      this.staged.serverSettingsPath,
      '--port',
      String(gamePort),
      '--bind',
      '127.0.0.1',
      '--rcon-bind',
      `127.0.0.1:${this.rconPort}`,
      '--rcon-password',
      this.rconPassword,
      '--threads',
      String(threadsPerWorker),
      '--disable-audio',
      '--no-log-rotation',
      '--start-server-load-scenario',
      'seed-probe'
    ];

    const logChunks: string[] = [];

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const proc = spawn(opts.executablePath, args, {
        cwd: this.staged!.workerDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
      this.proc = proc;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`Factorio worker ${this.workerId} startup timed out.\n${logChunks.slice(-20).join('')}`));
        }
      }, 45000);

      const handleLine = (text: string) => {
        logChunks.push(text);
        if (logChunks.length > 60) logChunks.shift();
        if (!settled && /Starting RCON interface at IP ADDR/i.test(text)) {
          settled = true;
          clearTimeout(timeout);
          resolve();
        }
      };

      proc.stdout?.on('data', (d: Buffer) => handleLine(d.toString('utf8')));
      proc.stderr?.on('data', (d: Buffer) => handleLine(d.toString('utf8')));

      proc.on('exit', (code) => {
        this.proc = null;
        this.rcon.close();
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error(`Factorio worker ${this.workerId} exited early (${code}):\n${logChunks.slice(-25).join('')}`));
        } else if (this.status.state !== 'stopped') {
          this.setStatus({ state: 'error', lastError: `Exited with code ${code}` });
        }
      });

      proc.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(err);
        }
      });
    });

    await this.rcon.connect('127.0.0.1', this.rconPort, this.rconPassword, 10000);
    await this.rpc('ping', {});
    this.setStatus({ state: 'idle', currentSeed: undefined, lastError: undefined });
  }

  private async rpc<T>(op: string, payload: Record<string, unknown>, timeoutMs = 60000): Promise<T> {
    if (!this.staged || !this.rcon.isConnected()) {
      throw new Error(`Worker ${this.workerId} is not ready`);
    }
    const reqId = `${this.workerId}_${++this.reqCounter}_${Date.now()}`;
    const outFile = path.join(this.staged.scriptOutputDir, `fsf_res_${reqId}.json`);
    const cmdJson = JSON.stringify({ op, req_id: reqId, ...payload });
    const rawResp = await this.rcon.command(`/fsf ${cmdJson}`, timeoutMs);

    if (rawResp && rawResp.trim().startsWith('{')) {
      const parsedResp = JSON.parse(rawResp.trim()) as { ok: boolean; error?: string };
      if (!parsedResp.ok) {
        throw new Error(parsedResp.error ?? `Factorio RPC ${op} failed`);
      }
    }

    // Factorio writes script-output synchronously during helpers.write_file
    for (let attempt = 0; attempt < 25; attempt++) {
      if (fs.existsSync(outFile)) {
        const text = fs.readFileSync(outFile, 'utf8');
        try {
          fs.unlinkSync(outFile);
        } catch {
          // ignore cleanup failure
        }
        const data = JSON.parse(text) as T & { ok?: boolean; error?: string };
        if (data.ok === false) {
          throw new Error(data.error ?? `RPC ${op} reported failure`);
        }
        return data;
      }
      await new Promise((r) => setTimeout(r, 4));
    }

    throw new Error(`Missing script-output file for ${op} (${reqId})`);
  }

  async getMetadata(): Promise<WorkerMetadataResult> {
    this.busy = true;
    try {
      return await this.rpc<WorkerMetadataResult>('metadata', {});
    } finally {
      this.busy = false;
    }
  }

  async parseExchangeString(exchangeString: string): Promise<WorkerParseExchangeResult> {
    this.busy = true;
    try {
      return await this.rpc<WorkerParseExchangeResult>('parse_exchange', {
        exchange_string: exchangeString
      });
    } finally {
      this.busy = false;
    }
  }

  async buildExchangeString(mapGenSettingsJson: string, seed: number): Promise<string> {
    this.busy = true;
    try {
      const res = await this.rpc<{ ok: boolean; exchange_string: string }>('build_exchange', {
        map_gen_settings_json: mapGenSettingsJson,
        seed: seed >>> 0
      });
      return res.exchange_string;
    } finally {
      this.busy = false;
    }
  }

  async stage1Prescreen(opts: {
    seeds: number[];
    mapGenSettingsJson: string;
    minEnclosure: number;
  }): Promise<number[]> {
    this.busy = true;
    this.setStatus({ state: 'stage1', currentSeed: opts.seeds[0] });
    try {
      const res = await this.rpc<{ ok: boolean; passed_seeds: number[] }>(
        'stage1_prescreen',
        {
          seeds: opts.seeds,
          map_gen_settings_json: opts.mapGenSettingsJson,
          min_enclosure: opts.minEnclosure
        },
        90000
      );
      return Array.isArray(res.passed_seeds) ? res.passed_seeds : [];
    } finally {
      this.busy = false;
      if (this.status.state !== 'stopped') {
        this.setStatus({ state: 'idle', currentSeed: undefined });
      }
    }
  }

  async stage2Extract(opts: {
    seed: number;
    mapGenSettingsJson: string;
    planets: PlanetId[];
    nauvisChunkRadius: number;
    offworldChunkRadius: number;
  }): Promise<Record<PlanetId, WorkerExtractedSurface>> {
    this.busy = true;
    this.setStatus({ state: 'stage2', currentSeed: opts.seed });
    try {
      const res = await this.rpc<{ ok: boolean; surfaces: Record<PlanetId, WorkerExtractedSurface> }>(
        'stage2_extract',
        {
          seed: opts.seed >>> 0,
          map_gen_settings_json: opts.mapGenSettingsJson,
          planets: opts.planets,
          nauvis_chunk_radius: opts.nauvisChunkRadius,
          offworld_chunk_radius: opts.offworldChunkRadius
        },
        120000
      );
      return res.surfaces;
    } finally {
      this.busy = false;
      if (this.status.state !== 'stopped') {
        this.setStatus({ state: 'idle', currentSeed: undefined });
      }
    }
  }

  async stop(): Promise<void> {
    this.setStatus({ state: 'stopped', currentSeed: undefined });
    this.rcon.close();
    const proc = this.proc;
    this.proc = null;
    if (proc && !proc.killed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 2500);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          proc.kill('SIGTERM');
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }
  }
}
