import { scoreSeed } from '../../shared/scoring/evaluator';
import { patchExchangeStringSeed } from '../../shared/codecs/exchangeString';
import type {
  ScanConfig,
  ScanProgressUpdate,
  SeedDetailsResponse
} from '../../shared/types/ipc';
import type { SeedRecord } from '../../shared/types/telemetry';
import { FactorioWorkerPool } from '../factorio/workerPool';
import { analyzeAllExtractedSurfaces } from '../spatial/planetAnalyzers';
import { SeedDatabaseStore } from '../db/sqliteStore';

export class ScanCoordinator {
  private pool: FactorioWorkerPool;
  private db: SeedDatabaseStore;
  private running = false;
  private paused = false;
  private activeJobId = '';
  private activeConfig: ScanConfig | null = null;
  private cursorSeed = 1;
  private seedsTested = 0;
  private seedsPassedS1 = 0;
  private seedsScoredS2 = 0;
  private startTimeMs = 0;
  private onProgress?: (progress: ScanProgressUpdate) => void;
  private onSeedScored?: (seed: SeedRecord) => void;

  constructor(
    pool: FactorioWorkerPool,
    db: SeedDatabaseStore,
    callbacks?: {
      onProgress?: (progress: ScanProgressUpdate) => void;
      onSeedScored?: (seed: SeedRecord) => void;
    }
  ) {
    this.pool = pool;
    this.db = db;
    this.onProgress = callbacks?.onProgress;
    this.onSeedScored = callbacks?.onSeedScored;
  }

  isRunning(): boolean {
    return this.running;
  }

  private emitProgress(status: ScanProgressUpdate['status'], errorMessage?: string): void {
    const elapsedSec = Math.max(0.25, (Date.now() - this.startTimeMs) / 1000);
    const s1PassRatePct =
      this.seedsTested > 0 ? Math.round((this.seedsPassedS1 / this.seedsTested) * 1000) / 10 : 100;

    this.onProgress?.({
      jobId: this.activeJobId,
      status,
      cursorSeed: this.cursorSeed,
      seedsTested: this.seedsTested,
      seedsPassedS1: this.seedsPassedS1,
      seedsScoredS2: this.seedsScoredS2,
      seedsPerSec: Math.round((this.seedsTested / elapsedSec) * 10) / 10,
      s1PassRatePct,
      workers: this.pool.getStatuses(),
      errorMessage
    });
  }

  private nextSeedBatch(config: ScanConfig, batchSize: number): number[] {
    const batch: number[] = [];
    if (config.randomMode) {
      for (let i = 0; i < batchSize; i++) {
        batch.push((Math.floor(Math.random() * 0xfffffffe) + 1) >>> 0);
      }
      this.cursorSeed = batch[batch.length - 1];
      return batch;
    }

    while (batch.length < batchSize && this.cursorSeed <= config.seedEnd) {
      batch.push(this.cursorSeed >>> 0);
      this.cursorSeed++;
    }
    return batch;
  }

  async probeSingleSeed(
    config: ScanConfig,
    seed: number,
    poolOpts: { executablePath: string; factorioDataPath: string; baseStagingDir: string }
  ): Promise<SeedDetailsResponse> {
    const worker = await this.pool.acquirePrimaryWorker({
      executablePath: poolOpts.executablePath,
      factorioDataPath: poolOpts.factorioDataPath,
      baseStagingDir: poolOpts.baseStagingDir,
      workerCount: config.workerCount,
      useCustomMods: config.useCustomMods,
      customModsPath: config.customModsPath
    });

    const surfaces = await worker.stage2Extract({
      seed,
      mapGenSettingsJson: config.mapGenSettingsJson,
      planets: config.activePlanets,
      nauvisChunkRadius: config.nauvisChunkRadius,
      offworldChunkRadius: config.offworldChunkRadius
    });

    const analyzed = analyzeAllExtractedSurfaces(surfaces);
    const scored = scoreSeed(analyzed.metrics, config.scoringProfile);

    let exchangeString = '';
    const preset = this.db.getPreset(config.presetId);
    if (preset && preset.exchangeTemplate && preset.seedByteOffset >= 8) {
      try {
        exchangeString = await patchExchangeStringSeed(
          preset.exchangeTemplate,
          seed,
          preset.seedByteOffset
        );
      } catch {
        exchangeString = await worker.buildExchangeString(config.mapGenSettingsJson, seed);
      }
    } else {
      exchangeString = await worker.buildExchangeString(config.mapGenSettingsJson, seed);
    }

    const record: SeedRecord = {
      presetId: config.presetId,
      seed: seed >>> 0,
      stageReached: 2,
      compositeScore: scored.compositeScore,
      axes: scored.axes,
      gateCheck: scored.gateCheck,
      metrics: analyzed.metrics,
      exchangeString,
      discoveredAt: Date.now()
    };

    this.db.saveSeedResult(record, analyzed.previews);
    this.onSeedScored?.(record);

    return {
      seed: record,
      previews: analyzed.previews,
      exchangeString
    };
  }

