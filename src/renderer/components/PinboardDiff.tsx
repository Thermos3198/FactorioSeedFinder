import React, { useState } from 'react';
import { Copy, Check, Trash2, Eye } from 'lucide-react';
import { METRIC_DEFINITIONS } from '../../shared/scoring/archetypes';
import { useSeedStore } from '../state/useSeedStore';
import { RadarChart } from './RadarChart';

const PIN_COLORS = ['#ffc45d', '#4cd4e8', '#5db85b', '#e07b42'];

export const PinboardDiff: React.FC = () => {
  const pinnedSeeds = useSeedStore((s) => s.pinnedSeeds);
  const presetId = useSeedStore((s) => s.presetId);
  const seeds = useSeedStore((s) => s.seeds);
  const setSeeds = useSeedStore((s) => s.setSeeds);
  const setPinnedSeeds = useSeedStore((s) => s.setPinnedSeeds);
  const setSelectedSeed = useSeedStore((s) => s.setSelectedSeed);
  const setSelectedDetails = useSeedStore((s) => s.setSelectedDetails);
  const setActiveView = useSeedStore((s) => s.setActiveView);

  const [copiedSeed, setCopiedSeed] = useState<number | null>(null);

  const finalists = pinnedSeeds.slice(0, 4);

  const handleUnpin = async (seedNum: number) => {
    await window.fsfApi.togglePinSeed(presetId, seedNum, false);
    setSeeds(seeds.map((s) => (s.seed === seedNum ? { ...s, pinned: false } : s)));
    setPinnedSeeds(pinnedSeeds.filter((s) => s.seed !== seedNum));
  };

  const handleCopy = async (seedNum: number) => {
    const ex = await window.fsfApi.buildExchangeString(presetId, seedNum);
    await navigator.clipboard.writeText(ex);
    setCopiedSeed(seedNum);
    setTimeout(() => setCopiedSeed(null), 1600);
  };

  const handleInspect = async (seedNum: number) => {
    setSelectedSeed(seedNum);
    const details = await window.fsfApi.getSeedDetails(presetId, seedNum);
    if (details) setSelectedDetails(details);
    setActiveView('inspector');
  };

  return (
    <div
      className="fsf-scroll"
      style={{
        position: 'absolute',
        inset: '46px 10px 10px 332px',
        zIndex: 12,
        overflow: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 12
      }}
    >
      <div className="fsf-panel" style={{ padding: 12 }}>
        <div className="fsf-panel-heading">
          <span className="fsf-panel-title">SEED PINBOARD & MULTI-PLANET DIFF ({finalists.length} / 4)</span>
        </div>

        {finalists.length === 0 ? (
          <div className="fsf-inset-box" style={{ padding: 20, color: 'var(--muted)', fontSize: 13 }}>
            Pin 2 to 4 finalist seeds using the ★ icon in the leaderboard or details drawer to compare their
            6-axis Space Age radar profiles and metric deltas side-by-side.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 14, alignItems: 'center' }}>
            <div className="fsf-inset-box" style={{ padding: 10 }}>
              <RadarChart
                size={256}
                series={finalists.map((s, idx) => ({
                  label: `Seed ${s.seed}`,
                  color: PIN_COLORS[idx % PIN_COLORS.length],
                  axes: s.axes
                }))}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${finalists.length}, minmax(180px, 1fr))`, gap: 8 }}>
              {finalists.map((s, idx) => (
                <div
                  key={s.seed}
                  className="fsf-inset-box"
                  style={{
                    padding: 10,
                    borderTop: `3px solid ${PIN_COLORS[idx % PIN_COLORS.length]}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontFamily: 'var(--font-plex-mono)', color: PIN_COLORS[idx % PIN_COLORS.length] }}>
                      #{s.seed}
                    </strong>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{s.compositeScore.toFixed(1)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: s.gateCheck.passed ? 'var(--ok)' : 'var(--danger)' }}>
                    {s.gateCheck.passed ? 'Gates Passed' : 'Gate Failed'}
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 'auto' }}>
                    <button type="button" className="fsf-btn" style={{ flex: 1 }} onClick={() => void handleInspect(s.seed)}>
                      <Eye size={12} /> Inspect
                    </button>
                    <button type="button" className="fsf-btn fsf-btn-accent" onClick={() => void handleCopy(s.seed)}>
                      {copiedSeed === s.seed ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                    <button type="button" className="fsf-btn" onClick={() => void handleUnpin(s.seed)} aria-label="Unpin">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {finalists.length > 0 && (
        <div className="fsf-panel" style={{ padding: 12 }}>
          <div className="fsf-panel-heading">
            <span className="fsf-panel-title">SIDE-BY-SIDE METRIC DIFF MATRIX</span>
          </div>
          <div className="fsf-inset-box fsf-scroll" style={{ overflowX: 'auto' }}>
            <table className="fsf-table">
              <thead>
                <tr>
                  <th scope="col">Surface</th>
                  <th scope="col">Metric</th>
                  {finalists.map((s, idx) => (
                    <th key={s.seed} scope="col" style={{ color: PIN_COLORS[idx % PIN_COLORS.length] }}>
                      Seed {s.seed}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {METRIC_DEFINITIONS.map((def) => {
                  const vals = finalists.map((s) => s.metrics[def.key]);
                  const best = def.higherIsBetter ? Math.max(...vals) : Math.min(...vals);
                  return (
                    <tr key={def.key}>
                      <td style={{ textTransform: 'capitalize', color: 'var(--muted)' }}>{def.planet}</td>
                      <td style={{ fontFamily: 'var(--font-factorio)', color: 'var(--ink)' }}>{def.label}</td>
                      {finalists.map((s, idx) => {
                        const val = s.metrics[def.key];
                        const isBest = finalists.length > 1 && val === best;
                        return (
                          <td
                            key={s.seed}
                            style={{
                              color: isBest ? 'var(--ok)' : 'var(--ink-soft)',
                              fontWeight: isBest ? 700 : 400
                            }}
                          >
                            {Number.isInteger(val) ? val.toLocaleString() : val.toFixed(2)} {def.unit}
                            {idx > 0 && (
                              <span style={{ fontSize: 10, color: 'var(--muted)', marginLeft: 4 }}>
                                ({val - vals[0] >= 0 ? '+' : ''}
                                {Number.isInteger(val - vals[0]) ? val - vals[0] : (val - vals[0]).toFixed(1)})
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
