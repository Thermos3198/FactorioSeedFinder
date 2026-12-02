import { METRIC_MAP } from './archetypes';
import type {
  AxisSubscores,
  GateCheckResult,
  ScoringProfile,
  SeedMetrics
} from '../types/telemetry';

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function normalizeMetricValue(val: number, bad: number, ideal: number): number {
  if (!Number.isFinite(val)) return 0;
  const denom = ideal - bad;
  if (Math.abs(denom) < 1e-9) return val >= ideal ? 1 : 0;
  return clamp01((val - bad) / denom);
}

export function evaluateGates(metrics: SeedMetrics, profile: ScoringProfile): GateCheckResult {
  const failures: string[] = [];
  for (const gate of profile.gates) {
    const val = metrics[gate.metric];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      failures.push(`${gate.metric} missing`);
      continue;
    }
    if (gate.op === 'gte' && val < gate.value) {
      failures.push(`${METRIC_MAP.get(gate.metric)?.label ?? gate.metric} (${val.toFixed(1)} < ${gate.value})`);
    } else if (gate.op === 'lte' && val > gate.value) {
      failures.push(`${METRIC_MAP.get(gate.metric)?.label ?? gate.metric} (${val.toFixed(1)} > ${gate.value})`);
    }
  }
  return {
    passed: failures.length === 0,
    failures
  };
}

export function computeAxisSubscores(metrics: SeedMetrics, profile?: ScoringProfile): AxisSubscores {
  const norm = (key: keyof Omit<SeedMetrics, 'extraModdedMetrics'>): number => {
    const override = profile?.metricWeights.find((w) => w.metric === key);
    const def = METRIC_MAP.get(key);
    const bad = override?.bad ?? def?.defaultBad ?? 0;
    const ideal = override?.ideal ?? def?.defaultIdeal ?? 1;
    const val = typeof metrics[key] === 'number' ? metrics[key] : 0;
    return normalizeMetricValue(val, bad, ideal) * 100;
  };

  const nauvisDefense =
    0.4 * norm('nauvis_enclosure') +
    0.4 * norm('nauvis_wall_tiles') +
    0.2 * norm('nauvis_pollution_abs');

  const mixedTiles = metrics.nauvis_mixed_ore_tiles ?? 0;
  const treeCov = metrics.nauvis_ore_tree_coverage ?? 0;
  const economyMixedPenalty = mixedTiles > 0 ? Math.min(28, 6 + mixedTiles * 0.32) : 0;
  const economyTreePenalty = treeCov > 0.06 ? Math.min(24, (treeCov - 0.06) * 50) : 0;

  const nauvisEconomy = Math.max(
    0,
    0.3 * norm('nauvis_oil_yield_pct') +
      0.24 * norm('nauvis_oil_nest_margin') +
      0.12 * norm('nauvis_iron_dist') +
      0.1 * norm('nauvis_copper_dist') +
      0.08 * norm('nauvis_land_ratio') +
      0.08 * norm('nauvis_ore_tree_coverage') +
      0.08 * norm('nauvis_mixed_ore_tiles') -
      economyMixedPenalty -
      economyTreePenalty
  );

  const vulcanus =
    0.35 * norm('vulcanus_safe_area') +
    0.35 * norm('vulcanus_triad_dist') +
    0.15 * norm('vulcanus_acid_yield_pct') +
    0.15 * norm('vulcanus_tungsten_tier');

  const fulgora =
    0.35 * norm('fulgora_max_island') +
    0.35 * norm('fulgora_rail_area') +
    0.15 * norm('fulgora_vault_count') +
    0.15 * norm('fulgora_scrap_total');

  const gleba =
    0.4 * norm('gleba_marsh_dist') +
    0.3 * norm('gleba_dry_ratio') +
    0.15 * norm('gleba_stone_dist') +
    0.15 * norm('gleba_egg_clearance');

  const aquilo =
    0.35 * norm('aquilo_snow_area') +
    0.25 * norm('aquilo_starter_density') +
    0.4 * norm('aquilo_fluid_span');

  return {
    nauvisDefense: Math.round(nauvisDefense * 10) / 10,
    nauvisEconomy: Math.round(nauvisEconomy * 10) / 10,
    vulcanus: Math.round(vulcanus * 10) / 10,
    fulgora: Math.round(fulgora * 10) / 10,
    gleba: Math.round(gleba * 10) / 10,
    aquilo: Math.round(aquilo * 10) / 10
  };
}

export function scoreSeed(
  metrics: SeedMetrics,
  profile: ScoringProfile
): {
  compositeScore: number;
  axes: AxisSubscores;
  gateCheck: GateCheckResult;
} {
  const gateCheck = evaluateGates(metrics, profile);
  const axes = computeAxisSubscores(metrics, profile);

  const planetAccum: Record<string, { num: number; den: number }> = {};

  for (const mw of profile.metricWeights) {
    if (mw.weight <= 0) continue;
    const def = METRIC_MAP.get(mw.metric);
    if (!def) continue;
    const planet = def.planet;
    const raw = metrics[mw.metric];
    const n = normalizeMetricValue(raw, mw.bad, mw.ideal);
    if (!planetAccum[planet]) {
      planetAccum[planet] = { num: 0, den: 0 };
    }
    planetAccum[planet].num += mw.weight * n;
    planetAccum[planet].den += mw.weight;
  }

  let totalNum = 0;
  let totalDen = 0;
  for (const [planet, wp] of Object.entries(profile.planetWeights)) {
    if (wp <= 0) continue;
    const acc = planetAccum[planet];
    if (!acc || acc.den <= 0) continue;
    const planetScore = acc.num / acc.den;
    totalNum += wp * planetScore;
    totalDen += wp;
  }

  let rawScore = totalDen > 0 ? (totalNum / totalDen) * 100 : 0;

  // Apply explicit starter ore penalties so overlapping patches and heavily forested starter ore never score cleanly
  const mixedTiles = metrics.nauvis_mixed_ore_tiles ?? 0;
  const treeCov = metrics.nauvis_ore_tree_coverage ?? 0;
  if (mixedTiles > 0) {
    rawScore -= Math.min(14, 3 + mixedTiles * 0.16);
  }
  if (treeCov > 0.06) {
    rawScore -= Math.min(12, (treeCov - 0.06) * 28);
  }
  rawScore = Math.max(0, rawScore);

  if (!gateCheck.passed) {
    // Gate-failed seeds stay strictly ranked below passing seeds while still preserving relative ordering
    rawScore = Math.min(rawScore * 0.35, 34.9);
  }

  return {
    compositeScore: Math.round(rawScore * 10) / 10,
    axes,
    gateCheck
  };
}
