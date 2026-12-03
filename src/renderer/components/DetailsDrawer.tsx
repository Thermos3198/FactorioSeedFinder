import React, { useState } from 'react';
import { Check, Copy, Star } from 'lucide-react';
import { METRIC_MAP } from '../../shared/scoring/archetypes';
import { PLANET_LABELS, type SeedMetrics } from '../../shared/types/telemetry';
import { useSeedStore } from '../state/useSeedStore';
import { FsfTooltip } from './FsfTooltip';
import { RadarChart } from './RadarChart';

const TIER_LABEL = ['None (Safe)', 'Small', 'Medium', 'Big'];

const MetricCard: React.FC<{
  metricKey: keyof Omit<SeedMetrics, 'extraModdedMetrics'>;
  label: string;
  value: React.ReactNode;
  valueColor?: string;
  extraNote?: string;
}> = ({ metricKey, label, value, valueColor, extraNote }) => {
  const def = METRIC_MAP.get(metricKey);
  const badge = def ? (def.higherIsBetter ? 'Higher Better' : 'Lower Better') : undefined;
  return (
    <FsfTooltip
      title={def?.label ?? label}
      badge={badge}
      placement="left"
      content={
        <div>
          <div>{def?.description ?? label}</div>
          {def && (
            <div style={{ marginTop: 4, color: 'var(--muted)', fontFamily: 'var(--font-plex-mono)', fontSize: 10 }}>
              Target: {def.defaultIdeal} {def.unit} • Weak: {def.defaultBad} {def.unit}
            </div>
          )}
          {extraNote && (
            <div style={{ marginTop: 4, color: 'var(--accent-bright)', fontFamily: 'var(--font-plex-mono)', fontSize: 10 }}>
              {extraNote}
            </div>
          )}
        </div>
      }
    >
      <div className="details-metric-card" style={{ cursor: 'help' }} tabIndex={0}>
        <span className="details-metric-label">{label}</span>
        <span className="details-metric-value" style={valueColor ? { color: valueColor } : undefined}>
          {value}
        </span>
      </div>
    </FsfTooltip>
  );
};

