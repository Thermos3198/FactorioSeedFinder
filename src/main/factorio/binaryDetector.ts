import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FactorioInstallationInfo } from '../../shared/types/ipc';

const execFileAsync = promisify(execFile);

const CANDIDATE_EXECUTABLES = [
  'G:\\SteamLibrary\\steamapps\\common\\Factorio\\bin\\x64\\Factorio.exe',
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Factorio\\bin\\x64\\Factorio.exe',
  'C:\\Program Files\\Factorio\\bin\\x64\\Factorio.exe',
  'D:\\SteamLibrary\\steamapps\\common\\Factorio\\bin\\x64\\Factorio.exe',
  'E:\\SteamLibrary\\steamapps\\common\\Factorio\\bin\\x64\\Factorio.exe',
  'F:\\SteamLibrary\\steamapps\\common\\Factorio\\bin\\x64\\Factorio.exe'
];

function extractFromCurrentLog(): string | null {
  const appData = process.env.APPDATA;
  if (!appData) return null;
  const logPath = path.join(appData, 'Factorio', 'factorio-current.log');
  if (!fs.existsSync(logPath)) return null;

  try {
    const head = fs.readFileSync(logPath, 'utf8').slice(0, 4096);
    const match = head.match(/Program arguments:\s*"([^"]*Factorio\.exe)"/i);
    if (match?.[1] && fs.existsSync(match[1])) {
      return match[1];
    }
    const binMatch = head.match(/Binaries path:\s*(.+)/i);
    if (binMatch?.[1]) {
      const candidate = path.join(binMatch[1].trim(), 'x64', 'Factorio.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

export async function inspectFactorioBinary(executablePath: string): Promise<FactorioInstallationInfo> {
  const defaultModsPath = path.join(process.env.APPDATA ?? '', 'Factorio', 'mods');
  if (!executablePath || !fs.existsSync(executablePath)) {
    return {
      found: false,
      executablePath: executablePath || '',
      version: '',
      dataPath: '',
      defaultModsPath,
      detectedFrom: 'not-found'
    };
  }

  let version = '2.1.x';
  try {
    const { stdout } = await execFileAsync(executablePath, ['--version'], { timeout: 10000 });
    const verMatch = stdout.match(/Version:\s*([^\s(]+)/i);
    if (verMatch?.[1]) {
      version = verMatch[1];
    }
  } catch {
    // Fallback if --version fails under certain wrappers
  }

  // Standard layout: <root>/bin/x64/Factorio.exe -> <root>/data
  const rootDir = path.resolve(path.dirname(executablePath), '..', '..');
  const dataPath = path.join(rootDir, 'data');

  return {
    found: true,
    executablePath,
    version,
    dataPath: fs.existsSync(dataPath) ? dataPath : '',
    defaultModsPath,
    detectedFrom: 'verified'
  };
}

export async function autoDetectFactorio(preferredPath?: string): Promise<FactorioInstallationInfo> {
  if (preferredPath && fs.existsSync(preferredPath)) {
    const info = await inspectFactorioBinary(preferredPath);
    if (info.found) return { ...info, detectedFrom: 'settings' };
  }

  const fromLog = extractFromCurrentLog();
  if (fromLog) {
    const info = await inspectFactorioBinary(fromLog);
    if (info.found) return { ...info, detectedFrom: 'factorio-current.log' };
  }

  for (const candidate of CANDIDATE_EXECUTABLES) {
    if (fs.existsSync(candidate)) {
      const info = await inspectFactorioBinary(candidate);
      if (info.found) return { ...info, detectedFrom: 'steam-scan' };
    }
  }

  return inspectFactorioBinary('');
}
