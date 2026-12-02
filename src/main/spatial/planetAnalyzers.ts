import {
  TileCategory,
  type DemolisherTier,
  type PlanetAnalyticalOverlay,
  type PlanetId,
  type RailBridgeLink,
  type SeedMetrics,
  type SurfacePreviewData,
  type TerritoryPolygon
} from '../../shared/types/telemetry';
import type { WorkerExtractedSurface } from '../factorio/workerInstance';
import {
  bfsFloodFill,
  buildTileGridFromWorker,
  clusterResources,
  findNearestWalkableCell,
  getCategoryAtCell,
  gridToWorldCenter,
  isWalkableCategory,
  unpackWorkerResources,
  worldToGrid
} from './clustering';
import { analyzeNauvisSurface } from './nauvisAnalyzer';

function parseDemolisherTier(unitName: string): { tier: DemolisherTier; rank: number } {
  if (unitName.includes('big')) return { tier: 'big', rank: 3 };
  if (unitName.includes('medium')) return { tier: 'medium', rank: 2 };
  if (unitName.includes('small')) return { tier: 'small', rank: 1 };
  return { tier: 'none', rank: 0 };
}

export function analyzeVulcanusSurface(raw: WorkerExtractedSurface) {
  const grid = buildTileGridFromWorker(raw);
  const { width, height, scale } = grid;
  const totalCells = width * height;

  const territories: TerritoryPolygon[] = [];
  const chunkTierMap = new Map<string, { tier: DemolisherTier; rank: number }>();

  for (const t of raw.territories ?? []) {
    const parsed = parseDemolisherTier(t.unit_name);
    let sx = 0;
    let sy = 0;
    for (const [cx, cy] of t.chunks) {
      chunkTierMap.set(`${cx},${cy}`, parsed);
      sx += (cx + 0.5) * 32;
      sy += (cy + 0.5) * 32;
    }
    const n = Math.max(1, t.chunks.length);
    territories.push({
      id: t.id,
      tier: parsed.tier,
      unitName: t.unit_name,
      chunks: t.chunks,
      centerX: sx / n,
      centerY: sy / n
    });
  }

  // Safe walkable mask = walkable volcanic tile, no cliff, and not inside a Demolisher territory
  const safeWalkable = new Uint8Array(totalCells);
  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const idx = gy * width + gx;
      const cat = getCategoryAtCell(grid, idx);
      if (!isWalkableCategory(cat)) continue;
      const [wx, wy] = gridToWorldCenter(grid, gx, gy);
      const cx = Math.floor(wx / 32);
      const cy = Math.floor(wy / 32);
      if (!chunkTierMap.has(`${cx},${cy}`)) {
        safeWalkable[idx] = 1;
      }
    }
  }
  for (const cliff of raw.cliffs) {
    const [gx, gy] = worldToGrid(grid, cliff.x, cliff.y);
    safeWalkable[gy * width + gx] = 0;
  }

  const [sx, sy] = worldToGrid(grid, 0, 0);
  const spawnCell = findNearestWalkableCell(safeWalkable, width, height, sx, sy, 20);
  const safeFill = spawnCell >= 0
    ? bfsFloodFill(safeWalkable, width, height, [spawnCell])
    : { mask: new Uint8Array(totalCells), count: 0 };

  const unpacked = unpackWorkerResources(raw);
  const clusters = clusterResources(unpacked.flatList, [], 16);
  for (const c of clusters) {
    const cx = Math.floor(c.centerX / 32);
    const cy = Math.floor(c.centerY / 32);
    c.territoryTier = chunkTierMap.get(`${cx},${cy}`)?.tier ?? 'none';
  }

  const safeClusterDist = (type: string): number => {
    const safeMatch = clusters.find((c) => c.type === type && c.territoryTier === 'none');
    if (safeMatch) return safeMatch.minDistFromSpawn;
    const anyMatch = clusters.find((c) => c.type === type);
    return anyMatch ? anyMatch.minDistFromSpawn + 120 : 400;
  };

  const safeAcid =
    clusters.find((c) => c.type === 'sulfuric-acid-geyser' && c.territoryTier === 'none') ??
    clusters.find((c) => c.type === 'sulfuric-acid-geyser');
  const tungsten = clusters.find((c) => c.type === 'tungsten-ore');
  const tungstenRank = tungsten?.territoryTier ? parseDemolisherTier(tungsten.territoryTier).rank : 3;

  const coalDist = safeClusterDist('coal');
  const calciteDist = safeClusterDist('calcite');
  const acidDist = safeClusterDist('sulfuric-acid-geyser');

  const overlay: PlanetAnalyticalOverlay = {
    safePlateauMask: safeFill.mask,
    territories
  };

  return {
    preview: {
      surfaceName: 'vulcanus' as PlanetId,
      grid,
      clusters,
      resourcePalette: unpacked.resourcePalette,
      resourceTiles: unpacked.resourceTiles,
      enemies: raw.enemies,
      cliffs: raw.cliffs,
      landmarks: raw.landmarks,
      overlay
    },
    metrics: {
      vulcanus_safe_area: safeFill.count * scale * scale,
      vulcanus_coal_dist: coalDist,
      vulcanus_calcite_dist: calciteDist,
      vulcanus_acid_dist: acidDist,
      vulcanus_acid_yield_pct: safeAcid?.yieldPct ?? 0,
      vulcanus_triad_dist: Math.max(coalDist, calciteDist, acidDist),
      vulcanus_tungsten_dist: tungsten?.minDistFromSpawn ?? 400,
      vulcanus_tungsten_tier: tungstenRank
    }
  };
}

