/// <reference types="vite/client" />
import type { FactorioSeedFinderAPI } from '../shared/types/ipc';

declare global {
  interface Window {
    fsfApi: FactorioSeedFinderAPI;
  }
}

export {};
