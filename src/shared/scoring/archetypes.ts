import type { MetricDefinition, ScoringProfile } from '../types/telemetry';

export const METRIC_DEFINITIONS: MetricDefinition[] = [
  // Nauvis
  {
    key: 'nauvis_enclosure',
    planet: 'nauvis',
    label: 'Enclosure Ratio',
    unit: '%',
    higherIsBetter: true,
    defaultBad: 0.15,
    defaultIdeal: 0.92,
    description: 'Fraction of perimeter around spawn bounded by water or cliffs.'
  },
  {
    key: 'nauvis_wall_tiles',
    planet: 'nauvis',
    label: 'Choke Wall Length',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 320,
    defaultIdeal: 24,
    description: 'Exact minimum-cut defensive wall length enclosing the starter basin.'
  },
  {
    key: 'nauvis_land_ratio',
    planet: 'nauvis',
    label: 'Buildable Land',
    unit: '%',
    higherIsBetter: true,
    defaultBad: 0.35,
    defaultIdeal: 0.94,
    description: 'Share of walkable non-water tiles inside the scanned Nauvis region.'
  },
  {
    key: 'nauvis_pollution_abs',
    planet: 'nauvis',
    label: 'Pollution Absorption',
    unit: '/s',
    higherIsBetter: true,
    defaultBad: 3,
    defaultIdeal: 24,
    description: 'Grass and forest tree pollution absorption capacity within 10 chunks.'
  },
  {
    key: 'nauvis_oil_yield_pct',
    planet: 'nauvis',
    label: 'Starter Oil Yield',
    unit: '%',
    higherIsBetter: true,
    defaultBad: 400,
    defaultIdeal: 2600,
    description: 'Total oil yield % of the best starter crude-oil field (normal = 100%/pumpjack).'
  },
  {
    key: 'nauvis_oil_dist',
    planet: 'nauvis',
    label: 'Oil Distance',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 450,
    defaultIdeal: 135,
    description: 'Euclidean distance from spawn (0,0) to the nearest crude-oil cluster.'
  },
  {
    key: 'nauvis_oil_nest_margin',
    planet: 'nauvis',
    label: 'Oil Nest Clearance',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 24,
    defaultIdeal: 140,
    description: 'Clearance from starter oil to the nearest biter/spitter spawner (critical for 2.1 acid spew).'
  },
  {
    key: 'nauvis_iron_dist',
    planet: 'nauvis',
    label: 'Iron Distance',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 140,
    defaultIdeal: 35,
    description: 'Distance from spawn to nearest iron-ore patch.'
  },
  {
    key: 'nauvis_copper_dist',
    planet: 'nauvis',
    label: 'Copper Distance',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 150,
    defaultIdeal: 35,
    description: 'Distance from spawn to nearest copper-ore patch.'
  },
  {
    key: 'nauvis_secondary_ore_margin',
    planet: 'nauvis',
    label: '2nd Ore Nest Margin',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 20,
    defaultIdeal: 120,
    description: 'Minimum clearance between secondary ore expansions and nearest spawner.'
  },
  {
    key: 'nauvis_ore_tree_coverage',
    planet: 'nauvis',
    label: 'Starter Ore Tree Cover',
    unit: '%',
    higherIsBetter: false,
    defaultBad: 0.35,
    defaultIdeal: 0.0,
    description: 'Fraction of starter ore tiles obstructed by trees within 2 tiles.'
  },
  {
    key: 'nauvis_mixed_ore_tiles',
    planet: 'nauvis',
    label: 'Mixed/Touching Ore Tiles',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 40,
    defaultIdeal: 0,
    description: 'Solid ore tiles within <= 2 tiles of a different ore type (causes mixed-drill contamination).'
  },

  // Vulcanus
  {
    key: 'vulcanus_safe_area',
    planet: 'vulcanus',
    label: 'Safe Plateau Area',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 3500,
    defaultIdeal: 26000,
    description: 'Contiguous walkable volcanic tiles reachable from drop zone without hitting lava or Demolishers.'
  },
  {
    key: 'vulcanus_triad_dist',
    planet: 'vulcanus',
    label: 'Starter Triad Span',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 260,
    defaultIdeal: 80,
    description: 'Max distance to safe coal, calcite, and sulfuric-acid-geyser clusters.'
  },
  {
    key: 'vulcanus_acid_yield_pct',
    planet: 'vulcanus',
    label: 'Acid Vent Yield',
    unit: '%',
    higherIsBetter: true,
    defaultBad: 500,
    defaultIdeal: 3000,
    description: 'Total yield % of closest safe sulfuric-acid-geyser cluster.'
  },
  {
    key: 'vulcanus_tungsten_dist',
    planet: 'vulcanus',
    label: 'Tungsten Distance',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 280,
    defaultIdeal: 95,
    description: 'Distance from Vulcanus drop zone to closest tungsten-ore patch.'
  },
  {
    key: 'vulcanus_tungsten_tier',
    planet: 'vulcanus',
    label: 'Tungsten Demolisher Tier',
    unit: 'tier',
    higherIsBetter: false,
    defaultBad: 3,
    defaultIdeal: 0,
    description: 'Demolisher tier guarding closest tungsten (0=None, 1=Small, 2=Medium, 3=Big).'
  },

  // Fulgora
  {
    key: 'fulgora_max_island',
    planet: 'fulgora',
    label: 'Largest Island Area',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 1800,
    defaultIdeal: 16000,
    description: 'Area of the largest contiguous Fulgoran plateau within early elevated-rail reach.'
  },
  {
    key: 'fulgora_rail_area',
    planet: 'fulgora',
    label: 'Rail-Linked Area',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 4000,
    defaultIdeal: 36000,
    description: 'Total Fulgoran buildable land linked by shallow oil or <=16-tile deep rail spans.'
  },
  {
    key: 'fulgora_vault_count',
    planet: 'fulgora',
    label: 'Reachable Vaults',
    unit: 'vaults',
    higherIsBetter: true,
    defaultBad: 0,
    defaultIdeal: 6,
    description: 'Number of fulgoran-ruin-vault structures on rail-reachable islands.'
  },
  {
    key: 'fulgora_scrap_total',
    planet: 'fulgora',
    label: 'Reachable Scrap',
    unit: 'k',
    higherIsBetter: true,
    defaultBad: 120,
    defaultIdeal: 1800,
    description: 'Total scrap resource amount reachable from Fulgora drop zone (in thousands).'
  },

  // Gleba
  {
    key: 'gleba_marsh_dist',
    planet: 'gleba',
    label: 'Yumako-Jellynut Dist',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 280,
    defaultIdeal: 55,
    description: 'Shortest distance between fertile Yumako and Jellynut soil clusters.'
  },
  {
    key: 'gleba_dry_ratio',
    planet: 'gleba',
    label: 'Dry Corridor Ratio',
    unit: '%',
    higherIsBetter: true,
    defaultBad: 0.15,
    defaultIdeal: 0.78,
    description: 'Fraction of dry landfill-free midland/highland between Yumako and Jellynut.'
  },
  {
    key: 'gleba_stone_dist',
    planet: 'gleba',
    label: 'Gleba Stone Dist',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 260,
    defaultIdeal: 55,
    description: 'Distance to nearest stone patch on Gleba.'
  },
  {
    key: 'gleba_egg_clearance',
    planet: 'gleba',
    label: 'Egg-Raft Clearance',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 40,
    defaultIdeal: 180,
    description: 'Clearance to closest Pentapod egg-raft spawner from spawn & marsh corridor.'
  },

  // Aquilo
  {
    key: 'aquilo_snow_area',
    planet: 'aquilo',
    label: 'Natural Ice/Snow Area',
    unit: 'tiles',
    higherIsBetter: true,
    defaultBad: 1800,
    defaultIdeal: 14000,
    description: 'Clustered natural snow/ice tiles within 192 tiles of Aquilo landing zone.'
  },
  {
    key: 'aquilo_starter_density',
    planet: 'aquilo',
    label: 'Core Island Density',
    unit: '%',
    higherIsBetter: true,
    defaultBad: 0.08,
    defaultIdeal: 0.45,
    description: 'Natural snow/ice land density inside the inner r<=96 Aquilo drop zone.'
  },
  {
    key: 'aquilo_fluid_span',
    planet: 'aquilo',
    label: 'Tri-Fluid Pipe Span',
    unit: 'tiles',
    higherIsBetter: false,
    defaultBad: 460,
    defaultIdeal: 140,
    description: 'Steiner span linking spawn to closest crude-oil, lithium-brine, and fluorine-vent.'
  }
];