export function analyzeFulgoraSurface(raw: WorkerExtractedSurface) {
  const grid = buildTileGridFromWorker(raw);
  const { width, height, scale } = grid;
  const totalCells = width * height;

  // Label contiguous Fulgoran buildable islands
  const islandLabels = new Int32Array(totalCells);
  const islandAreas: number[] = [0]; // 1-based island IDs
  const islandCenters: Array<{ sumX: number; sumY: number; count: number }> = [{ sumX: 0, sumY: 0, count: 0 }];
  const queue = new Int32Array(totalCells);

  const isLand = (idx: number): boolean => isWalkableCategory(getCategoryAtCell(grid, idx));

  for (let i = 0; i < totalCells; i++) {
    if (!isLand(i) || islandLabels[i] !== 0) continue;
    const id = islandAreas.length;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    islandLabels[i] = id;
    let sumX = 0;
    let sumY = 0;

    while (qh < qt) {
      const cur = queue[qh++];
      const cx = cur % width;
      const cy = Math.floor(cur / width);
      sumX += cx;
      sumY += cy;
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx < width - 1 ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy < height - 1 ? cur + width : -1
      ];
      for (const nxt of nbs) {
        if (nxt >= 0 && isLand(nxt) && islandLabels[nxt] === 0) {
          islandLabels[nxt] = id;
          queue[qt++] = nxt;
        }
      }
    }

    islandAreas.push(qt * scale * scale);
    islandCenters.push({ sumX, sumY, count: qt });
  }

  // Union-Find connecting islands via:
  // 1) oil-ocean-shallow (supports elevated rail poles anywhere)
  // 2) <= 16 tiles of oil-ocean-deep (max elevated rail unsupported span across deep oil)
  const islandCount = islandAreas.length;
  const parent = new Int32Array(islandCount);
  for (let i = 0; i < islandCount; i++) parent[i] = i;
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Flood shallow ocean + land together to bridge shallow-connected islands
  const shallowOrLandLabels = new Int32Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    if (shallowOrLandLabels[i] !== 0) continue;
    const cat = getCategoryAtCell(grid, i);
    if (!isWalkableCategory(cat) && cat !== TileCategory.ShallowRailOcean) continue;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    shallowOrLandLabels[i] = 1;
    let firstIsland = islandLabels[i];

    while (qh < qt) {
      const cur = queue[qh++];
      if (islandLabels[cur] > 0) {
        if (firstIsland === 0) firstIsland = islandLabels[cur];
        else unite(firstIsland, islandLabels[cur]);
      }
      const cx = cur % width;
      const cy = Math.floor(cur / width);
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx < width - 1 ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy < height - 1 ? cur + width : -1
      ];
      for (const nxt of nbs) {
        if (nxt >= 0 && shallowOrLandLabels[nxt] === 0) {
          const nCat = getCategoryAtCell(grid, nxt);
          if (isWalkableCategory(nCat) || nCat === TileCategory.ShallowRailOcean) {
            shallowOrLandLabels[nxt] = 1;
            queue[qt++] = nxt;
          }
        }
      }
    }
  }

  // Scan horizontal & vertical deep-oil gaps <= 16 world tiles
  const maxDeepGapCells = Math.floor(16 / scale);
  const railLinks: RailBridgeLink[] = [];
  const recordedPairs = new Set<string>();

  const scanLine = (isHorizontal: boolean) => {
    const outer = isHorizontal ? height : width;
    const inner = isHorizontal ? width : height;
    for (let o = 0; o < outer; o++) {
      let lastIsland = 0;
      let lastPos = -1;
      for (let k = 0; k < inner; k++) {
        const gx = isHorizontal ? k : o;
        const gy = isHorizontal ? o : k;
        const idx = gy * width + gx;
        const isl = islandLabels[idx];
        if (isl > 0) {
          if (lastIsland > 0 && lastIsland !== isl && k - lastPos - 1 <= maxDeepGapCells) {
            const a = Math.min(lastIsland, isl);
            const b = Math.max(lastIsland, isl);
            if (find(a) !== find(b)) {
              unite(a, b);
              const pairKey = `${a}-${b}`;
              if (!recordedPairs.has(pairKey)) {
                recordedPairs.add(pairKey);
                const [x1, y1] = isHorizontal
                  ? gridToWorldCenter(grid, lastPos, o)
                  : gridToWorldCenter(grid, o, lastPos);
                const [x2, y2] = gridToWorldCenter(grid, gx, gy);
                railLinks.push({
                  fromX: x1,
                  fromY: y1,
                  toX: x2,
                  toY: y2,
                  gapTiles: (k - lastPos - 1) * scale,
                  isDeepOceanGap: true
                });
              }
            }
          }
          lastIsland = isl;
          lastPos = k;
        }
      }
    }
  };
  scanLine(true);
  scanLine(false);

  const [sx, sy] = worldToGrid(grid, 0, 0);
  const spawnIdx = findNearestWalkableCell(
    Uint8Array.from({ length: totalCells }, (_, i) => (islandLabels[i] > 0 ? 1 : 0)),
    width,
    height,
    sx,
    sy,
    30
  );
  const spawnIslandId = spawnIdx >= 0 ? islandLabels[spawnIdx] : 0;
  const spawnRoot = spawnIslandId > 0 ? find(spawnIslandId) : -1;

  let maxIslandArea = 0;
  let totalRailArea = 0;
  const fulgoraRailMask = new Uint8Array(totalCells);

  for (let id = 1; id < islandCount; id++) {
    if (spawnRoot === -1 || find(id) === spawnRoot) {
      totalRailArea += islandAreas[id];
      if (islandAreas[id] > maxIslandArea) maxIslandArea = islandAreas[id];
    }
  }
  for (let i = 0; i < totalCells; i++) {
    const id = islandLabels[i];
    if (id > 0 && (spawnRoot === -1 || find(id) === spawnRoot)) {
      fulgoraRailMask[i] = 1;
    }
  }

  const unpacked = unpackWorkerResources(raw);
  const clusters = clusterResources(unpacked.flatList, [], 16);
  let reachableScrap = 0;
  for (const c of clusters) {
    if (c.type !== 'scrap') continue;
    const [gx, gy] = worldToGrid(grid, c.centerX, c.centerY);
    const id = islandLabels[gy * width + gx];
    if (id === 0 || spawnRoot === -1 || find(id) === spawnRoot) {
      reachableScrap += c.totalAmount;
    }
  }

  let vaultCount = 0;
  for (const lm of raw.landmarks) {
    if (lm.name === 'fulgoran-ruin-vault') {
      const [gx, gy] = worldToGrid(grid, lm.x, lm.y);
      const id = islandLabels[gy * width + gx];
      if (id === 0 || spawnRoot === -1 || find(id) === spawnRoot) {
        vaultCount++;
      }
    }
  }

  return {
    preview: {
      surfaceName: 'fulgora' as PlanetId,
      grid,
      clusters,
      resourcePalette: unpacked.resourcePalette,
      resourceTiles: unpacked.resourceTiles,
      enemies: raw.enemies,
      cliffs: raw.cliffs,
      landmarks: raw.landmarks,
      overlay: {
        fulgoraRailMask,
        railLinks
      }
    },
    metrics: {
      fulgora_max_island: maxIslandArea,
      fulgora_rail_area: totalRailArea,
      fulgora_vault_count: vaultCount,
      fulgora_scrap_total: Math.round(reachableScrap / 1000)
    }
  };
}

