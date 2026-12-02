import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SeedDatabaseStore } from '../src/main/db/sqliteStore';
import { serializePreview } from '../src/main/spatial/previewCodec';
import { BUILTIN_ARCHETYPES } from '../src/shared/scoring/archetypes';
import { TileCategory, type SeedRecord, type SurfacePreviewData } from '../src/shared/types/telemetry';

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

function makeDummyRecord(seed: number, score: number): SeedRecord {
  return {
    presetId: 'default',
    seed,
    stageReached: 2,
    compositeScore: score,
    axes: {
      nauvisDefense: score,
      nauvisEconomy: score,
      vulcanus: score,
      fulgora: score,
      gleba: score,
      aquilo: score
    },
    gateCheck: { passed: true, failures: [] },
    metrics: {
      nauvis_enclosure: 0.75,
      nauvis_wall_tiles: 45 + (seed % 100),
      nauvis_land_ratio: 0.85,
      nauvis_cliff_count: 12,
      nauvis_pollution_abs: 15,
      nauvis_oil_yield_pct: 1800,
      nauvis_oil_dist: 160,
      nauvis_oil_nest_margin: 90,
      nauvis_iron_dist: 45,
      nauvis_copper_dist: 55,
      nauvis_coal_dist: 60,
      nauvis_stone_dist: 70,
      nauvis_secondary_ore_margin: 85,
      nauvis_ore_tree_coverage: 0,
      nauvis_mixed_ore_tiles: 0,
      vulcanus_safe_area: 18000,
      vulcanus_coal_dist: 75,
      vulcanus_calcite_dist: 85,
      vulcanus_acid_dist: 95,
      vulcanus_acid_yield_pct: 1500,
      vulcanus_triad_dist: 95,
      vulcanus_tungsten_dist: 140,
      vulcanus_tungsten_tier: 1,
      fulgora_max_island: 12000,
      fulgora_rail_area: 24000,
      fulgora_vault_count: 4,
      fulgora_scrap_total: 1100,
      gleba_marsh_dist: 90,
      gleba_spawn_to_marsh: 110,
      gleba_dry_ratio: 0.65,
      gleba_stone_dist: 80,
      gleba_egg_clearance: 140,
      aquilo_snow_area: 9000,
      aquilo_starter_density: 0.35,
      aquilo_fluid_span: 190
    },
    discoveredAt: Date.now()
  };
}

