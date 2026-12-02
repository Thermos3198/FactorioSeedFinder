import React, { useState } from 'react';
import { Play, Pause, Square, Crosshair } from 'lucide-react';
import { BUILTIN_ARCHETYPES } from '../../shared/scoring/archetypes';
import { useSeedStore } from '../state/useSeedStore';
import type { ScanConfig } from '../../shared/types/ipc';

interface ScannerPanelProps {
  onProfileApplied: (profileId: string) => void;
}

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

  const isRunning = scanProgress.status === 'running';
  const isPaused = scanProgress.status === 'paused';

  const handleStart = async () => {
    setActionError('');
    try {
      await window.fsfApi.startScan(buildScanConfig());
    } catch (err) {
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
        <span className="fsf-panel-title">SCAN ENGINE & ARCHETYPE</span>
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

      {/* Scan mode & seed range */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 5, alignItems: 'center' }}>
        <div className="fsf-segmented">
          <button
            type="button"
            aria-pressed={randomMode}
            onClick={() => setScanParams({ randomMode: true })}
          >
            Random Seeds
          </button>
          <button
            type="button"
            aria-pressed={!randomMode}
            onClick={() => setScanParams({ randomMode: false })}
          >
            Range
          </button>
        </div>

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
      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--ink-soft)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <input
            type="checkbox"
            checked={stage1Enabled}
            onChange={(e) => setScanParams({ stage1Enabled: e.target.checked })}
          />
          Stage 1 Fast Noise Prescreen
        </span>
        {stage1Enabled && (
          <span style={{ fontFamily: 'var(--font-plex-mono)', fontSize: 10 }}>
            Enc ≥ {Math.round(stage1EnclosureMin * 100)}%
          </span>
        )}
      </label>

      {stage1Enabled && (
        <input
          type="range"
          min={0}
          max={0.85}
          step={0.05}
          aria-label="Stage 1 minimum enclosure gate"
          value={stage1EnclosureMin}
          onChange={(e) => setScanParams({ stage1EnclosureMin: Number(e.target.value) })}
        />
      )}

      {/* Action buttons */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 4 }}>
        {!isRunning ? (
          <button
            type="button"
            className="fsf-btn fsf-btn-accent"
            disabled={!install?.found}
            onClick={isPaused ? () => void window.fsfApi.resumeScan() : handleStart}
          >
            <Play size={12} /> {isPaused ? 'Resume Scan' : 'Start Scan'}
          </button>
        ) : (
          <button type="button" className="fsf-btn" onClick={() => void window.fsfApi.pauseScan()}>
            <Pause size={12} /> Pause
          </button>
        )}
        <button
          type="button"
          className="fsf-btn"
          disabled={!isRunning && !isPaused}
          onClick={() => void window.fsfApi.stopScan()}
        >
          <Square size={11} /> Stop
        </button>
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
        <button
          type="button"
          className="fsf-btn"
          disabled={!install?.found || probing}
          onClick={handleProbeSingle}
        >
          <Crosshair size={12} /> {probing ? 'Probing...' : 'Probe Seed'}
        </button>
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
        <div>
          <span style={{ color: 'var(--muted)' }}>TESTED </span>
          <strong>{scanProgress.seedsTested}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--muted)' }}>S1 </span>
          <strong>{scanProgress.s1PassRatePct}%</strong>
        </div>
        <div>
          <span style={{ color: 'var(--muted)' }}>MATCHED </span>
          <strong>{scanProgress.seedsScoredS2}</strong>
        </div>
        <div>
          <span style={{ color: 'var(--muted)' }}>RATE </span>
          <strong style={{ color: 'var(--accent-bright)' }}>{scanProgress.seedsPerSec}/s</strong>
        </div>
      </div>

      {/* Archetype Selector */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <label htmlFor="archetype-select" style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-soft)' }}>
          Playstyle Archetype
        </label>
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
      </div>

      {/* Quick Planet Weight Sliders */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 4 }}>
        {(['nauvis', 'vulcanus', 'fulgora', 'gleba', 'aquilo'] as const).map((p) => {
          const w = activeProfile.planetWeights[p] ?? 0;
          return (
            <label
              key={p}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                fontSize: 9,
                color: 'var(--ink-soft)'
              }}
              title={`${p}: ${Math.round(w * 100)}% weight`}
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
