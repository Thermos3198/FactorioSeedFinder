import { deflateSync, inflateSync } from 'node:zlib';
import type { PlanetId, SurfacePreviewData } from '../../shared/types/telemetry';

export interface SerializedSurfacePreview {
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

export function serializePreview(p: SurfacePreviewData): Buffer {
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

export function deserializePreview(blob: Uint8Array): SurfacePreviewData {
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