export function analyzeGlebaSurface(raw: WorkerExtractedSurface) {
  const grid = buildTileGridFromWorker(raw);
  const { width, height, scale } = grid;
  const totalCells = width * height;

  const yumakoPts: Array<[number, number]> = [];
  const jellynutPts: Array<[number, number]> = [];

  // Sample fertile soils directly from grid
  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const cat = getCategoryAtCell(grid, gy * width + gx);
      if (cat === TileCategory.FertileYumako) {
        yumakoPts.push(gridToWorldCenter(grid, gx, gy));
      } else if (cat === TileCategory.FertileJellynut) {
        jellynutPts.push(gridToWorldCenter(grid, gx, gy));
      }
    }
  }

  // Fallback to yumako-tree / jellystem landmarks if soils are sparse
  for (const lm of raw.landmarks) {
    if (lm.name === 'yumako-tree') yumakoPts.push([lm.x, lm.y]);
    else if (lm.name === 'jellystem') jellynutPts.push([lm.x, lm.y]);
  }

  let bestCost = Infinity;
  let bestDist = 350;
  let bestSpawnToMid = 300;
  let bestY: [number, number] = [-100, 0];
  let bestJ: [number, number] = [100, 0];

  // Subsample if massive
  const yStep = Math.max(1, Math.floor(yumakoPts.length / 80));
  const jStep = Math.max(1, Math.floor(jellynutPts.length / 80));

  for (let yi = 0; yi < yumakoPts.length; yi += yStep) {
    const [yx, yy] = yumakoPts[yi];
    for (let ji = 0; ji < jellynutPts.length; ji += jStep) {
      const [jx, jy] = jellynutPts[ji];
      const d = Math.hypot(jx - yx, jy - yy);
      const midDist = Math.hypot((yx + jx) / 2, (yy + jy) / 2);
      const cost = d + 0.55 * midDist;
      if (cost < bestCost) {
        bestCost = cost;
        bestDist = d;
        bestSpawnToMid = midDist;
        bestY = [yx, yy];
        bestJ = [jx, jy];
      }
    }
  }

  // Measure dry landfill-free buildable ratio in a corridor around midpoint
  const midX = (bestY[0] + bestJ[0]) / 2;
  const midY = (bestY[1] + bestJ[1]) / 2;
  let corridorCells = 0;
  let dryCells = 0;
  const halfCorridor = 48;
  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const [wx, wy] = gridToWorldCenter(grid, gx, gy);
      if (Math.abs(wx - midX) <= halfCorridor && Math.abs(wy - midY) <= halfCorridor) {
        corridorCells++;
        if (getCategoryAtCell(grid, gy * width + gx) === TileCategory.BuildableLand) {
          dryCells++;
        }
      }
    }
  }
  const corridorDryRatio = corridorCells > 0 ? dryCells / corridorCells : 0;

  const unpacked = unpackWorkerResources(raw);
  const clusters = clusterResources(unpacked.flatList, raw.enemies, 16);
  const stone = clusters.find((c) => c.type === 'stone');

  let eggClearance = 350;
  for (const e of raw.enemies) {
    const dSpawn = Math.hypot(e.x, e.y);
    const dMid = Math.hypot(e.x - midX, e.y - midY);
    eggClearance = Math.min(eggClearance, dSpawn, dMid);
  }

  return {
    preview: {
      surfaceName: 'gleba' as PlanetId,
      grid,
      clusters,
      resourcePalette: unpacked.resourcePalette,
      resourceTiles: unpacked.resourceTiles,
      enemies: raw.enemies,
      cliffs: raw.cliffs,
      landmarks: raw.landmarks,
      overlay: {
        glebaPath: {
          yumakoX: Math.round(bestY[0]),
          yumakoY: Math.round(bestY[1]),
          jellynutX: Math.round(bestJ[0]),
          jellynutY: Math.round(bestJ[1]),
          corridorDryRatio: Math.round(corridorDryRatio * 1000) / 1000
        }
      }
    },
    metrics: {
      gleba_marsh_dist: Math.round(bestDist * 10) / 10,
      gleba_spawn_to_marsh: Math.round(bestSpawnToMid * 10) / 10,
      gleba_dry_ratio: Math.round(corridorDryRatio * 1000) / 1000,
      gleba_stone_dist: stone?.minDistFromSpawn ?? 350,
      gleba_egg_clearance: Math.round(eggClearance * 10) / 10
    }
  };
}

