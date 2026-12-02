import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { autoDetectFactorio } from '../src/main/factorio/binaryDetector';
import { FactorioWorkerInstance } from '../src/main/factorio/workerInstance';
import { analyzeAllExtractedSurfaces } from '../src/main/spatial/planetAnalyzers';
import { calibrateSeedByteOffset, patchExchangeStringSeed } from '../src/shared/codecs/exchangeString';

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
  it('connects to local Factorio 2.1.26, calibrates exchange strings, prescreens, and extracts all 5 Space Age planets', async () => {
    const install = await autoDetectFactorio();
    expect(install.found).toBe(true);
    expect(install.version.startsWith('2.1.')).toBe(true);

    worker = new FactorioWorkerInstance(0);
    await worker.start({
      executablePath: install.executablePath,
      factorioDataPath: install.dataPath,
      baseStagingDir: stagingBase,
      useCustomMods: false,
      customModsPath: ''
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

    // 4. Stage 2 full 5-planet Space Age extraction & spatial analysis
    const surfaces = await worker.stage2Extract({
      seed: 424242,
      mapGenSettingsJson: meta.default_mgs_json,
      planets: ['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'],
      nauvisChunkRadius: 6,
      offworldChunkRadius: 6
    });

    expect(Object.keys(surfaces)).toEqual(
      expect.arrayContaining(['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'])
    );
    expect(surfaces.nauvis.tiles.length).toBe(surfaces.nauvis.width * surfaces.nauvis.height);
    expect(surfaces.vulcanus.territories?.length).toBeGreaterThan(0);

    const analyzed = analyzeAllExtractedSurfaces(surfaces);
    expect(analyzed.metrics.nauvis_land_ratio).toBeGreaterThan(0.05);
    expect(analyzed.metrics.nauvis_iron_dist).toBeLessThan(250);
    expect(analyzed.metrics.vulcanus_safe_area).toBeGreaterThan(0);
    expect(analyzed.metrics.fulgora_max_island).toBeGreaterThan(0);
    expect(analyzed.metrics.gleba_marsh_dist).toBeGreaterThan(0);
    expect(analyzed.metrics.aquilo_snow_area).toBeGreaterThan(0);
  }, 60000);
});
