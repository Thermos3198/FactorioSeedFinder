import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createPresetBlueprintFootprint,
  decodeBlueprintString,
  rotateBlueprintFootprint
} from '../../shared/codecs/blueprintString';
import { TileCategory, type SurfacePreviewData } from '../../shared/types/telemetry';
import { useSeedStore } from '../state/useSeedStore';
import { BookOpen, ChevronUp, Crosshair, Maximize2, Play, RotateCw, Settings, ZoomIn, ZoomOut } from 'lucide-react';
import { FsfTooltip } from './FsfTooltip';

const RESOURCE_COLORS: Record<string, string> = {
  'iron-ore': '#7abbe8',
  'copper-ore': '#ed8442',
  coal: '#171717',
  stone: '#dfd092',
  'uranium-ore': '#5bf24b',
  'crude-oil': '#e352f5',
  calcite: '#f2efe4',
  'tungsten-ore': '#937fd1',
  'sulfuric-acid-geyser': '#e6f03c',
  scrap: '#ccccdc',
  'lithium-brine': '#8cf5a6',
  'fluorine-vent': '#5cf0f0'
};

const FLUID_PATCH_TYPES = new Set([
  'crude-oil',
  'sulfuric-acid-geyser',
  'lithium-brine',
  'fluorine-vent'
]);

interface MapInspectorProps {
  onOpenGuide?: () => void;
  onOpenSettings?: () => void;
}

