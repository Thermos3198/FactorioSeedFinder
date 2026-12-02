import fs from 'node:fs';
import path from 'node:path';

export interface StagedWorkerPaths {
  workerDir: string;
  configPath: string;
  writeDataPath: string;
  serverSettingsPath: string;
  modsDir: string;
  scriptOutputDir: string;
  scenarioDir: string;
}

export function resolveProbeSourcePath(): string {
  const candidates = [
    path.resolve(process.cwd(), 'resources', 'factorio-probe', 'control.lua'),
    path.resolve(__dirname, '..', '..', 'resources', 'factorio-probe', 'control.lua'),
    path.resolve(process.resourcesPath ?? '', 'factorio-probe', 'control.lua')
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  throw new Error(`Could not locate factorio-probe/control.lua. Checked: ${candidates.join(', ')}`);
}

export function stageWorkerEnvironment(opts: {
  baseStagingDir: string;
  workerId: number;
  factorioDataPath: string;
  useCustomMods: boolean;
  customModsPath: string;
}): StagedWorkerPaths {
  const workerDir = path.join(opts.baseStagingDir, `worker-${opts.workerId}`);
  const writeDataPath = path.join(workerDir, 'write-data');
  const modsDir = path.join(writeDataPath, 'mods');
  const scriptOutputDir = path.join(writeDataPath, 'script-output');
  const scenarioDir = path.join(writeDataPath, 'scenarios', 'seed-probe');
  const configPath = path.join(workerDir, 'config.ini');
  const serverSettingsPath = path.join(workerDir, 'server-settings.json');

  fs.mkdirSync(workerDir, { recursive: true });
  fs.mkdirSync(modsDir, { recursive: true });
  fs.mkdirSync(scriptOutputDir, { recursive: true });
  fs.mkdirSync(scenarioDir, { recursive: true });

  // Clean stale script-output payloads from prior runs
  for (const file of fs.readdirSync(scriptOutputDir)) {
    if (file.startsWith('fsf_res_') && file.endsWith('.json')) {
      try {
        fs.unlinkSync(path.join(scriptOutputDir, file));
      } catch {
        // ignore
      }
    }
  }

  const readDataNorm = opts.factorioDataPath.replace(/\\/g, '/');
  const writeDataNorm = writeDataPath.replace(/\\/g, '/');

  const configIni = [
    '[path]',
    `read-data=${readDataNorm}`,
    `write-data=${writeDataNorm}`,
    ''
  ].join('\n');
  fs.writeFileSync(configPath, configIni, 'utf8');

  const serverSettings = {
    name: `FSF Worker ${opts.workerId}`,
    description: 'Headless Seed Probe',
    tags: [],
    max_players: 0,
    visibility: { public: false, lan: false },
    username: '',
    password: '',
    token: '',
    game_password: '',
    require_user_verification: false,
    max_upload_in_kilobytes_per_second: 0,
    max_upload_slots: 0,
    minimum_latency_in_ticks: 0,
    max_heartbeats_per_second: 60,
    ignore_player_limit_for_returning_players: false,
    allow_commands: 'admins-only',
    autosave_interval: 0,
    autosave_slots: 1,
    afk_autokick_interval: 0,
    auto_pause: false,
    auto_pause_when_players_connect: false,
    only_admins_can_pause_the_game: true,
    autosave_only_on_server: true,
    non_blocking_saving: false,
    minimum_segment_size: 25,
    minimum_segment_size_peer_count: 20,
    maximum_segment_size: 100,
    maximum_segment_size_peer_count: 10
  };
  fs.writeFileSync(serverSettingsPath, JSON.stringify(serverSettings, null, 2), 'utf8');

  // Stage steam_appid.txt in workerDir so Steam builds run cleanly headlessly if needed
  fs.writeFileSync(path.join(workerDir, 'steam_appid.txt'), '427520', 'utf8');

  // Copy control.lua into scenario
  const controlSrc = resolveProbeSourcePath();
  fs.copyFileSync(controlSrc, path.join(scenarioDir, 'control.lua'));

  // Clean Space Age mod-list.json when not in Custom Mod mode
  if (!opts.useCustomMods) {
    const cleanModList = {
      mods: [
        { name: 'base', enabled: true },
        { name: 'elevated-rails', enabled: true },
        { name: 'recycler', enabled: true },
        { name: 'quality', enabled: true },
        { name: 'space-age', enabled: true }
      ]
    };
    fs.writeFileSync(path.join(modsDir, 'mod-list.json'), JSON.stringify(cleanModList, null, 2), 'utf8');
  } else if (opts.customModsPath && fs.existsSync(opts.customModsPath)) {
    // Copy custom mod-list.json / mod-settings.dat into effective mods dir if needed
  }

  return {
    workerDir,
    configPath,
    writeDataPath,
    serverSettingsPath,
    modsDir: opts.useCustomMods && opts.customModsPath ? opts.customModsPath : modsDir,
    scriptOutputDir,
    scenarioDir
  };
}
