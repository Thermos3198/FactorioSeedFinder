import type { ChokePointOverlay, ChokeWallSegment, SurfaceTileGrid } from '../../shared/types/telemetry';
import { gridToWorldCenter } from './clustering';

const INF = 1_000_000_000;

/**
 * Dinic Maximum-Flow / Minimum-Cut solver using compact TypedArrays.
 * Finds the minimum-length wall cut separating the starter basin from the outer scan rim,
 * treating water and cliffs as zero-cost natural barriers.
 */
class DinicGraph {
  private head: Int32Array;
  private to: Int32Array;
  private next: Int32Array;
  private cap: Int32Array;
  private level: Int32Array;
  private iter: Int32Array;
  private bfsQueue: Int32Array;
  private edgeCount = 0;

  constructor(nodeCount: number, maxDirectedEdges: number) {
    this.head = new Int32Array(nodeCount).fill(-1);
    this.to = new Int32Array(maxDirectedEdges);
    this.next = new Int32Array(maxDirectedEdges);
    this.cap = new Int32Array(maxDirectedEdges);
    this.level = new Int32Array(nodeCount);
    this.iter = new Int32Array(nodeCount);
    this.bfsQueue = new Int32Array(nodeCount);
  }

  addEdge(u: number, v: number, c: number): number {
    const e1 = this.edgeCount++;
    this.to[e1] = v;
    this.cap[e1] = c;
    this.next[e1] = this.head[u];
    this.head[u] = e1;

    const e2 = this.edgeCount++;
    this.to[e2] = u;
    this.cap[e2] = 0;
    this.next[e2] = this.head[v];
    this.head[v] = e2;
    return e1;
  }

  private bfs(s: number, t: number): boolean {
    this.level.fill(-1);
    this.level[s] = 0;
    let qh = 0;
    let qt = 0;
    this.bfsQueue[qt++] = s;

    while (qh < qt) {
      const u = this.bfsQueue[qh++];
      const nextLvl = this.level[u] + 1;
      for (let e = this.head[u]; e !== -1; e = this.next[e]) {
        if (this.cap[e] > 0) {
          const v = this.to[e];
          if (this.level[v] === -1) {
            this.level[v] = nextLvl;
            if (v === t) return true;
            this.bfsQueue[qt++] = v;
          }
        }
      }
    }
    return this.level[t] !== -1;
  }

  private dfs(u: number, t: number, pushed: number): number {
    if (pushed === 0 || u === t) return pushed;
    for (; this.iter[u] !== -1; this.iter[u] = this.next[this.iter[u]]) {
      const e = this.iter[u];
      const v = this.to[e];
      if (this.cap[e] > 0 && this.level[v] === this.level[u] + 1) {
        const tr = this.dfs(v, t, pushed < this.cap[e] ? pushed : this.cap[e]);
        if (tr > 0) {
          this.cap[e] -= tr;
          this.cap[e ^ 1] += tr;
          return tr;
        }
      }
    }
    return 0;
  }

  maxFlow(s: number, t: number): number {
    let flow = 0;
    while (this.bfs(s, t)) {
      this.iter.set(this.head);
      while (true) {
        const pushed = this.dfs(s, t, INF);
        if (pushed === 0) break;
        flow += pushed;
        if (flow >= INF) return INF;
      }
    }
    return flow;
  }

  reachableFromSource(s: number): Uint8Array {
    const vis = new Uint8Array(this.head.length);
    let qh = 0;
    let qt = 0;
    vis[s] = 1;
    this.bfsQueue[qt++] = s;
    while (qh < qt) {
      const u = this.bfsQueue[qh++];
      for (let e = this.head[u]; e !== -1; e = this.next[e]) {
        if (this.cap[e] > 0) {
          const v = this.to[e];
          if (!vis[v]) {
            vis[v] = 1;
            this.bfsQueue[qt++] = v;
          }
        }
      }
    }
    return vis;
  }
}

