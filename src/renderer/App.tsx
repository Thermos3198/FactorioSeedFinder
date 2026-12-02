import React, { useEffect, useState } from 'react';
import {
  FileCode2,
  Sliders,
  Settings,
  Layers,
  Shield,
  Waypoints,
  Gem,
  Flame,
  LayoutGrid,
  PanelRightClose,
  PanelRightOpen
} from 'lucide-react';
import { useSeedStore, type OverlayToggles } from './state/useSeedStore';
import { ScannerPanel } from './components/ScannerPanel';
import { LeaderboardTable } from './components/LeaderboardTable';
import { MapInspector } from './components/MapInspector';
import { DetailsDrawer } from './components/DetailsDrawer';
import { PinboardDiff } from './components/PinboardDiff';
import { ExchangeModal, FormulaModal, SettingsModal } from './components/Modals';

const OVERLAY_SLOTS: Array<{ key: keyof OverlayToggles; title: string; icon: React.ReactNode }> = [
  { key: 'terrain', title: 'Terrain & Biomes', icon: <Layers size={18} /> },
  { key: 'safeMask', title: 'Safe Interior / Plateau / Rail-Linked Mask', icon: <Shield size={18} /> },
  { key: 'chokeAndPaths', title: 'Min-Cut Choke Walls / Rail Links / Gleba Path', icon: <Waypoints size={18} /> },
  { key: 'resources', title: 'Resources & Fluid Yield % Badges', icon: <Gem size={18} /> },
  { key: 'heatmapsAndTerritories', title: 'Pollution Absorption / Demolisher Territories', icon: <Flame size={18} /> },
  { key: 'blueprint', title: 'Blueprint Footprint Tester', icon: <LayoutGrid size={18} /> }
];