describe('SQLite Seed Store & Instant Re-Ranker', () => {
  it('persists seeds, compressed tile previews, and resumable checkpoints', () => {
    const dbPath = path.join(os.tmpdir(), `fsf_test_${Date.now()}.sqlite`);
    tempFiles.push(dbPath);
    const store = new SeedDatabaseStore(dbPath);

    const preview: SurfacePreviewData = {
      surfaceName: 'nauvis',
      grid: {
        surfaceName: 'nauvis',
        width: 32,
        height: 32,
        scale: 2,
        originX: -32,
        originY: -32,
        palette: ['grass-1', 'water'],
        paletteColors: [55, 83, 11, 20, 50, 90],
        paletteCategories: [TileCategory.BuildableLand, TileCategory.WaterOrLava],
        tiles: new Uint8Array(32 * 32).fill(0),
        treeTiles: new Uint8Array(32 * 32).fill(2)
      },
      clusters: [],
      resourcePalette: ['iron-ore'],
      resourceTiles: Int16Array.from([10, 12, 0, 11, 12, 0]),
      enemies: [],
      cliffs: [],
      landmarks: [],
      overlay: {
        choke: {
          totalWallTiles: 42,
          chokeCount: 1,
          enclosureRatio: 0.85,
          defendedAreaTiles: 4000,
          segments: [{ x1: 10, y1: -4, x2: 10, y2: 4 }],
          interiorMask: new Uint8Array(32 * 32).fill(1)
        }
      }
    };

    store.saveSeedResult(makeDummyRecord(777, 88.5), { nauvis: preview });
    store.saveScanJob({
      id: 'job_1',
      presetId: 'default',
      seedStart: 1,
      seedEnd: 5000,
      cursorSeed: 1234,
      status: 'paused',
      seedsTested: 1233,
      seedsPassedS1: 42,
      seedsScoredS2: 15,
      configJson: '{}'
    });

    const job = store.getLatestScanJob();
    expect(job?.cursorSeed).toBe(1234);
    expect(job?.status).toBe('paused');

    const loadedPreviews = store.getSeedPreviews('default', 777);
    expect(loadedPreviews.nauvis.grid.width).toBe(32);
    expect(loadedPreviews.nauvis.grid.treeTiles?.[0]).toBe(2);
    expect(loadedPreviews.nauvis.resourcePalette).toEqual(['iron-ore']);
    expect(Array.from(loadedPreviews.nauvis.resourceTiles ?? [])).toEqual([10, 12, 0, 11, 12, 0]);
    expect(loadedPreviews.nauvis.overlay.choke?.totalWallTiles).toBe(42);
    expect(loadedPreviews.nauvis.overlay.choke?.interiorMask?.[0]).toBe(1);

    store.togglePinSeed('default', 777, true);
    expect(store.getPinnedSeeds('default')).toHaveLength(1);

    store.close();
  });

  it('bulk inserts and re-ranks 10,000 seeds cleanly', () => {
    const dbPath = path.join(os.tmpdir(), `fsf_perf_${Date.now()}.sqlite`);
    tempFiles.push(dbPath);
    const store = new SeedDatabaseStore(dbPath);

    const batch: SeedRecord[] = [];
    for (let i = 1; i <= 10000; i++) {
      batch.push(makeDummyRecord(i, 50));
    }
    store.saveSeedsBulk(batch);

    const t0 = performance.now();
    const top = store.rerankSeeds('default', BUILTIN_ARCHETYPES[2], 50);
    const dt = performance.now() - t0;

    expect(top).toHaveLength(50);
    expect(top[0].metrics.nauvis_wall_tiles).toBeLessThanOrEqual(46);
    expect(dt).toBeLessThan(1500);
    store.close();
  });

  it('tracks preview scale and prevents coarse step=4 writes from overwriting step=2 previews', () => {
    const dbPath = path.join(os.tmpdir(), `fsf_scale_${Date.now()}.sqlite`);
    tempFiles.push(dbPath);
    const store = new SeedDatabaseStore(dbPath);

    const makeGrid = (scale: number): SurfacePreviewData => ({
      surfaceName: 'nauvis',
      grid: {
        surfaceName: 'nauvis',
        width: 16,
        height: 16,
        scale,
        originX: -16 * scale,
        originY: -16 * scale,
        palette: ['grass-1'],
        paletteColors: [55, 83, 11],
        paletteCategories: [TileCategory.BuildableLand],
        tiles: new Uint8Array(16 * 16).fill(0)
      },
      clusters: [],
      enemies: [],
      cliffs: [],
      landmarks: [],
      overlay: {}
    });

    store.savePrecompressedBatch([
      {
        record: makeDummyRecord(999, 75),
        previewBlobs: { nauvis: { scale: 4, blob: serializePreview(makeGrid(4)) } }
      }
    ]);
    expect(store.getSeedPreviewScales('default', 999).nauvis).toBe(4);

    // Upgrade to step=2
    store.savePrecompressedBatch([
      {
        record: makeDummyRecord(999, 75),
        previewBlobs: { nauvis: { scale: 2, blob: serializePreview(makeGrid(2)) } }
      }
    ]);
    expect(store.getSeedPreviewScales('default', 999).nauvis).toBe(2);

    // Coarser step=4 write must NOT downgrade stored step=2 preview
    store.savePrecompressedBatch([
      {
        record: makeDummyRecord(999, 75),
        previewBlobs: { nauvis: { scale: 4, blob: serializePreview(makeGrid(4)) } }
      }
    ]);
    expect(store.getSeedPreviewScales('default', 999).nauvis).toBe(2);
    expect(store.getSeedPreviews('default', 999).nauvis.grid.scale).toBe(2);
    store.close();
  });
});
