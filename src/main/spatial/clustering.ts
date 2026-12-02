import { TileCategory, type ResourceCluster, type SurfaceTileGrid } from '../../shared/types/telemetry';
import type { WorkerExtractedSurface } from '../factorio/workerInstance';

const FLUID_RESOURCE_TYPES = new Set([
  'crude-oil',
  'sulfuric-acid-geyser',
  'lithium-brine',
  'fluorine-vent'
]);

const STARTER_SOLID_ORES = new Set(['iron-ore', 'copper-ore', 'coal', 'stone']);

function tileKey(tx: number, ty: number): number {
  return (tx + 4096) * 8192 + (ty + 4096);
}

export function buildTileGridFromWorker(raw: WorkerExtractedSurface): SurfaceTileGrid {
  const total = raw.width * raw.height;
  const tiles = new Uint8Array(total);
  if (raw.tiles_packed) {
    const packed = raw.tiles_packed;
    const len = Math.min(total, packed.length);
    for (let i = 0; i < len; i++) {
      const code = packed.charCodeAt(i);
      tiles[i] = code >= 93 ? code - 49 : code - 48;
    }
  } else if (raw.tiles) {
    const len = Math.min(total, raw.tiles.length);
    for (let i = 0; i < len; i++) {
      tiles[i] = raw.tiles[i] & 0xff;
    }
  }

  let treeTiles: Uint8Array | undefined;
  if (raw.tree_packed) {
    treeTiles = new Uint8Array(total);
    const tp = raw.tree_packed;
    const len = Math.min(total, tp.length);
    for (let i = 0; i < len; i++) {
      const v = tp.charCodeAt(i) - 48;
      treeTiles[i] = v > 0 ? v : 0;
    }
  }

  return {
    surfaceName: raw.surface_name,
    width: raw.width,
    height: raw.height,
    scale: raw.scale,
    originX: raw.origin_x,
    originY: raw.origin_y,
    palette: raw.palette,
    paletteColors: raw.palette_colors,
    paletteCategories: raw.palette_categories,
    tiles,
    treeTiles
  };
}

export interface UnpackedResources {
  flatList: Array<{ name: string; x: number; y: number; amount: number }>;
  resourcePalette: string[];
  resourceTiles: Int16Array;
}

export function unpackWorkerResources(raw: WorkerExtractedSurface): UnpackedResources {
  const flatList: Array<{ name: string; x: number; y: number; amount: number }> = [];
  const resourcePalette: string[] = [];
  const packedTriples: number[] = [];

  if (raw.resources_packed && typeof raw.resources_packed === 'object') {
    for (const [rname, arr] of Object.entries(raw.resources_packed)) {
      if (!Array.isArray(arr) || arr.length === 0) continue;
      const typeIdx = resourcePalette.length;
      resourcePalette.push(rname);
      for (let i = 0; i + 2 < arr.length; i += 3) {
        const x = arr[i];
        const y = arr[i + 1];
        const amount = arr[i + 2];
        flatList.push({ name: rname, x, y, amount });
        packedTriples.push(x, y, typeIdx);
      }
    }
  } else if (Array.isArray(raw.resources)) {
    const typeToIdx = new Map<string, number>();
    for (const r of raw.resources) {
      let typeIdx = typeToIdx.get(r.name);
      if (typeIdx === undefined) {
        typeIdx = resourcePalette.length;
        resourcePalette.push(r.name);
        typeToIdx.set(r.name, typeIdx);
      }
      const rx = Math.floor(r.x);
      const ry = Math.floor(r.y);
      flatList.push({ name: r.name, x: r.x, y: r.y, amount: r.amount ?? 0 });
      packedTriples.push(rx, ry, typeIdx);
    }
  }

  return {
    flatList,
    resourcePalette,
    resourceTiles: Int16Array.from(packedTriples)
  };
}

