import type {
  PlanetId,
  ScoringProfile,
  SeedRecord,
  SurfacePreviewData
} from './telemetry';

export interface FactorioInstallationInfo {
  found: boolean;
  executablePath: string;
  version: string;
  dataPath: string;
  defaultModsPath: string;
  detectedFrom: string;
}

export interface PlanetMetadata {
  name: PlanetId;
  localisedName: string;
  isCore: boolean;
  iconName: string;
}

export interface ScanConfig {
  presetId: string;
  presetName: string;
  exchangeStringTemplate: string;
  mapGenSettingsJson: string;
  mapSettingsJson: string;
  seedStart: number;
  seedEnd: number;
  randomMode: boolean;
  workerCount: number;
  useCustomMods: boolean;
  customModsPath: string;
  activePlanets: PlanetId[];
  nauvisChunkRadius: number;
  offworldChunkRadius: number;
  stage1Enabled: boolean;
  stage1EnclosureMin: number;
  scoringProfile: ScoringProfile;
}

export interface WorkerRuntimeStatus {
  workerId: number;
  state: 'stopped' | 'starting' | 'idle' | 'stage1' | 'stage2' | 'error';
  currentSeed?: number;
  lastError?: string;
}

export interface ScanProgressUpdate {
  jobId: string;
  status: 'idle' | 'running' | 'pausing' | 'paused' | 'stopping' | 'completed' | 'error';
  cursorSeed: number;
  seedsTested: number;
  seedsPassedS1: number;
  seedsScoredS2: number;
  seedsPerSec: number;
  s1PassRatePct: number;
  workers: WorkerRuntimeStatus[];
  errorMessage?: string;
}

export interface ParsedExchangeResult {
  valid: boolean;
  seed: number;
  mapVersion: string;
  mapGenSettingsJson: string;
  mapSettingsJson: string;
  seedByteOffset: number;
  canonicalExchangeString: string;
  error?: string;
}

export interface SeedDetailsResponse {
  seed: SeedRecord;
  previews: Record<string, SurfacePreviewData>;
  exchangeString: string;
}

export interface AppSettingsState {
  factorioPath: string;
  workerCount: number;
  useCustomMods: boolean;
  customModsPath: string;
  nauvisChunkRadius: number;
  offworldChunkRadius: number;
}

export interface FactorioSeedFinderAPI {
  detectFactorio: () => Promise<FactorioInstallationInfo>;
  getSettings: () => Promise<AppSettingsState>;
  saveSettings: (partial: Partial<AppSettingsState>) => Promise<AppSettingsState>;
  discoverPlanets: (opts?: { useCustomMods?: boolean; customModsPath?: string }) => Promise<PlanetMetadata[]>;
  parseExchangeString: (exchangeString: string) => Promise<ParsedExchangeResult>;
  buildExchangeString: (presetId: string, seed: number) => Promise<string>;
  startScan: (config: ScanConfig) => Promise<{ jobId: string; presetId: string }>;
  pauseScan: () => Promise<void>;
  resumeScan: (jobId?: string) => Promise<void>;
  stopScan: () => Promise<void>;
  probeSingleSeed: (config: ScanConfig, seed: number) => Promise<SeedDetailsResponse>;
  getTopSeeds: (presetId: string, limit?: number) => Promise<SeedRecord[]>;
  rerankSeeds: (presetId: string, profile: ScoringProfile, limit?: number) => Promise<SeedRecord[]>;
  getSeedDetails: (presetId: string, seed: number) => Promise<SeedDetailsResponse | null>;
  togglePinSeed: (presetId: string, seed: number, pinned: boolean) => Promise<void>;
  getPinnedSeeds: (presetId: string) => Promise<SeedRecord[]>;
  getLatestScanJob: () => Promise<{
    jobId: string;
    presetId: string;
    cursorSeed: number;
    status: string;
    seedsTested: number;
    seedsPassedS1: number;
    seedsScoredS2: number;
  } | null>;
  onScanProgress: (cb: (progress: ScanProgressUpdate) => void) => () => void;
  onSeedScored: (cb: (seed: SeedRecord) => void) => () => void;
}
