import { TileCategory, type ResourceCluster, type SurfaceTileGrid } from '../../shared/types/telemetry';
import type { WorkerExtractedSurface } from '../factorio/workerInstance';

export function buildTileGridFromWorker(raw: WorkerExtractedSurface): SurfaceTileGrid {
  const tiles = new Uint8Array(raw.tiles.length);
  for (let i = 0; i < raw.tiles.length; i++) {
    tiles[i] = raw.tiles[i] & 0xff;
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
    tiles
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

/**
 * Single-linkage Euclidean clustering for resource entities (e.g. oil spots, ore tiles, geysers).
 */
export function clusterResources(
  resources: Array<{ name: string; x: number; y: number; amount?: number }>,
  enemies: Array<{ name: string; x: number; y: number }>,
  linkRadius = 16
): ResourceCluster[] {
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
    'crude-oil': 3000, // 300,000 / 100 = 3000 per 1%
    'sulfuric-acid-geyser': 3000,
    'lithium-brine': 500,
    'fluorine-vent': 1000
  };

  const r2 = linkRadius * linkRadius;
  const clusters: ResourceCluster[] = [];

  for (const [type, pts] of byType.entries()) {
    const visited = new Uint8Array(pts.length);
    let clusterIdx = 0;

    for (let i = 0; i < pts.length; i++) {
      if (visited[i]) continue;
      visited[i] = 1;
      const queue = [i];
      let head = 0;

      let sumX = 0;
      let sumY = 0;
      let totalAmount = 0;
      let minDistSq = Infinity;

      while (head < queue.length) {
        const cur = queue[head++];
        const p = pts[cur];
        sumX += p.x;
        sumY += p.y;
        totalAmount += p.amount;
        const dSq = p.x * p.x + p.y * p.y;
        if (dSq < minDistSq) minDistSq = dSq;

        for (let j = 0; j < pts.length; j++) {
          if (visited[j]) continue;
          const dx = pts[j].x - p.x;
          const dy = pts[j].y - p.y;
          if (dx * dx + dy * dy <= r2) {
            visited[j] = 1;
            queue.push(j);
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

      const divisor = fluidNormal[type];
      clusters.push({
        id: `${type}#${++clusterIdx}`,
        type,
        count,
        totalAmount,
        yieldPct: divisor ? Math.round(totalAmount / divisor) : undefined,
        centerX: Math.round(centerX * 10) / 10,
        centerY: Math.round(centerY * 10) / 10,
        minDistFromSpawn: Math.round(Math.sqrt(minDistSq) * 10) / 10,
        nearestEnemyDist: Math.round(nearestEnemyDist * 10) / 10
      });
    }
  }

  clusters.sort((a, b) => a.minDistFromSpawn - b.minDistFromSpawn);
  return clusters;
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
