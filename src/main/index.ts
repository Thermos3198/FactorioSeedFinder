import path from 'node:path';
import os from 'node:os';
import { app, BrowserWindow, ipcMain, protocol } from 'electron';
import { autoDetectFactorio, inspectFactorioBinary } from './factorio/binaryDetector';
import { registerFactorioIconProtocol } from './factorio/iconProtocol';
import { FactorioWorkerPool } from './factorio/workerPool';
import { SeedDatabaseStore } from './db/sqliteStore';
import { ScanCoordinator } from './scanner/scanCoordinator';
import { analyzeAllExtractedSurfaces } from './spatial/planetAnalyzers';
import { calibrateSeedByteOffset, patchExchangeStringSeed } from '../shared/codecs/exchangeString';
import { PLANET_LABELS, CORE_PLANETS } from '../shared/types/telemetry';
import type {
  AppSettingsState,
  PlanetMetadata,
  ScanConfig,
  ScanProgressUpdate
} from '../shared/types/ipc';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'factorio-icon',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

let mainWindow: BrowserWindow | null = null;
let db: SeedDatabaseStore;
let workerPool: FactorioWorkerPool;
let coordinator: ScanCoordinator;
let cachedInstall: Awaited<ReturnType<typeof autoDetectFactorio>> | null = null;

function getDefaultSettings(): AppSettingsState {
  const cpuWorkers = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2)));
  return {
    factorioPath: cachedInstall?.executablePath ?? '',
    workerCount: cpuWorkers,
    useCustomMods: false,
    customModsPath: cachedInstall?.defaultModsPath ?? '',
    nauvisChunkRadius: 7,
    offworldChunkRadius: 6
  };
}