const openBaselineCache = new Map<string, number>();

function computeRawMinCut(
  grid: SurfaceTileGrid,
  passableMask: Uint8Array,
  spawnRadiusTiles: number
): {
  totalWallTiles: number;
  chokeCount: number;
  defendedAreaTiles: number;
  segments: ChokeWallSegment[];
  interiorMask: Uint8Array;
  isFullIsland: boolean;
} {
  const { width, height, scale } = grid;
  const totalCells = width * height;
  const SOURCE = totalCells * 2;
  const SINK = SOURCE + 1;
  const nodeCount = SINK + 1;

  const maxEdges = totalCells * 12 + 1024;
  const dinic = new DinicGraph(nodeCount, maxEdges);

  const cellEdgeIds = new Int32Array(totalCells).fill(-1);
  const spawnCells: number[] = [];
  const rimCells: number[] = [];
  const spawnRadSq = spawnRadiusTiles * spawnRadiusTiles;

  const isRimCell = (gx: number, gy: number): boolean =>
    gx <= 1 || gy <= 1 || gx >= width - 2 || gy >= height - 2;

  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const idx = gy * width + gx;
      if (!passableMask[idx]) continue;

      const [wx, wy] = gridToWorldCenter(grid, gx, gy);
      const distSq = wx * wx + wy * wy;
      const inSpawn = distSq <= spawnRadSq;
      const onRim = isRimCell(gx, gy);

      const uIn = idx * 2;
      const uOut = uIn + 1;

      if (inSpawn) {
        dinic.addEdge(SOURCE, uIn, INF);
        dinic.addEdge(uIn, uOut, INF);
        spawnCells.push(idx);
      } else if (onRim) {
        dinic.addEdge(uIn, uOut, INF);
        dinic.addEdge(uOut, SINK, INF);
        rimCells.push(idx);
      } else {
        cellEdgeIds[idx] = dinic.addEdge(uIn, uOut, scale);
      }
    }
  }

  if (spawnCells.length === 0 || rimCells.length === 0) {
    return {
      totalWallTiles: 0,
      chokeCount: 0,
      defendedAreaTiles: 0,
      segments: [],
      interiorMask: passableMask,
      isFullIsland: true
    };
  }

  const dx4 = [1, -1, 0, 0];
  const dy4 = [0, 0, 1, -1];
  for (let gy = 0; gy < height; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const idx = gy * width + gx;
      if (!passableMask[idx]) continue;
      const uOut = idx * 2 + 1;
      for (let d = 0; d < 4; d++) {
        const nx = gx + dx4[d];
        const ny = gy + dy4[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (passableMask[nIdx]) {
          dinic.addEdge(uOut, nIdx * 2, INF);
        }
      }
    }
  }

  const maxFlow = dinic.maxFlow(SOURCE, SINK);
  const vis = dinic.reachableFromSource(SOURCE);

  const cutCells: number[] = [];
  const interiorMask = new Uint8Array(totalCells);
  let interiorCount = 0;

  for (let idx = 0; idx < totalCells; idx++) {
    if (!passableMask[idx]) continue;
    const uIn = idx * 2;
    const uOut = uIn + 1;
    if (vis[uIn] && vis[uOut]) {
      interiorMask[idx] = 1;
      interiorCount++;
    } else if (vis[uIn] && !vis[uOut] && cellEdgeIds[idx] !== -1) {
      cutCells.push(idx);
    }
  }

  const cutSet = new Set(cutCells);
  const visitedCut = new Set<number>();
  const segments: ChokeWallSegment[] = [];
  let chokeCount = 0;

  for (const startIdx of cutCells) {
    if (visitedCut.has(startIdx)) continue;
    chokeCount++;
    const cluster: number[] = [startIdx];
    visitedCut.add(startIdx);
    let qh = 0;
    while (qh < cluster.length) {
      const c = cluster[qh++];
      const cx = c % width;
      const cy = Math.floor(c / width);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (cutSet.has(nIdx) && !visitedCut.has(nIdx)) {
            visitedCut.add(nIdx);
            cluster.push(nIdx);
          }
        }
      }
    }

    if (cluster.length === 1) {
      const gx = cluster[0] % width;
      const gy = Math.floor(cluster[0] / width);
      const [wx, wy] = gridToWorldCenter(grid, gx, gy);
      segments.push({ x1: wx - scale * 0.5, y1: wy, x2: wx + scale * 0.5, y2: wy });
    } else {
      for (const c of cluster) {
        const cx = c % width;
        const cy = Math.floor(c / width);
        const [wx1, wy1] = gridToWorldCenter(grid, cx, cy);
        let linked = false;
        const nbs = [
          [cx + 1, cy],
          [cx, cy + 1],
          [cx + 1, cy + 1],
          [cx - 1, cy + 1]
        ];
        for (const [nx, ny] of nbs) {
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            const nIdx = ny * width + nx;
            if (cutSet.has(nIdx)) {
              const [wx2, wy2] = gridToWorldCenter(grid, nx, ny);
              segments.push({ x1: wx1, y1: wy1, x2: wx2, y2: wy2 });
              linked = true;
            }
          }
        }
        if (!linked) {
          segments.push({ x1: wx1 - scale * 0.5, y1: wy1, x2: wx1 + scale * 0.5, y2: wy1 });
        }
      }
    }
  }

  const scanHalfTiles = (width * scale) / 2;
  const openPerimeterApprox = Math.max(1, 2 * Math.PI * scanHalfTiles);
  const totalWallTiles = maxFlow >= INF ? Math.round(openPerimeterApprox) : maxFlow;

  return {
    totalWallTiles,
    chokeCount,
    defendedAreaTiles: interiorCount * scale * scale,
    segments,
    interiorMask,
    isFullIsland: false
  };
}

