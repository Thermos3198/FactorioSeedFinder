import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { deflateSync, inflateSync } from 'node:zlib';
import { scoreSeed } from '../../shared/scoring/evaluator';
import type {
  PlanetId,
  ScoringProfile,
  SeedMetrics,
  SeedRecord,
  SurfacePreviewData
} from '../../shared/types/telemetry';

interface SerializedSurfacePreview {
  surfaceName: PlanetId;
  width: number;
  height: number;
  scale: number;
  originX: number;
  originY: number;
  palette: string[];
  paletteColors: number[];
  paletteCategories: number[];
  tilesB64: string;
  treeTilesB64?: string;
  resourcePalette?: string[];
  resourceTilesB64?: string;
  clusters: SurfacePreviewData['clusters'];
  enemies: SurfacePreviewData['enemies'];
  cliffs: SurfacePreviewData['cliffs'];
  landmarks: SurfacePreviewData['landmarks'];
  overlay: Record<string, unknown>;
}

function serializePreview(p: SurfacePreviewData): Buffer {
  const overlayObj: Record<string, unknown> = { ...p.overlay };
  if (p.overlay.choke) {
    overlayObj.choke = {
      ...p.overlay.choke,
      interiorMask: p.overlay.choke.interiorMask
        ? Buffer.from(p.overlay.choke.interiorMask).toString('base64')
        : undefined
    };
  }
  if (p.overlay.safePlateauMask) {
    overlayObj.safePlateauMask = Buffer.from(p.overlay.safePlateauMask).toString('base64');
  }
  if (p.overlay.fulgoraRailMask) {
    overlayObj.fulgoraRailMask = Buffer.from(p.overlay.fulgoraRailMask).toString('base64');
  }

  const rt = p.resourceTiles;
  const payload: SerializedSurfacePreview = {
    surfaceName: p.surfaceName,
    width: p.grid.width,
    height: p.grid.height,
    scale: p.grid.scale,
    originX: p.grid.originX,
    originY: p.grid.originY,
    palette: p.grid.palette,
    paletteColors: p.grid.paletteColors,
    paletteCategories: p.grid.paletteCategories,
    tilesB64: Buffer.from(p.grid.tiles).toString('base64'),
    treeTilesB64: p.grid.treeTiles ? Buffer.from(p.grid.treeTiles).toString('base64') : undefined,
    resourcePalette: p.resourcePalette,
    resourceTilesB64: rt ? Buffer.from(rt.buffer, rt.byteOffset, rt.byteLength).toString('base64') : undefined,
    clusters: p.clusters,
    enemies: p.enemies,
    cliffs: p.cliffs,
    landmarks: p.landmarks,
    overlay: overlayObj
  };
  return deflateSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 1 });
}

function deserializePreview(blob: Uint8Array): SurfacePreviewData {
  const json = inflateSync(blob).toString('utf8');
  const raw = JSON.parse(json) as SerializedSurfacePreview;
  const overlay = raw.overlay as Record<string, unknown>;

  if (overlay.choke && typeof overlay.choke === 'object') {
    const choke = overlay.choke as Record<string, unknown>;
    if (typeof choke.interiorMask === 'string') {
      choke.interiorMask = new Uint8Array(Buffer.from(choke.interiorMask, 'base64'));
    }
  }
  if (typeof overlay.safePlateauMask === 'string') {
    overlay.safePlateauMask = new Uint8Array(Buffer.from(overlay.safePlateauMask, 'base64'));
  }
  if (typeof overlay.fulgoraRailMask === 'string') {
    overlay.fulgoraRailMask = new Uint8Array(Buffer.from(overlay.fulgoraRailMask, 'base64'));
  }

  let resourceTiles: Int16Array | undefined;
  if (typeof raw.resourceTilesB64 === 'string') {
    const buf = Buffer.from(raw.resourceTilesB64, 'base64');
    const aligned = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    resourceTiles = new Int16Array(aligned);
  }

  return {
    surfaceName: raw.surfaceName,
    grid: {
      surfaceName: raw.surfaceName,
      width: raw.width,
      height: raw.height,
      scale: raw.scale,
      originX: raw.originX,
      originY: raw.originY,
      palette: raw.palette,
      paletteColors: raw.paletteColors,
      paletteCategories: raw.paletteCategories,
      tiles: new Uint8Array(Buffer.from(raw.tilesB64, 'base64')),
      treeTiles: typeof raw.treeTilesB64 === 'string'
        ? new Uint8Array(Buffer.from(raw.treeTilesB64, 'base64'))
        : undefined
    },
    clusters: raw.clusters,
    resourcePalette: raw.resourcePalette,
    resourceTiles,
    enemies: raw.enemies,
    cliffs: raw.cliffs,
    landmarks: raw.landmarks,
    overlay: overlay as SurfacePreviewData['overlay']
  };
}

