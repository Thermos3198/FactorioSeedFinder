export type CorePlanetId = 'nauvis' | 'vulcanus' | 'fulgora' | 'gleba' | 'aquilo';
export type PlanetId = CorePlanetId | (string & {});

export const CORE_PLANETS: readonly CorePlanetId[] = [
  'nauvis',
  'vulcanus',
  'fulgora',
  'gleba',
  'aquilo'
] as const;

export const PLANET_LABELS: Record<string, string> = {
  nauvis: 'Nauvis',
  vulcanus: 'Vulcanus',
  fulgora: 'Fulgora',
  gleba: 'Gleba',
  aquilo: 'Aquilo'
};

/** Tile categories stored in Uint8Array for fast spatial & blueprint checks */
export const enum TileCategory {
  BuildableLand = 0,
  WaterOrLava = 1,
  ShallowRailOcean = 2,
  DeepOcean = 3,
  WetlandNeedsLandfill = 4,
  SnowNeedsConcrete = 5,
  FertileYumako = 6,
  FertileJellynut = 7,
  CliffOrImpassable = 8
}

export type DemolisherTier = 'none' | 'small' | 'medium' | 'big';

export interface SurfaceTileGrid {
  surfaceName: PlanetId;
  /** Width and height in sampled grid cells */
  width: number;
  height: number;
  /** World tiles per grid cell (e.g. 2 means each cell represents a 2x2 tile block) */
  scale: number;
  /** World coordinate of grid cell (0,0) top-left corner */
  originX: number;
  originY: number;
  /** Palette of tile prototype names */
  palette: string[];
  /** RGB colors indexed by palette index: length = palette.length * 3 */
  paletteColors: number[];
  /** Tile category indexed by palette index */
  paletteCategories: number[];
  /** Flattened row-major palette indices (length = width * height) */
  tiles: Uint8Array;
  /** Optional sampled tree density per cell (0..9, length = width * height) */
  treeTiles?: Uint8Array;
}

export interface RawEntityPoint {
  name: string;
  type: string;
  x: number;
  y: number;
  amount?: number;
}

export interface ResourceCluster {
  id: string;
  type: string;
  count: number;
  totalAmount: number;
  /** Fluid yield percentage (e.g. crude-oil amount / 3000) */
  yieldPct?: number;
  centerX: number;
  centerY: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  minDistFromSpawn: number;
  nearestEnemyDist: number;
  territoryTier?: DemolisherTier;
  /** Percentage of patch tiles obstructed within 2 tiles by trees (0..100) */
  treeBlockedPct?: number;
  /** Other solid ore types within <= 2 tiles of this patch */
  touchesTypes?: string[];
}

export interface ChokeWallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ChokePointOverlay {
  totalWallTiles: number;
  chokeCount: number;
  enclosureRatio: number;
  defendedAreaTiles: number;
  segments: ChokeWallSegment[];
  /** Sampled grid mask of cells reachable from spawn inside the choke cut (1 = safe interior, 0 = outside) */
  interiorMask?: Uint8Array;
}

export interface TerritoryPolygon {
  id: number;
  tier: DemolisherTier;
  unitName: string;
  /** Chunk coordinates [cx, cy] belonging to this territory */
  chunks: Array<[number, number]>;
  centerX: number;
  centerY: number;
}

export interface RailBridgeLink {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  gapTiles: number;
  isDeepOceanGap: boolean;
}

export interface PlanetAnalyticalOverlay {
  choke?: ChokePointOverlay;
  /** Chunk-level pollution absorption map for Nauvis */
  pollutionChunks?: Array<{ cx: number; cy: number; absorptionPerSec: number }>;
  /** Vulcanus safe plateau mask (1 = safe walkable without crossing lava/demolisher) */
  safePlateauMask?: Uint8Array;
  territories?: TerritoryPolygon[];
  /** Fulgora rail-reachable island mask (1 = reachable from spawn via shallow/<=16 deep rail) */
  fulgoraRailMask?: Uint8Array;
  railLinks?: RailBridgeLink[];
  /** Gleba optimal Yumako <-> Jellynut logistics vector and dry corridor */
  glebaPath?: {
    yumakoX: number;
    yumakoY: number;
    jellynutX: number;
    jellynutY: number;
    corridorDryRatio: number;
  };
  /** Aquilo tri-fluid Steiner/star links */
  aquiloLinks?: Array<{ fromX: number; fromY: number; toX: number; toY: number; resource: string }>;
  /** World points where distinct solid ore patches touch or overlap (<= 2 tiles) */
  mixedOrePoints?: Array<{ x: number; y: number }>;
  /** Summary pairs of touching solid ore types (e.g. "iron-ore ↔ stone") */
  touchingOrePairs?: string[];
}