  async startScan(
    config: ScanConfig,
    poolOpts: { executablePath: string; factorioDataPath: string; baseStagingDir: string },
    resumeFromJob?: {
      jobId: string;
      cursorSeed: number;
      seedsTested: number;
      seedsPassedS1: number;
      seedsScoredS2: number;
    }
  ): Promise<string> {
    this.running = true;
    this.paused = false;
    this.activeConfig = config;
    this.activeJobId = resumeFromJob?.jobId ?? `job_${Date.now()}`;
    this.cursorSeed = resumeFromJob?.cursorSeed ?? config.seedStart;
    this.seedsTested = resumeFromJob?.seedsTested ?? 0;
    this.seedsPassedS1 = resumeFromJob?.seedsPassedS1 ?? 0;
    this.seedsScoredS2 = resumeFromJob?.seedsScoredS2 ?? 0;
    this.startTimeMs = Date.now();

    this.emitProgress('running');

    // Run orchestrator loop asynchronously
    void this.runLoop(config, poolOpts);
    return this.activeJobId;
  }

  private async runLoop(
    config: ScanConfig,
    poolOpts: { executablePath: string; factorioDataPath: string; baseStagingDir: string }
  ): Promise<void> {
    try {
      await this.pool.ensureStarted({
        executablePath: poolOpts.executablePath,
        factorioDataPath: poolOpts.factorioDataPath,
        baseStagingDir: poolOpts.baseStagingDir,
        workerCount: config.workerCount,
        useCustomMods: config.useCustomMods,
        customModsPath: config.customModsPath
      });

      const preset = this.db.getPreset(config.presetId);
      const workers = this.pool.getWorkers();
      const stage2Queue: number[] = [];

      const workerTasks = workers.map(async (worker) => {
        while (this.running && !this.paused) {
          if (stage2Queue.length > 0) {
            const candidate = stage2Queue.shift()!;
            const surfaces = await worker.stage2Extract({
              seed: candidate,
              mapGenSettingsJson: config.mapGenSettingsJson,
              planets: config.activePlanets,
              nauvisChunkRadius: config.nauvisChunkRadius,
              offworldChunkRadius: config.offworldChunkRadius
            });

            const analyzed = analyzeAllExtractedSurfaces(surfaces);
            const scored = scoreSeed(analyzed.metrics, config.scoringProfile);

            let exchangeString = '';
            if (preset && preset.exchangeTemplate && preset.seedByteOffset >= 8) {
              try {
                exchangeString = await patchExchangeStringSeed(
                  preset.exchangeTemplate,
                  candidate,
                  preset.seedByteOffset
                );
              } catch {
                exchangeString = '';
              }
            }

            const record: SeedRecord = {
              presetId: config.presetId,
              seed: candidate >>> 0,
              stageReached: 2,
              compositeScore: scored.compositeScore,
              axes: scored.axes,
              gateCheck: scored.gateCheck,
              metrics: analyzed.metrics,
              exchangeString,
              discoveredAt: Date.now()
            };

            this.db.saveSeedResult(record, analyzed.previews);
            this.seedsScoredS2++;
            this.onSeedScored?.(record);
            this.checkpointJob('running', config);
            this.emitProgress('running');
            continue;
          }

          const batch = this.nextSeedBatch(config, config.stage1Enabled ? 16 : 1);
          if (batch.length === 0) break;

          if (config.stage1Enabled) {
            const passed = await worker.stage1Prescreen({
              seeds: batch,
              mapGenSettingsJson: config.mapGenSettingsJson,
              minEnclosure: config.stage1EnclosureMin
            });
            this.seedsTested += batch.length;
            this.seedsPassedS1 += passed.length;
            for (const p of passed) {
              stage2Queue.push(p);
            }
          } else {
            this.seedsTested += batch.length;
            this.seedsPassedS1 += batch.length;
            for (const s of batch) {
              stage2Queue.push(s);
            }
          }

          this.checkpointJob('running', config);
          this.emitProgress('running');
        }
      });

      await Promise.all(workerTasks);

      const finalStatus = this.paused ? 'paused' : this.running ? 'completed' : 'idle';
      this.running = false;
      this.checkpointJob(finalStatus, config);
      this.emitProgress(finalStatus);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.running = false;
      this.checkpointJob('error', config);
      this.emitProgress('error', msg);
    }
  }

  private checkpointJob(status: string, config: ScanConfig): void {
    this.db.saveScanJob({
      id: this.activeJobId,
      presetId: config.presetId,
      seedStart: config.seedStart,
      seedEnd: config.seedEnd,
      cursorSeed: this.cursorSeed,
      status,
      seedsTested: this.seedsTested,
      seedsPassedS1: this.seedsPassedS1,
      seedsScoredS2: this.seedsScoredS2,
      configJson: JSON.stringify(config)
    });
  }

  pauseScan(): void {
    if (!this.running) return;
    this.paused = true;
    this.running = false;
    if (this.activeConfig) {
      this.checkpointJob('paused', this.activeConfig);
    }
    this.emitProgress('paused');
  }

  async stopScan(): Promise<void> {
    this.paused = false;
    this.running = false;
    if (this.activeConfig) {
      this.checkpointJob('idle', this.activeConfig);
    }
    this.emitProgress('idle');
  }
}