export const DetailsDrawer: React.FC = () => {
  const detailsOpen = useSeedStore((s) => s.detailsOpen);
  const activePlanet = useSeedStore((s) => s.activePlanet);
  const selectedDetails = useSeedStore((s) => s.selectedDetails);
  const presetId = useSeedStore((s) => s.presetId);
  const seeds = useSeedStore((s) => s.seeds);
  const setSeeds = useSeedStore((s) => s.setSeeds);
  const setPinnedSeeds = useSeedStore((s) => s.setPinnedSeeds);

  const [copied, setCopied] = useState(false);

  if (!detailsOpen) return null;

  const seedRecord = selectedDetails?.seed;

  const handleCopyExchange = async () => {
    if (!seedRecord) return;
    let ex = selectedDetails?.exchangeString || seedRecord.exchangeString;
    if (!ex) {
      ex = await window.fsfApi.buildExchangeString(presetId, seedRecord.seed);
    }
    await navigator.clipboard.writeText(ex);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleTogglePin = async () => {
    if (!seedRecord) return;
    const isPinned = seeds.find((s) => s.seed === seedRecord.seed)?.pinned ?? seedRecord.pinned ?? false;
    const nextPinned = !isPinned;
    await window.fsfApi.togglePinSeed(presetId, seedRecord.seed, nextPinned);
    setSeeds(seeds.map((s) => (s.seed === seedRecord.seed ? { ...s, pinned: nextPinned } : s)));
    const pins = await window.fsfApi.getPinnedSeeds(presetId);
    setPinnedSeeds(pins);
  };

  const isPinned = seedRecord
    ? seeds.find((s) => s.seed === seedRecord.seed)?.pinned ?? seedRecord.pinned ?? false
    : false;

  const m = seedRecord?.metrics;
  const touchingPairs = selectedDetails?.previews.nauvis?.overlay.touchingOrePairs;

  return (
    <aside className="fsf-details fsf-scroll" aria-label="Selected seed details">
      <div className="fsf-panel-heading">
        <span className="fsf-panel-title">
          SURFACE TELEMETRY — {(PLANET_LABELS[activePlanet] ?? activePlanet).toUpperCase()}
        </span>
      </div>

      {!seedRecord || !m ? (
        <div
          className="fsf-inset-box"
          style={{ padding: 12, color: 'var(--muted)', fontSize: 12, lineHeight: 1.45 }}
        >
          Select or probe a seed to inspect Nauvis 2.1 defense/oil metrics, Space Age planet landings,
          and copy its ready-to-paste Map Exchange String. Hover any metric card for detailed formulas.
        </div>
      ) : (
        <>
          {/* Hero Planet Portrait + Seed Header */}
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <div
              className="fsf-inset-box"
              style={{
                width: 78,
                height: 78,
                flexShrink: 0,
                display: 'grid',
                placeItems: 'center',
                background: 'radial-gradient(circle, #514e48, #242321 74%)'
              }}
            >
              <img
                src={`factorio-icon://starmap/${activePlanet}`}
                alt={activePlanet}
                style={{ width: 66, height: 66, objectFit: 'contain' }}
              />
            </div>

            <div
              style={{
                flex: 1,
                minWidth: 0,
                padding: '7px 9px',
                background: 'linear-gradient(#4f4b44, #383632)',
                border: '2px solid var(--line)',
                borderLeft: '4px solid var(--accent)'
              }}
            >
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: 'var(--accent-bright)',
                  fontFamily: 'var(--font-plex-mono)'
                }}
              >
                Seed {seedRecord.seed}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2 }}>
                Score:{' '}
                <strong style={{ color: seedRecord.gateCheck.passed ? 'var(--ok)' : 'var(--danger)' }}>
                  {seedRecord.compositeScore.toFixed(1)}
                </strong>{' '}
                / 100
              </div>
              <div style={{ fontSize: 10, color: seedRecord.gateCheck.passed ? 'var(--ok)' : 'var(--danger)' }}>
                {seedRecord.gateCheck.passed ? 'All Hard Gates Passed' : `Failed: ${seedRecord.gateCheck.failures[0]}`}
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6 }}>
            <FsfTooltip
              title="Copy 2.1 Exchange String"
              placement="left"
              content="Copies a valid Factorio 2.1 >>>...<<< exchange string preserving all your locked sliders for this seed."
            >
              <button type="button" className="fsf-btn fsf-btn-accent" onClick={() => void handleCopyExchange()}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied 2.1 Exchange String' : 'Copy 2.1 Exchange String'}
              </button>
            </FsfTooltip>
            <FsfTooltip
              title="Pin to Diff View"
              badge="Max 4"
              placement="left"
              content="Add or remove this seed from Pinboard & Diff for side-by-side radar comparison."
            >
              <button type="button" className="fsf-btn" onClick={() => void handleTogglePin()}>
                <Star size={13} fill={isPinned ? 'currentColor' : 'none'} />
                {isPinned ? 'Pinned' : 'Pin'}
              </button>
            </FsfTooltip>
          </div>

          {/* 6-Axis Mini Radar */}
          <div className="fsf-inset-box" style={{ padding: '6px 4px' }}>
            <RadarChart
              size={196}
              series={[
                {
                  label: `Seed ${seedRecord.seed}`,
                  color: '#ffc45d',
                  axes: seedRecord.axes
                }
              ]}
            />
          </div>

          {/* Nauvis Metrics */}
          <div className="details-section-title">Nauvis (2.1 Defense & Acid-Safe Oil)</div>
          <div className="details-metrics-grid">
            <MetricCard metricKey="nauvis_wall_tiles" label="Choke Wall" value={`${m.nauvis_wall_tiles} tiles`} />
            <MetricCard metricKey="nauvis_enclosure" label="Enclosure" value={`${Math.round(m.nauvis_enclosure * 100)}%`} />
            <MetricCard metricKey="nauvis_oil_yield_pct" label="Oil Yield" value={`${m.nauvis_oil_yield_pct}%`} />
            <MetricCard
              metricKey="nauvis_oil_nest_margin"
              label="Oil Nest Margin"
              value={`${m.nauvis_oil_nest_margin} m`}
              valueColor={m.nauvis_oil_nest_margin >= 50 ? 'var(--ok)' : 'var(--warn)'}
            />
            <MetricCard metricKey="nauvis_pollution_abs" label="Pollution Abs" value={`${m.nauvis_pollution_abs}/s`} />
            <MetricCard
              metricKey="nauvis_iron_dist"
              label="Iron / Copper"
              value={`${Math.round(m.nauvis_iron_dist)} / ${Math.round(m.nauvis_copper_dist)} m`}
            />
            <MetricCard
              metricKey="nauvis_ore_tree_coverage"
              label="Ore Tree Cover"
              value={`${Math.round((m.nauvis_ore_tree_coverage ?? 0) * 100)}%`}
              valueColor={
                (m.nauvis_ore_tree_coverage ?? 0) >= 0.2
                  ? 'var(--danger)'
                  : (m.nauvis_ore_tree_coverage ?? 0) >= 0.08
                  ? 'var(--warn)'
                  : 'var(--ok)'
              }
            />
            <MetricCard
              metricKey="nauvis_mixed_ore_tiles"
              label="Mixed Ore Tiles"
              value={(m.nauvis_mixed_ore_tiles ?? 0) === 0 ? '0 (Clean)' : `${m.nauvis_mixed_ore_tiles} tiles`}
              valueColor={(m.nauvis_mixed_ore_tiles ?? 0) > 0 ? 'var(--danger)' : 'var(--ok)'}
              extraNote={touchingPairs && touchingPairs.length > 0 ? `Touching: ${touchingPairs.join(', ')}` : undefined}
            />
          </div>

          {/* Vulcanus Metrics */}
          <div className="details-section-title">Vulcanus</div>
          <div className="details-metrics-grid">
            <MetricCard metricKey="vulcanus_safe_area" label="Safe Plateau" value={`${m.vulcanus_safe_area.toLocaleString()} t²`} />
            <MetricCard metricKey="vulcanus_triad_dist" label="Triad Span" value={`${Math.round(m.vulcanus_triad_dist)} m`} />
            <MetricCard metricKey="vulcanus_acid_yield_pct" label="Acid Yield" value={`${m.vulcanus_acid_yield_pct}%`} />
            <MetricCard
              metricKey="vulcanus_tungsten_tier"
              label="1st Tungsten"
              value={`${Math.round(m.vulcanus_tungsten_dist)}m (${TIER_LABEL[m.vulcanus_tungsten_tier] ?? 'Unknown'})`}
            />
          </div>

          {/* Fulgora Metrics */}
          <div className="details-section-title">Fulgora</div>
          <div className="details-metrics-grid">
            <MetricCard metricKey="fulgora_max_island" label="Max Island" value={`${m.fulgora_max_island.toLocaleString()} t²`} />
            <MetricCard metricKey="fulgora_rail_area" label="Rail-Linked Area" value={`${m.fulgora_rail_area.toLocaleString()} t²`} />
            <MetricCard metricKey="fulgora_vault_count" label="Vaults" value={m.fulgora_vault_count} />
            <MetricCard metricKey="fulgora_scrap_total" label="Reachable Scrap" value={`${m.fulgora_scrap_total.toLocaleString()}k`} />
          </div>

          {/* Gleba Metrics */}
          <div className="details-section-title">Gleba</div>
          <div className="details-metrics-grid">
            <MetricCard metricKey="gleba_marsh_dist" label="Marsh Distance" value={`${Math.round(m.gleba_marsh_dist)} m`} />
            <MetricCard metricKey="gleba_dry_ratio" label="Dry Corridor" value={`${Math.round(m.gleba_dry_ratio * 100)}%`} />
            <MetricCard metricKey="gleba_stone_dist" label="Stone Dist" value={`${Math.round(m.gleba_stone_dist)} m`} />
            <MetricCard metricKey="gleba_egg_clearance" label="Egg Clearance" value={`${Math.round(m.gleba_egg_clearance)} m`} />
          </div>

          {/* Aquilo Metrics */}
          <div className="details-section-title">Aquilo</div>
          <div className="details-metrics-grid">
            <MetricCard metricKey="aquilo_snow_area" label="Snow/Ice Area" value={`${m.aquilo_snow_area.toLocaleString()} t²`} />
            <MetricCard metricKey="aquilo_fluid_span" label="Tri-Fluid Span" value={`${Math.round(m.aquilo_fluid_span)} m`} />
          </div>
        </>
      )}
    </aside>
  );
};
