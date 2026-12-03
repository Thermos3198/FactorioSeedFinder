import React, { useEffect, useState } from 'react';
import { Play, Pause, Square, Crosshair, Loader2 } from 'lucide-react';
import { BUILTIN_ARCHETYPES } from '../../shared/scoring/archetypes';
import { PLANET_LABELS } from '../../shared/types/telemetry';
import { useSeedStore } from '../state/useSeedStore';
import { FsfTooltip, HelpTip } from './FsfTooltip';
import type { ScanConfig } from '../../shared/types/ipc';

interface ScannerPanelProps {
  onProfileApplied: (profileId: string) => void;
}

const PLANET_WEIGHT_HINTS: Record<string, string> = {
  nauvis: 'Controls Nauvis survival, choke walls, starter ore quality, and acid-safe oil share.',
  vulcanus: 'Controls safe volcanic plateau area, coal/calcite/acid triad, and tungsten tier share.',
  fulgora: 'Controls vault island size, elevated-rail span area, and scrap richness share.',
  gleba: 'Controls Yumako-to-Jellynut spoilage distance, dry corridor, and stone share.',
  aquilo: 'Controls clustered snow/ice starter area and tri-fluid pipe span share.'
};

export const ScannerPanel: React.FC<ScannerPanelProps> = ({ onProfileApplied }) => {
  const install = useSeedStore((s) => s.install);
  const settings = useSeedStore((s) => s.settings);
  const planets = useSeedStore((s) => s.planets);
  const presetId = useSeedStore((s) => s.presetId);
  const presetName = useSeedStore((s) => s.presetName);
  const exchangeTemplate = useSeedStore((s) => s.exchangeTemplate);
  const mapGenSettingsJson = useSeedStore((s) => s.mapGenSettingsJson);
  const mapSettingsJson = useSeedStore((s) => s.mapSettingsJson);
  const seedStart = useSeedStore((s) => s.seedStart);
  const seedEnd = useSeedStore((s) => s.seedEnd);
  const randomMode = useSeedStore((s) => s.randomMode);
  const stage1Enabled = useSeedStore((s) => s.stage1Enabled);
  const stage1EnclosureMin = useSeedStore((s) => s.stage1EnclosureMin);
  const activeProfile = useSeedStore((s) => s.activeProfile);
  const scanProgress = useSeedStore((s) => s.scanProgress);

  const setScanParams = useSeedStore((s) => s.setScanParams);
  const setActiveProfile = useSeedStore((s) => s.setActiveProfile);
  const setSeeds = useSeedStore((s) => s.setSeeds);
  const setSelectedSeed = useSeedStore((s) => s.setSelectedSeed);
  const setSelectedDetails = useSeedStore((s) => s.setSelectedDetails);
  const setSettings = useSeedStore((s) => s.setSettings);

  const [probeSeedInput, setProbeSeedInput] = useState('424242');
  const [probing, setProbing] = useState(false);
  const [actionError, setActionError] = useState('');
  const [pendingTransition, setPendingTransition] = useState<'stopping' | 'pausing' | null>(null);

  useEffect(() => {
    if (
      scanProgress.status === 'idle' ||
      scanProgress.status === 'paused' ||
      scanProgress.status === 'completed' ||
      scanProgress.status === 'error'
    ) {
      setPendingTransition(null);
    }
  }, [scanProgress.status]);

  const buildScanConfig = (): ScanConfig => ({
    presetId,
    presetName,
    exchangeStringTemplate: exchangeTemplate,
    mapGenSettingsJson,
    mapSettingsJson,
    seedStart,
    seedEnd,
    randomMode,
    workerCount: settings.workerCount,
    useCustomMods: settings.useCustomMods,
    customModsPath: settings.customModsPath,
    activePlanets: planets.map((p) => p.name),
    nauvisChunkRadius: settings.nauvisChunkRadius,
    offworldChunkRadius: settings.offworldChunkRadius,
    stage1Enabled,
    stage1EnclosureMin,
    scoringProfile: activeProfile
  });

  const isStopping = scanProgress.status === 'stopping' || pendingTransition === 'stopping';
  const isPausing = !isStopping && (scanProgress.status === 'pausing' || pendingTransition === 'pausing');
  const isRunning = !isStopping && !isPausing && scanProgress.status === 'running';
  const isPaused = !isStopping && !isPausing && scanProgress.status === 'paused';

  const handleStartOrResume = async () => {
    if (isStopping || isPausing || isRunning) return;
    setActionError('');
    try {
      if (isPaused) {
        await window.fsfApi.resumeScan();
      } else {
        await window.fsfApi.startScan(buildScanConfig());
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePause = async () => {
    if (isStopping || isPausing) return;
    setActionError('');
    setPendingTransition('pausing');
    try {
      await window.fsfApi.pauseScan();
    } catch (err) {
      setPendingTransition(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStop = async () => {
    if (isStopping) return;
    setActionError('');
    setPendingTransition('stopping');
    try {
      await window.fsfApi.stopScan();
    } catch (err) {
      setPendingTransition(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleProbeSingle = async () => {
    const seedNum = Number(probeSeedInput.trim());
    if (!Number.isInteger(seedNum) || seedNum < 0) {
      setActionError('Enter a valid non-negative integer seed');
      return;
    }
    setActionError('');
    setProbing(true);
    try {
      const details = await window.fsfApi.probeSingleSeed(buildScanConfig(), seedNum);
      setSelectedSeed(details.seed.seed);
      setSelectedDetails(details);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  };

  const handleArchetypeChange = async (id: string) => {
    const found = BUILTIN_ARCHETYPES.find((a) => a.id === id);
    if (!found) return;
    setActiveProfile(found);
    const ranked = await window.fsfApi.rerankSeeds(presetId, found, 200);
    setSeeds(ranked);
    onProfileApplied(id);
  };

  const handlePlanetWeight = async (planet: string, value: number) => {
    const updated = {
      ...activeProfile,
      planetWeights: { ...activeProfile.planetWeights, [planet]: value }
    };
    setActiveProfile(updated);
    const ranked = await window.fsfApi.rerankSeeds(presetId, updated, 200);
    setSeeds(ranked);
  };

  return (
    <div className="fsf-panel" style={{ padding: 9, display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div className="fsf-panel-heading">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span className="fsf-panel-title">SCAN ENGINE & ARCHETYPE</span>
          <HelpTip title="Scan Engine" badge="2-Stage Pool">
            Launches persistent headless Factorio 2.1 workers across your CPU cores. Stage 1 discards bad seeds in
            microseconds via noise properties; Stage 2 verifies exact entities, RNG yields, and spatial graphs.
          </HelpTip>
        </span>
        <span
          style={{
            fontFamily: 'var(--font-plex-mono)',
            fontSize: 10,
            color: install?.found ? 'var(--ok)' : 'var(--danger)'
          }}
        >
          {install?.found ? `v${install.version}` : 'NO BINARY'}
        </span>
      </div>

      {/* Scan mode & worker count */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 5, alignItems: 'center' }}>
        <div className="fsf-segmented">
          <FsfTooltip
            title="Random Seed Sampling"
            placement="bottom"
            content="Tests random 32-bit seeds across the entire Space Age seed space (recommended for open discovery)."
          >
            <button
              type="button"
              aria-pressed={randomMode}
              onClick={() => setScanParams({ randomMode: true })}
            >
              Random Seeds
            </button>
          </FsfTooltip>
          <FsfTooltip
            title="Sequential Seed Range"
            placement="bottom"
            content="Walks seeds incrementally from Start Seed to End Seed for reproducible or shared range sweeps."
          >
            <button
              type="button"
              aria-pressed={!randomMode}
              onClick={() => setScanParams({ randomMode: false })}
            >
              Range
            </button>
          </FsfTooltip>
        </div>

        <FsfTooltip
          title="Headless Factorio Workers"
          badge="1–16 Processes"
          placement="right"
          content="Parallel headless Factorio 2.1 processes running scans. Matching physical core count (~8 on an 8C/16T CPU) gives best throughput."
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--ink-soft)' }}>
            Workers
            <input
              type="number"
              min={1}
              max={16}
              className="fsf-input"
              style={{ width: 46, padding: '2px 5px', fontFamily: 'var(--font-plex-mono)' }}
              value={settings.workerCount}
              onChange={(e) => {
                const wc = Math.max(1, Math.min(16, Number(e.target.value) || 1));
                const next = { ...settings, workerCount: wc };
                setSettings(next);
                void window.fsfApi.saveSettings({ workerCount: wc });
              }}
            />
          </label>
        </FsfTooltip>
      </div>

      {!randomMode && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          <input
            type="number"
            className="fsf-input"
            aria-label="Start seed"
            value={seedStart}
            onChange={(e) => setScanParams({ seedStart: Number(e.target.value) || 1 })}
          />
          <input
            type="number"
            className="fsf-input"
            aria-label="End seed"
            value={seedEnd}
            onChange={(e) => setScanParams({ seedEnd: Number(e.target.value) || 10000 })}
          />
        </div>
      )}

      {/* Stage 1 fast noise filter toggle */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--ink-soft)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <input
            id="stage1-toggle"
            type="checkbox"
            checked={stage1Enabled}
            onChange={(e) => setScanParams({ stage1Enabled: e.target.checked })}
          />
          <label htmlFor="stage1-toggle" style={{ cursor: 'pointer' }}>
            Stage 1 Fast Noise Prescreen
          </label>
          <HelpTip title="Stage 1 Fast Prescreen" badge="15×–400× Speed">
            Evaluates zero-chunk Factorio 2.1 noise (land, oil patches, Fulgora islands, Gleba marshes, Vulcanus lava, Aquilo ice)
            before generating full map chunks, skipping seeds guaranteed to fail your Hard Gates. Disable if you want every
            single seed scored on the leaderboard regardless of gates.
          </HelpTip>
        </span>
        {stage1Enabled && (
          <span style={{ fontFamily: 'var(--font-plex-mono)', fontSize: 10 }}>
            Enc ≥ {Math.round(stage1EnclosureMin * 100)}%
          </span>
        )}
      </div>

      {stage1Enabled && (
        <FsfTooltip
          title="Minimum Water Enclosure Gate"
          badge={`${Math.round(stage1EnclosureMin * 100)}%`}
          placement="right"
          content="Discards seeds before chunk generation if fewer than this % of radial rays around spawn hit natural water or cliffs. Keep at 0% for general maps, or 50%+ for island/peninsula fortresses."
        >
          <input
            type="range"
            min={0}
            max={0.85}
            step={0.05}
            aria-label="Stage 1 minimum enclosure gate"
            value={stage1EnclosureMin}
            onChange={(e) => setScanParams({ stage1EnclosureMin: Number(e.target.value) })}
          />
        </FsfTooltip>
      )}

      {/* Action buttons with flicker-free Stopping / Pausing lock */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 4 }}>
        {isStopping ? (
          <button
            type="button"
            className="fsf-btn"
            disabled
            style={{ gridColumn: '1 / -1', color: 'var(--warn)' }}
          >
            <Loader2 size={12} className="fsf-spin" /> Stopping workers cleanly...
          </button>
        ) : isPausing ? (
          <>
            <button type="button" className="fsf-btn" disabled style={{ color: 'var(--warn)' }}>
              <Loader2 size={12} className="fsf-spin" /> Pausing...
            </button>
            <button type="button" className="fsf-btn" disabled>
              <Square size={11} /> Stop
            </button>
          </>
        ) : (
          <>
            {!isRunning ? (
              <button
                type="button"
                className="fsf-btn fsf-btn-accent"
                disabled={!install?.found}
                onClick={() => void handleStartOrResume()}
              >
                <Play size={12} /> {isPaused ? 'Resume Scan' : 'Start Scan'}
              </button>
            ) : (
              <button type="button" className="fsf-btn" onClick={() => void handlePause()}>
                <Pause size={12} /> Pause
              </button>
            )}
            <button
              type="button"
              className="fsf-btn"
              disabled={!isRunning && !isPaused}
              onClick={() => void handleStop()}
            >
              <Square size={11} /> Stop
            </button>
          </>
        )}
      </div>

      {/* Single seed quick probe */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 4 }}>
        <input
          type="text"
          className="fsf-input"
          aria-label="Seed number to probe"
          style={{ fontFamily: 'var(--font-plex-mono)' }}
          value={probeSeedInput}
          onChange={(e) => setProbeSeedInput(e.target.value)}
          placeholder="Seed #"
        />
        <FsfTooltip
          title="Direct Seed Probe"
          badge="Full Step=2"
          placement="right"
          content="Immediately generates and scores the entered seed number on all active planets with full crisp map resolution, bypassing Stage 1 filters."
        >
          <button
            type="button"
            className="fsf-btn"
            disabled={!install?.found || probing}
            onClick={handleProbeSingle}
          >
            <Crosshair size={12} /> {probing ? 'Probing...' : 'Probe Seed'}
          </button>
        </FsfTooltip>
      </div>

      {/* Live Worker & Throughput Readout */}
      <div
        className="fsf-inset-box"
        style={{
          padding: '5px 7px',
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 4,
          fontFamily: 'var(--font-plex-mono)',
          fontSize: 10
        }}
      >
        <FsfTooltip title="Tested Seeds" content="Total seeds evaluated across Stage 1 and Stage 2 in this scan job.">
          <div style={{ cursor: 'help' }}>
            <span style={{ color: 'var(--muted)' }}>TESTED </span>
            <strong>{scanProgress.seedsTested}</strong>
          </div>
        </FsfTooltip>
        <FsfTooltip title="Stage 1 Pass Rate" content="Share of tested seeds that cleared Stage 1 noise checks and advanced to chunk generation.">
          <div style={{ cursor: 'help' }}>
            <span style={{ color: 'var(--muted)' }}>S1 </span>
            <strong>{scanProgress.s1PassRatePct}%</strong>
          </div>
        </FsfTooltip>
        <FsfTooltip title="Matched Candidates" content="Seeds that completed Stage 2 verification and were saved to your ranked SQLite database.">
          <div style={{ cursor: 'help' }}>
            <span style={{ color: 'var(--muted)' }}>MATCHED </span>
            <strong>{scanProgress.seedsScoredS2}</strong>
          </div>
        </FsfTooltip>
        <FsfTooltip title="Scan Throughput" content="Live rolling seeds evaluated per second across your parallel worker pool.">
          <div style={{ cursor: 'help' }}>
            <span style={{ color: 'var(--muted)' }}>RATE </span>
            <strong style={{ color: 'var(--accent-bright)' }}>{scanProgress.seedsPerSec}/s</strong>
          </div>
        </FsfTooltip>
      </div>

      {/* Archetype Selector + Inline Explainer */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <label htmlFor="archetype-select" style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-soft)' }}>
            Playstyle Archetype
          </label>
          <HelpTip title="Archetypes & Instant Re-Rank" badge="SQLite">
            Switching archetypes re-ranks all already-scanned seeds in SQLite instantaneously and updates the active Hard Gates
            used by Stage 1 &amp; Stage 2 filtering. Customize exact thresholds inside Formula &amp; Gates.
          </HelpTip>
        </div>
        <select
          id="archetype-select"
          className="fsf-select"
          value={activeProfile.id}
          onChange={(e) => void handleArchetypeChange(e.target.value)}
        >
          {BUILTIN_ARCHETYPES.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <div style={{ fontSize: 10.5, color: 'var(--muted)', lineHeight: 1.32 }}>
          {activeProfile.description}
        </div>
      </div>

      {/* Quick Planet Weight Sliders */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
        {(['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'] as const).map((p) => {
          const w = activeProfile.planetWeights[p] ?? 0;
          const label = PLANET_LABELS[p] ?? p;
          return (
            <FsfTooltip
              key={p}
              title={`${label} Weight`}
              badge={`${Math.round(w * 100)}%`}
              placement="top"
              content={PLANET_WEIGHT_HINTS[p]}
            >
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                  fontSize: 9,
                  color: 'var(--ink-soft)'
                }}
              >
                <span style={{ textTransform: 'uppercase' }}>{p.slice(0, 4)}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={w}
                  style={{ width: '100%' }}
                  onChange={(e) => void handlePlanetWeight(p, Number(e.target.value))}
                />
              </label>
            </FsfTooltip>
          );
        })}
      </div>

      {(actionError || scanProgress.errorMessage) && (
        <div style={{ color: 'var(--danger)', fontSize: 11, lineHeight: 1.3 }}>
          {actionError || scanProgress.errorMessage}
        </div>
      )}
    </div>
  );
};