export const MapInspector: React.FC<MapInspectorProps> = ({ onOpenGuide, onOpenSettings }) => {
  const activePlanet = useSeedStore((s) => s.activePlanet);
  const selectedDetails = useSeedStore((s) => s.selectedDetails);
  const overlays = useSeedStore((s) => s.overlays);
  const blueprint = useSeedStore((s) => s.blueprint);
  const blueprintPos = useSeedStore((s) => s.blueprintPos);
  const blueprintRotation = useSeedStore((s) => s.blueprintRotation);
  const detailsOpen = useSeedStore((s) => s.detailsOpen);
  const install = useSeedStore((s) => s.install);
  const settings = useSeedStore((s) => s.settings);
  const planets = useSeedStore((s) => s.planets);
  const presetId = useSeedStore((s) => s.presetId);
  const presetName = useSeedStore((s) => s.presetName);
  const exchangeTemplate = useSeedStore((s) => s.exchangeTemplate);
  const mapGenSettingsJson = useSeedStore((s) => s.mapGenSettingsJson);
  const mapSettingsJson = useSeedStore((s) => s.mapSettingsJson);
  const seedStart = useSeedStore((s) => s.seedStart);
  const seedEnd = useSeedStore((s) => s.seedEnd);
  const randomMode = useSeedStore((s) => s.randomMode);
  const stage1Enabled = useSeedStore((s) => s.stage1Enabled);
  const stage1EnclosureMin = useSeedStore((s) => s.stage1EnclosureMin);
  const activeProfile = useSeedStore((s) => s.activeProfile);
  const scanProgress = useSeedStore((s) => s.scanProgress);

  const setBlueprint = useSeedStore((s) => s.setBlueprint);
  const setBlueprintPos = useSeedStore((s) => s.setBlueprintPos);
  const rotateBlueprint = useSeedStore((s) => s.rotateBlueprint);
  const setSelectedSeed = useSeedStore((s) => s.setSelectedSeed);
  const setSelectedDetails = useSeedStore((s) => s.setSelectedDetails);

  const preview: SurfacePreviewData | undefined = selectedDetails?.previews[activePlanet];

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [cam, setCam] = useState({ x: 0, y: 0, zoom: 1.5 });
  const [panning, setPanning] = useState(false);
  const [hoverWorld, setHoverWorld] = useState<{ x: number; y: number; tile: string } | null>(null);
  const [bpStringInput, setBpStringInput] = useState('');
  const [bpError, setBpError] = useState('');
  const [probingDemo, setProbingDemo] = useState(false);
  const [welcomeError, setWelcomeError] = useState('');
  const [guideBannerDismissed, setGuideBannerDismissed] = useState(() => {
    try {
      return window.localStorage.getItem('fsf_guide_seen_v1') === '1';
    } catch {
      return false;
    }
  });

  const dragRef = useRef<{
    mode: 'none' | 'pan' | 'bp';
    startClientX: number;
    startClientY: number;
    startCamX: number;
    startCamY: number;
    startBpX: number;
    startBpY: number;
  }>({
    mode: 'none',
    startClientX: 0,
    startClientY: 0,
    startCamX: 0,
    startCamY: 0,
    startBpX: 0,
    startBpY: 0
  });

  const rotatedBp = useMemo(
    () => rotateBlueprintFootprint(blueprint, blueprintRotation),
    [blueprint, blueprintRotation]
  );

  // Compute blueprint collision count against terrain grid
  const bpStats = useMemo(() => {
    if (!preview || !overlays.blueprint) {
      return { total: rotatedBp.entities.length, blocked: 0, blockedSet: new Set<number>() };
    }
    const { grid } = preview;
    const blockedSet = new Set<number>();

    for (const e of rotatedBp.entities) {
      const wx = blueprintPos.x + e.x;
      const wy = blueprintPos.y + e.y;
      const minGx = Math.floor((wx - e.width / 2 - grid.originX) / grid.scale);
      const maxGx = Math.floor((wx + e.width / 2 - grid.originX) / grid.scale);
      const minGy = Math.floor((wy - e.height / 2 - grid.originY) / grid.scale);
      const maxGy = Math.floor((wy + e.height / 2 - grid.originY) / grid.scale);

      let collides = false;
      for (let gy = minGy; gy <= maxGy && !collides; gy++) {
        for (let gx = minGx; gx <= maxGx; gx++) {
          if (gx < 0 || gx >= grid.width || gy < 0 || gy >= grid.height) {
            collides = true;
            break;
          }
          const pid = grid.tiles[gy * grid.width + gx];
          const cat = grid.paletteCategories[pid] ?? 0;
          if (
            cat === TileCategory.WaterOrLava ||
            cat === TileCategory.ShallowRailOcean ||
            cat === TileCategory.DeepOcean ||
            cat === TileCategory.CliffOrImpassable
          ) {
            collides = true;
            break;
          }
        }
      }
      if (collides) blockedSet.add(e.entityNumber);
    }

    return {
      total: rotatedBp.entities.length,
      blocked: blockedSet.size,
      blockedSet
    };
  }, [preview, overlays.blueprint, rotatedBp, blueprintPos]);

  // Pre-rasterize terrain + mask into offscreen canvas whenever preview or mask toggles change
  useEffect(() => {
    if (!preview) {
      offscreenRef.current = null;
      return;
    }
    const { grid, overlay } = preview;
    const off = document.createElement('canvas');
    off.width = grid.width;
    off.height = grid.height;
    const ctx = off.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(grid.width, grid.height);
    const data = img.data;
    const useNauvisSafeMask = activePlanet === 'nauvis' && (overlay.choke?.enclosureRatio ?? 0) >= 0.08;
    const mask =
      useNauvisSafeMask
        ? overlay.choke?.interiorMask
        : activePlanet === 'vulcanus'
        ? overlay.safePlateauMask
        : activePlanet === 'fulgora'
        ? overlay.fulgoraRailMask
        : undefined;
    const treeTiles = grid.treeTiles;

    for (let i = 0; i < grid.tiles.length; i++) {
      const pid = grid.tiles[i];
      const o = i * 4;
      if (overlays.terrain) {
        data[o] = grid.paletteColors[pid * 3] ?? 40;
        data[o + 1] = grid.paletteColors[pid * 3 + 1] ?? 40;
        data[o + 2] = grid.paletteColors[pid * 3 + 2] ?? 40;
      } else {
        data[o] = 28;
        data[o + 1] = 27;
        data[o + 2] = 24;
      }
      data[o + 3] = 255;

      // Render Factorio-style forest canopy green from extracted tree counts
      if (overlays.terrain && treeTiles && treeTiles[i] > 0) {
        const tc = treeTiles[i];
        const alpha = Math.min(0.88, 0.45 + tc * 0.14);
        const tr = 44;
        const tg = Math.min(205, 118 + tc * 11);
        const tb = 34;
        data[o] = Math.round(data[o] * (1 - alpha) + tr * alpha);
        data[o + 1] = Math.round(data[o + 1] * (1 - alpha) + tg * alpha);
        data[o + 2] = Math.round(data[o + 2] * (1 - alpha) + tb * alpha);
      }

      if (overlays.safeMask && mask) {
        if (mask[i]) {
          data[o] = Math.min(255, data[o] + 10);
          data[o + 1] = Math.min(255, data[o + 1] + 16);
        } else {
          data[o] = Math.floor(data[o] * 0.82);
          data[o + 1] = Math.floor(data[o + 1] * 0.82);
          data[o + 2] = Math.floor(data[o + 2] * 0.82);
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    offscreenRef.current = off;
  }, [preview, activePlanet, overlays.terrain, overlays.safeMask]);

  // Reset view to fit when planet or seed changes
  const fitToView = () => {
    const el = containerRef.current;
    if (!el || !preview) {
      setCam({ x: 0, y: 0, zoom: 1.5 });
      return;
    }
    const worldSpan = preview.grid.width * preview.grid.scale;
    const availW = Math.max(200, el.clientWidth - 680);
    const availH = Math.max(200, el.clientHeight - 120);
    const z = Math.min(availW / worldSpan, availH / worldSpan) * 0.94;
    setCam({ x: 0, y: 0, zoom: Math.max(0.35, Math.min(4, z)) });
  };

  useEffect(() => {
    fitToView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDetails?.seed.seed, activePlanet]);

  // Keyboard 'R' rotates blueprint when overlay is active
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        overlays.blueprint &&
        (e.key === 'r' || e.key === 'R') &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        rotateBlueprint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overlays.blueprint, rotateBlueprint]);

  // Render full frame on Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    if (!preview) return;

    const cx = rect.width / 2;
    const cy = rect.height / 2;

    ctx.save();
    ctx.translate(cx + cam.x, cy + cam.y);
    ctx.scale(cam.zoom, cam.zoom);

    const { grid, overlay } = preview;
    const worldW = grid.width * grid.scale;
    const worldH = grid.height * grid.scale;

    // 1. Base terrain raster
    if (offscreenRef.current) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(offscreenRef.current, grid.originX, grid.originY, worldW, worldH);
    }

    // 2. Heatmaps & Demolisher Territories
    if (overlays.heatmapsAndTerritories) {
      if (overlay.pollutionChunks) {
        for (const ch of overlay.pollutionChunks) {
          const alpha = Math.min(0.42, ch.absorptionPerSec / 12);
          ctx.fillStyle = `rgba(93, 184, 91, ${alpha.toFixed(2)})`;
          ctx.fillRect(ch.cx * 32, ch.cy * 32, 32, 32);
        }
      }

      if (overlay.territories) {
        for (const t of overlay.territories) {
          ctx.fillStyle =
            t.tier === 'big'
              ? 'rgba(217, 83, 79, 0.24)'
              : t.tier === 'medium'
              ? 'rgba(217, 130, 27, 0.22)'
              : 'rgba(229, 184, 59, 0.16)';
          for (const [tx, ty] of t.chunks) {
            ctx.fillRect(tx * 32, ty * 32, 32, 32);
          }
        }
      }
    }

    // 3. Cliffs
    if (preview.cliffs.length > 0) {
      ctx.fillStyle = '#181411';
      for (const c of preview.cliffs) {
        ctx.fillRect(c.x - 1.5, c.y - 1.5, 3, 3);
      }
    }

    // 4. Choke Walls, Rail Bridges, Gleba Marsh Path, Aquilo Steiner Links
    if (overlays.chokeAndPaths) {
      if (overlay.choke && overlay.choke.segments.length > 0) {
        ctx.strokeStyle = '#4cd4e8';
        ctx.lineWidth = Math.max(1.5, 2.6 / cam.zoom);
        ctx.beginPath();
        for (const seg of overlay.choke.segments) {
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
        }
        ctx.stroke();
      }

      if (overlay.railLinks) {
        ctx.strokeStyle = '#ffc45d';
        ctx.lineWidth = Math.max(1.5, 2.2 / cam.zoom);
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        for (const link of overlay.railLinks) {
          ctx.moveTo(link.fromX, link.fromY);
          ctx.lineTo(link.toX, link.toY);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (overlay.glebaPath) {
        const gp = overlay.glebaPath;
        ctx.strokeStyle = '#ffc45d';
        ctx.lineWidth = Math.max(2, 3 / cam.zoom);
        ctx.beginPath();
        ctx.moveTo(gp.yumakoX, gp.yumakoY);
        ctx.lineTo(gp.jellynutX, gp.jellynutY);
        ctx.stroke();

        const mx = (gp.yumakoX + gp.jellynutX) / 2;
        const my = (gp.yumakoY + gp.jellynutY) / 2;
        ctx.strokeStyle = 'rgba(93, 184, 91, 0.85)';
        ctx.lineWidth = 1.5 / cam.zoom;
        ctx.strokeRect(mx - 48, my - 48, 96, 96);
      }

      if (overlay.aquiloLinks) {
        ctx.strokeStyle = '#5cf0f0';
        ctx.lineWidth = Math.max(1.5, 2.4 / cam.zoom);
        ctx.beginPath();
        for (const l of overlay.aquiloLinks) {
          ctx.moveTo(l.fromX, l.fromY);
          ctx.lineTo(l.toX, l.toY);
        }
        ctx.stroke();
      }
    }

    // 5. Enemies (spawners & egg rafts)
    if (preview.enemies.length > 0) {
      ctx.fillStyle = '#e04238';
      ctx.strokeStyle = 'rgba(224, 66, 56, 0.45)';
      ctx.lineWidth = 1 / cam.zoom;
      for (const e of preview.enemies) {
        ctx.beginPath();
        ctx.arc(e.x, e.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Resource Patches (exact 1x1 ore silhouettes + fluid spots + mixed-ore warning borders + labels)
    if (overlays.resources) {
      if (preview.resourceTiles && preview.resourcePalette && preview.resourceTiles.length > 0) {
        const rt = preview.resourceTiles;
        const rpal = preview.resourcePalette;
        // Draw solid ore patches first, then fluids on top
        for (let pIdx = 0; pIdx < rpal.length; pIdx++) {
          const rname = rpal[pIdx];
          if (FLUID_PATCH_TYPES.has(rname)) continue;
          ctx.fillStyle = RESOURCE_COLORS[rname] ?? '#f2e7ca';
          for (let i = 0; i + 2 < rt.length; i += 3) {
            if (rt[i + 2] === pIdx) {
              ctx.fillRect(rt[i] - 0.1, rt[i + 1] - 0.1, 1.2, 1.2);
            }
          }
        }
        for (let pIdx = 0; pIdx < rpal.length; pIdx++) {
          const rname = rpal[pIdx];
          if (!FLUID_PATCH_TYPES.has(rname)) continue;
          ctx.fillStyle = RESOURCE_COLORS[rname] ?? '#e352f5';
          ctx.strokeStyle = '#111';
          ctx.lineWidth = 0.7 / cam.zoom;
          for (let i = 0; i + 2 < rt.length; i += 3) {
            if (rt[i + 2] === pIdx) {
              ctx.fillRect(rt[i] - 1.5, rt[i + 1] - 1.5, 3.4, 3.4);
              ctx.strokeRect(rt[i] - 1.5, rt[i + 1] - 1.5, 3.4, 3.4);
            }
          }
        }
      }

      if (overlay.mixedOrePoints && overlay.mixedOrePoints.length > 0) {
        ctx.fillStyle = 'rgba(255, 59, 48, 0.85)';
        for (const mp of overlay.mixedOrePoints) {
          ctx.fillRect(mp.x - 1, mp.y - 1, 2, 2);
        }
      }

      ctx.font = `600 ${Math.max(8, Math.round(11 / cam.zoom))}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      for (const c of preview.clusters) {
        const color = RESOURCE_COLORS[c.type] ?? '#f2e7ca';
        const hasTiles = Boolean(preview.resourceTiles && preview.resourceTiles.length > 0);
        if (!hasTiles) {
          ctx.fillStyle = color;
          ctx.strokeStyle = '#111';
          ctx.lineWidth = 1.2 / cam.zoom;
          ctx.beginPath();
          ctx.arc(c.centerX, c.centerY, Math.max(3, 5 / cam.zoom), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        if (c.minDistFromSpawn <= 280) {
          const baseName = c.type.replace(/-ore|-geyser|-vent/g, '');
          const parts = [
            c.yieldPct !== undefined
              ? `${baseName} ${c.yieldPct}%`
              : `${baseName} (${Math.round(c.minDistFromSpawn)}m)`
          ];
          if (c.touchesTypes && c.touchesTypes.length > 0) parts.push('MIX');
          if ((c.treeBlockedPct ?? 0) >= 15) parts.push(`🌲${c.treeBlockedPct}%`);
          const label = parts.join(' ');
          const labelY = (Number.isFinite(c.minY) ? c.minY : c.centerY) - 4 / cam.zoom;

          ctx.fillStyle = 'rgba(21, 21, 19, 0.86)';
          const tw = ctx.measureText(label).width + 6 / cam.zoom;
          const th = 13 / cam.zoom;
          ctx.fillRect(c.centerX - tw / 2, labelY - th, tw, th);
          ctx.fillStyle = c.touchesTypes?.length ? '#ff7b72' : color === '#171717' ? '#b8b4aa' : color;
          ctx.fillText(label, c.centerX, labelY);
        }
      }
    }

    // 7. Blueprint Footprint Ghost Overlay
    if (overlays.blueprint) {
      for (const e of rotatedBp.entities) {
        const isBlocked = bpStats.blockedSet.has(e.entityNumber);
        ctx.fillStyle = isBlocked ? 'rgba(224, 66, 56, 0.72)' : 'rgba(93, 184, 91, 0.62)';
        ctx.strokeStyle = isBlocked ? '#ff7b72' : '#96f294';
        ctx.lineWidth = 0.8 / cam.zoom;
        const rx = blueprintPos.x + e.x - e.width / 2;
        const ry = blueprintPos.y + e.y - e.height / 2;
        ctx.fillRect(rx, ry, e.width, e.height);
        ctx.strokeRect(rx, ry, e.width, e.height);
      }

      ctx.strokeStyle = bpStats.blocked > 0 ? '#ff7b72' : '#ffc45d';
      ctx.lineWidth = 1.6 / cam.zoom;
      ctx.strokeRect(
        blueprintPos.x + rotatedBp.minX,
        blueprintPos.y + rotatedBp.minY,
        rotatedBp.width,
        rotatedBp.height
      );
    }

    // 8. Spawn Crosshair (0,0)
    ctx.strokeStyle = '#ffc45d';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(10, 0);
    ctx.moveTo(0, -10);
    ctx.lineTo(0, 10);
    ctx.stroke();

    ctx.restore();
  }, [preview, cam, overlays, rotatedBp, blueprintPos, bpStats]);

  const screenToWorld = (clientX: number, clientY: number): [number, number] => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    const sx = clientX - rect.left - rect.width / 2 - cam.x;
    const sy = clientY - rect.top - rect.height / 2 - cam.y;
    return [sx / cam.zoom, sy / cam.zoom];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const [wx, wy] = screenToWorld(e.clientX, e.clientY);
    const insideBp =
      overlays.blueprint &&
      wx >= blueprintPos.x + rotatedBp.minX &&
      wx <= blueprintPos.x + rotatedBp.maxX &&
      wy >= blueprintPos.y + rotatedBp.minY &&
      wy <= blueprintPos.y + rotatedBp.maxY;

    dragRef.current = {
      mode: insideBp ? 'bp' : 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCamX: cam.x,
      startCamY: cam.y,
      startBpX: blueprintPos.x,
      startBpY: blueprintPos.y
    };
    setPanning(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const [wx, wy] = screenToWorld(e.clientX, e.clientY);
    if (preview) {
      const { grid } = preview;
      const gx = Math.floor((wx - grid.originX) / grid.scale);
      const gy = Math.floor((wy - grid.originY) / grid.scale);
      if (gx >= 0 && gx < grid.width && gy >= 0 && gy < grid.height) {
        const pid = grid.tiles[gy * grid.width + gx];
        setHoverWorld({ x: Math.round(wx), y: Math.round(wy), tile: grid.palette[pid] ?? 'unknown' });
      } else {
        setHoverWorld(null);
      }
    }

    if (dragRef.current.mode === 'pan') {
      setCam((c) => ({
        ...c,
        x: dragRef.current.startCamX + (e.clientX - dragRef.current.startClientX),
        y: dragRef.current.startCamY + (e.clientY - dragRef.current.startClientY)
      }));
    } else if (dragRef.current.mode === 'bp') {
      const dx = (e.clientX - dragRef.current.startClientX) / cam.zoom;
      const dy = (e.clientY - dragRef.current.startClientY) / cam.zoom;
      setBlueprintPos({
        x: Math.round(dragRef.current.startBpX + dx),
        y: Math.round(dragRef.current.startBpY + dy)
      });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    dragRef.current.mode = 'none';
    setPanning(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const newZoom = Math.max(0.25, Math.min(8, cam.zoom * factor));
    const scaleRatio = newZoom / cam.zoom;
    const mx = e.clientX - rect.left - rect.width / 2;
    const my = e.clientY - rect.top - rect.height / 2;

    setCam({
      zoom: newZoom,
      x: mx - (mx - cam.x) * scaleRatio,
      y: my - (my - cam.y) * scaleRatio
    });
  };

  const handleLoadBlueprint = async () => {
    setBpError('');
    try {
      const decoded = await decodeBlueprintString(bpStringInput);
      setBlueprint(decoded);
      setBlueprintPos({ x: 0, y: 0 });
    } catch (err) {
      setBpError(err instanceof Error ? err.message : 'Invalid blueprint string');
    }
  };

  const buildQuickScanConfig = () => ({
    presetId,
    presetName,
    exchangeStringTemplate: exchangeTemplate,
    mapGenSettingsJson,
    mapSettingsJson,
    seedStart,
    seedEnd,
    randomMode,
    workerCount: settings.workerCount,
    useCustomMods: settings.useCustomMods,
    customModsPath: settings.customModsPath,
    activePlanets: planets.map((p) => p.name),
    nauvisChunkRadius: settings.nauvisChunkRadius,
    offworldChunkRadius: settings.offworldChunkRadius,
    stage1Enabled,
    stage1EnclosureMin,
    scoringProfile: activeProfile
  });

  const handleQuickStartScan = async () => {
    setWelcomeError('');
    try {
      await window.fsfApi.startScan(buildQuickScanConfig());
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleProbeExample = async () => {
    setWelcomeError('');
    setProbingDemo(true);
    try {
      const details = await window.fsfApi.probeSingleSeed(buildQuickScanConfig(), 61);
      setSelectedSeed(details.seed.seed);
      setSelectedDetails(details);
    } catch (err) {
      setWelcomeError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingDemo(false);
    }
  };

  const dismissBanner = () => {
    setGuideBannerDismissed(true);
    try {
      window.localStorage.setItem('fsf_guide_seen_v1', '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      ref={containerRef}
      className={`fsf-canvas-viewport ${panning ? 'is-panning' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />

      {!preview && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            padding: '60px 370px 40px 330px'
          }}
        >
          <div
            className="fsf-panel"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              pointerEvents: 'auto',
              padding: 14,
              maxWidth: 520,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 10
            }}
          >
            <div className="fsf-panel-heading" style={{ margin: '-14px -14px 4px', padding: '7px 12px' }}>
              <span className="fsf-panel-title" style={{ fontSize: 13 }}>
                WELCOME TO FACTORIO 2.1 SEED FINDER
              </span>
              <span
                style={{
                  fontFamily: 'var(--font-plex-mono)',
                  fontSize: 10,
                  color: install?.found ? 'var(--ok)' : 'var(--danger)'
                }}
              >
                {install?.found ? `Factorio ${install.version} Ready` : 'Factorio Path Needed'}
              </span>
            </div>

            <div style={{ fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.48 }}>
              Find high-scoring <strong>Space Age</strong> seeds in seconds. One seed drives all five planets — screen
              tens of seeds per second via C++ noise, then verify real oil yields, trees, choke walls, and off-world landings.
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 7 }}>
              <div className="fsf-inset-box" style={{ padding: 8 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-bright)' }}>1. Choose Goals</div>
                <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.35 }}>
                  Pick an Archetype on the left or lock sliders via <strong>Exchange String</strong>.
                </div>
              </div>
              <div className="fsf-inset-box" style={{ padding: 8 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-bright)' }}>2. Scan or Probe</div>
                <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.35 }}>
                  Run parallel workers or inspect any single seed directly.
                </div>
              </div>
              <div className="fsf-inset-box" style={{ padding: 8 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-bright)' }}>3. Inspect & Copy</div>
                <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.35 }}>
                  Check all 5 planets, test blueprints, pin finalists, and export to 2.1.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
              {install?.found ? (
                <>
                  <button
                    type="button"
                    className="fsf-btn fsf-btn-accent"
                    disabled={scanProgress.status === 'running' || scanProgress.status === 'stopping'}
                    onClick={() => void handleQuickStartScan()}
                  >
                    <Play size={12} /> Start Scan
                  </button>
                  <button
                    type="button"
                    className="fsf-btn"
                    disabled={probingDemo}
                    onClick={() => void handleProbeExample()}
                  >
                    <Crosshair size={12} /> {probingDemo ? 'Loading Seed #61...' : 'Probe Example Seed (#61)'}
                  </button>
                </>
              ) : (
                <button type="button" className="fsf-btn fsf-btn-accent" onClick={onOpenSettings}>
                  <Settings size={12} /> Set Factorio Path
                </button>
              )}
              <button type="button" className="fsf-btn" onClick={onOpenGuide}>
                <BookOpen size={12} /> Open Field Manual
              </button>
            </div>

            {welcomeError && (
              <div style={{ fontSize: 11, color: 'var(--danger)' }}>{welcomeError}</div>
            )}
          </div>
        </div>
      )}

      {preview && !guideBannerDismissed && (
        <div
          className="fsf-panel"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 48,
            left: 332,
            zIndex: 11,
            padding: '5px 9px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            maxWidth: 500,
            fontSize: 11,
            color: 'var(--ink-soft)'
          }}
        >
          <span>
            <strong>Tip:</strong> Hover any metric, button, or planet slot for Factorio 2.1 help.
          </span>
          <button type="button" className="fsf-btn" onClick={onOpenGuide}>
            <BookOpen size={11} /> Guide
          </button>
          <button type="button" className="fsf-btn fsf-btn-accent" onClick={dismissBanner}>
            Got it
          </button>
        </div>
      )}

      {/* Blueprint Footprint Floating Bar when Blueprint overlay is enabled */}
      {overlays.blueprint && (
        <div
          className="fsf-panel"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 12,
            padding: '8px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            maxWidth: 'calc(100% - 700px)'
          }}
        >
          <span className="fsf-panel-title">Blueprint: {rotatedBp.label}</span>
          <span
            style={{
              fontFamily: 'var(--font-plex-mono)',
              fontSize: 11,
              color: bpStats.blocked > 0 ? 'var(--danger)' : 'var(--ok)'
            }}
          >
            {bpStats.blocked === 0
              ? `FITS CLEAN (${bpStats.total} entities)`
              : `${bpStats.blocked}/${bpStats.total} BLOCKED`}
          </span>
          <button
            type="button"
            className="fsf-btn"
            onClick={() => setBlueprint(createPresetBlueprintFootprint('mall-48'))}
          >
            48×48 Mall
          </button>
          <button
            type="button"
            className="fsf-btn"
            onClick={() => setBlueprint(createPresetBlueprintFootprint('city-block-100'))}
          >
            100×100 Block
          </button>
          <button
            type="button"
            className="fsf-btn"
            onClick={() => setBlueprint(createPresetBlueprintFootprint('rail-grid-128'))}
          >
            128×128 Grid
          </button>
          <button type="button" className="fsf-btn" onClick={rotateBlueprint} title="Rotate 90° (R)">
            <RotateCw size={12} /> Rotate (R)
          </button>
          <input
            type="text"
            className="fsf-input"
            style={{ width: 170 }}
            placeholder="Paste 0eN... blueprint"
            value={bpStringInput}
            onChange={(e) => setBpStringInput(e.target.value)}
          />
          <button type="button" className="fsf-btn fsf-btn-accent" onClick={handleLoadBlueprint}>
            Load BP
          </button>
          {bpError && <span style={{ color: 'var(--danger)', fontSize: 11 }}>{bpError}</span>}
        </div>
      )}

      {/* Bottom-center-left Viewport Controls & Coordinate Readout */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          bottom: 10,
          left: 332,
          zIndex: 11,
          display: 'flex',
          alignItems: 'center',
          gap: 6
        }}
      >
        <div className="fsf-panel" style={{ display: 'flex', gap: 3, padding: 4 }}>
          <FsfTooltip title="Zoom In" placement="top" content="Zoom closer into resource silhouettes and tree cover.">
            <button
              type="button"
              className="fsf-btn"
              onClick={() => setCam((c) => ({ ...c, zoom: Math.min(8, c.zoom * 1.25) }))}
              aria-label="Zoom in"
            >
              <ZoomIn size={13} />
            </button>
          </FsfTooltip>
          <FsfTooltip title="Zoom Out" placement="top" content="Zoom out across the scanned chunk radius.">
            <button
              type="button"
              className="fsf-btn"
              onClick={() => setCam((c) => ({ ...c, zoom: Math.max(0.25, c.zoom / 1.25) }))}
              aria-label="Zoom out"
            >
              <ZoomOut size={13} />
            </button>
          </FsfTooltip>
          <FsfTooltip title="Fit Surface" placement="top" content="Reset pan and zoom so the full scanned surface fits inside the viewport.">
            <button type="button" className="fsf-btn" onClick={fitToView}>
              <Maximize2 size={13} /> Fit
            </button>
          </FsfTooltip>
          <FsfTooltip title="Center Spawn (0,0)" placement="top" content="Center viewport on the landing zone origin (0,0).">
            <button
              type="button"
              className="fsf-btn"
              onClick={() => setCam((c) => ({ ...c, x: 0, y: 0 }))}
            >
              <Crosshair size={13} /> (0,0)
            </button>
          </FsfTooltip>
        </div>

        {hoverWorld && (
          <div
            className="fsf-panel"
            style={{
              padding: '5px 8px',
              fontFamily: 'var(--font-plex-mono)',
              fontSize: 11,
              color: 'var(--ink-soft)'
            }}
          >
            ({hoverWorld.x}, {hoverWorld.y}) • {hoverWorld.tile}
          </div>
        )}
      </div>

      {/* Collapsible Bottom-Right Map Legend */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          bottom: 10,
          right: detailsOpen ? 368 : 12,
          zIndex: 11
        }}
      >
        <details className="fsf-panel fsf-map-legend">
          <summary>
            <span>Map Legend</span>
            <ChevronUp size={12} color="#9d9584" />
          </summary>
          <div className="fsf-legend-list">
            <div className="fsf-legend-row">
              <span className="fsf-legend-swatch" style={{ background: '#4cd4e8' }} />
              <span>Cyan line: Min-cut choke wall</span>
            </div>
            <div className="fsf-legend-row">
              <span className="fsf-legend-swatch" style={{ background: '#5db85b' }} />
              <span>Green tint: Safe interior / plateau</span>
            </div>
            <div className="fsf-legend-row">
              <span className="fsf-legend-swatch" style={{ background: '#2e7d24' }} />
              <span>Forest canopy (amber/red on ore)</span>
            </div>
            <div className="fsf-legend-row">
              <span className="fsf-legend-swatch" style={{ background: '#ffc45d' }} />
              <span>Amber ⚠: Mixed/touching ore tiles</span>
            </div>
            <div className="fsf-legend-row">
              <span className="fsf-legend-swatch" style={{ background: '#d9534f' }} />
              <span>Red: Biter nests / Demolisher zone</span>
            </div>
            <div className="fsf-legend-row">
              <span className="fsf-legend-swatch" style={{ background: '#e352f5' }} />
              <span>Purple dots: Crude oil / fluid vents</span>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
};
