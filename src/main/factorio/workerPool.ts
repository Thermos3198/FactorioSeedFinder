import { FactorioWorkerInstance } from './workerInstance';
import type { WorkerRuntimeStatus } from '../../shared/types/ipc';

export interface PoolConfig {
  executablePath: string;
  factorioDataPath: string;
  baseStagingDir: string;
  workerCount: number;
  useCustomMods: boolean;
  customModsPath: string;
}

export class FactorioWorkerPool {
  private workers: FactorioWorkerInstance[] = [];
  private configSignature = '';
  private onStatusUpdate?: (statuses: WorkerRuntimeStatus[]) => void;

  constructor(onStatusUpdate?: (statuses: WorkerRuntimeStatus[]) => void) {
    this.onStatusUpdate = onStatusUpdate;
  }

  getStatuses(): WorkerRuntimeStatus[] {
    return this.workers.map((w) => w.getStatus());
  }

  getWorkers(): FactorioWorkerInstance[] {
    return this.workers;
  }

  async ensureStarted(config: PoolConfig): Promise<void> {
    const count = Math.max(1, Math.min(16, Math.floor(config.workerCount)));
    const sig = JSON.stringify({
      exe: config.executablePath,
      data: config.factorioDataPath,
      count,
      custom: config.useCustomMods,
      mods: config.useCustomMods ? config.customModsPath : ''
    });

    if (
      sig === this.configSignature &&
      this.workers.length === count &&
      this.workers.every((w) => w.isReady())
    ) {
      return;
    }

    await this.stopAll();
    this.configSignature = sig;

    const list: FactorioWorkerInstance[] = [];
    for (let i = 0; i < count; i++) {
      list.push(
        new FactorioWorkerInstance(i, () => {
          this.onStatusUpdate?.(this.getStatuses());
        })
      );
    }
    this.workers = list;

    await Promise.all(
      list.map((w) =>
        w.start({
          executablePath: config.executablePath,
          factorioDataPath: config.factorioDataPath,
          baseStagingDir: config.baseStagingDir,
          useCustomMods: config.useCustomMods,
          customModsPath: config.customModsPath,
          totalWorkers: count
        })
      )
    );
    this.onStatusUpdate?.(this.getStatuses());
  }

  async acquirePrimaryWorker(config: PoolConfig): Promise<FactorioWorkerInstance> {
    await this.ensureStarted({ ...config, workerCount: Math.max(1, this.workers.length || config.workerCount) });
    const idle = this.workers.find((w) => w.isReady() && !w.isBusy());
    if (idle) return idle;
    const sorted = [...this.workers]
      .filter((w) => w.isReady())
      .sort((a, b) => a.getPendingRpcCount() - b.getPendingRpcCount());
    return sorted[0] ?? this.workers[0];
  }

  async stopAll(): Promise<void> {
    const current = this.workers;
    this.workers = [];
    this.configSignature = '';
    await Promise.all(current.map((w) => w.stop()));
    this.onStatusUpdate?.([]);
  }
}