export const App: React.FC = () => {
  const install = useSeedStore((s) => s.install);
  const settings = useSeedStore((s) => s.settings);
  const planets = useSeedStore((s) => s.planets);
  const activeView = useSeedStore((s) => s.activeView);
  const activePlanet = useSeedStore((s) => s.activePlanet);
  const presetId = useSeedStore((s) => s.presetId);
  const pinnedSeeds = useSeedStore((s) => s.pinnedSeeds);
  const scanProgress = useSeedStore((s) => s.scanProgress);
  const overlays = useSeedStore((s) => s.overlays);
  const detailsOpen = useSeedStore((s) => s.detailsOpen);

  const setInstall = useSeedStore((s) => s.setInstall);
  const setSettings = useSeedStore((s) => s.setSettings);
  const setPlanets = useSeedStore((s) => s.setPlanets);
  const setActiveView = useSeedStore((s) => s.setActiveView);
  const setActivePlanet = useSeedStore((s) => s.setActivePlanet);
  const setSeeds = useSeedStore((s) => s.setSeeds);
  const setPinnedSeeds = useSeedStore((s) => s.setPinnedSeeds);
  const setSelectedSeed = useSeedStore((s) => s.setSelectedSeed);
  const setSelectedDetails = useSeedStore((s) => s.setSelectedDetails);
  const setScanProgress = useSeedStore((s) => s.setScanProgress);
  const upsertScoredSeed = useSeedStore((s) => s.upsertScoredSeed);
  const toggleOverlay = useSeedStore((s) => s.toggleOverlay);
  const setDetailsOpen = useSeedStore((s) => s.setDetailsOpen);

  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let mounted = true;

    const bootstrap = async () => {
      const [info, loadedSettings, topSeeds, pins] = await Promise.all([
        window.fsfApi.detectFactorio(),
        window.fsfApi.getSettings(),
        window.fsfApi.getTopSeeds(presetId, 200),
        window.fsfApi.getPinnedSeeds(presetId)
      ]);
      if (!mounted) return;
      setInstall(info);
      setSettings(loadedSettings);
      setSeeds(topSeeds);
      setPinnedSeeds(pins);

      if (topSeeds.length > 0) {
        setSelectedSeed(topSeeds[0].seed);
        const det = await window.fsfApi.getSeedDetails(presetId, topSeeds[0].seed);
        if (mounted && det) setSelectedDetails(det);
      }

      if (info.found) {
        try {
          const discovered = await window.fsfApi.discoverPlanets({
            useCustomMods: loadedSettings.useCustomMods,
            customModsPath: loadedSettings.customModsPath
          });
          if (mounted && discovered.length > 0) {
            setPlanets(discovered);
          }
        } catch {
          // Keep default 5 Space Age planets if worker init is deferred
        }
      }
    };

    void bootstrap();

    const offProgress = window.fsfApi.onScanProgress((prog) => {
      setScanProgress(prog);
    });
    const offSeed = window.fsfApi.onSeedScored((seed) => {
      upsertScoredSeed(seed);
    });

    return () => {
      mounted = false;
      offProgress();
      offSeed();
    };
  }, [presetId, setInstall, setSettings, setSeeds, setPinnedSeeds, setSelectedSeed, setSelectedDetails, setPlanets, setScanProgress, upsertScoredSeed]);

  const ledClass =
    scanProgress.status === 'running'
      ? 'fsf-led is-running'
      : scanProgress.status === 'error'
      ? 'fsf-led is-error'
      : 'fsf-led';

  return (
    <main className="fsf-shell">
      {/* Top 36px Factorio Brushed Titlebar */}
      <header className="fsf-titlebar">
        <div className="fsf-titlebar-name">
          <span className={ledClass} aria-hidden="true" />
          <span>FACTORIO 2.1 SEED FINDER</span>
        </div>

        <span className="fsf-version-pill">
          {install?.found ? `Factorio ${install.version}` : 'Factorio Not Detected'}
        </span>

        <span className="fsf-version-pill" style={{ color: settings.useCustomMods ? 'var(--accent-bright)' : 'var(--muted)' }}>
          {settings.useCustomMods ? 'Custom Mods Mode' : 'Clean Space Age'}
        </span>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="fsf-segmented" role="group" aria-label="Workspace View">
            <button
              type="button"
              aria-pressed={activeView === 'inspector'}
              onClick={() => setActiveView('inspector')}
            >
              Map Inspector
            </button>
            <button
              type="button"
              aria-pressed={activeView === 'pinboard'}
              onClick={() => setActiveView('pinboard')}
            >
              Pinboard & Diff ({pinnedSeeds.length})
            </button>
          </div>

          <button type="button" className="fsf-btn" onClick={() => setExchangeOpen(true)}>
            <FileCode2 size={13} /> Exchange String
          </button>
          <button type="button" className="fsf-btn" onClick={() => setFormulaOpen(true)}>
            <Sliders size={13} /> Formula & Gates
          </button>
          <button type="button" className="fsf-btn" onClick={() => setSettingsOpen(true)}>
            <Settings size={13} /> Settings
          </button>
          <button
            type="button"
            className="fsf-btn"
            onClick={() => setDetailsOpen(!detailsOpen)}
            title="Toggle details drawer"
          >
            {detailsOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
          </button>
        </div>
      </header>

      {/* Full-bleed Map Canvas (behind floating Wube panels) */}
      <MapInspector />

      {/* Left Floating Stack */}
      <section className="fsf-left-stack" aria-label="Scanner and Leaderboard">
        <ScannerPanel onProfileApplied={() => {}} />
        <LeaderboardTable />
      </section>

      {/* Top-Center Floating Planet & Analytical Overlay Toolbar */}
      {activeView === 'inspector' && (
        <div className="fsf-surface-bar">
          <div className="fsf-panel fsf-surface-bar-inner">
            <div className="fsf-slot-grid" role="group" aria-label="Planets">
              {planets.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className={`fsf-slot-btn ${activePlanet === p.name ? 'is-active' : ''}`}
                  title={p.localisedName}
                  aria-label={p.localisedName}
                  aria-pressed={activePlanet === p.name}
                  onClick={() => setActivePlanet(p.name)}
                >
                  <img src={`factorio-icon://planet/${p.iconName}`} alt={p.localisedName} />
                </button>
              ))}
            </div>

            <div className="fsf-slot-grid" role="group" aria-label="Analytical Overlays">
              {OVERLAY_SLOTS.map((slot) => (
                <button
                  key={slot.key}
                  type="button"
                  className={`fsf-slot-btn ${overlays[slot.key] ? 'is-active' : ''}`}
                  title={slot.title}
                  aria-label={slot.title}
                  aria-pressed={overlays[slot.key]}
                  onClick={() => toggleOverlay(slot.key)}
                >
                  {slot.icon}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Right Floating Telemetry Details Drawer or Pinboard Diff Overlay */}
      {activeView === 'inspector' ? <DetailsDrawer /> : <PinboardDiff />}

      {/* Native Dialog Modals */}
      <ExchangeModal open={exchangeOpen} onClose={() => setExchangeOpen(false)} />
      <FormulaModal open={formulaOpen} onClose={() => setFormulaOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </main>
  );
};

export default App;
