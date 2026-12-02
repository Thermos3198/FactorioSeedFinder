import {
  TileCategory,
  type PlanetAnalyticalOverlay,
  type ResourceCluster,
  type SurfacePreviewData
} from '../../shared/types/telemetry';
import type { WorkerExtractedSurface } from '../factorio/workerInstance';
import {
  bfsFloodFill,
  buildTileGridFromWorker,
  clusterResources,
  findNearestWalkableCell,
  getCategoryAtCell,
  isWalkableCategory,
  worldToGrid
} from './clustering';
import { solveMinCutChoke } from './minCutChoke';

export interface NauvisAnalysisResult {
  preview: SurfacePreviewData;
  metrics: {
    nauvis_enclosure: number;
    nauvis_wall_tiles: number;
    nauvis_land_ratio: number;
    nauvis_cliff_count: number;
    nauvis_pollution_abs: number;
    nauvis_oil_yield_pct: number;
    nauvis_oil_dist: number;
    nauvis_oil_nest_margin: number;
    nauvis_iron_dist: number;
    nauvis_copper_dist: number;
    nauvis_coal_dist: number;
    nauvis_stone_dist: number;
    nauvis_secondary_ore_margin: number;
  };
}

export function analyzeNauvisSurface(raw: WorkerExtractedSurface): NauvisAnalysisResult {
  const resources = Array.isArray(raw.resources) ? raw.resources : [];
  const enemies = Array.isArray(raw.enemies) ? raw.enemies : [];
  const cliffs = Array.isArray(raw.cliffs) ? raw.cliffs : [];
  const landmarks = Array.isArray(raw.landmarks) ? raw.landmarks : [];
  const pollutionChunksRaw = Array.isArray(raw.pollution_chunks) ? raw.pollution_chunks : [];

  const grid = buildTileGridFromWorker(raw);
  const { width, height } = grid;
  const totalCells = width * height;

  // Build passable mask (walkable land minus cliff cells)
  const walkableOnly = new Uint8Array(totalCells);
  let walkableCount = 0;
  for (let i = 0; i < totalCells; i++) {
    const cat = getCategoryAtCell(grid, i);
    if (isWalkableCategory(cat)) {
      walkableOnly[i] = 1;
      walkableCount++;
    }
  }

  const passable = new Uint8Array(walkableOnly);
  for (const cliff of cliffs) {
    const [gx, gy] = worldToGrid(grid, cliff.x, cliff.y);
    // Mark cliff center cell impassable for choke wall calculation
    passable[gy * width + gx] = 0;
  }

  // Ensure connected flood fill from spawn
  const [sx, sy] = worldToGrid(grid, 0, 0);
  const spawnCell = findNearestWalkableCell(passable, width, height, sx, sy, 28);
  const connected = spawnCell >= 0 ? bfsFloodFill(passable, width, height, [spawnCell]) : { mask: passable, count: walkableCount };

  const choke = solveMinCutChoke(grid, connected.mask, 52);

  // Cluster resources and evaluate 2.1 enemy clearances
  const clusters = clusterResources(resources, enemies, 16);

  const findBest = (type: string): ResourceCluster | undefined =>
    clusters.find((c) => c.type === type);

  const oilClusters = clusters.filter((c) => c.type === 'crude-oil');
  const starterOil = oilClusters[0];
  const bestNearbyOil = oilClusters.slice(0, 3).sort((a, b) => (b.yieldPct ?? 0) - (a.yieldPct ?? 0))[0] ?? starterOil;

  const ironClusters = clusters.filter((c) => c.type === 'iron-ore');
  const copperClusters = clusters.filter((c) => c.type === 'copper-ore');
  const secondaryIron = ironClusters[1] ?? ironClusters[0];
  const secondaryCopper = copperClusters[1] ?? copperClusters[0];
  const secondaryMargin = Math.min(
    secondaryIron?.nearestEnemyDist ?? 200,
    secondaryCopper?.nearestEnemyDist ?? 200
  );

  const overlay: PlanetAnalyticalOverlay = {
    choke,
    pollutionChunks: pollutionChunksRaw.map((c) => ({
      cx: c.cx,
      cy: c.cy,
      absorptionPerSec: Math.round(c.absorption * 100) / 100
    }))
  };

  // Also ensure water/cliff barrier ratio vs raw land ratio
  const landRatio = totalCells > 0 ? walkableCount / totalCells : 0;

  return {
    preview: {
      surfaceName: 'nauvis',
      grid,
      clusters,
      enemies,
      cliffs,
      landmarks,
      overlay
    },
    metrics: {
      nauvis_enclosure: choke.enclosureRatio,
      nauvis_wall_tiles: choke.totalWallTiles,
      nauvis_land_ratio: Math.round(landRatio * 1000) / 1000,
      nauvis_cliff_count: cliffs.length,
      nauvis_pollution_abs: Math.round((raw.total_pollution_abs ?? 0) * 10) / 10,
      nauvis_oil_yield_pct: bestNearbyOil?.yieldPct ?? 0,
      nauvis_oil_dist: starterOil?.minDistFromSpawn ?? 600,
      nauvis_oil_nest_margin: starterOil?.nearestEnemyDist ?? 300,
      nauvis_iron_dist: findBest('iron-ore')?.minDistFromSpawn ?? 300,
      nauvis_copper_dist: findBest('copper-ore')?.minDistFromSpawn ?? 300,
      nauvis_coal_dist: findBest('coal')?.minDistFromSpawn ?? 300,
      nauvis_stone_dist: findBest('stone')?.minDistFromSpawn ?? 300,
      nauvis_secondary_ore_margin: Math.round(secondaryMargin * 10) / 10
    }
  };
}