function loadSettings(): AppSettingsState {
  const raw = db.getKv('app_settings');
  const defaults = getDefaultSettings();
  if (!raw) return defaults;
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function saveSettings(partial: Partial<AppSettingsState>): AppSettingsState {
  const merged = { ...loadSettings(), ...partial };
  db.setKv('app_settings', JSON.stringify(merged));
  return merged;
}

async function ensureInstallation(): Promise<Awaited<ReturnType<typeof autoDetectFactorio>>> {
  const settings = loadSettings();
  if (settings.factorioPath) {
    const info = await inspectFactorioBinary(settings.factorioPath);
    if (info.found) {
      cachedInstall = info;
      return info;
    }
  }
  cachedInstall = await autoDetectFactorio();
  if (cachedInstall.found && !settings.factorioPath) {
    saveSettings({
      factorioPath: cachedInstall.executablePath,
      customModsPath: cachedInstall.defaultModsPath
    });
  }
  return cachedInstall;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1560,
    height: 960,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#20201e',
    title: 'Factorio 2.1 Seed Finder',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  const stagingDir = path.join(app.getPath('userData'), 'workers');

  ipcMain.handle('fsf:detectFactorio', async () => {
    return ensureInstallation();
  });

  ipcMain.handle('fsf:getSettings', () => {
    return loadSettings();
  });

  ipcMain.handle('fsf:saveSettings', async (_evt, partial: Partial<AppSettingsState>) => {
    const updated = saveSettings(partial);
    if (partial.factorioPath) {
      cachedInstall = await inspectFactorioBinary(partial.factorioPath);
    }
    return updated;
  });

  ipcMain.handle('fsf:discoverPlanets', async (_evt, opts?: { useCustomMods?: boolean; customModsPath?: string }) => {
    const install = await ensureInstallation();
    const settings = loadSettings();
    if (!install.found) {
      return CORE_PLANETS.map((name) => ({
        name,
        localisedName: PLANET_LABELS[name] ?? name,
        isCore: true,
        iconName: name
      }));
    }

    const worker = await workerPool.acquirePrimaryWorker({
      executablePath: install.executablePath,
      factorioDataPath: install.dataPath,
      baseStagingDir: stagingDir,
      workerCount: settings.workerCount,
      useCustomMods: opts?.useCustomMods ?? settings.useCustomMods,
      customModsPath: opts?.customModsPath ?? settings.customModsPath
    });

    const meta = await worker.getMetadata();
    let seedOffset = -1;
    try {
      const parsed = await worker.parseExchangeString(meta.default_exchange);
      if (parsed.ok) {
        seedOffset = await calibrateSeedByteOffset(
          parsed.cal_ex_a,
          0x11223344,
          parsed.cal_ex_b,
          0x55667788
        );
      }
    } catch {
      seedOffset = -1;
    }

    db.upsertPreset({
      id: 'default',
      name: 'Default Space Age',
      exchangeTemplate: meta.default_exchange,
      mapGenJson: meta.default_mgs_json,
      mapSettingsJson: meta.default_map_settings_json,
      seedByteOffset: seedOffset
    });

    const planets: PlanetMetadata[] = meta.planets.map((p) => ({
      name: p.name,
      localisedName: PLANET_LABELS[p.name] ?? p.name.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      isCore: p.is_core,
      iconName: p.name
    }));

    return planets;
  });

  ipcMain.handle('fsf:parseExchangeString', async (_evt, exchangeString: string) => {
    const install = await ensureInstallation();
    const settings = loadSettings();
    if (!install.found) {
      return {
        valid: false,
        seed: 0,
        mapVersion: '',
        mapGenSettingsJson: '{}',
        mapSettingsJson: '{}',
        seedByteOffset: -1,
        canonicalExchangeString: '',
        error: 'Factorio executable not found. Configure path in Settings.'
      };
    }

    try {
      const worker = await workerPool.acquirePrimaryWorker({
        executablePath: install.executablePath,
        factorioDataPath: install.dataPath,
        baseStagingDir: stagingDir,
        workerCount: settings.workerCount,
        useCustomMods: settings.useCustomMods,
        customModsPath: settings.customModsPath
      });
      const parsed = await worker.parseExchangeString(exchangeString);
      if (!parsed.ok) {
        return {
          valid: false,
          seed: 0,
          mapVersion: '',
          mapGenSettingsJson: '{}',
          mapSettingsJson: '{}',
          seedByteOffset: -1,
          canonicalExchangeString: '',
          error: parsed.error ?? 'Failed to parse map exchange string'
        };
      }

      const seedOffset = await calibrateSeedByteOffset(
        parsed.cal_ex_a,
        0x11223344,
        parsed.cal_ex_b,
        0x55667788
      );

      return {
        valid: true,
        seed: parsed.seed,
        mapVersion: install.version,
        mapGenSettingsJson: parsed.map_gen_settings_json,
        mapSettingsJson: parsed.map_settings_json,
        seedByteOffset: seedOffset,
        canonicalExchangeString: parsed.canonical_exchange
      };
    } catch (err) {
      return {
        valid: false,
        seed: 0,
        mapVersion: '',
        mapGenSettingsJson: '{}',
        mapSettingsJson: '{}',
        seedByteOffset: -1,
        canonicalExchangeString: '',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  });

  ipcMain.handle('fsf:buildExchangeString', async (_evt, presetId: string, seed: number) => {
    const existing = db.getSeedRecord(presetId, seed);
    if (existing?.exchangeString) return existing.exchangeString;

    const preset = db.getPreset(presetId);
    if (preset && preset.exchangeTemplate && preset.seedByteOffset >= 8) {
      return patchExchangeStringSeed(preset.exchangeTemplate, seed, preset.seedByteOffset);
    }

    const install = await ensureInstallation();
    const settings = loadSettings();
    const worker = await workerPool.acquirePrimaryWorker({
      executablePath: install.executablePath,
      factorioDataPath: install.dataPath,
      baseStagingDir: stagingDir,
      workerCount: settings.workerCount,
      useCustomMods: settings.useCustomMods,
      customModsPath: settings.customModsPath
    });
    return worker.buildExchangeString(preset?.mapGenJson ?? '{}', seed);
  });

  ipcMain.handle('fsf:startScan', async (_evt, config: ScanConfig) => {
    const install = await ensureInstallation();
    if (!install.found) {
      throw new Error('Factorio 2.1 executable not configured.');
    }

    let existingPreset = db.getPreset(config.presetId);
    if (!existingPreset || (config.exchangeStringTemplate && existingPreset.exchangeTemplate !== config.exchangeStringTemplate)) {
      let seedOffset = -1;
      let mgsJson = config.mapGenSettingsJson;
      let msJson = config.mapSettingsJson;
      let exTemplate = config.exchangeStringTemplate;

      const worker = await workerPool.acquirePrimaryWorker({
        executablePath: install.executablePath,
        factorioDataPath: install.dataPath,
        baseStagingDir: stagingDir,
        workerCount: config.workerCount,
        useCustomMods: config.useCustomMods,
        customModsPath: config.customModsPath
      });

      if (exTemplate) {
        const parsed = await worker.parseExchangeString(exTemplate);
        if (parsed.ok) {
          mgsJson = parsed.map_gen_settings_json;
          msJson = parsed.map_settings_json;
          exTemplate = parsed.canonical_exchange;
          seedOffset = await calibrateSeedByteOffset(parsed.cal_ex_a, 0x11223344, parsed.cal_ex_b, 0x55667788);
        }
      } else {
        const meta = await worker.getMetadata();
        exTemplate = meta.default_exchange;
        mgsJson = mgsJson && mgsJson !== '{}' ? mgsJson : meta.default_mgs_json;
        msJson = msJson && msJson !== '{}' ? msJson : meta.default_map_settings_json;
        const parsed = await worker.parseExchangeString(exTemplate);
        if (parsed.ok) {
          seedOffset = await calibrateSeedByteOffset(parsed.cal_ex_a, 0x11223344, parsed.cal_ex_b, 0x55667788);
        }
      }

      db.upsertPreset({
        id: config.presetId,
        name: config.presetName,
        exchangeTemplate: exTemplate,
        mapGenJson: mgsJson,
        mapSettingsJson: msJson,
        seedByteOffset: seedOffset
      });
      existingPreset = db.getPreset(config.presetId);
    }

    const hydratedConfig: ScanConfig = {
      ...config,
      mapGenSettingsJson: existingPreset?.mapGenJson ?? config.mapGenSettingsJson,
      mapSettingsJson: existingPreset?.mapSettingsJson ?? config.mapSettingsJson,
      exchangeStringTemplate: existingPreset?.exchangeTemplate ?? config.exchangeStringTemplate
    };

    const jobId = await coordinator.startScan(hydratedConfig, {
      executablePath: install.executablePath,
      factorioDataPath: install.dataPath,
      baseStagingDir: stagingDir
    });
    return { jobId, presetId: hydratedConfig.presetId };
  });

  ipcMain.handle('fsf:pauseScan', () => {
    coordinator.pauseScan();
  });

  ipcMain.handle('fsf:resumeScan', async () => {
    const job = db.getLatestScanJob();
    if (!job) return;
    const install = await ensureInstallation();
    if (!install.found) throw new Error('Factorio executable not found');
    const config = JSON.parse(job.configJson) as ScanConfig;
    await coordinator.startScan(
      config,
      {
        executablePath: install.executablePath,
        factorioDataPath: install.dataPath,
        baseStagingDir: stagingDir
      },
      {
        jobId: job.jobId,
        cursorSeed: job.cursorSeed,
        seedsTested: job.seedsTested,
        seedsPassedS1: job.seedsPassedS1,
        seedsScoredS2: job.seedsScoredS2
      }
    );
  });

  ipcMain.handle('fsf:stopScan', async () => {
    await coordinator.stopScan();
  });

  ipcMain.handle('fsf:probeSingleSeed', async (_evt, config: ScanConfig, seed: number) => {
    const install = await ensureInstallation();
    if (!install.found) throw new Error('Factorio executable not found');
    const preset = db.getPreset(config.presetId);
    const hydrated: ScanConfig = {
      ...config,
      mapGenSettingsJson: preset?.mapGenJson ?? config.mapGenSettingsJson,
      mapSettingsJson: preset?.mapSettingsJson ?? config.mapSettingsJson
    };
    return coordinator.probeSingleSeed(hydrated, seed, {
      executablePath: install.executablePath,
      factorioDataPath: install.dataPath,
      baseStagingDir: stagingDir
    });
  });

  ipcMain.handle('fsf:getTopSeeds', (_evt, presetId: string, limit?: number) => {
    return db.getTopSeeds(presetId, limit ?? 150);
  });

  ipcMain.handle('fsf:rerankSeeds', (_evt, presetId: string, profile, limit?: number) => {
    return db.rerankSeeds(presetId, profile, limit ?? 150);
  });

  ipcMain.handle('fsf:getSeedDetails', async (_evt, presetId: string, seed: number) => {
    const record = db.getSeedRecord(presetId, seed);
    if (!record) return null;
    let previews = db.getSeedPreviews(presetId, seed);
    const scales = db.getSeedPreviewScales(presetId, seed);
    const toUpgrade = CORE_PLANETS.filter((p) => !previews[p] || (scales[p] ?? 4) > 2);
    if (toUpgrade.length > 0 && cachedInstall?.found) {
      try {
        const settings = loadSettings();
        const preset = db.getPreset(presetId);
        const worker = await workerPool.acquirePrimaryWorker({
          executablePath: cachedInstall.executablePath,
          factorioDataPath: cachedInstall.dataPath,
          baseStagingDir: stagingDir,
          workerCount: settings.workerCount,
          useCustomMods: settings.useCustomMods,
          customModsPath: settings.customModsPath
        });
        const extraSurfaces = await worker.stage2Extract({
          seed,
          mapGenSettingsJson: preset?.mapGenJson ?? '{}',
          planets: toUpgrade,
          nauvisChunkRadius: settings.nauvisChunkRadius,
          offworldChunkRadius: settings.offworldChunkRadius,
          tileStep: 2
        });
        const analyzed = analyzeAllExtractedSurfaces(extraSurfaces);
        previews = { ...previews, ...analyzed.previews };
        const mergedMetrics = { ...record.metrics };
        for (const [k, v] of Object.entries(analyzed.metrics)) {
          if (toUpgrade.some((p) => k.startsWith(`${p}_`) && typeof (mergedMetrics as Record<string, unknown>)[k] !== 'number')) {
            (mergedMetrics as Record<string, unknown>)[k] = v;
          }
        }
        const mergedRecord = {
          ...record,
          metrics: mergedMetrics
        };
        db.saveSeedResult(mergedRecord, analyzed.previews);
        return {
          seed: mergedRecord,
          previews,
          exchangeString: record.exchangeString ?? ''
        };
      } catch {
        // Fallback cleanly to stored previews if worker hydration fails
      }
    }
    return {
      seed: record,
      previews,
      exchangeString: record.exchangeString ?? ''
    };
  });

  ipcMain.handle('fsf:togglePinSeed', (_evt, presetId: string, seed: number, pinned: boolean) => {
    db.togglePinSeed(presetId, seed, pinned);
  });

  ipcMain.handle('fsf:getPinnedSeeds', (_evt, presetId: string) => {
    return db.getPinnedSeeds(presetId);
  });

  ipcMain.handle('fsf:getLatestScanJob', () => {
    const job = db.getLatestScanJob();
    if (!job) return null;
    return {
      jobId: job.jobId,
      presetId: job.presetId,
      cursorSeed: job.cursorSeed,
      status: job.status,
      seedsTested: job.seedsTested,
      seedsPassedS1: job.seedsPassedS1,
      seedsScoredS2: job.seedsScoredS2
    };
  });
}

app.whenReady().then(async () => {
  const dbPath = path.join(app.getPath('userData'), 'factorio-seeds.sqlite');
  db = new SeedDatabaseStore(dbPath);
  await ensureInstallation();

  registerFactorioIconProtocol(() => cachedInstall?.dataPath ?? '');

  workerPool = new FactorioWorkerPool((statuses) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const progress: ScanProgressUpdate = {
        jobId: '',
        status: coordinator?.isRunning() ? 'running' : 'idle',
        cursorSeed: 0,
        seedsTested: 0,
        seedsPassedS1: 0,
        seedsScoredS2: 0,
        seedsPerSec: 0,
        s1PassRatePct: 0,
        workers: statuses
      };
      if (!coordinator?.isRunning()) {
        mainWindow.webContents.send('fsf:scanProgress', progress);
      }
    }
  });

  coordinator = new ScanCoordinator(workerPool, db, {
    onProgress: (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('fsf:scanProgress', progress);
      }
    },
    onSeedScored: (seed) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('fsf:seedScored', seed);
      }
    }
  });

  registerIpcHandlers();
  createWindow();
});

let cleaningUp = false;
app.on('before-quit', (e) => {
  if (cleaningUp) return;
  cleaningUp = true;
  e.preventDefault();
  void (async () => {
    try {
      await coordinator?.shutdown();
      await workerPool?.stopAll();
      db?.close();
    } finally {
      app.quit();
    }
  })();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
