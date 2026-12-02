import { describe, expect, it } from 'vitest';
import { TileCategory, type SurfaceTileGrid } from '../src/shared/types/telemetry';
import { BUILTIN_ARCHETYPES } from '../src/shared/scoring/archetypes';
import { scoreSeed } from '../src/shared/scoring/evaluator';
import { analyzeOreMixingAndTrees, clusterResourcesDetailed } from '../src/main/spatial/clustering';
import { solveMinCutChoke } from '../src/main/spatial/minCutChoke';
import {
  analyzeAquiloSurface,
  analyzeFulgoraSurface,
  analyzeGlebaSurface
} from '../src/main/spatial/planetAnalyzers';
import type { WorkerExtractedSurface } from '../src/main/factorio/workerInstance';

function createBlankGrid(
  size: number,
  scale: number,
  fillCategory: TileCategory
): { grid: SurfaceTileGrid; passable: Uint8Array } {
  const tiles = new Uint8Array(size * size);
  const passable = new Uint8Array(size * size);
  if (fillCategory === TileCategory.BuildableLand) {
    passable.fill(1);
  }
  const half = (size * scale) / 2;
  return {
    grid: {
      surfaceName: 'nauvis',
      width: size,
      height: size,
      scale,
      originX: -half,
      originY: -half,
      palette: ['tile-0', 'tile-1'],
      paletteColors: [90, 90, 60, 20, 40, 80],
      paletteCategories: [fillCategory, TileCategory.WaterOrLava],
      tiles
    },
    passable
  };
}