export class SeedDatabaseStore {
  private db: DatabaseSync;
  private stmtUpsertSeed: StatementSync;
  private stmtUpsertPreview: StatementSync;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA temp_store = MEMORY;
      PRAGMA mmap_size = 268435456;

      CREATE TABLE IF NOT EXISTS presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        exchange_template TEXT NOT NULL,
        map_gen_json TEXT NOT NULL,
        map_settings_json TEXT NOT NULL,
        seed_byte_offset INTEGER NOT NULL DEFAULT -1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scan_jobs (
        id TEXT PRIMARY KEY,
        preset_id TEXT NOT NULL,
        seed_start INTEGER NOT NULL,
        seed_end INTEGER NOT NULL,
        cursor_seed INTEGER NOT NULL,
        status TEXT NOT NULL,
        seeds_tested INTEGER NOT NULL DEFAULT 0,
        seeds_passed_s1 INTEGER NOT NULL DEFAULT 0,
        seeds_scored_s2 INTEGER NOT NULL DEFAULT 0,
        config_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS seeds (
        preset_id TEXT NOT NULL,
        seed INTEGER NOT NULL,
        stage_reached INTEGER NOT NULL,
        composite_score REAL NOT NULL,
        gate_passed INTEGER NOT NULL,
        axes_json TEXT NOT NULL,
        gate_json TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        exchange_string TEXT,
        pinned INTEGER NOT NULL DEFAULT 0,
        discovered_at INTEGER NOT NULL,
        PRIMARY KEY (preset_id, seed)
      );

      CREATE INDEX IF NOT EXISTS idx_seeds_rank
        ON seeds (preset_id, gate_passed DESC, composite_score DESC);

      CREATE INDEX IF NOT EXISTS idx_seeds_pinned
        ON seeds (preset_id, pinned) WHERE pinned = 1;

      CREATE TABLE IF NOT EXISTS seed_previews (
        preset_id TEXT NOT NULL,
        seed INTEGER NOT NULL,
        surface_name TEXT NOT NULL,
        blob BLOB NOT NULL,
        PRIMARY KEY (preset_id, seed, surface_name)
      );

      CREATE TABLE IF NOT EXISTS app_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    this.stmtUpsertSeed = this.db.prepare(`
      INSERT INTO seeds (
        preset_id, seed, stage_reached, composite_score, gate_passed,
        axes_json, gate_json, metrics_json, exchange_string, pinned, discovered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT pinned FROM seeds WHERE preset_id = ? AND seed = ?), 0), ?)
      ON CONFLICT(preset_id, seed) DO UPDATE SET
        stage_reached = excluded.stage_reached,
        composite_score = excluded.composite_score,
        gate_passed = excluded.gate_passed,
        axes_json = excluded.axes_json,
        gate_json = excluded.gate_json,
        metrics_json = excluded.metrics_json,
        exchange_string = COALESCE(excluded.exchange_string, seeds.exchange_string),
        discovered_at = excluded.discovered_at
    `);

    this.stmtUpsertPreview = this.db.prepare(`
      INSERT INTO seed_previews (preset_id, seed, surface_name, blob)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(preset_id, seed, surface_name) DO UPDATE SET blob = excluded.blob
    `);
  }