export function analyzeAquiloSurface(raw: WorkerExtractedSurface) {
  const grid = buildTileGridFromWorker(raw);
  const { width, height, scale } = grid;

  let snowOuter = 0;
  let snowInner = 0;
  let innerTotal = 0;
  const rInnerSq = 96 * 96;
  const rOuterSq = 192 * 192;

  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const [wx, wy] = gridToWorldCenter(grid, gx, gy);
      const dSq = wx * wx + wy * wy;
      const isSnow = getCategoryAtCell(grid, gy * width + gx) === TileCategory.SnowNeedsConcrete;
      if (dSq <= rOuterSq && isSnow) snowOuter++;
      if (dSq <= rInnerSq) {
        innerTotal++;
        if (isSnow) snowInner++;
      }
    }
  }

  const unpacked = unpackWorkerResources(raw);
  const clusters = clusterResources(unpacked.flatList, [], 16);
  const oil = clusters.find((c) => c.type === 'crude-oil');
  const brine = clusters.find((c) => c.type === 'lithium-brine');
  const fluorine = clusters.find((c) => c.type === 'fluorine-vent');

  // Approximate Minimum Spanning Tree over {spawn, oil, brine, fluorine}
  const nodes: Array<{ x: number; y: number; name: string }> = [{ x: 0, y: 0, name: 'spawn' }];
  if (oil) nodes.push({ x: oil.centerX, y: oil.centerY, name: 'crude-oil' });
  if (brine) nodes.push({ x: brine.centerX, y: brine.centerY, name: 'lithium-brine' });
  if (fluorine) nodes.push({ x: fluorine.centerX, y: fluorine.centerY, name: 'fluorine-vent' });

  const inTree = new Set<number>([0]);
  const links: Array<{ fromX: number; fromY: number; toX: number; toY: number; resource: string }> = [];
  let mstLen = 0;

  while (inTree.size < nodes.length) {
    let bestD = Infinity;
    let bestU = 0;
    let bestV = 0;
    for (const u of inTree) {
      for (let v = 0; v < nodes.length; v++) {
        if (inTree.has(v)) continue;
        const d = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].y - nodes[v].y);
        if (d < bestD) {
          bestD = d;
          bestU = u;
          bestV = v;
        }
      }
    }
    inTree.add(bestV);
    mstLen += bestD;
    links.push({
      fromX: nodes[bestU].x,
      fromY: nodes[bestU].y,
      toX: nodes[bestV].x,
      toY: nodes[bestV].y,
      resource: nodes[bestV].name
    });
  }

  if (nodes.length < 4) {
    mstLen += (4 - nodes.length) * 220;
  }

  return {
    preview: {
      surfaceName: 'aquilo' as PlanetId,
      grid,
      clusters,
      resourcePalette: unpacked.resourcePalette,
      resourceTiles: unpacked.resourceTiles,
      enemies: raw.enemies,
      cliffs: raw.cliffs,
      landmarks: raw.landmarks,
      overlay: { aquiloLinks: links }
    },
    metrics: {
      aquilo_snow_area: snowOuter * scale * scale,
      aquilo_starter_density: innerTotal > 0 ? Math.round((snowInner / innerTotal) * 1000) / 1000 : 0,
      aquilo_fluid_span: Math.round(mstLen * 10) / 10
    }
  };
}