describe('Spatial Graph & Multi-Planet Analyzers', () => {
  it('computes 0 wall tiles for an enclosed spawn island', () => {
    const size = 80;
    const { grid, passable } = createBlankGrid(size, 2, TileCategory.WaterOrLava);
    // Carve a central island radius 32 cells (64 world tiles)
    const c = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (Math.hypot(x - c, y - c) <= 30) {
          passable[y * size + x] = 1;
        }
      }
    }
    const choke = solveMinCutChoke(grid, passable, 40);
    expect(choke.totalWallTiles).toBe(0);
    expect(choke.chokeCount).toBe(0);
    expect(choke.enclosureRatio).toBe(1);
  });

  it('computes exact dual-bridge min-cut wall length', () => {
    const size = 80;
    const scale = 2;
    const { grid, passable } = createBlankGrid(size, scale, TileCategory.BuildableLand);
    const c = size / 2;
    // Build a vertical water moat at x = c + 22, leaving two bridges: 3 cells wide (6 tiles) and 4 cells wide (8 tiles)
    for (let y = 0; y < size; y++) {
      const bridge1 = y >= 15 && y < 18; // 3 cells = 6 tiles
      const bridge2 = y >= 55 && y < 59; // 4 cells = 8 tiles
      if (!bridge1 && !bridge2) {
        passable[y * size + (c + 22)] = 0;
      }
    }
    // Block top/bottom/left 2-cell rim exits so only right moat exits to rim
    for (let i = 0; i < size; i++) {
      for (let b = 0; b < 2; b++) {
        passable[b * size + i] = 0;
        passable[(size - 1 - b) * size + i] = 0;
        passable[i * size + b] = 0;
      }
    }

    const choke = solveMinCutChoke(grid, passable, 36);
    expect(choke.totalWallTiles).toBe(14); // (3 + 4) cells * 2 tiles/cell = 14 wall tiles
    expect(choke.chokeCount).toBe(2);
    expect(choke.segments.length).toBeGreaterThanOrEqual(2);
  });

  it('connects Fulgora islands over shallow oil and <=16-tile deep oil gaps', () => {
    const size = 60;
    const scale = 2;
    const tiles = new Array<number>(size * size).fill(2); // deep ocean default
    const setRect = (x0: number, y0: number, w: number, h: number, pid: number) => {
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) {
          tiles[y * size + x] = pid;
        }
      }
    };
    // Island 1 around spawn (center 30,30)
    setRect(24, 24, 12, 12, 0);
    // Island 2 separated by 6 cells (12 tiles <= 16) of deep oil on the right
    setRect(42, 24, 10, 12, 0);
    // Island 3 separated by 12 cells (24 tiles > 16) of deep oil on the left (unreachable)
    setRect(2, 24, 10, 12, 0);

    const raw: WorkerExtractedSurface = {
      surface_name: 'fulgora',
      width: size,
      height: size,
      scale,
      origin_x: -60,
      origin_y: -60,
      palette: ['fulgoran-dust', 'oil-ocean-shallow', 'oil-ocean-deep'],
      palette_colors: [80, 60, 70, 50, 40, 60, 20, 15, 25],
      palette_categories: [
        TileCategory.BuildableLand,
        TileCategory.ShallowRailOcean,
        TileCategory.DeepOcean
      ],
      tiles,
      resources: [
        { name: 'scrap', x: 0, y: 0, amount: 500000 },
        { name: 'scrap', x: 34, y: 0, amount: 400000 },
        { name: 'scrap', x: -46, y: 0, amount: 900000 }
      ],
      enemies: [],
      cliffs: [],
      landmarks: [{ name: 'fulgoran-ruin-vault', x: 32, y: 0 }]
    };

    const res = analyzeFulgoraSurface(raw);
    expect(res.metrics.fulgora_max_island).toBe(144 * 4);
    expect(res.metrics.fulgora_rail_area).toBe((144 + 120) * 4);
    expect(res.metrics.fulgora_vault_count).toBe(1);
    expect(res.metrics.fulgora_scrap_total).toBe(900);
    expect(res.preview.overlay.railLinks?.length).toBe(1);
  });

  it('computes Gleba Yumako-Jellynut corridor and Aquilo tri-fluid span', () => {
    const size = 60;
    const scale = 2;
    const tiles = new Array<number>(size * size).fill(0); // dry land
    tiles[30 * size + 15] = 1; // Yumako at (-30, 0)
    tiles[30 * size + 45] = 2; // Jellynut at (+30, 0)

    const glebaRaw: WorkerExtractedSurface = {
      surface_name: 'gleba',
      width: size,
      height: size,
      scale,
      origin_x: -60,
      origin_y: -60,
      palette: ['midland-turquoise-bark', 'natural-yumako-soil', 'natural-jellynut-soil'],
      palette_colors: [60, 90, 70, 140, 120, 40, 110, 60, 120],
      palette_categories: [
        TileCategory.BuildableLand,
        TileCategory.FertileYumako,
        TileCategory.FertileJellynut
      ],
      tiles,
      resources: [{ name: 'stone', x: 0, y: 30, amount: 50000 }],
      enemies: [{ name: 'gleba-spawner', x: 0, y: -120 }],
      cliffs: [],
      landmarks: [],
      total_pollution_abs: 0
    };

    const gRes = analyzeGlebaSurface(glebaRaw);
    expect(gRes.metrics.gleba_marsh_dist).toBe(60);
    expect(gRes.metrics.gleba_dry_ratio).toBeGreaterThan(0.95);
    expect(gRes.metrics.gleba_egg_clearance).toBe(120);

    const aqTiles = new Array<number>(size * size).fill(0);
    const aquiloRaw: WorkerExtractedSurface = {
      surface_name: 'aquilo',
      width: size,
      height: size,
      scale,
      origin_x: -60,
      origin_y: -60,
      palette: ['snow-flat'],
      palette_colors: [210, 220, 230],
      palette_categories: [TileCategory.SnowNeedsConcrete],
      tiles: aqTiles,
      resources: [
        { name: 'crude-oil', x: 40, y: 0, amount: 300000 },
        { name: 'lithium-brine', x: 40, y: 30, amount: 50000 },
        { name: 'fluorine-vent', x: -20, y: 0, amount: 100000 }
      ],
      enemies: [],
      cliffs: [],
      landmarks: [],
      total_pollution_abs: 0
    };
    const aRes = analyzeAquiloSurface(aquiloRaw);
    // MST: (0,0)->(-20,0)=20 + (0,0)->(40,0)=40 + (40,0)->(40,30)=30 => 90
    expect(aRes.metrics.aquilo_fluid_span).toBe(90);
  });

  it('detects touching/mixed ore patches, tree obstruction, and penalizes score', () => {
    const resources = [
      // Iron patch around (40, 0)
      { name: 'iron-ore', x: 40.5, y: 0.5, amount: 1000 },
      { name: 'iron-ore', x: 41.5, y: 0.5, amount: 1000 },
      { name: 'iron-ore', x: 42.5, y: 0.5, amount: 1000 },
      // Touching stone patch 1 tile away
      { name: 'stone', x: 43.5, y: 0.5, amount: 800 },
      { name: 'stone', x: 44.5, y: 0.5, amount: 800 },
      // Separated copper patch far away
      { name: 'copper-ore', x: -50.5, y: 0.5, amount: 1000 }
    ];
    // Trees sitting right on top of the iron patch
    const starterTrees = [40, 0, 41, 1];
    const { clusters, clusterMembersById } = clusterResourcesDetailed(resources, [], 16);
    const quality = analyzeOreMixingAndTrees(resources, clusters, clusterMembersById, starterTrees);

    expect(quality.mixedOreTiles).toBeGreaterThanOrEqual(3);
    expect(quality.touchingOrePairs).toContain('iron-ore ↔ stone');
    expect(quality.starterOreTreeCoverage).toBeGreaterThan(0.5);

    // Verify clean vs penalized scoring
    const baseMetrics = {
      nauvis_enclosure: 0.5,
      nauvis_wall_tiles: 100,
      nauvis_land_ratio: 0.85,
      nauvis_cliff_count: 10,
      nauvis_pollution_abs: 15,
      nauvis_oil_yield_pct: 1500,
      nauvis_oil_dist: 180,
      nauvis_oil_nest_margin: 120,
      nauvis_iron_dist: 40,
      nauvis_copper_dist: 50,
      nauvis_coal_dist: 50,
      nauvis_stone_dist: 45,
      nauvis_secondary_ore_margin: 90,
      nauvis_ore_tree_coverage: 0,
      nauvis_mixed_ore_tiles: 0,
      vulcanus_safe_area: 20000,
      vulcanus_coal_dist: 90,
      vulcanus_calcite_dist: 90,
      vulcanus_acid_dist: 90,
      vulcanus_acid_yield_pct: 1500,
      vulcanus_triad_dist: 110,
      vulcanus_tungsten_dist: 150,
      vulcanus_tungsten_tier: 1,
      fulgora_max_island: 10000,
      fulgora_rail_area: 20000,
      fulgora_vault_count: 3,
      fulgora_scrap_total: 1000,
      gleba_marsh_dist: 100,
      gleba_spawn_to_marsh: 100,
      gleba_dry_ratio: 0.6,
      gleba_stone_dist: 90,
      gleba_egg_clearance: 150,
      aquilo_snow_area: 9000,
      aquilo_starter_density: 0.35,
      aquilo_fluid_span: 200
    };

    const cleanScore = scoreSeed(baseMetrics, BUILTIN_ARCHETYPES[0]);
    const penalizedScore = scoreSeed(
      {
        ...baseMetrics,
        nauvis_ore_tree_coverage: quality.starterOreTreeCoverage,
        nauvis_mixed_ore_tiles: quality.mixedOreTiles
      },
      BUILTIN_ARCHETYPES[0]
    );
    expect(penalizedScore.compositeScore).toBeLessThan(cleanScore.compositeScore - 5);
  });
});
