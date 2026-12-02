import { crc32 } from './crc32';

/**
 * Inflate a zlib-wrapped deflate payload (RFC 1950) using Web Streams,
 * which works natively in both Node.js 22+ and Chromium/Electron renderer.
 */
export async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const writeBuf = new Uint8Array(compressed.byteLength);
  writeBuf.set(compressed);
  void writer.write(writeBuf);
  void writer.close();

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function deflateZlib(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const writeBuf = new Uint8Array(raw.byteLength);
  writeBuf.set(raw);
  void writer.write(writeBuf);
  void writer.close();

  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

export function stripExchangeFraming(exchangeString: string): string {
  const trimmed = exchangeString.trim();
  if (!trimmed.startsWith('>>>') || !trimmed.endsWith('<<<')) {
    throw new Error('Invalid Map Exchange String framing: expected >>>...<<<');
  }
  return trimmed.slice(3, -3).replace(/\s+/g, '');
}

export async function decodeExchangeBuffer(exchangeString: string): Promise<{
  payload: Uint8Array;
  mapVersion: string;
  crcValid: boolean;
}> {
  const b64 = stripExchangeFraming(exchangeString);
  const compressed = base64ToBytes(b64);
  const full = await inflateZlib(compressed);
  if (full.length < 12) {
    throw new Error('Decoded exchange buffer is too short');
  }

  const view = new DataView(full.buffer, full.byteOffset, full.byteLength);
  const body = full.subarray(0, full.length - 4);
  const storedCrc = view.getUint32(full.length - 4, true);
  const computedCrc = crc32(body);

  const major = view.getUint16(0, true);
  const minor = view.getUint16(2, true);
  const patch = view.getUint16(4, true);
  const dev = view.getUint16(6, true);

  return {
    payload: body,
    mapVersion: `${major}.${minor}.${patch}.${dev}`,
    crcValid: storedCrc === computedCrc
  };
}

/**
 * Calibrates the exact 4-byte little-endian uint32 seed offset by comparing two
 * Factorio-generated exchange strings that differ only in seed (e.g. 0x11223344 vs 0x55667788).
 */
export async function calibrateSeedByteOffset(
  exchangeStrA: string,
  seedA: number,
  exchangeStrB: string,
  seedB: number
): Promise<number> {
  const decA = await decodeExchangeBuffer(exchangeStrA);
  const decB = await decodeExchangeBuffer(exchangeStrB);
  if (!decA.crcValid || !decB.crcValid) {
    throw new Error('CRC verification failed while calibrating exchange string seed offset');
  }
  if (decA.payload.length !== decB.payload.length) {
    throw new Error('Calibration buffers differ in length');
  }

  const viewA = new DataView(decA.payload.buffer, decA.payload.byteOffset, decA.payload.byteLength);
  const viewB = new DataView(decB.payload.buffer, decB.payload.byteOffset, decB.payload.byteLength);
  const targetA = seedA >>> 0;
  const targetB = seedB >>> 0;

  for (let i = 0; i <= decA.payload.length - 4; i++) {
    if (viewA.getUint32(i, true) === targetA && viewB.getUint32(i, true) === targetB) {
      return i;
    }
  }
  throw new Error('Could not locate seed uint32 offset in exchange string binary payload');
}

/**
 * Patches the uint32 seed at the calibrated offset in a Factorio 2.1 exchange string
 * and recomputes the CRC32 trailer + zlib envelope.
 */
export async function patchExchangeStringSeed(
  templateExchangeString: string,
  newSeed: number,
  seedByteOffset: number
): Promise<string> {
  const decoded = await decodeExchangeBuffer(templateExchangeString);
  if (seedByteOffset < 8 || seedByteOffset + 4 > decoded.payload.length) {
    throw new Error(`Seed byte offset ${seedByteOffset} out of bounds (${decoded.payload.length})`);
  }

  const patchedFull = new Uint8Array(decoded.payload.length + 4);
  patchedFull.set(decoded.payload, 0);
  const view = new DataView(patchedFull.buffer);
  view.setUint32(seedByteOffset, newSeed >>> 0, true);

  const newCrc = crc32(patchedFull.subarray(0, decoded.payload.length));
  view.setUint32(decoded.payload.length, newCrc, true);

  const compressed = await deflateZlib(patchedFull);
  return `>>>${bytesToBase64(compressed)}<<<`;
}
