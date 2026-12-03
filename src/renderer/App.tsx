import React, { useEffect, useState } from 'react';
import {
  CircleHelp,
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
import { GuideModal } from './components/GuideModal';
import { FsfTooltip } from './components/FsfTooltip';

const PLANET_HINTS: Record<string, string> = {
  nauvis: 'Homeworld: water/cliff choke walls, acid-safe oil, starter ore quality, and pollution trees.',
  vulcanus: 'Volcanic terrain, safe starting plateau, Coal/Calcite/Acid triad, and Demolisher territories.',
  fulgora: 'Oil oceans, contiguous vault plateaus, <=16-tile elevated rail spans, and scrap density.',
  gleba: 'Yumako-to-Jellynut spoilage distance, dry buildable corridor, Stone, and Pentapod egg clearance.',
  aquilo: 'Clustered frozen islands and heat-pipe/pipeline span across Oil, Lithium Brine, and Fluorine.'
};

const OVERLAY_SLOTS: Array<{ key: keyof OverlayToggles; title: string; desc: string; icon: React.ReactNode }> = [
  {
    key: 'terrain',
    title: 'Terrain & Forests',
    desc: 'Renders Factorio 2.1 terrain tiles, water/lava boundaries, cliffs, and dense tree canopies.',
    icon: <Layers size={18} />
  },
  {
    key: 'safeMask',
    title: 'Safe Zone / Rail Mask',
    desc: 'Highlights defended Nauvis basin, Demolisher-free Vulcanus plateau, or rail-linked Fulgora islands.',
    icon: <Shield size={18} />
  },
  {
    key: 'chokeAndPaths',
    title: 'Walls, Rail Bridges & Paths',
    desc: 'Overlays cyan min-cut choke walls, Fulgora rail links, Gleba marsh vector, and Aquilo pipe MST.',
    icon: <Waypoints size={18} />
  },
  {
    key: 'resources',
    title: 'Resources & Yield Badges',
    desc: 'Draws 1x1 ore patch silhouettes, amber mixed-ore alerts, and fluid yield % badges.',
    icon: <Gem size={18} />
  },
  {
    key: 'heatmapsAndTerritories',
    title: 'Pollution & Demolishers',
    desc: 'Shows green tree/chunk pollution absorption on Nauvis or Demolisher territory polygons on Vulcanus.',
    icon: <Flame size={18} />
  },
  {
    key: 'blueprint',
    title: 'Blueprint Footprint Tester',
    desc: 'Drop & drag a 48x48 Mall, 100x100 City Block, or custom 0eN... blueprint onto spawn to check fit.',
    icon: <LayoutGrid size={18} />
  }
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
  const [guideOpen, setGuideOpen] = useState(false);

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

  // Global '?' shortcut opens Field Manual
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '?' &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        )
      ) {
        e.preventDefault();
        setGuideOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const ledClass =
    scanProgress.status === 'running'
      ? 'fsf-led is-running'
      : scanProgress.status === 'stopping' || scanProgress.status === 'pausing'
      ? 'fsf-led is-busy'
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
            <FsfTooltip title="Map Inspector" placement="bottom" content="Interactive 5-planet canvas with choke walls, ore patches, and blueprint fit testing.">
              <button
                type="button"
                aria-pressed={activeView === 'inspector'}
                onClick={() => setActiveView('inspector')}
              >
                Map Inspector
              </button>
            </FsfTooltip>
            <FsfTooltip title="Pinboard & Diff" placement="bottom" content="Compare 2 to 4 starred finalist seeds side-by-side across radar charts and every metric.">
              <button
                type="button"
                aria-pressed={activeView === 'pinboard'}
                onClick={() => setActiveView('pinboard')}
              >
                Pinboard & Diff ({pinnedSeeds.length})
              </button>
            </FsfTooltip>
          </div>

          <FsfTooltip title="Exchange String I/O" placement="bottom" content="Paste a Factorio 2.1 map exchange string to lock your resource/water/enemy sliders while scanning.">
            <button type="button" className="fsf-btn" onClick={() => setExchangeOpen(true)}>
              <FileCode2 size={13} /> Exchange String
            </button>
          </FsfTooltip>
          <FsfTooltip title="Custom Formula & Hard Gates" placement="bottom" content="Edit metric weights, ideal/bad bounds, and pass/fail hard gates, then re-rank SQLite instantly.">
            <button type="button" className="fsf-btn" onClick={() => setFormulaOpen(true)}>
              <Sliders size={13} /> Formula & Gates
            </button>
          </FsfTooltip>
          <FsfTooltip title="Engine & Mod Settings" placement="bottom" content="Configure Factorio 2.1 binary path, custom --mod-directory mode, and scan chunk radii.">
            <button type="button" className="fsf-btn" onClick={() => setSettingsOpen(true)}>
              <Settings size={13} /> Settings
            </button>
          </FsfTooltip>
          <FsfTooltip title="Field Manual & Legend" badge="?" placement="bottom" content="Open the interactive guide covering the 2-stage engine, 5-planet metrics, map legend, and shortcuts.">
            <button type="button" className="fsf-btn" onClick={() => setGuideOpen(true)}>
              <CircleHelp size={13} /> Guide
            </button>
          </FsfTooltip>
          <FsfTooltip title="Toggle Details Drawer" placement="bottom" content="Show or hide the right-hand surface telemetry and exchange-string panel.">
            <button
              type="button"
              className="fsf-btn"
              onClick={() => setDetailsOpen(!detailsOpen)}
              aria-label="Toggle details drawer"
            >
              {detailsOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
            </button>
          </FsfTooltip>
        </div>
      </header>

      {/* Full-bleed Map Canvas (behind floating Wube panels) */}
      <MapInspector
        onOpenGuide={() => setGuideOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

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
                <FsfTooltip
                  key={p.name}
                  title={p.localisedName}
                  badge={activePlanet === p.name ? 'Active' : undefined}
                  placement="bottom"
                  content={PLANET_HINTS[p.name] ?? `Inspect ${p.localisedName} terrain, resources, and hazards.`}
                >
                  <button
                    type="button"
                    className={`fsf-slot-btn ${activePlanet === p.name ? 'is-active' : ''}`}
                    aria-label={p.localisedName}
                    aria-pressed={activePlanet === p.name}
                    onClick={() => setActivePlanet(p.name)}
                  >
                    <img src={`factorio-icon://planet/${p.iconName}`} alt={p.localisedName} />
                  </button>
                </FsfTooltip>
              ))}
            </div>

            <div className="fsf-slot-grid" role="group" aria-label="Analytical Overlays">
              {OVERLAY_SLOTS.map((slot) => (
                <FsfTooltip
                  key={slot.key}
                  title={slot.title}
                  badge={overlays[slot.key] ? 'On' : 'Off'}
                  placement="bottom"
                  content={slot.desc}
                >
                  <button
                    type="button"
                    className={`fsf-slot-btn ${overlays[slot.key] ? 'is-active' : ''}`}
                    aria-label={slot.title}
                    aria-pressed={overlays[slot.key]}
                    onClick={() => toggleOverlay(slot.key)}
                  >
                    {slot.icon}
                  </button>
                </FsfTooltip>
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
      <GuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </main>
  );
};

export default App;
