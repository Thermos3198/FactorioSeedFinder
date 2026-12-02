import { create } from 'zustand';
import { BUILTIN_ARCHETYPES } from '../../shared/scoring/archetypes';
import { createPresetBlueprintFootprint, type DecodedBlueprintFootprint } from '../../shared/codecs/blueprintString';
import type {
  AppSettingsState,
  FactorioInstallationInfo,
  PlanetMetadata,
  ScanProgressUpdate
} from '../../shared/types/ipc';
import type {
  PlanetId,
  ScoringProfile,
  SeedRecord,
  SurfacePreviewData
} from '../../shared/types/telemetry';

export type OverlayToggles = {
  terrain: boolean;
  safeMask: boolean;
  chokeAndPaths: boolean;
  resources: boolean;
  heatmapsAndTerritories: boolean;
  blueprint: boolean;
};

interface SeedStoreState {
  install: FactorioInstallationInfo | null;
  settings: AppSettingsState;
  planets: PlanetMetadata[];
  activeView: 'inspector' | 'pinboard';
  activePlanet: PlanetId;
  presetId: string;
  presetName: string;
  exchangeTemplate: string;
  mapGenSettingsJson: string;
  mapSettingsJson: string;
  seedStart: number;
  seedEnd: number;
  randomMode: boolean;
  stage1Enabled: boolean;
  stage1EnclosureMin: number;
  activeProfile: ScoringProfile;
  seeds: SeedRecord[];
  pinnedSeeds: SeedRecord[];
  selectedSeed: number | null;
  selectedDetails: {
    seed: SeedRecord;
    previews: Record<string, SurfacePreviewData>;
    exchangeString: string;
  } | null;
  scanProgress: ScanProgressUpdate;
  overlays: OverlayToggles;
  blueprint: DecodedBlueprintFootprint;
  blueprintPos: { x: number; y: number };
  blueprintRotation: number;
  detailsOpen: boolean;

  setInstall: (install: FactorioInstallationInfo) => void;
  setSettings: (settings: AppSettingsState) => void;
  setPlanets: (planets: PlanetMetadata[]) => void;
  setActiveView: (view: 'inspector' | 'pinboard') => void;
  setActivePlanet: (planet: PlanetId) => void;
  setDetailsOpen: (open: boolean) => void;
  setPresetData: (data: {
    presetId: string;
    presetName: string;
    exchangeTemplate: string;
    mapGenSettingsJson: string;
    mapSettingsJson: string;
  }) => void;
  setScanParams: (partial: Partial<Pick<SeedStoreState, 'seedStart' | 'seedEnd' | 'randomMode' | 'stage1Enabled' | 'stage1EnclosureMin'>>) => void;
  setActiveProfile: (profile: ScoringProfile) => void;
  setSeeds: (seeds: SeedRecord[]) => void;
  upsertScoredSeed: (seed: SeedRecord) => void;
  setPinnedSeeds: (pins: SeedRecord[]) => void;
  setSelectedSeed: (seed: number | null) => void;
  setSelectedDetails: (details: SeedStoreState['selectedDetails']) => void;
  setScanProgress: (progress: ScanProgressUpdate) => void;
  toggleOverlay: (key: keyof OverlayToggles) => void;
  setBlueprint: (bp: DecodedBlueprintFootprint) => void;
  setBlueprintPos: (pos: { x: number; y: number }) => void;
  rotateBlueprint: () => void;
}

export const useSeedStore = create<SeedStoreState>((set) => ({
  install: null,
  settings: {
    factorioPath: '',
    workerCount: 4,
    useCustomMods: false,
    customModsPath: '',
    nauvisChunkRadius: 7,
    offworldChunkRadius: 6
  },
  planets: [
    { name: 'nauvis', localisedName: 'Nauvis', isCore: true, iconName: 'nauvis' },
    { name: 'vulcanus', localisedName: 'Vulcanus', isCore: true, iconName: 'vulcanus' },
    { name: 'fulgora', localisedName: 'Fulgora', isCore: true, iconName: 'fulgora' },
    { name: 'gleba', localisedName: 'Gleba', isCore: true, iconName: 'gleba' },
    { name: 'aquilo', localisedName: 'Aquilo', isCore: true, iconName: 'aquilo' }
  ],
  activeView: 'inspector',
  activePlanet: 'nauvis',
  presetId: 'default',
  presetName: 'Default Space Age',
  exchangeTemplate: '',
  mapGenSettingsJson: '{}',
  mapSettingsJson: '{}',
  seedStart: 1,
  seedEnd: 10000,
  randomMode: true,
  stage1Enabled: true,
  stage1EnclosureMin: 0.0,
  activeProfile: BUILTIN_ARCHETYPES[0],
  seeds: [],
  pinnedSeeds: [],
  selectedSeed: null,
  selectedDetails: null,
  scanProgress: {
    jobId: '',
    status: 'idle',
    cursorSeed: 1,
    seedsTested: 0,
    seedsPassedS1: 0,
    seedsScoredS2: 0,
    seedsPerSec: 0,
    s1PassRatePct: 100,
    workers: []
  },
  overlays: {
    terrain: true,
    safeMask: true,
    chokeAndPaths: true,
    resources: true,
    heatmapsAndTerritories: true,
    blueprint: false
  },
  blueprint: createPresetBlueprintFootprint('mall-48'),
  blueprintPos: { x: 0, y: 0 },
  blueprintRotation: 0,
  detailsOpen: true,

  setInstall: (install) => set({ install }),
  setSettings: (settings) => set({ settings }),
  setPlanets: (planets) => set({ planets }),
  setActiveView: (activeView) => set({ activeView }),
  setActivePlanet: (activePlanet) => set({ activePlanet }),
  setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
  setPresetData: (data) => set(data),
  setScanParams: (partial) => set(partial),
  setActiveProfile: (activeProfile) => set({ activeProfile }),
  setSeeds: (seeds) => set({ seeds }),
  upsertScoredSeed: (seed) =>
    set((state) => {
      const filtered = state.seeds.filter((s) => s.seed !== seed.seed);
      filtered.push(seed);
      filtered.sort((a, b) => {
        if (a.gateCheck.passed !== b.gateCheck.passed) {
          return a.gateCheck.passed ? -1 : 1;
        }
        return b.compositeScore - a.compositeScore;
      });
      return { seeds: filtered.slice(0, 200) };
    }),
  setPinnedSeeds: (pinnedSeeds) => set({ pinnedSeeds }),
  setSelectedSeed: (selectedSeed) => set({ selectedSeed }),
  setSelectedDetails: (selectedDetails) => set({ selectedDetails }),
  setScanProgress: (scanProgress) => set({ scanProgress }),
  toggleOverlay: (key) =>
    set((state) => ({
      overlays: { ...state.overlays, [key]: !state.overlays[key] }
    })),
  setBlueprint: (blueprint) => set({ blueprint, blueprintRotation: 0 }),
  setBlueprintPos: (blueprintPos) => set({ blueprintPos }),
  rotateBlueprint: () =>
    set((state) => ({ blueprintRotation: (state.blueprintRotation + 1) % 4 }))
}));
