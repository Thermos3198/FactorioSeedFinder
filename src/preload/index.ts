import { contextBridge, ipcRenderer } from 'electron';
import type { FactorioSeedFinderAPI, ScanProgressUpdate } from '../shared/types/ipc';
import type { SeedRecord } from '../shared/types/telemetry';

const api: FactorioSeedFinderAPI = {
  detectFactorio: () => ipcRenderer.invoke('fsf:detectFactorio'),
  getSettings: () => ipcRenderer.invoke('fsf:getSettings'),
  saveSettings: (partial) => ipcRenderer.invoke('fsf:saveSettings', partial),
  discoverPlanets: (opts) => ipcRenderer.invoke('fsf:discoverPlanets', opts),
  parseExchangeString: (str) => ipcRenderer.invoke('fsf:parseExchangeString', str),
  buildExchangeString: (presetId, seed) => ipcRenderer.invoke('fsf:buildExchangeString', presetId, seed),
  startScan: (config) => ipcRenderer.invoke('fsf:startScan', config),
  pauseScan: () => ipcRenderer.invoke('fsf:pauseScan'),
  resumeScan: () => ipcRenderer.invoke('fsf:resumeScan'),
  stopScan: () => ipcRenderer.invoke('fsf:stopScan'),
  probeSingleSeed: (config, seed) => ipcRenderer.invoke('fsf:probeSingleSeed', config, seed),
  getTopSeeds: (presetId, limit) => ipcRenderer.invoke('fsf:getTopSeeds', presetId, limit),
  rerankSeeds: (presetId, profile, limit) => ipcRenderer.invoke('fsf:rerankSeeds', presetId, profile, limit),
  getSeedDetails: (presetId, seed) => ipcRenderer.invoke('fsf:getSeedDetails', presetId, seed),
  togglePinSeed: (presetId, seed, pinned) => ipcRenderer.invoke('fsf:togglePinSeed', presetId, seed, pinned),
  getPinnedSeeds: (presetId) => ipcRenderer.invoke('fsf:getPinnedSeeds', presetId),
  getLatestScanJob: () => ipcRenderer.invoke('fsf:getLatestScanJob'),
  onScanProgress: (cb: (progress: ScanProgressUpdate) => void) => {
    const listener = (_evt: unknown, data: ScanProgressUpdate) => cb(data);
    ipcRenderer.on('fsf:scanProgress', listener);
    return () => ipcRenderer.removeListener('fsf:scanProgress', listener);
  },
  onSeedScored: (cb: (seed: SeedRecord) => void) => {
    const listener = (_evt: unknown, data: SeedRecord) => cb(data);
    ipcRenderer.on('fsf:seedScored', listener);
    return () => ipcRenderer.removeListener('fsf:seedScored', listener);
  }
};

contextBridge.exposeInMainWorld('fsfApi', api);
