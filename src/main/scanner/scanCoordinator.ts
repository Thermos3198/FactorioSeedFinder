import { patchExchangeStringSeed } from '../../shared/codecs/exchangeString';
import { scoreSeed } from '../../shared/scoring/evaluator';
import type {
  ScanConfig,
  ScanProgressUpdate,
  SeedDetailsResponse
} from '../../shared/types/ipc';
import type { SeedRecord } from '../../shared/types/telemetry';
import type { SerializedPreviewBlob } from '../spatial/analysisWorker';
import { SpatialAnalysisPool } from '../spatial/analysisPool';
import { analyzeAllExtractedSurfaces } from '../spatial/planetAnalyzers';
import { FactorioWorkerPool } from '../factorio/workerPool';
import type { SeedDatabaseStore } from '../db/sqliteStore';

const SCAN_BATCH_SIZE = 24;
const DB_FLUSH_INTERVAL_MS = 250;

export class ScanCoordinator {
  private pool: FactorioWorkerPool;
  private db: SeedDatabaseStore;
  private analysisPool = new SpatialAnalysisPool();
  private phase: ScanProgressUpdate['status'] = 'idle';
  private activeLoopPromise: Promise<void> | null = null;
  private activeJobId = '';
  private activeConfig: ScanConfig | null = null;
  private cursorSeed = 1;
  private seedsTested = 0;
  private seedsPassedS1 = 0;
  private seedsScoredS2 = 0;
  private startTimeMs = 0;
  private lastFlushMs = 0;
  private lastEmitMs = 0;
  private recentTested: Array<{ t: number; count: number }> = [];
  private pendingDbWrites: Array<{
    record: SeedRecord;
    previewBlobs?: Record<string, SerializedPreviewBlob>;
  }> = [];
  private highResUpgradeQueue: number[] = [];
  private upgradedHighResSeeds = new Set<number>();
  private top25Scores: number[] = [];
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
    return this.phase === 'running' || this.phase === 'pausing' || this.phase === 'stopping';
  }

  getPhase(): ScanProgressUpdate['status'] {
    return this.phase;
  }

  emitCurrentProgress(): void {
    this.emitProgress(this.phase);
  }

  async shutdown(): Promise<void> {
    await this.stopScan();
    await this.analysisPool.shutdown();
  }

  private recordTested(count: number): void {
    this.seedsTested += count;
    const now = Date.now();
    this.recentTested.push({ t: now, count });
    const cutoff = now - 6_000;
    while (this.recentTested.length > 0 && this.recentTested[0].t < cutoff) {
      this.recentTested.shift();
    }
  }

  private computeLiveRate(): number {
    if (this.startTimeMs <= 0) return 0;
    const now = Date.now();
    const cutoff = now - 6_000;
    while (this.recentTested.length > 0 && this.recentTested[0].t < cutoff) {
      this.recentTested.shift();
    }
    if (this.recentTested.length === 0) return 0;
    let sum = 0;
    for (const item of this.recentTested) sum += item.count;
    const spanSec = Math.max(0.5, Math.min(6, (now - this.startTimeMs) / 1000));
    return Math.round((sum / spanSec) * 10) / 10;
  }

  private emitProgress(status: ScanProgressUpdate['status'], errorMessage?: string): void {
    const s1PassRatePct =
      this.seedsTested > 0 ? Math.round((this.seedsPassedS1 / this.seedsTested) * 1000) / 10 : 100;

    this.onProgress?.({
      jobId: this.activeJobId,
      status,
      cursorSeed: this.cursorSeed,
      seedsTested: this.seedsTested,
      seedsPassedS1: this.seedsPassedS1,
      seedsScoredS2: this.seedsScoredS2,
      seedsPerSec: this.computeLiveRate(),
      s1PassRatePct,
      workers: this.pool.getStatuses(),
      errorMessage
    });
  }

  private maybeFlushAndEmit(config: ScanConfig, force = false, statusOverride?: ScanProgressUpdate['status']): void {
    const now = Date.now();
    const effectiveStatus = statusOverride ?? this.phase;
    const persistedStatus =
      effectiveStatus === 'stopping'
        ? 'idle'
        : effectiveStatus === 'pausing'
        ? 'paused'
        : effectiveStatus;

    if (force || now - this.lastFlushMs >= DB_FLUSH_INTERVAL_MS) {
      this.lastFlushMs = now;
      const batch = this.pendingDbWrites.splice(0, this.pendingDbWrites.length);
      this.db.savePrecompressedBatch(batch, {
        id: this.activeJobId,
        presetId: config.presetId,
        seedStart: config.seedStart,
        seedEnd: config.seedEnd,
        cursorSeed: this.cursorSeed,
        status: persistedStatus,
        seedsTested: this.seedsTested,
        seedsPassedS1: this.seedsPassedS1,
        seedsScoredS2: this.seedsScoredS2,
        configJson: JSON.stringify(config)
      });
    }
    if (force || now - this.lastEmitMs >= 180) {
      this.lastEmitMs = now;
      this.emitProgress(effectiveStatus);
    }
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

  private maybeQueueHighResUpgrade(seed: number, score: number): void {
    if (this.upgradedHighResSeeds.has(seed) || this.highResUpgradeQueue.includes(seed)) {
      return;
    }
    const minTop = this.top25Scores.length < 25 ? -1 : this.top25Scores[this.top25Scores.length - 1];
    if (score >= minTop) {
      this.top25Scores.push(score);
      this.top25Scores.sort((a, b) => b - a);
      if (this.top25Scores.length > 25) this.top25Scores.length = 25;

      if (this.highResUpgradeQueue.length < 2) {
        this.highResUpgradeQueue.push(seed);
      }
    }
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
      offworldChunkRadius: config.offworldChunkRadius,
      tileStep: 2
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
    this.upgradedHighResSeeds.add(record.seed);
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
    if (this.activeLoopPromise) {
      if (this.phase !== 'stopping') {
        this.phase = 'stopping';
        this.emitProgress('stopping');
      }
      await this.activeLoopPromise;
    }

    this.phase = 'running';
    this.activeConfig = config;
    this.activeJobId = resumeFromJob?.jobId ?? `job_${Date.now()}`;
    this.cursorSeed = resumeFromJob?.cursorSeed ?? config.seedStart;
    this.seedsTested = resumeFromJob?.seedsTested ?? 0;
    this.seedsPassedS1 = resumeFromJob?.seedsPassedS1 ?? 0;
    this.seedsScoredS2 = resumeFromJob?.seedsScoredS2 ?? 0;
    this.startTimeMs = 0;
    this.lastFlushMs = 0;
    this.lastEmitMs = 0;
    this.recentTested = [];
    this.pendingDbWrites = [];
    this.highResUpgradeQueue = [];
    this.upgradedHighResSeeds.clear();
    this.top25Scores = this.db
      .getTopSeeds(config.presetId, 25)
      .filter((s) => s.gateCheck.passed)
      .map((s) => s.compositeScore);

    this.emitProgress('running');

    const loopPromise = this.runLoop(config, poolOpts).finally(() => {
      if (this.activeLoopPromise === loopPromise) {
        this.activeLoopPromise = null;
      }
    });
    this.activeLoopPromise = loopPromise;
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

      if (this.getPhase() !== 'running') {
        const cur = this.getPhase();
        this.phase = cur === 'pausing' ? 'paused' : 'idle';
        this.maybeFlushAndEmit(config, true, this.phase);
        return;
      }

      this.startTimeMs = Date.now();
      this.lastFlushMs = Date.now();
      this.lastEmitMs = Date.now();
      this.emitProgress('running');

      const preset = this.db.getPreset(config.presetId);
      const exchangeTemplate = preset?.exchangeTemplate ?? '';
      const seedByteOffset = preset?.seedByteOffset ?? -1;
      const workers = this.pool.getWorkers();
      const hasGates = config.scoringProfile.gates.length > 0;
      const discardFailures = config.stage1Enabled && hasGates;

      const workerTasks = workers.map(async (worker, workerIdx) => {
        while (this.getPhase() === 'running') {
          if (workerIdx === 0 && this.highResUpgradeQueue.length > 0) {
            const upgradeSeed = this.highResUpgradeQueue.shift()!;
            if (!this.upgradedHighResSeeds.has(upgradeSeed)) {
              const scales = this.db.getSeedPreviewScales(config.presetId, upgradeSeed);
              const needsUpgrade = config.activePlanets.some((p) => !scales[p] || scales[p] > 2);
              if (needsUpgrade) {
                const surfaces = await worker.stage2Extract({
                  seed: upgradeSeed,
                  mapGenSettingsJson: config.mapGenSettingsJson,
                  planets: config.activePlanets,
                  nauvisChunkRadius: config.nauvisChunkRadius,
                  offworldChunkRadius: config.offworldChunkRadius,
                  tileStep: 2
                });
                if (this.getPhase() === 'stopping') break;
                const analyzed = await this.analysisPool.analyzeCandidates({
                  candidates: [{ seed: upgradeSeed, surfaces }],
                  presetId: config.presetId,
                  scoringProfile: config.scoringProfile,
                  exchangeTemplate,
                  seedByteOffset,
                  discardGateFailures: false,
                  serializePreviews: true
                });
                const item = analyzed[0];
                if (item?.record) {
                  this.upgradedHighResSeeds.add(upgradeSeed);
                  this.pendingDbWrites.push({
                    record: item.record,
                    previewBlobs: item.previewBlobs
                  });
                  this.maybeFlushAndEmit(config);
                }
              } else {
                this.upgradedHighResSeeds.add(upgradeSeed);
              }
            }
          }

          if (this.getPhase() !== 'running') break;

          const batchSize = config.stage1Enabled ? SCAN_BATCH_SIZE : 4;
          const batch = this.nextSeedBatch(config, batchSize);
          if (batch.length === 0) break;

          const scanRes = await worker.scanBatch({
            seeds: batch,
            mapGenSettingsJson: config.mapGenSettingsJson,
            stage1Enabled: config.stage1Enabled,
            minEnclosure: config.stage1EnclosureMin,
            gates: config.scoringProfile.gates,
            planets: config.activePlanets,
            nauvisChunkRadius: config.nauvisChunkRadius,
            offworldChunkRadius: config.offworldChunkRadius,
            tileStep: 4
          });

          // Discard tail work immediately on hard stop so we never bounce back to 'running'
          if (this.getPhase() === 'stopping') break;

          this.recordTested(scanRes.tested);
          this.seedsPassedS1 += scanRes.s1_passed;

          if (scanRes.candidates.length > 0) {
            const analyzedList = await this.analysisPool.analyzeCandidates({
              candidates: scanRes.candidates,
              presetId: config.presetId,
              scoringProfile: config.scoringProfile,
              exchangeTemplate,
              seedByteOffset,
              discardGateFailures: discardFailures,
              serializePreviews: true
            });

            if (this.getPhase() === 'stopping') break;

            for (const item of analyzedList) {
              if (!item.record) continue;
              this.seedsScoredS2++;
              this.pendingDbWrites.push({
                record: item.record,
                previewBlobs: item.previewBlobs
              });
              this.onSeedScored?.(item.record);
              if (item.gatePassed) {
                this.maybeQueueHighResUpgrade(item.record.seed, item.record.compositeScore);
              }
            }
          }

          this.maybeFlushAndEmit(config);
        }
      });

      await Promise.all(workerTasks);

      const exitPhase = this.getPhase();
      if (exitPhase === 'stopping') {
        this.phase = 'idle';
      } else if (exitPhase === 'pausing') {
        this.phase = 'paused';
      } else if (exitPhase === 'running') {
        this.phase = 'completed';
      }

      this.maybeFlushAndEmit(config, true, this.phase);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.phase = 'error';
      this.maybeFlushAndEmit(config, true, 'error');
      this.emitProgress('error', msg);
    }
  }

  pauseScan(): void {
    if (this.phase !== 'running') return;
    if (!this.activeLoopPromise) {
      this.phase = 'paused';
      if (this.activeConfig) {
        this.maybeFlushAndEmit(this.activeConfig, true, 'paused');
      } else {
        this.emitProgress('paused');
      }
      return;
    }
    this.phase = 'pausing';
    this.emitProgress('pausing');
  }

  async stopScan(): Promise<void> {
    if (this.activeLoopPromise) {
      if (this.phase !== 'stopping') {
        this.phase = 'stopping';
        this.emitProgress('stopping');
      }
      await this.activeLoopPromise;
      return;
    }

    if (this.phase !== 'idle') {
      this.phase = 'idle';
      if (this.activeConfig) {
        this.maybeFlushAndEmit(this.activeConfig, true, 'idle');
      } else {
        this.emitProgress('idle');
      }
    }
  }
}
