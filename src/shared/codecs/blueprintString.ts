import { base64ToBytes, bytesToBase64, deflateZlib, inflateZlib } from './exchangeString';

export interface BlueprintEntityBox {
  entityNumber: number;
  name: string;
  /** Center X relative to blueprint origin (0,0) */
  x: number;
  /** Center Y relative to blueprint origin (0,0) */
  y: number;
  /** Effective width after blueprint direction */
  width: number;
  /** Effective height after blueprint direction */
  height: number;
}

export interface BlueprintTileFootprint {
  name: string;
  x: number;
  y: number;
}

export interface DecodedBlueprintFootprint {
  label: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  entities: BlueprintEntityBox[];
  tiles: BlueprintTileFootprint[];
}

const ENTITY_DIMENSIONS: Record<string, [number, number]> = {
  'assembling-machine-1': [3, 3],
  'assembling-machine-2': [3, 3],
  'assembling-machine-3': [3, 3],
  'electromagnetic-plant': [4, 4],
  'foundry': [5, 5],
  'cryogenic-plant': [5, 5],
  'biochamber': [3, 3],
  'agricultural-tower': [3, 3],
  'stone-furnace': [2, 2],
  'steel-furnace': [2, 2],
  'electric-furnace': [3, 3],
  'chemical-plant': [3, 3],
  'oil-refinery': [5, 5],
  'centrifuge': [3, 3],
  'lab': [3, 3],
  'biolab': [5, 5],
  'beacon': [3, 3],
  'roboport': [4, 4],
  'solar-panel': [3, 3],
  'accumulator': [2, 2],
  'substation': [2, 2],
  'big-electric-pole': [2, 2],
  'boiler': [3, 2],
  'steam-engine': [3, 5],
  'steam-turbine': [3, 5],
  'nuclear-reactor': [5, 5],
  'heat-exchanger': [3, 2],
  'rocket-silo': [9, 9],
  'cargo-landing-pad': [8, 8],
  'radar': [3, 3],
  'gun-turret': [2, 2],
  'laser-turret': [2, 2],
  'flamethrower-turret': [2, 3],
  'artillery-turret': [3, 3],
  'tesla-turret': [3, 3],
  'straight-rail': [2, 2],
  'curved-rail-a': [4, 4],
  'curved-rail-b': [4, 4],
  'half-diagonal-rail': [2, 2],
  'elevated-straight-rail': [2, 2],
  'train-stop': [2, 2],
  'electric-mining-drill': [3, 3],
  'big-mining-drill': [5, 5],
  'pumpjack': [3, 3],
  'storage-tank': [3, 3],
  'recycler': [4, 2],
  'crusher': [2, 3]
};

function inferDimensions(name: string, direction?: number): [number, number] {
  const base = ENTITY_DIMENSIONS[name] ?? (
    name.includes('combinator') ? [1, 2]
      : name.includes('splitter') ? [2, 1]
      : name.includes('gate') || name.includes('wall') || name.includes('belt') || name.includes('inserter') || name.includes('pipe') || name.includes('chest')
      ? [1, 1]
      : [2, 2]
  );
  // Factorio 2.0/2.1 uses 16-way or 8-way direction; quarter turns (4, 12 in 16-way or 2, 6 in 8-way) swap W/H
  const quarterTurn = direction !== undefined && ((direction % 8 === 2) || (direction % 8 === 6) || direction === 4 || direction === 12);
  return quarterTurn ? [base[1], base[0]] : base;
}

function normalizeBlueprint(raw: unknown): DecodedBlueprintFootprint {
  const root = raw as Record<string, unknown>;
  let bp = root.blueprint as Record<string, unknown> | undefined;
  if (!bp && root.blueprint_book && typeof root.blueprint_book === 'object') {
    const book = root.blueprint_book as {
      active_index?: number;
      blueprints?: Array<{ blueprint?: Record<string, unknown> }>;
    };
    const idx = book.active_index ?? 0;
    bp = book.blueprints?.[idx]?.blueprint ?? book.blueprints?.[0]?.blueprint;
  }
  if (!bp) {
    throw new Error('Payload does not contain a Factorio blueprint object');
  }

  const rawEntities = Array.isArray(bp.entities) ? bp.entities : [];
  const rawTiles = Array.isArray(bp.tiles) ? bp.tiles : [];

  const entities: BlueprintEntityBox[] = rawEntities.map((item, idx) => {
    const e = item as {
      entity_number?: number;
      name?: string;
      position?: { x: number; y: number };
      direction?: number;
    };
    const name = String(e.name ?? 'unknown');
    const [w, h] = inferDimensions(name, e.direction);
    return {
      entityNumber: Number(e.entity_number ?? idx + 1),
      name,
      x: Number(e.position?.x ?? 0),
      y: Number(e.position?.y ?? 0),
      width: w,
      height: h
    };
  });

  const tiles: BlueprintTileFootprint[] = rawTiles.map((t) => {
    const tile = t as { name?: string; position?: { x: number; y: number } };
    return {
      name: String(tile.name ?? 'concrete'),
      x: Number(tile.position?.x ?? 0),
      y: Number(tile.position?.y ?? 0)
    };
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const e of entities) {
    minX = Math.min(minX, e.x - e.width / 2);
    minY = Math.min(minY, e.y - e.height / 2);
    maxX = Math.max(maxX, e.x + e.width / 2);
    maxY = Math.max(maxY, e.y + e.height / 2);
  }
  for (const t of tiles) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + 1);
    maxY = Math.max(maxY, t.y + 1);
  }

  if (!Number.isFinite(minX)) {
    minX = -8;
    minY = -8;
    maxX = 8;
    maxY = 8;
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  for (const e of entities) {
    e.x -= cx;
    e.y -= cy;
  }
  for (const t of tiles) {
    t.x -= cx;
    t.y -= cy;
  }

  return {
    label: String(bp.label ?? 'Blueprint'),
    minX: minX - cx,
    minY: minY - cy,
    maxX: maxX - cx,
    maxY: maxY - cy,
    width: Math.max(1, Math.round(maxX - minX)),
    height: Math.max(1, Math.round(maxY - minY)),
    entities,
    tiles
  };
}