export function worldToGrid(grid: SurfaceTileGrid, wx: number, wy: number): [number, number] {
  const gx = Math.floor((wx - grid.originX) / grid.scale);
  const gy = Math.floor((wy - grid.originY) / grid.scale);
  return [
    gx < 0 ? 0 : gx >= grid.width ? grid.width - 1 : gx,
    gy < 0 ? 0 : gy >= grid.height ? grid.height - 1 : gy
  ];
}

export function gridToWorldCenter(grid: SurfaceTileGrid, gx: number, gy: number): [number, number] {
  return [
    grid.originX + (gx + 0.5) * grid.scale,
    grid.originY + (gy + 0.5) * grid.scale
  ];
}

export function getCategoryAtCell(grid: SurfaceTileGrid, idx: number): number {
  const pid = grid.tiles[idx];
  return grid.paletteCategories[pid] ?? TileCategory.BuildableLand;
}

export function isWalkableCategory(cat: number): boolean {
  return (
    cat === TileCategory.BuildableLand ||
    cat === TileCategory.WetlandNeedsLandfill ||
    cat === TileCategory.SnowNeedsConcrete ||
    cat === TileCategory.FertileYumako ||
    cat === TileCategory.FertileJellynut
  );
}

export interface ClusteredResourcesResult {
  clusters: ResourceCluster[];
  clusterMembersById: Map<string, Array<{ x: number; y: number }>>;
}

/**
 * O(N) spatial-hash single-linkage clustering for resource entities.
 */
export function clusterResourcesDetailed(
  resources: Array<{ name: string; x: number; y: number; amount?: number }>,
  enemies: Array<{ name: string; x: number; y: number }>,
  linkRadius = 16
): ClusteredResourcesResult {
  const byType = new Map<string, Array<{ x: number; y: number; amount: number }>>();
  for (const r of resources) {
    let list = byType.get(r.name);
    if (!list) {
      list = [];
      byType.set(r.name, list);
    }
    list.push({ x: r.x, y: r.y, amount: r.amount ?? 0 });
  }

  const fluidNormal: Record<string, number> = {
    'crude-oil': 3000,
    'sulfuric-acid-geyser': 3000,
    'lithium-brine': 500,
    'fluorine-vent': 1000
  };

  const r2 = linkRadius * linkRadius;
  const invCell = 1 / Math.max(1, linkRadius);
  const clusters: ResourceCluster[] = [];
  const clusterMembersById = new Map<string, Array<{ x: number; y: number }>>();

  for (const [type, pts] of byType.entries()) {
    const visited = new Uint8Array(pts.length);
    const buckets = new Map<number, number[]>();

    for (let i = 0; i < pts.length; i++) {
      const bx = Math.floor(pts[i].x * invCell);
      const by = Math.floor(pts[i].y * invCell);
      const bk = tileKey(bx, by);
      let arr = buckets.get(bk);
      if (!arr) {
        arr = [];
        buckets.set(bk, arr);
      }
      arr.push(i);
    }

    let clusterIdx = 0;

    for (let i = 0; i < pts.length; i++) {
      if (visited[i]) continue;
      visited[i] = 1;
      const queue = [i];
      let head = 0;

      let sumX = 0;
      let sumY = 0;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let totalAmount = 0;
      let minDistSq = Infinity;
      const members: Array<{ x: number; y: number }> = [];

      while (head < queue.length) {
        const cur = queue[head++];
        const p = pts[cur];
        sumX += p.x;
        sumY += p.y;
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
        totalAmount += p.amount;
        members.push({ x: Math.floor(p.x), y: Math.floor(p.y) });
        const dSq = p.x * p.x + p.y * p.y;
        if (dSq < minDistSq) minDistSq = dSq;

        const bx = Math.floor(p.x * invCell);
        const by = Math.floor(p.y * invCell);

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const bucket = buckets.get(tileKey(bx + dx, by + dy));
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const j = bucket[k];
              if (visited[j]) continue;
              const ddx = pts[j].x - p.x;
              const ddy = pts[j].y - p.y;
              if (ddx * ddx + ddy * ddy <= r2) {
                visited[j] = 1;
                queue.push(j);
              }
            }
          }
        }
      }

      const count = queue.length;
      const centerX = sumX / count;
      const centerY = sumY / count;

      let nearestEnemyDist = 9999;
      for (let e = 0; e < enemies.length; e++) {
        const dx = enemies[e].x - centerX;
        const dy = enemies[e].y - centerY;
        const d = Math.hypot(dx, dy);
        if (d < nearestEnemyDist) nearestEnemyDist = d;
      }

      const id = `${type}#${++clusterIdx}`;
      const divisor = fluidNormal[type];
      clusterMembersById.set(id, members);

      clusters.push({
        id,
        type,
        count,
        totalAmount,
        yieldPct: divisor ? Math.round(totalAmount / divisor) : undefined,
        centerX: Math.round(centerX * 10) / 10,
        centerY: Math.round(centerY * 10) / 10,
        minX: Math.floor(minX),
        minY: Math.floor(minY),
        maxX: Math.ceil(maxX),
        maxY: Math.ceil(maxY),
        minDistFromSpawn: Math.round(Math.sqrt(minDistSq) * 10) / 10,
        nearestEnemyDist: Math.round(nearestEnemyDist * 10) / 10
      });
    }
  }

  clusters.sort((a, b) => a.minDistFromSpawn - b.minDistFromSpawn);
  return { clusters, clusterMembersById };
}