function getBaselineOpenCutTiles(grid: SurfaceTileGrid, spawnRadiusTiles: number): number {
  const key = `${grid.width}x${grid.height}x${grid.scale}x${spawnRadiusTiles}`;
  const cached = openBaselineCache.get(key);
  if (cached !== undefined) return cached;

  const allPassable = new Uint8Array(grid.width * grid.height).fill(1);
  const raw = computeRawMinCut(grid, allPassable, spawnRadiusTiles);
  const baseline = Math.max(1, raw.totalWallTiles);
  openBaselineCache.set(key, baseline);
  return baseline;
}

/**
 * Solves the exact minimum defensive choke wall length on a sampled Nauvis grid.
 * Each walkable cell (representing `scale x scale` world tiles) is vertex-split with capacity = `scale`.
 * Water and cliff cells are omitted (zero cut cost).
 */
export function solveMinCutChoke(
  grid: SurfaceTileGrid,
  passableMask: Uint8Array,
  spawnRadiusTiles = 52
): ChokePointOverlay {
  const raw = computeRawMinCut(grid, passableMask, spawnRadiusTiles);
  if (raw.isFullIsland) {
    return {
      totalWallTiles: 0,
      chokeCount: 0,
      enclosureRatio: 1,
      defendedAreaTiles: 0,
      segments: [],
      interiorMask: raw.interiorMask
    };
  }

  const baseline = getBaselineOpenCutTiles(grid, spawnRadiusTiles);
  const enclosureRatio = Math.max(0, Math.min(1, 1 - raw.totalWallTiles / baseline));

  return {
    totalWallTiles: raw.totalWallTiles,
    chokeCount: raw.chokeCount,
    enclosureRatio: Math.round(enclosureRatio * 1000) / 1000,
    defendedAreaTiles: raw.defendedAreaTiles,
    // Suppress fake circular spawn ring on open flatlands with minimal natural barriers
    segments: enclosureRatio < 0.06 ? [] : raw.segments,
    interiorMask: raw.interiorMask
  };
}