  getKv(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_kv WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setKv(key: string, value: string): void {
    this.db.prepare(`
      INSERT INTO app_kv (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value);
  }

  upsertPreset(preset: {
    id: string;
    name: string;
    exchangeTemplate: string;
    mapGenJson: string;
    mapSettingsJson: string;
    seedByteOffset: number;
  }): void {
    this.db.prepare(`
      INSERT INTO presets (id, name, exchange_template, map_gen_json, map_settings_json, seed_byte_offset, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        exchange_template = excluded.exchange_template,
        map_gen_json = excluded.map_gen_json,
        map_settings_json = excluded.map_settings_json,
        seed_byte_offset = CASE WHEN excluded.seed_byte_offset >= 0 THEN excluded.seed_byte_offset ELSE presets.seed_byte_offset END
    `).run(
      preset.id,
      preset.name,
      preset.exchangeTemplate,
      preset.mapGenJson,
      preset.mapSettingsJson,
      preset.seedByteOffset,
      Date.now()
    );
  }

  getPreset(presetId: string): {
    id: string;
    name: string;
    exchangeTemplate: string;
    mapGenJson: string;
    mapSettingsJson: string;
    seedByteOffset: number;
  } | null {
    const row = this.db.prepare('SELECT * FROM presets WHERE id = ?').get(presetId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      exchangeTemplate: String(row.exchange_template),
      mapGenJson: String(row.map_gen_json),
      mapSettingsJson: String(row.map_settings_json),
      seedByteOffset: Number(row.seed_byte_offset)
    };
  }

  saveScanJob(job: {
    id: string;
    presetId: string;
    seedStart: number;
    seedEnd: number;
    cursorSeed: number;
    status: string;
    seedsTested: number;
    seedsPassedS1: number;
    seedsScoredS2: number;
    configJson: string;
  }): void {
    this.db.prepare(`
      INSERT INTO scan_jobs (
        id, preset_id, seed_start, seed_end, cursor_seed, status,
        seeds_tested, seeds_passed_s1, seeds_scored_s2, config_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        cursor_seed = excluded.cursor_seed,
        status = excluded.status,
        seeds_tested = excluded.seeds_tested,
        seeds_passed_s1 = excluded.seeds_passed_s1,
        seeds_scored_s2 = excluded.seeds_scored_s2,
        config_json = excluded.config_json,
        updated_at = excluded.updated_at
    `).run(
      job.id,
      job.presetId,
      job.seedStart,
      job.seedEnd,
      job.cursorSeed,
      job.status,
      job.seedsTested,
      job.seedsPassedS1,
      job.seedsScoredS2,
      job.configJson,
      Date.now()
    );
  }

  getLatestScanJob(): {
    jobId: string;
    presetId: string;
    seedStart: number;
    seedEnd: number;
    cursorSeed: number;
    status: string;
    seedsTested: number;
    seedsPassedS1: number;
    seedsScoredS2: number;
    configJson: string;
  } | null {
    const row = this.db.prepare('SELECT * FROM scan_jobs ORDER BY updated_at DESC LIMIT 1').get() as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      jobId: String(row.id),
      presetId: String(row.preset_id),
      seedStart: Number(row.seed_start),
      seedEnd: Number(row.seed_end),
      cursorSeed: Number(row.cursor_seed),
      status: String(row.status),
      seedsTested: Number(row.seeds_tested),
      seedsPassedS1: Number(row.seeds_passed_s1),
      seedsScoredS2: Number(row.seeds_scored_s2),
      configJson: String(row.config_json)
    };
  }

  saveSeedResult(record: SeedRecord, previews?: Record<string, SurfacePreviewData>): void {
    this.db.exec('BEGIN');
    try {
      this.stmtUpsertSeed.run(
        record.presetId,
        record.seed,
        record.stageReached,
        record.compositeScore,
        record.gateCheck.passed ? 1 : 0,
        JSON.stringify(record.axes),
        JSON.stringify(record.gateCheck),
        JSON.stringify(record.metrics),
        record.exchangeString ?? null,
        record.presetId,
        record.seed,
        record.discoveredAt
      );

      if (previews) {
        for (const [surfaceName, preview] of Object.entries(previews)) {
          const blob = serializePreview(preview);
          this.stmtUpsertPreview.run(record.presetId, record.seed, surfaceName, blob);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  saveSeedsBulk(records: SeedRecord[]): void {
    this.db.exec('BEGIN');
    try {
      for (const r of records) {
        this.stmtUpsertSeed.run(
          r.presetId,
          r.seed,
          r.stageReached,
          r.compositeScore,
          r.gateCheck.passed ? 1 : 0,
          JSON.stringify(r.axes),
          JSON.stringify(r.gateCheck),
          JSON.stringify(r.metrics),
          r.exchangeString ?? null,
          r.presetId,
          r.seed,
          r.discoveredAt
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private rowToSeedRecord(row: Record<string, unknown>): SeedRecord {
    return {
      presetId: String(row.preset_id),
      seed: Number(row.seed),
      stageReached: Number(row.stage_reached) as 1 | 2,
      compositeScore: Number(row.composite_score),
      axes: JSON.parse(String(row.axes_json)),
      gateCheck: JSON.parse(String(row.gate_json)),
      metrics: JSON.parse(String(row.metrics_json)),
      exchangeString: row.exchange_string ? String(row.exchange_string) : undefined,
      pinned: Number(row.pinned) === 1,
      discoveredAt: Number(row.discovered_at)
    };
  }

  getTopSeeds(presetId: string, limit = 150): SeedRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM seeds WHERE preset_id = ?
         ORDER BY gate_passed DESC, composite_score DESC, seed ASC
         LIMIT ?`
      )
      .all(presetId, limit) as Record<string, unknown>[];
    return rows.map((r) => this.rowToSeedRecord(r));
  }

  getSeedRecord(presetId: string, seed: number): SeedRecord | null {
    const row = this.db
      .prepare('SELECT * FROM seeds WHERE preset_id = ? AND seed = ?')
      .get(presetId, seed) as Record<string, unknown> | undefined;
    return row ? this.rowToSeedRecord(row) : null;
  }

  getSeedPreviews(presetId: string, seed: number): Record<string, SurfacePreviewData> {
    const rows = this.db
      .prepare('SELECT surface_name, blob FROM seed_previews WHERE preset_id = ? AND seed = ?')
      .all(presetId, seed) as Array<{ surface_name: string; blob: Uint8Array }>;

    const out: Record<string, SurfacePreviewData> = {};
    for (const row of rows) {
      out[row.surface_name] = deserializePreview(row.blob);
    }
    return out;
  }

  togglePinSeed(presetId: string, seed: number, pinned: boolean): void {
    this.db
      .prepare('UPDATE seeds SET pinned = ? WHERE preset_id = ? AND seed = ?')
      .run(pinned ? 1 : 0, presetId, seed);
  }

  getPinnedSeeds(presetId: string): SeedRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM seeds WHERE preset_id = ? AND pinned = 1
         ORDER BY composite_score DESC`
      )
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.rowToSeedRecord(r));
  }

  /**
   * Re-ranks all stored seeds for a preset in-place against a new ScoringProfile
   * and returns the top N seeds.
   */
  rerankSeeds(presetId: string, profile: ScoringProfile, limit = 150): SeedRecord[] {
    const rows = this.db
      .prepare('SELECT seed, metrics_json FROM seeds WHERE preset_id = ?')
      .all(presetId) as Array<{ seed: number; metrics_json: string }>;

    const updateStmt = this.db.prepare(
      'UPDATE seeds SET composite_score = ?, gate_passed = ?, axes_json = ?, gate_json = ? WHERE preset_id = ? AND seed = ?'
    );

    this.db.exec('BEGIN');
    try {
      for (const row of rows) {
        const metrics = JSON.parse(row.metrics_json) as SeedMetrics;
        const scored = scoreSeed(metrics, profile);
        updateStmt.run(
          scored.compositeScore,
          scored.gateCheck.passed ? 1 : 0,
          JSON.stringify(scored.axes),
          JSON.stringify(scored.gateCheck),
          presetId,
          row.seed
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getTopSeeds(presetId, limit);
  }

  close(): void {
    this.db.close();
  }
}