export function clusterResources(
  resources: Array<{ name: string; x: number; y: number; amount?: number }>,
  enemies: Array<{ name: string; x: number; y: number }>,
  linkRadius = 16
): ResourceCluster[] {
  return clusterResourcesDetailed(resources, enemies, linkRadius).clusters;
}

export interface OreQualityAnalysis {
  mixedOreTiles: number;
  mixedOrePoints: Array<{ x: number; y: number }>;
  touchingOrePairs: string[];
  starterOreTreeCoverage: number;
}

/**
 * Checks for touching/overlapping solid ore patches (<= 2 tiles between distinct ore types)
 * and computes tree drill-obstruction across starter Nauvis ore patches.
 */
export function analyzeOreMixingAndTrees(
  resources: Array<{ name: string; x: number; y: number; amount?: number }>,
  clusters: ResourceCluster[],
  clusterMembersById: Map<string, Array<{ x: number; y: number }>>,
  starterTrees: number[] = []
): OreQualityAnalysis {
  // 1. Build integer tile lookup for solid mineable ores
  const solidByTile = new Map<number, { type: string; tx: number; ty: number }>();
  for (const r of resources) {
    if (FLUID_RESOURCE_TYPES.has(r.name)) continue;
    const tx = Math.floor(r.x);
    const ty = Math.floor(r.y);
    solidByTile.set(tileKey(tx, ty), { type: r.name, tx, ty });
  }

  let mixedOreTiles = 0;
  const pairSet = new Set<string>();
  const mixedSeenCells = new Set<number>();
  const mixedOrePoints: Array<{ x: number; y: number }> = [];

  for (const c of clusters) {
    if (FLUID_RESOURCE_TYPES.has(c.type)) continue;
    const members = clusterMembersById.get(c.id);
    if (!members) continue;
    const touchedSet = new Set<string>();

    for (let m = 0; m < members.length; m++) {
      const { x: ox, y: oy } = members[m];
      let isMixedTile = false;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nb = solidByTile.get(tileKey(ox + dx, oy + dy));
          if (nb && nb.type !== c.type) {
            isMixedTile = true;
            touchedSet.add(nb.type);
            const sortedPair = c.type < nb.type ? `${c.type} ↔ ${nb.type}` : `${nb.type} ↔ ${c.type}`;
            pairSet.add(sortedPair);
          }
        }
      }
      if (isMixedTile && Math.hypot(ox, oy) <= 240) {
        mixedOreTiles++;
        const cellK = tileKey(Math.floor(ox / 2), Math.floor(oy / 2));
        if (!mixedSeenCells.has(cellK)) {
          mixedSeenCells.add(cellK);
          mixedOrePoints.push({ x: ox + 0.5, y: oy + 0.5 });
        }
      }
    }

    if (touchedSet.size > 0) {
      c.touchesTypes = Array.from(touchedSet).sort();
    }
  }

  // 2. Starter ore tree obstruction check (5x5 drill/pole clearance around starter patches)
  const treeSet = new Set<number>();
  for (let i = 0; i + 1 < starterTrees.length; i += 2) {
    treeSet.add(tileKey(starterTrees[i], starterTrees[i + 1]));
  }

  let starterTilesTotal = 0;
  let starterTilesBlocked = 0;
  let maxStarterRatio = 0;
  const seenStarterTypes = new Set<string>();

  for (const c of clusters) {
    if (!STARTER_SOLID_ORES.has(c.type) || c.minDistFromSpawn > 200) continue;
    const members = clusterMembersById.get(c.id);
    if (!members || members.length === 0) continue;

    let blocked = 0;
    if (treeSet.size > 0) {
      for (let m = 0; m < members.length; m++) {
        const { x: ox, y: oy } = members[m];
        let hit = false;
        for (let dy = -2; dy <= 2 && !hit; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (treeSet.has(tileKey(ox + dx, oy + dy))) {
              hit = true;
              break;
            }
          }
        }
        if (hit) blocked++;
      }
    }

    const ratio = blocked / members.length;
    c.treeBlockedPct = Math.round(ratio * 100);

    // Track primary starter patch per ore type (first encountered since sorted by minDistFromSpawn)
    if (!seenStarterTypes.has(c.type)) {
      seenStarterTypes.add(c.type);
      starterTilesTotal += members.length;
      starterTilesBlocked += blocked;
      if (ratio > maxStarterRatio) maxStarterRatio = ratio;
    }
  }

  const weightedAvg = starterTilesTotal > 0 ? starterTilesBlocked / starterTilesTotal : 0;
  const starterOreTreeCoverage = Math.min(1, Math.max(weightedAvg, 0.75 * maxStarterRatio));

  return {
    mixedOreTiles,
    mixedOrePoints,
    touchingOrePairs: Array.from(pairSet).sort(),
    starterOreTreeCoverage: Math.round(starterOreTreeCoverage * 1000) / 1000
  };
}