export function analyzeGenericModdedSurface(raw: WorkerExtractedSurface): {
  preview: SurfacePreviewData;
  extraMetrics: Record<string, number>;
} {
  const grid = buildTileGridFromWorker(raw);
  const { width, height, scale } = grid;
  const totalCells = width * height;
  const walkable = new Uint8Array(totalCells);
  let count = 0;
  for (let i = 0; i < totalCells; i++) {
    if (isWalkableCategory(getCategoryAtCell(grid, i))) {
      walkable[i] = 1;
      count++;
    }
  }
  const unpacked = unpackWorkerResources(raw);
  const clusters = clusterResources(unpacked.flatList, raw.enemies, 16);
  const nearestRes = clusters[0]?.minDistFromSpawn ?? 300;
  return {
    preview: {
      surfaceName: raw.surface_name,
      grid,
      clusters,
      resourcePalette: unpacked.resourcePalette,
      resourceTiles: unpacked.resourceTiles,
      enemies: raw.enemies,
      cliffs: raw.cliffs,
      landmarks: raw.landmarks,
      overlay: {}
    },
    extraMetrics: {
      [`${raw.surface_name}_land_area`]: count * scale * scale,
      [`${raw.surface_name}_nearest_resource`]: nearestRes
    }
  };
}

export function analyzeAllExtractedSurfaces(
  surfaces: Record<string, WorkerExtractedSurface>
): {
  metrics: SeedMetrics;
  previews: Record<string, SurfacePreviewData>;
} {
  const arr = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
  const normSurface = (s: WorkerExtractedSurface): WorkerExtractedSurface => ({
    ...s,
    resources: arr(s.resources),
    enemies: arr(s.enemies),
    cliffs: arr(s.cliffs),
    landmarks: arr(s.landmarks),
    pollution_chunks: arr(s.pollution_chunks),
    territories: arr(s.territories)
  });
  const previews: Record<string, SurfacePreviewData> = {};
  const metrics: SeedMetrics = {
    nauvis_enclosure: 0,
    nauvis_wall_tiles: 300,
    nauvis_land_ratio: 0,
    nauvis_cliff_count: 0,
    nauvis_pollution_abs: 0,
    nauvis_oil_yield_pct: 0,
    nauvis_oil_dist: 400,
    nauvis_oil_nest_margin: 150,
    nauvis_iron_dist: 200,
    nauvis_copper_dist: 200,
    nauvis_coal_dist: 200,
    nauvis_stone_dist: 200,
    nauvis_secondary_ore_margin: 150,
    nauvis_ore_tree_coverage: 0,
    nauvis_mixed_ore_tiles: 0,
    vulcanus_safe_area: 0,
    vulcanus_coal_dist: 300,
    vulcanus_calcite_dist: 300,
    vulcanus_acid_dist: 300,
    vulcanus_acid_yield_pct: 0,
    vulcanus_triad_dist: 300,
    vulcanus_tungsten_dist: 300,
    vulcanus_tungsten_tier: 1,
    fulgora_max_island: 0,
    fulgora_rail_area: 0,
    fulgora_vault_count: 0,
    fulgora_scrap_total: 0,
    gleba_marsh_dist: 300,
    gleba_spawn_to_marsh: 300,
    gleba_dry_ratio: 0,
    gleba_stone_dist: 300,
    gleba_egg_clearance: 200,
    aquilo_snow_area: 0,
    aquilo_starter_density: 0,
    aquilo_fluid_span: 400
  };

  for (const [name, rawUnclean] of Object.entries(surfaces)) {
    const raw = normSurface(rawUnclean);
    if (name === 'nauvis') {
      const res = analyzeNauvisSurface(raw);
      Object.assign(metrics, res.metrics);
      previews[name] = res.preview;
    } else if (name === 'vulcanus') {
      const res = analyzeVulcanusSurface(raw);
      Object.assign(metrics, res.metrics);
      previews[name] = res.preview;
    } else if (name === 'fulgora') {
      const res = analyzeFulgoraSurface(raw);
      Object.assign(metrics, res.metrics);
      previews[name] = res.preview;
    } else if (name === 'gleba') {
      const res = analyzeGlebaSurface(raw);
      Object.assign(metrics, res.metrics);
      previews[name] = res.preview;
    } else if (name === 'aquilo') {
      const res = analyzeAquiloSurface(raw);
      Object.assign(metrics, res.metrics);
      previews[name] = res.preview;
    } else {
      const res = analyzeGenericModdedSurface(raw);
      metrics.extraModdedMetrics = {
        ...(metrics.extraModdedMetrics ?? {}),
        ...res.extraMetrics
      };
      previews[name] = res.preview;
    }
  }

  return { metrics, previews };
}