export async function decodeBlueprintString(bpString: string): Promise<DecodedBlueprintFootprint> {
  const trimmed = bpString.trim();
  if (trimmed.length < 4 || trimmed[0] !== '0') {
    throw new Error('Invalid Factorio blueprint string: must start with version byte "0"');
  }
  const compressed = base64ToBytes(trimmed.slice(1));
  const jsonBytes = await inflateZlib(compressed);
  const text = new TextDecoder().decode(jsonBytes);
  const parsed = JSON.parse(text);
  return normalizeBlueprint(parsed);
}

export async function encodeBlueprintObject(bpObj: unknown): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(bpObj));
  const compressed = await deflateZlib(jsonBytes);
  return `0${bytesToBase64(compressed)}`;
}

export function rotateBlueprintFootprint(
  bp: DecodedBlueprintFootprint,
  quarterTurns: number
): DecodedBlueprintFootprint {
  const turns = ((quarterTurns % 4) + 4) % 4;
  if (turns === 0) return bp;

  const rotatePt = (x: number, y: number): [number, number] => {
    if (turns === 1) return [-y, x];
    if (turns === 2) return [-x, -y];
    return [y, -x];
  };

  const swapWH = turns % 2 === 1;
  const entities = bp.entities.map((e) => {
    const [rx, ry] = rotatePt(e.x, e.y);
    return {
      ...e,
      x: rx,
      y: ry,
      width: swapWH ? e.height : e.width,
      height: swapWH ? e.width : e.height
    };
  });
  const tiles = bp.tiles.map((t) => {
    const [rx, ry] = rotatePt(t.x, t.y);
    return { ...t, x: rx, y: ry };
  });

  const width = swapWH ? bp.height : bp.width;
  const height = swapWH ? bp.width : bp.height;

  return {
    ...bp,
    width,
    height,
    minX: -width / 2,
    minY: -height / 2,
    maxX: width / 2,
    maxY: height / 2,
    entities,
    tiles
  };
}

/** Built-in starter footprint presets for immediate testing on any planet */
export function createPresetBlueprintFootprint(
  preset: 'mall-48' | 'city-block-100' | 'rail-grid-128'
): DecodedBlueprintFootprint {
  const entities: BlueprintEntityBox[] = [];
  if (preset === 'mall-48') {
    let id = 1;
    for (let x = -20; x <= 20; x += 5) {
      for (let y = -16; y <= 16; y += 8) {
        entities.push({ entityNumber: id++, name: 'assembling-machine-2', x, y, width: 3, height: 3 });
      }
    }
    entities.push({ entityNumber: id++, name: 'roboport', x: 0, y: 0, width: 4, height: 4 });
    return {
      label: 'Starter Mall (48×48)',
      minX: -24,
      minY: -24,
      maxX: 24,
      maxY: 24,
      width: 48,
      height: 48,
      entities,
      tiles: []
    };
  }

  const size = preset === 'city-block-100' ? 100 : 128;
  const half = size / 2;
  let id = 1;
  // Perimeter rail / roboport frame + interior blocks
  for (let x = -half + 2; x <= half - 2; x += 12) {
    entities.push({ entityNumber: id++, name: 'straight-rail', x, y: -half + 2, width: 2, height: 2 });
    entities.push({ entityNumber: id++, name: 'straight-rail', x, y: half - 2, width: 2, height: 2 });
  }
  for (let y = -half + 2; y <= half - 2; y += 12) {
    entities.push({ entityNumber: id++, name: 'straight-rail', x: -half + 2, y, width: 2, height: 2 });
    entities.push({ entityNumber: id++, name: 'straight-rail', x: half - 2, y, width: 2, height: 2 });
  }
  for (let x = -half + 16; x <= half - 16; x += 16) {
    for (let y = -half + 16; y <= half - 16; y += 16) {
      entities.push({ entityNumber: id++, name: 'assembling-machine-3', x, y, width: 3, height: 3 });
    }
  }
  entities.push({ entityNumber: id++, name: 'roboport', x: 0, y: 0, width: 4, height: 4 });

  return {
    label: preset === 'city-block-100' ? 'City Block (100×100)' : 'Rail Grid (128×128)',
    minX: -half,
    minY: -half,
    maxX: half,
    maxY: half,
    width: size,
    height: size,
    entities,
    tiles: []
  };
}