/**
 * Finds the nearest walkable seed cell starting at `(startGx, startGy)` expanding outwards
 * (handles the case where Nauvis's starting pond sits directly on (0,0)).
 */
export function findNearestWalkableCell(
  walkable: Uint8Array,
  width: number,
  height: number,
  startGx: number,
  startGy: number,
  maxRadius = 28
): number {
  const idx0 = startGy * width + startGx;
  if (walkable[idx0]) return idx0;

  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = startGx + dx;
        const y = startGy + dy;
        if (x >= 0 && x < width && y >= 0 && y < height) {
          const idx = y * width + x;
          if (walkable[idx]) return idx;
        }
      }
    }
  }
  return -1;
}

export function bfsFloodFill(
  walkable: Uint8Array,
  width: number,
  height: number,
  seeds: number[]
): { mask: Uint8Array; count: number } {
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  for (const s of seeds) {
    if (s >= 0 && s < walkable.length && walkable[s] && !mask[s]) {
      mask[s] = 1;
      queue[tail++] = s;
    }
  }

  const dirs = [-1, 1, -width, width];
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    for (let d = 0; d < 4; d++) {
      if (d === 0 && cx === 0) continue;
      if (d === 1 && cx === width - 1) continue;
      const nxt = cur + dirs[d];
      if (nxt >= 0 && nxt < walkable.length && walkable[nxt] && !mask[nxt]) {
        mask[nxt] = 1;
        queue[tail++] = nxt;
      }
    }
  }

  return { mask, count: tail };
}
