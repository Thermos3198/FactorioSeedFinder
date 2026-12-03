import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Cpu, Globe, Keyboard, Rocket } from 'lucide-react';

type GuideTab = 'quickstart' | 'pipeline' | 'planets' | 'controls';

export const GuideModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<GuideTab>('quickstart');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="fsf-dialog"
      style={{ width: 'min(820px, 94vw)' }}
      aria-labelledby="guide-modal-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
    >
      <div className="fsf-panel-heading" style={{ margin: 0, padding: '8px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BookOpen size={15} color="#ffc45d" />
          <h1 id="guide-modal-title" className="fsf-panel-title" style={{ margin: 0, fontSize: 14 }}>
            FIELD MANUAL — FACTORIO 2.1 SEED FINDER
          </h1>
        </div>
        <button type="button" className="fsf-btn" autoFocus onClick={onClose}>
          Close
        </button>
      </div>

      {/* Navigation Tabs */}
      <div
        style={{
          padding: '8px 14px',
          borderBottom: '1px solid var(--line)',
          background: 'rgba(0,0,0,0.2)',
          display: 'flex',
          gap: 6,
          flexWrap: 'wrap'
        }}
      >
        <div className="fsf-segmented" role="tablist" aria-label="Guide sections">
          <button type="button" role="tab" aria-selected={tab === 'quickstart'} aria-pressed={tab === 'quickstart'} onClick={() => setTab('quickstart')}>
            <Rocket size={12} style={{ marginRight: 5 }} /> Quick Start
          </button>
          <button type="button" role="tab" aria-selected={tab === 'pipeline'} aria-pressed={tab === 'pipeline'} onClick={() => setTab('pipeline')}>
            <Cpu size={12} style={{ marginRight: 5 }} /> How Scanning Works
          </button>
          <button type="button" role="tab" aria-selected={tab === 'planets'} aria-pressed={tab === 'planets'} onClick={() => setTab('planets')}>
            <Globe size={12} style={{ marginRight: 5 }} /> 5-Planet Metrics
          </button>
          <button type="button" role="tab" aria-selected={tab === 'controls'} aria-pressed={tab === 'controls'} onClick={() => setTab('controls')}>
            <Keyboard size={12} style={{ marginRight: 5 }} /> Map Legend & Shortcuts
          </button>
        </div>
      </div>

      <div className="fsf-scroll" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
        {tab === 'quickstart' && (
          <>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
              In Factorio 2.1 Space Age, a single map seed controls Nauvis alongside Vulcanus, Fulgora, Gleba, and Aquilo.
              This finder scores all five surfaces simultaneously using your local Factorio 2.1 engine.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div className="fsf-inset-box" style={{ padding: 10 }}>
                <div style={{ color: 'var(--accent-bright)', fontWeight: 700, fontSize: 12, marginBottom: 4 }}>
                  1. Pick an Archetype or Sliders
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', lineHeight: 1.45 }}>
                  Choose a playstyle preset in the top-left (like <em>Space Age Rush</em> or <em>Deathworld</em>), or open{' '}
                  <strong>Exchange String</strong> to paste an existing map string and lock your custom sliders.
                </div>
              </div>
              <div className="fsf-inset-box" style={{ padding: 10 }}>
                <div style={{ color: 'var(--accent-bright)', fontWeight: 700, fontSize: 12, marginBottom: 4 }}>
                  2. Scan or Probe Seeds
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', lineHeight: 1.45 }}>
                  Click <strong>Start Scan</strong> to launch parallel headless Factorio workers, or enter any seed number and
                  click <strong>Probe Seed</strong> to inspect it right away.
                </div>
              </div>
              <div className="fsf-inset-box" style={{ padding: 10 }}>
                <div style={{ color: 'var(--accent-bright)', fontWeight: 700, fontSize: 12, marginBottom: 4 }}>
                  3. Inspect All 5 Planets & Blueprints
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', lineHeight: 1.45 }}>
                  Click any seed in <strong>Ranked Seeds</strong>, switch planets from the top-center toolbar, and toggle
                  choke walls, Demolisher zones, pollution heatmaps, or drag a blueprint onto spawn.
                </div>
              </div>
              <div className="fsf-inset-box" style={{ padding: 10 }}>
                <div style={{ color: 'var(--accent-bright)', fontWeight: 700, fontSize: 12, marginBottom: 4 }}>
                  4. Pin Finalists & Play
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', lineHeight: 1.45 }}>
                  Star (★) 2–4 favorites to compare every metric in <strong>Pinboard & Diff</strong>, then click{' '}
                  <strong>Copy 2.1 Exchange String</strong> and paste it into Factorio → New Game → Import map exchange string.
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'pipeline' && (
          <>
            <div className="details-section-title">Two-Stage Hybrid Pipeline</div>
            <div className="fsf-inset-box" style={{ padding: 10, fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
              <div>
                <strong style={{ color: 'var(--accent-bright)' }}>Stage 1 — Zero-Chunk C++ Noise Filter:</strong> Evaluates
                Factorio 2.1 terrain, crude-oil mounds, and biome probabilities without generating chunks. Rejects bad seeds
                in milliseconds. With <em>Stage 1 Enabled</em>, only candidates with a realistic chance to pass your Hard Gates
                advance to chunk generation.
              </div>
              <div style={{ marginTop: 8 }}>
                <strong style={{ color: 'var(--ok)' }}>Stage 2 — Headless Factorio 2.1 Verification:</strong> Generates bounded
                chunks inside real Factorio processes to catch RNG pumpjack yields, exact enemy spawner distances, starter tree
                obstructions over ore, and overlapping mixed ore patches. Surviving Top-K / clicked seeds automatically upgrade to
                crisp 2×2-tile previews.
              </div>
            </div>

            <div className="details-section-title">Understanding Live Readouts</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <div className="fsf-inset-box" style={{ padding: 8, fontSize: 11.5 }}>
                <strong style={{ color: 'var(--ink)', fontFamily: 'var(--font-plex-mono)' }}>TESTED & RATE</strong>
                <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                  Total candidate seeds evaluated across Stage 1 + Stage 2 and live seeds/second throughput across all active workers.
                </div>
              </div>
              <div className="fsf-inset-box" style={{ padding: 8, fontSize: 11.5 }}>
                <strong style={{ color: 'var(--ink)', fontFamily: 'var(--font-plex-mono)' }}>S1 % & MATCHED</strong>
                <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                  Percentage passing Stage 1 noise checks, and total verified Stage 2 seeds saved to your SQLite database (re-rank
                  instantaneously anytime in Formula & Gates).
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'planets' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 11.5, color: 'var(--ink-soft)' }}>
            <div className="fsf-inset-box" style={{ padding: 9 }}>
              <strong style={{ color: 'var(--accent-bright)' }}>Nauvis (Homeworld):</strong> Calculates exact Dinic max-flow/min-cut
              choke wall length, water/cliff enclosure %, grass & forest pollution absorption, starter oil yield % and 2.1
              acid-spew nest margin, tree obstruction on starter ore drills, and touching/mixed ore tile penalties.
            </div>
            <div className="fsf-inset-box" style={{ padding: 9 }}>
              <strong style={{ color: '#e07b42' }}>Vulcanus:</strong> Measures contiguous walkable plateau free of lava and
              Demolisher territories, distances to safe Coal + Calcite + Sulfuric Acid geysers, acid yield %, and earliest
              Tungsten territory tier.
            </div>
            <div className="fsf-inset-box" style={{ padding: 9 }}>
              <strong style={{ color: '#b48ee8' }}>Fulgora:</strong> Finds largest contiguous buildable plateau, total island area
              linked by shallow oil oceans or ≤16-tile deep-oil elevated rail bridges, Vault ruin count, and total reachable Scrap.
            </div>
            <div className="fsf-inset-box" style={{ padding: 9 }}>
              <strong style={{ color: '#78d468' }}>Gleba:</strong> Finds the shortest Yumako-to-Jellynut fertile soil pair (minimizing
              spoilage transit time), landfill-free dry corridor ratio between them, Stone distance, and Pentapod egg-raft clearance.
            </div>
            <div className="fsf-inset-box" style={{ padding: 9 }}>
              <strong style={{ color: 'var(--cyan)' }}>Aquilo:</strong> Evaluates clustered natural snow/ice area near landing, inner
              island density, and minimal pipe span linking Spawn, Crude Oil, Lithium Brine, and Fluorine Vents.
            </div>
          </div>
        )}

        {tab === 'controls' && (
          <>
            <div className="details-section-title">Map Colors & Overlay Swatches</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, fontSize: 11.5 }}>
              <div className="fsf-inset-box fsf-legend-row" style={{ padding: 7 }}>
                <span className="fsf-legend-swatch" style={{ background: '#4cd4e8' }} />
                <span><strong>Cyan Wall Line:</strong> Exact min-cut choke wall perimeter</span>
              </div>
              <div className="fsf-inset-box fsf-legend-row" style={{ padding: 7 }}>
                <span className="fsf-legend-swatch" style={{ background: '#5db85b' }} />
                <span><strong>Bright Land Highlight:</strong> Safe Nauvis / Vulcanus / Fulgora zone</span>
              </div>
              <div className="fsf-inset-box fsf-legend-row" style={{ padding: 7 }}>
                <span className="fsf-legend-swatch" style={{ background: '#2d7a22' }} />
                <span><strong>Dark Green Canopy:</strong> Tree clusters (yellow/red drill cover if on ore)</span>
              </div>
              <div className="fsf-inset-box fsf-legend-row" style={{ padding: 7 }}>
                <span className="fsf-legend-swatch" style={{ background: '#ffc45d' }} />
                <span><strong>Amber Warning Badge:</strong> Mixed / touching ore borders (&le;2 tiles)</span>
              </div>
              <div className="fsf-inset-box fsf-legend-row" style={{ padding: 7 }}>
                <span className="fsf-legend-swatch" style={{ background: '#d9534f' }} />
                <span><strong>Red Clusters / Polygons:</strong> Biter spawners or Demolisher territory</span>
              </div>
              <div className="fsf-inset-box fsf-legend-row" style={{ padding: 7 }}>
                <span className="fsf-legend-swatch" style={{ background: '#e352f5' }} />
                <span><strong>Purple Fluid Dots:</strong> Oil / Vent wellheads with summed yield %</span>
              </div>
            </div>

            <div className="details-section-title">Mouse & Keyboard Controls</div>
            <div className="fsf-inset-box" style={{ padding: 10, fontSize: 11.5, color: 'var(--ink-soft)', lineHeight: 1.7 }}>
              <div>• <strong>Drag Canvas:</strong> Pan map • <strong>Mouse Wheel:</strong> Zoom toward cursor</div>
              <div>• <strong>Drag Blueprint Overlay:</strong> Test base/mall placement • <strong>R:</strong> Rotate blueprint 90°</div>
              <div>• <strong>↑ / ↓ in Ranked Seeds:</strong> Step through candidate seeds • <strong>?</strong> Toggle this Field Manual</div>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
};
