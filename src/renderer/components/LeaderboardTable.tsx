import React, { useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { useSeedStore } from '../state/useSeedStore';
import { FsfTooltip } from './FsfTooltip';
import type { SeedRecord } from '../../shared/types/telemetry';

type SortKey = 'score' | 'seed' | 'wall' | 'oil';

export const LeaderboardTable: React.FC = () => {
  const seeds = useSeedStore((s) => s.seeds);
  const selectedSeed = useSeedStore((s) => s.selectedSeed);
  const presetId = useSeedStore((s) => s.presetId);
  const setSelectedSeed = useSeedStore((s) => s.setSelectedSeed);
  const setSelectedDetails = useSeedStore((s) => s.setSelectedDetails);
  const setSeeds = useSeedStore((s) => s.setSeeds);
  const setPinnedSeeds = useSeedStore((s) => s.setPinnedSeeds);

  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [sortDir, setSortDir] = useState<'ascending' | 'descending'>('descending');
  const [statusMsg, setStatusMsg] = useState('');

  const sorted = useMemo(() => {
    const arr = [...seeds];
    const factor = sortDir === 'ascending' ? 1 : -1;
    arr.sort((a, b) => {
      if (sortKey === 'seed') return factor * (a.seed - b.seed);
      if (sortKey === 'wall') return factor * (a.metrics.nauvis_wall_tiles - b.metrics.nauvis_wall_tiles);
      if (sortKey === 'oil') return factor * (a.metrics.nauvis_oil_yield_pct - b.metrics.nauvis_oil_yield_pct);
      if (a.gateCheck.passed !== b.gateCheck.passed) {
        return a.gateCheck.passed ? -1 : 1;
      }
      return factor * (a.compositeScore - b.compositeScore);
    });
    return arr;
  }, [seeds, sortKey, sortDir]);

  const toggleSort = (key: SortKey, label: string) => {
    const nextDir: 'ascending' | 'descending' =
      sortKey === key ? (sortDir === 'ascending' ? 'descending' : 'ascending') : key === 'wall' ? 'ascending' : 'descending';
    setSortKey(key);
    setSortDir(nextDir);
    setStatusMsg(`Sorted by ${label}, ${nextDir}, ${sorted.length} rows`);
  };

  const selectRow = async (row: SeedRecord) => {
    setSelectedSeed(row.seed);
    const details = await window.fsfApi.getSeedDetails(presetId, row.seed);
    if (details) {
      setSelectedDetails(details);
    }
  };

  const handlePin = async (e: React.MouseEvent, row: SeedRecord) => {
    e.stopPropagation();
    const nextPinned = !row.pinned;
    await window.fsfApi.togglePinSeed(presetId, row.seed, nextPinned);
    setSeeds(seeds.map((s) => (s.seed === row.seed ? { ...s, pinned: nextPinned } : s)));
    const pins = await window.fsfApi.getPinnedSeeds(presetId);
    setPinnedSeeds(pins);
  };

  const onTableKeyDown = (e: React.KeyboardEvent) => {
    if (sorted.length === 0) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const idx = sorted.findIndex((s) => s.seed === selectedSeed);
    const nextIdx =
      e.key === 'ArrowDown'
        ? Math.min(sorted.length - 1, idx + 1)
        : Math.max(0, idx <= 0 ? 0 : idx - 1);
    void selectRow(sorted[nextIdx]);
  };

  return (
    <div
      className="fsf-panel"
      style={{
        flex: 1,
        minHeight: 0,
        padding: 9,
        display: 'flex',
        flexDirection: 'column',
        gap: 6
      }}
    >
      <div className="fsf-panel-heading">
        <span className="fsf-panel-title">RANKED SEEDS ({sorted.length})</span>
        <span style={{ fontSize: 10, color: 'var(--muted)' }}>↑/↓ Step</span>
      </div>

      <div className="sr-only-live" role="status">
        {statusMsg}
      </div>

      <div
        className="fsf-inset-box fsf-scroll"
        role="region"
        aria-labelledby="leaderboard-caption"
        tabIndex={0}
        onKeyDown={onTableKeyDown}
        style={{ flex: 1, minHeight: 0, overflow: 'auto' }}
      >
        <table id="seed-leaderboard" className="fsf-table">
          <caption id="leaderboard-caption" className="sr-only-live">
            Scored Factorio 2.1 Space Age Seeds
          </caption>
          <thead>
            <tr>
              <th scope="col" aria-sort={sortKey === 'seed' ? sortDir : undefined}>
                <FsfTooltip title="Map Seed" placement="top" content="32-bit Factorio map generator seed. Click a row to inspect all 5 Space Age surfaces.">
                  <button type="button" aria-description="Sortable" onClick={() => toggleSort('seed', 'Seed')}>
                    Seed <span className="sort-arrow" aria-hidden="true" />
                  </button>
                </FsfTooltip>
              </th>
              <th scope="col" aria-sort={sortKey === 'score' ? sortDir : undefined}>
                <FsfTooltip
                  title="Composite Archetype Score"
                  badge="0–100"
                  placement="top"
                  content="Green ≥ 75 (Strong match), Amber (Passed all Hard Gates), Red (Failed a Hard Gate — capped below passing seeds)."
                >
                  <button type="button" aria-description="Sortable" onClick={() => toggleSort('score', 'Score')}>
                    Score <span className="sort-arrow" aria-hidden="true" />
                  </button>
                </FsfTooltip>
              </th>
              <th scope="col" aria-sort={sortKey === 'wall' ? sortDir : undefined}>
                <FsfTooltip title="Min-Cut Choke Wall" badge="Lower = Better" placement="top" content="Shortest wall length (in tiles) needed to enclose Nauvis spawn using water & cliffs as natural barriers.">
                  <button type="button" aria-description="Sortable" onClick={() => toggleSort('wall', 'Wall')}>
                    Wall <span className="sort-arrow" aria-hidden="true" />
                  </button>
                </FsfTooltip>
              </th>
              <th scope="col" aria-sort={sortKey === 'oil' ? sortDir : undefined}>
                <FsfTooltip title="Starter Crude Oil Yield" badge="Higher = Better" placement="top" content="Combined yield % of the best starter crude-oil cluster (100% = one normal pumpjack).">
                  <button type="button" aria-description="Sortable" onClick={() => toggleSort('oil', 'Oil')}>
                    Oil% <span className="sort-arrow" aria-hidden="true" />
                  </button>
                </FsfTooltip>
              </th>
              <th scope="col">Pin</th>
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', color: 'var(--muted)', padding: '18px 8px', whiteSpace: 'normal', lineHeight: 1.45 }}>
                  No verified seeds in this preset yet — click <strong>Start Scan</strong> or <strong>Probe Seed</strong> above.
                </td>
              </tr>
            ) : (
              sorted.map((row) => {
                const isSelected = row.seed === selectedSeed;
                return (
                  <tr
                    key={row.seed}
                    className={isSelected ? 'is-selected' : undefined}
                    onClick={() => void selectRow(row)}
                  >
                    <td>{row.seed}</td>
                    <td
                      style={{
                        color: !row.gateCheck.passed
                          ? 'var(--danger)'
                          : row.compositeScore >= 75
                          ? 'var(--ok)'
                          : 'var(--accent-bright)',
                        fontWeight: 700
                      }}
                    >
                      {row.compositeScore.toFixed(1)}
                    </td>
                    <td>{row.metrics.nauvis_wall_tiles}</td>
                    <td>{row.metrics.nauvis_oil_yield_pct}%</td>
                    <td>
                      <button
                        type="button"
                        onClick={(e) => void handlePin(e, row)}
                        aria-label={row.pinned ? `Unpin seed ${row.seed}` : `Pin seed ${row.seed}`}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: row.pinned ? 'var(--accent-bright)' : 'var(--muted)',
                          padding: 2
                        }}
                      >
                        <Star size={13} fill={row.pinned ? 'currentColor' : 'none'} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
