import React, { useState } from 'react';
import { Check, Copy, Star } from 'lucide-react';
import { PLANET_LABELS } from '../../shared/types/telemetry';
import { useSeedStore } from '../state/useSeedStore';
import { RadarChart } from './RadarChart';

const TIER_LABEL = ['None (Safe)', 'Small', 'Medium', 'Big'];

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
          and copy its ready-to-paste Map Exchange String.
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
            <button type="button" className="fsf-btn fsf-btn-accent" onClick={() => void handleCopyExchange()}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied 2.1 Exchange String' : 'Copy 2.1 Exchange String'}
            </button>
            <button type="button" className="fsf-btn" onClick={() => void handleTogglePin()}>
              <Star size={13} fill={isPinned ? 'currentColor' : 'none'} />
              {isPinned ? 'Pinned' : 'Pin'}
            </button>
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
            <div className="details-metric-card">
              <span className="details-metric-label">Choke Wall</span>
              <span className="details-metric-value">{m.nauvis_wall_tiles} tiles</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Enclosure</span>
              <span className="details-metric-value">{Math.round(m.nauvis_enclosure * 100)}%</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Oil Yield</span>
              <span className="details-metric-value">{m.nauvis_oil_yield_pct}%</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Oil Nest Margin</span>
              <span
                className="details-metric-value"
                style={{ color: m.nauvis_oil_nest_margin >= 50 ? 'var(--ok)' : 'var(--warn)' }}
              >
                {m.nauvis_oil_nest_margin} m
              </span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Pollution Abs</span>
              <span className="details-metric-value">{m.nauvis_pollution_abs}/s</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Iron / Copper</span>
              <span className="details-metric-value">
                {Math.round(m.nauvis_iron_dist)} / {Math.round(m.nauvis_copper_dist)} m
              </span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Ore Tree Cover</span>
              <span
                className="details-metric-value"
                style={{
                  color:
                    (m.nauvis_ore_tree_coverage ?? 0) >= 0.2
                      ? 'var(--danger)'
                      : (m.nauvis_ore_tree_coverage ?? 0) >= 0.08
                      ? 'var(--warn)'
                      : 'var(--ok)'
                }}
              >
                {Math.round((m.nauvis_ore_tree_coverage ?? 0) * 100)}%
              </span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Mixed Ore Tiles</span>
              <span
                className="details-metric-value"
                style={{ color: (m.nauvis_mixed_ore_tiles ?? 0) > 0 ? 'var(--danger)' : 'var(--ok)' }}
                title={selectedDetails?.previews.nauvis?.overlay.touchingOrePairs?.join(', ') ?? ''}
              >
                {(m.nauvis_mixed_ore_tiles ?? 0) === 0
                  ? '0 (Clean)'
                  : `${m.nauvis_mixed_ore_tiles} tiles`}
              </span>
            </div>
          </div>

          {/* Vulcanus Metrics */}
          <div className="details-section-title">Vulcanus</div>
          <div className="details-metrics-grid">
            <div className="details-metric-card">
              <span className="details-metric-label">Safe Plateau</span>
              <span className="details-metric-value">{m.vulcanus_safe_area.toLocaleString()} t²</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Triad Span</span>
              <span className="details-metric-value">{Math.round(m.vulcanus_triad_dist)} m</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Acid Yield</span>
              <span className="details-metric-value">{m.vulcanus_acid_yield_pct}%</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">1st Tungsten</span>
              <span className="details-metric-value">
                {Math.round(m.vulcanus_tungsten_dist)}m ({TIER_LABEL[m.vulcanus_tungsten_tier] ?? 'Unknown'})
              </span>
            </div>
          </div>

          {/* Fulgora Metrics */}
          <div className="details-section-title">Fulgora</div>
          <div className="details-metrics-grid">
            <div className="details-metric-card">
              <span className="details-metric-label">Max Island</span>
              <span className="details-metric-value">{m.fulgora_max_island.toLocaleString()} t²</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Rail-Linked Area</span>
              <span className="details-metric-value">{m.fulgora_rail_area.toLocaleString()} t²</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Vaults</span>
              <span className="details-metric-value">{m.fulgora_vault_count}</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Reachable Scrap</span>
              <span className="details-metric-value">{m.fulgora_scrap_total.toLocaleString()}k</span>
            </div>
          </div>

          {/* Gleba Metrics */}
          <div className="details-section-title">Gleba</div>
          <div className="details-metrics-grid">
            <div className="details-metric-card">
              <span className="details-metric-label">Marsh Distance</span>
              <span className="details-metric-value">{Math.round(m.gleba_marsh_dist)} m</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Dry Corridor</span>
              <span className="details-metric-value">{Math.round(m.gleba_dry_ratio * 100)}%</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Stone Dist</span>
              <span className="details-metric-value">{Math.round(m.gleba_stone_dist)} m</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Egg Clearance</span>
              <span className="details-metric-value">{Math.round(m.gleba_egg_clearance)} m</span>
            </div>
          </div>

          {/* Aquilo Metrics */}
          <div className="details-section-title">Aquilo</div>
          <div className="details-metrics-grid">
            <div className="details-metric-card">
              <span className="details-metric-label">Snow/Ice Area</span>
              <span className="details-metric-value">{m.aquilo_snow_area.toLocaleString()} t²</span>
            </div>
            <div className="details-metric-card">
              <span className="details-metric-label">Tri-Fluid Span</span>
              <span className="details-metric-value">{Math.round(m.aquilo_fluid_span)} m</span>
            </div>
          </div>
        </>
      )}
    </aside>
  );
};
