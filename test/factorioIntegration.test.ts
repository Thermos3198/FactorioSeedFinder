import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { autoDetectFactorio } from '../src/main/factorio/binaryDetector';
import { FactorioWorkerInstance } from '../src/main/factorio/workerInstance';
import { analyzeAllExtractedSurfaces } from '../src/main/spatial/planetAnalyzers';
import { calibrateSeedByteOffset, patchExchangeStringSeed } from '../src/shared/codecs/exchangeString';
import { BUILTIN_ARCHETYPES } from '../src/shared/scoring/archetypes';
import { scoreSeed } from '../src/shared/scoring/evaluator';

const stagingBase = path.join(os.tmpdir(), `fsf_integration_${Date.now()}`);
let worker: FactorioWorkerInstance | null = null;

afterAll(async () => {
  if (worker) {
    await worker.stop();
    worker = null;
  }
  try {
    fs.rmSync(stagingBase, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

describe('Factorio 2.1.26 Headless Worker Integration', () => {
  it('connects to local Factorio 2.1.26, calibrates exchange strings, prescreens, and verifies Seed 872042344 parity + penalties', async () => {
    const install = await autoDetectFactorio();
    expect(install.found).toBe(true);
    expect(install.version.startsWith('2.1.')).toBe(true);

    worker = new FactorioWorkerInstance(0);
    await worker.start({
      executablePath: install.executablePath,
      factorioDataPath: install.dataPath,
      baseStagingDir: stagingBase,
      useCustomMods: false,
      customModsPath: '',
      totalWorkers: 1
    });

    // 1. Metadata check (all 5 Space Age planets present in clean mode)
    const meta = await worker.getMetadata();
    expect(meta.ok).toBe(true);
    const planetNames = meta.planets.map((p) => p.name);
    expect(planetNames).toEqual(
      expect.arrayContaining(['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'])
    );

    // 2. Exchange string calibration & round-trip parity
    const parsed = await worker.parseExchangeString(meta.default_exchange);
    expect(parsed.ok).toBe(true);
    const offset = await calibrateSeedByteOffset(
      parsed.cal_ex_a,
      0x11223344,
      parsed.cal_ex_b,
      0x55667788
    );
    expect(offset).toBeGreaterThanOrEqual(8);

    const patchedEx = await patchExchangeStringSeed(meta.default_exchange, 123456789, offset);
    const reparsed = await worker.parseExchangeString(patchedEx);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.seed).toBe(123456789);

    // 3. Stage 1 fast native noise prescreen
    const s1Passed = await worker.stage1Prescreen({
      seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      mapGenSettingsJson: meta.default_mgs_json,
      minEnclosure: 0
    });
    expect(s1Passed.length).toBeGreaterThan(0);

    // 4. Stage 2 full 5-planet Space Age extraction & spatial analysis on Seed 872042344
    const surfaces = await worker.stage2Extract({
      seed: 872042344,
      mapGenSettingsJson: meta.default_mgs_json,
      planets: ['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'],
      nauvisChunkRadius: 6,
      offworldChunkRadius: 5
    });

    expect(Object.keys(surfaces)).toEqual(
      expect.arrayContaining(['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'])
    );

    const analyzed = analyzeAllExtractedSurfaces(surfaces);
    expect(analyzed.previews.nauvis.grid.tiles.length).toBe(
      analyzed.previews.nauvis.grid.width * analyzed.previews.nauvis.grid.height
    );
    expect(analyzed.previews.nauvis.grid.treeTiles).toBeDefined();
    expect(analyzed.previews.nauvis.resourceTiles?.length).toBeGreaterThan(100);
    expect(surfaces.vulcanus.territories?.length).toBeGreaterThan(0);

    // Ground-truth checks for Seed 872042344: touching iron-ore <-> stone & forested iron patch
    expect(analyzed.metrics.nauvis_mixed_ore_tiles).toBeGreaterThan(30);
    expect(analyzed.previews.nauvis.overlay.touchingOrePairs).toContain('iron-ore ↔ stone');
    expect(analyzed.metrics.nauvis_ore_tree_coverage).toBeGreaterThan(0.12);

    // Open plains on Seed 872042344 should not produce a fake r=52 choke ring
    expect(analyzed.metrics.nauvis_enclosure).toBeLessThan(0.25);

    // Off-world planets match exact Space Age planet seed deltas (resources present)
    expect(analyzed.metrics.vulcanus_safe_area).toBeGreaterThan(0);
    expect(analyzed.previews.vulcanus.resourceTiles?.length).toBeGreaterThan(0);
    expect(analyzed.metrics.fulgora_max_island).toBeGreaterThan(0);
    expect(analyzed.previews.fulgora.resourceTiles?.length).toBeGreaterThan(0);
    expect(analyzed.metrics.gleba_marsh_dist).toBeGreaterThan(0);
    expect(analyzed.metrics.aquilo_snow_area).toBeGreaterThan(0);
    expect(analyzed.previews.aquilo.resourceTiles?.length).toBeGreaterThan(0);

    // Score penalty reduces Seed 872042344 strictly below its old 62.7 score
    const scored = scoreSeed(analyzed.metrics, BUILTIN_ARCHETYPES[0]);
    expect(scored.compositeScore).toBeLessThan(55);
  }, 60000);
});