export interface SurfacePreviewData {
  surfaceName: PlanetId;
  grid: SurfaceTileGrid;
  clusters: ResourceCluster[];
  /** Resource prototype names indexed by resourceTiles typeIdx */
  resourcePalette?: string[];
  /** Packed triples [wx0, wy0, typeIdx0, ...] for exact 1x1 patch silhouette rendering */
  resourceTiles?: Int16Array;
  enemies: Array<{ name: string; x: number; y: number }>;
  cliffs: Array<{ x: number; y: number }>;
  landmarks: Array<{ name: string; x: number; y: number }>;
  overlay: PlanetAnalyticalOverlay;
}

export interface SeedMetrics {
  // Nauvis (2.1 acid-safe & defensive metrics)
  nauvis_enclosure: number;           // 0..1 enclosure ratio around spawn
  nauvis_wall_tiles: number;          // Exact min-cut defensive wall length in tiles
  nauvis_land_ratio: number;          // 0..1 buildable land fraction
  nauvis_cliff_count: number;         // Cliff segments in scanned area
  nauvis_pollution_abs: number;       // Total pollution/s absorbed within 10 chunks
  nauvis_oil_yield_pct: number;       // Best starter oil cluster total yield %
  nauvis_oil_dist: number;            // Distance to closest oil cluster
  nauvis_oil_nest_margin: number;     // Distance from starter oil to nearest spawner (tiles)
  nauvis_iron_dist: number;           // Distance to closest iron patch
  nauvis_copper_dist: number;         // Distance to closest copper patch
  nauvis_coal_dist: number;           // Distance to closest coal patch
  nauvis_stone_dist: number;          // Distance to closest stone patch
  nauvis_secondary_ore_margin: number;// Min nest clearance to closest secondary iron/copper
  nauvis_ore_tree_coverage: number;   // 0..1 starter ore drill obstruction ratio from trees
  nauvis_mixed_ore_tiles: number;     // Solid ore tiles within <= 2 tiles of another ore type

  // Vulcanus
  vulcanus_safe_area: number;         // Safe starter plateau buildable tiles (territory & lava free)
  vulcanus_coal_dist: number;         // Distance to territory-free coal
  vulcanus_calcite_dist: number;      // Distance to territory-free calcite
  vulcanus_acid_dist: number;         // Distance to territory-free sulfuric-acid-geyser
  vulcanus_acid_yield_pct: number;    // Closest sulfuric acid geyser cluster yield %
  vulcanus_triad_dist: number;        // Max(coal, calcite, acid) distance
  vulcanus_tungsten_dist: number;     // Closest tungsten-ore distance
  vulcanus_tungsten_tier: number;     // 0=none, 1=small, 2=medium, 3=big

  // Fulgora
  fulgora_max_island: number;         // Largest contiguous buildable island area (tiles)
  fulgora_rail_area: number;          // Total buildable area reachable via early elevated rail
  fulgora_vault_count: number;        // Reachable fulgoran-ruin-vault count
  fulgora_scrap_total: number;        // Reachable scrap richness total

  // Gleba
  gleba_marsh_dist: number;           // Shortest distance between optimal Yumako and Jellynut soils
  gleba_spawn_to_marsh: number;       // Distance from (0,0) to midpoint of optimal Yumako/Jellynut pair
  gleba_dry_ratio: number;            // Fraction of dry buildable midland/highland between marshes
  gleba_stone_dist: number;           // Closest stone patch distance
  gleba_egg_clearance: number;        // Closest pentapod egg-raft distance to spawn/corridor

  // Aquilo
  aquilo_snow_area: number;           // Natural snow/ice tiles within r<=192 of spawn
  aquilo_starter_density: number;     // Natural snow/ice fraction within r<=96
  aquilo_fluid_span: number;          // Approximate Steiner span connecting spawn + oil + brine + fluorine

  // Modded / custom surfaces
  extraModdedMetrics?: Record<string, number>;
}

export interface AxisSubscores {
  nauvisDefense: number;
  nauvisEconomy: number;
  vulcanus: number;
  fulgora: number;
  gleba: number;
  aquilo: number;
}

export interface GateCheckResult {
  passed: boolean;
  failures: string[];
}

export interface SeedRecord {
  presetId: string;
  seed: number;
  stageReached: 1 | 2;
  compositeScore: number;
  axes: AxisSubscores;
  gateCheck: GateCheckResult;
  metrics: SeedMetrics;
  exchangeString?: string;
  discoveredAt: number;
  pinned?: boolean;
}

export interface MetricDefinition {
  key: keyof Omit<SeedMetrics, 'extraModdedMetrics'>;
  planet: PlanetId;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  defaultBad: number;
  defaultIdeal: number;
  description: string;
}

export interface ScoringGate {
  metric: keyof Omit<SeedMetrics, 'extraModdedMetrics'>;
  op: 'gte' | 'lte';
  value: number;
}

export interface MetricWeight {
  metric: keyof Omit<SeedMetrics, 'extraModdedMetrics'>;
  weight: number;
  bad: number;
  ideal: number;
}

export interface ScoringProfile {
  id: string;
  name: string;
  description: string;
  isBuiltin?: boolean;
  planetWeights: Record<string, number>;
  gates: ScoringGate[];
  metricWeights: MetricWeight[];
}