export const METRIC_MAP = new Map(METRIC_DEFINITIONS.map((m) => [m.key, m]));

export const BUILTIN_ARCHETYPES: ScoringProfile[] = [
  {
    id: 'space-age-rush',
    name: 'Space Age Rush (Balanced)',
    description: 'Balanced 5-planet scoring eliminating cursed off-world landings and prioritizing smooth progression.',
    isBuiltin: true,
    planetWeights: { nauvis: 0.25, vulcanus: 0.2, fulgora: 0.2, gleba: 0.2, aquilo: 0.15 },
    gates: [
      { metric: 'nauvis_oil_yield_pct', op: 'gte', value: 600 },
      { metric: 'vulcanus_safe_area', op: 'gte', value: 4500 },
      { metric: 'fulgora_rail_area', op: 'gte', value: 6000 },
      { metric: 'gleba_marsh_dist', op: 'lte', value: 260 }
    ],
    metricWeights: [
      { metric: 'nauvis_wall_tiles', weight: 1.0, bad: 320, ideal: 30 },
      { metric: 'nauvis_oil_yield_pct', weight: 1.3, bad: 500, ideal: 2500 },
      { metric: 'nauvis_oil_nest_margin', weight: 1.0, bad: 30, ideal: 130 },
      { metric: 'nauvis_iron_dist', weight: 0.8, bad: 140, ideal: 35 },
      { metric: 'nauvis_copper_dist', weight: 0.8, bad: 140, ideal: 35 },
      { metric: 'nauvis_ore_tree_coverage', weight: 1.0, bad: 0.35, ideal: 0.0 },
      { metric: 'nauvis_mixed_ore_tiles', weight: 1.1, bad: 40, ideal: 0 },
      { metric: 'vulcanus_safe_area', weight: 1.2, bad: 4000, ideal: 24000 },
      { metric: 'vulcanus_triad_dist', weight: 1.3, bad: 250, ideal: 80 },
      { metric: 'vulcanus_tungsten_tier', weight: 0.8, bad: 3, ideal: 0 },
      { metric: 'fulgora_max_island', weight: 1.2, bad: 2000, ideal: 15000 },
      { metric: 'fulgora_rail_area', weight: 1.2, bad: 5000, ideal: 35000 },
      { metric: 'fulgora_scrap_total', weight: 1.0, bad: 150, ideal: 1600 },
      { metric: 'gleba_marsh_dist', weight: 1.5, bad: 260, ideal: 55 },
      { metric: 'gleba_dry_ratio', weight: 1.2, bad: 0.15, ideal: 0.75 },
      { metric: 'gleba_egg_clearance', weight: 0.9, bad: 40, ideal: 170 },
      { metric: 'aquilo_snow_area', weight: 1.2, bad: 2000, ideal: 13000 },
      { metric: 'aquilo_fluid_span', weight: 1.4, bad: 450, ideal: 145 }
    ]
  },
  {
    id: 'deathworld-achievements',
    name: 'Deathworld & Keeping Hands Clean',
    description: '2.1 acid-safe starter oil, high grass/tree pollution absorption, short choke walls, and peaceful Vulcanus tungsten access.',
    isBuiltin: true,
    planetWeights: { nauvis: 0.52, vulcanus: 0.18, fulgora: 0.1, gleba: 0.12, aquilo: 0.08 },
    gates: [
      { metric: 'nauvis_oil_nest_margin', op: 'gte', value: 52 },
      { metric: 'nauvis_wall_tiles', op: 'lte', value: 180 },
      { metric: 'vulcanus_tungsten_tier', op: 'lte', value: 1 }
    ],
    metricWeights: [
      { metric: 'nauvis_enclosure', weight: 1.3, bad: 0.2, ideal: 0.9 },
      { metric: 'nauvis_wall_tiles', weight: 1.8, bad: 280, ideal: 22 },
      { metric: 'nauvis_pollution_abs', weight: 1.6, bad: 4, ideal: 26 },
      { metric: 'nauvis_oil_yield_pct', weight: 1.4, bad: 500, ideal: 2400 },
      { metric: 'nauvis_oil_nest_margin', weight: 2.0, bad: 35, ideal: 160 },
      { metric: 'nauvis_secondary_ore_margin', weight: 1.3, bad: 25, ideal: 130 },
      { metric: 'nauvis_ore_tree_coverage', weight: 0.8, bad: 0.4, ideal: 0.0 },
      { metric: 'nauvis_mixed_ore_tiles', weight: 0.9, bad: 45, ideal: 0 },
      { metric: 'vulcanus_safe_area', weight: 1.2, bad: 5000, ideal: 25000 },
      { metric: 'vulcanus_tungsten_tier', weight: 1.5, bad: 3, ideal: 0 },
      { metric: 'vulcanus_triad_dist', weight: 1.0, bad: 240, ideal: 90 },
      { metric: 'fulgora_rail_area', weight: 1.0, bad: 5000, ideal: 30000 },
      { metric: 'gleba_egg_clearance', weight: 1.4, bad: 45, ideal: 190 },
      { metric: 'gleba_marsh_dist', weight: 1.0, bad: 250, ideal: 65 },
      { metric: 'aquilo_fluid_span', weight: 1.0, bad: 450, ideal: 160 }
    ]
  },
  {
    id: 'fortress-peninsula',
    name: 'Fortress Peninsula',
    description: 'Maximizes natural water/cliff enclosure and ultra-short min-cut choke walls with oil inside the safe perimeter.',
    isBuiltin: true,
    planetWeights: { nauvis: 0.65, vulcanus: 0.1, fulgora: 0.1, gleba: 0.1, aquilo: 0.05 },
    gates: [
      { metric: 'nauvis_enclosure', op: 'gte', value: 0.72 },
      { metric: 'nauvis_wall_tiles', op: 'lte', value: 85 }
    ],
    metricWeights: [
      { metric: 'nauvis_enclosure', weight: 2.2, bad: 0.4, ideal: 0.98 },
      { metric: 'nauvis_wall_tiles', weight: 2.5, bad: 220, ideal: 8 },
      { metric: 'nauvis_oil_yield_pct', weight: 1.2, bad: 400, ideal: 2200 },
      { metric: 'nauvis_oil_nest_margin', weight: 1.2, bad: 30, ideal: 140 },
      { metric: 'nauvis_land_ratio', weight: 0.7, bad: 0.25, ideal: 0.75 },
      { metric: 'nauvis_ore_tree_coverage', weight: 0.8, bad: 0.35, ideal: 0.0 },
      { metric: 'nauvis_mixed_ore_tiles', weight: 0.9, bad: 40, ideal: 0 },
      { metric: 'vulcanus_safe_area', weight: 1.0, bad: 4000, ideal: 22000 },
      { metric: 'fulgora_max_island', weight: 1.0, bad: 2000, ideal: 14000 },
      { metric: 'gleba_marsh_dist', weight: 1.0, bad: 260, ideal: 65 },
      { metric: 'aquilo_snow_area', weight: 1.0, bad: 2000, ideal: 12000 }
    ]
  },
  {
    id: 'megabase-flatland',
    name: 'Megabase Flatland',
    description: 'Wide-open buildable Nauvis plains with minimal cliffs/water, massive Fulgora vault islands, and rich resource totals.',
    isBuiltin: true,
    planetWeights: { nauvis: 0.35, vulcanus: 0.2, fulgora: 0.25, gleba: 0.1, aquilo: 0.1 },
    gates: [
      { metric: 'nauvis_land_ratio', op: 'gte', value: 0.84 },
      { metric: 'nauvis_mixed_ore_tiles', op: 'lte', value: 25 },
      { metric: 'fulgora_max_island', op: 'gte', value: 5000 }
    ],
    metricWeights: [
      { metric: 'nauvis_land_ratio', weight: 2.0, bad: 0.55, ideal: 0.98 },
      { metric: 'nauvis_oil_yield_pct', weight: 1.5, bad: 600, ideal: 3200 },
      { metric: 'nauvis_ore_tree_coverage', weight: 0.9, bad: 0.3, ideal: 0.0 },
      { metric: 'nauvis_mixed_ore_tiles', weight: 1.4, bad: 30, ideal: 0 },
      { metric: 'fulgora_max_island', weight: 2.0, bad: 3000, ideal: 22000 },
      { metric: 'fulgora_rail_area', weight: 1.6, bad: 8000, ideal: 45000 },
      { metric: 'fulgora_vault_count', weight: 1.2, bad: 0, ideal: 7 },
      { metric: 'fulgora_scrap_total', weight: 1.5, bad: 200, ideal: 2200 },
      { metric: 'vulcanus_safe_area', weight: 1.4, bad: 5000, ideal: 28000 },
      { metric: 'gleba_dry_ratio', weight: 1.2, bad: 0.2, ideal: 0.85 },
      { metric: 'aquilo_snow_area', weight: 1.3, bad: 2500, ideal: 16000 }
    ]
  },
  {
    id: 'speedrun-100',
    name: '100% Speedrun',
    description: 'Ultra-compact starter ores on Nauvis, tight Vulcanus triad, adjacent Gleba soils, and minimal Aquilo pipe span.',
    isBuiltin: true,
    planetWeights: { nauvis: 0.28, vulcanus: 0.22, fulgora: 0.16, gleba: 0.2, aquilo: 0.14 },
    gates: [
      { metric: 'nauvis_iron_dist', op: 'lte', value: 95 },
      { metric: 'nauvis_copper_dist', op: 'lte', value: 105 },
      { metric: 'nauvis_mixed_ore_tiles', op: 'lte', value: 25 },
      { metric: 'gleba_marsh_dist', op: 'lte', value: 160 }
    ],
    metricWeights: [
      { metric: 'nauvis_iron_dist', weight: 1.8, bad: 120, ideal: 25 },
      { metric: 'nauvis_copper_dist', weight: 1.8, bad: 125, ideal: 25 },
      { metric: 'nauvis_oil_dist', weight: 1.5, bad: 380, ideal: 120 },
      { metric: 'nauvis_oil_yield_pct', weight: 1.2, bad: 500, ideal: 2200 },
      { metric: 'nauvis_ore_tree_coverage', weight: 1.2, bad: 0.25, ideal: 0.0 },
      { metric: 'nauvis_mixed_ore_tiles', weight: 1.4, bad: 30, ideal: 0 },
      { metric: 'vulcanus_triad_dist', weight: 2.0, bad: 220, ideal: 65 },
      { metric: 'vulcanus_tungsten_dist', weight: 1.4, bad: 250, ideal: 80 },
      { metric: 'fulgora_max_island', weight: 1.2, bad: 2500, ideal: 14000 },
      { metric: 'gleba_marsh_dist', weight: 2.2, bad: 220, ideal: 40 },
      { metric: 'gleba_dry_ratio', weight: 1.3, bad: 0.2, ideal: 0.8 },
      { metric: 'aquilo_fluid_span', weight: 1.8, bad: 400, ideal: 120 },
      { metric: 'aquilo_starter_density', weight: 1.2, bad: 0.1, ideal: 0.45 }
    ]
  }
];
