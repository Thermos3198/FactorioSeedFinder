import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SeedDatabaseStore } from '../src/main/db/sqliteStore';
import { ScanCoordinator } from '../src/main/scanner/scanCoordinator';
import { FactorioWorkerPool } from '../src/main/factorio/workerPool';
import { BUILTIN_ARCHETYPES } from '../src/shared/scoring/archetypes';
import type { ScanConfig, ScanProgressUpdate } from '../src/shared/types/ipc';

const tempFiles: string[] = [];

afterEach(() => {
  for (const f of tempFiles.splice(0)) {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(f + suffix)) fs.unlinkSync(f + suffix);
      } catch {
        // ignore
      }
    }
  }
});

function createMockPool(batchDelayMs = 45): FactorioWorkerPool {
  const mockWorker = {
    workerId: 0,
    getStatus: () => ({ workerId: 0, state: 'stage1' as const }),
    scanBatch: async (opts: { seeds: number[] }) => {
      await new Promise((r) => setTimeout(r, batchDelayMs));
      return {
        tested: opts.seeds.length,
        s1_passed: 0,
        s2_early_rejected: 0,
        candidates: []
      };
    }
  };

  return {
    ensureStarted: async () => {},
    getWorkers: () => [mockWorker],
    getStatuses: () => [{ workerId: 0, state: 'idle' }],
    stopAll: async () => {}
  } as unknown as FactorioWorkerPool;
}

function makeConfig(): ScanConfig {
  return {
    presetId: 'default',
    presetName: 'Default Space Age',
    exchangeStringTemplate: '',
    mapGenSettingsJson: '{}',
    mapSettingsJson: '{}',
    seedStart: 1,
    seedEnd: 10000,
    randomMode: false,
    workerCount: 1,
    useCustomMods: false,
    customModsPath: '',
    activePlanets: ['nauvis'],
    nauvisChunkRadius: 7,
    offworldChunkRadius: 6,
    stage1Enabled: true,
    stage1EnclosureMin: 0,
    scoringProfile: BUILTIN_ARCHETYPES[0]
  };
}

describe('ScanCoordinator Transition State Machine', () => {
  it('transitions strictly running -> stopping -> idle with no running flicker after stopScan', async () => {
    const dbPath = path.join(os.tmpdir(), `fsf_coord_stop_${Date.now()}.sqlite`);
    tempFiles.push(dbPath);
    const db = new SeedDatabaseStore(dbPath);
    const pool = createMockPool(50);

    const statuses: ScanProgressUpdate['status'][] = [];
    const coordinator = new ScanCoordinator(pool, db, {
      onProgress: (p) => statuses.push(p.status)
    });

    const poolOpts = { executablePath: '', factorioDataPath: '', baseStagingDir: '' };
    await coordinator.startScan(makeConfig(), poolOpts);

    // Wait until a batch is in-flight, then request stop
    await new Promise((r) => setTimeout(r, 15));
    await coordinator.stopScan();

    const stoppingIdx = statuses.indexOf('stopping');
    const lastIdx = statuses.length - 1;
    expect(stoppingIdx).toBeGreaterThanOrEqual(0);
    expect(statuses[lastIdx]).toBe('idle');
    // Crucial: once 'stopping' is emitted, status must NEVER revert to 'running'
    expect(statuses.slice(stoppingIdx)).not.toContain('running');

    await coordinator.shutdown();
    db.close();
  });

  it('transitions strictly running -> pausing -> paused on pauseScan', async () => {
    const dbPath = path.join(os.tmpdir(), `fsf_coord_pause_${Date.now()}.sqlite`);
    tempFiles.push(dbPath);
    const db = new SeedDatabaseStore(dbPath);
    const pool = createMockPool(40);

    const statuses: ScanProgressUpdate['status'][] = [];
    const coordinator = new ScanCoordinator(pool, db, {
      onProgress: (p) => statuses.push(p.status)
    });

    const poolOpts = { executablePath: '', factorioDataPath: '', baseStagingDir: '' };
    await coordinator.startScan(makeConfig(), poolOpts);

    await new Promise((r) => setTimeout(r, 12));
    coordinator.pauseScan();

    // Wait for in-flight mock batch to settle into 'paused'
    for (let i = 0; i < 40 && coordinator.isRunning(); i++) {
      await new Promise((r) => setTimeout(r, 15));
    }

    const pausingIdx = statuses.indexOf('pausing');
    expect(pausingIdx).toBeGreaterThanOrEqual(0);
    expect(statuses[statuses.length - 1]).toBe('paused');
    expect(statuses.slice(pausingIdx)).not.toContain('running');

    await coordinator.shutdown();
    db.close();
  });
});
