import { describe, expect, it } from 'vitest';
import { crc32 } from '../src/shared/codecs/crc32';
import {
  bytesToBase64,
  calibrateSeedByteOffset,
  decodeExchangeBuffer,
  deflateZlib,
  patchExchangeStringSeed
} from '../src/shared/codecs/exchangeString';
import {
  decodeBlueprintString,
  encodeBlueprintObject,
  rotateBlueprintFootprint
} from '../src/shared/codecs/blueprintString';

async function makeSyntheticExchange(seed: number): Promise<string> {
  const payload = new Uint8Array(40);
  const view = new DataView(payload.buffer);
  // Factorio version header 2.1.26.0
  view.setUint16(0, 2, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 26, true);
  view.setUint16(6, 0, true);
  // Place seed at byte offset 24
  view.setUint32(24, seed >>> 0, true);
  const full = new Uint8Array(44);
  full.set(payload, 0);
  new DataView(full.buffer).setUint32(40, crc32(payload), true);
  const comp = await deflateZlib(full);
  return `>>>${bytesToBase64(comp)}<<<`;
}

describe('Factorio Exchange & Blueprint Codecs', () => {
  it('calibrates seed offset and patches exchange strings with valid CRC32', async () => {
    const exA = await makeSyntheticExchange(0x11223344);
    const exB = await makeSyntheticExchange(0x55667788);

    const offset = await calibrateSeedByteOffset(exA, 0x11223344, exB, 0x55667788);
    expect(offset).toBe(24);

    const patched = await patchExchangeStringSeed(exA, 987654321, offset);
    const dec = await decodeExchangeBuffer(patched);
    expect(dec.crcValid).toBe(true);
    expect(dec.mapVersion).toBe('2.1.26.0');
    const view = new DataView(dec.payload.buffer, dec.payload.byteOffset, dec.payload.byteLength);
    expect(view.getUint32(offset, true)).toBe(987654321);
  });

  it('decodes and rotates 0eN... blueprint footprints accurately', async () => {
    const bpObj = {
      blueprint: {
        label: 'Oil Refinery Block',
        entities: [
          { entity_number: 1, name: 'oil-refinery', position: { x: 0, y: 0 }, direction: 0 },
          { entity_number: 2, name: 'chemical-plant', position: { x: 6, y: 0 }, direction: 0 },
          { entity_number: 3, name: 'boiler', position: { x: -4, y: 2 }, direction: 0 }
        ],
        tiles: [{ name: 'concrete', position: { x: 0, y: 0 } }]
      }
    };

    const bpStr = await encodeBlueprintObject(bpObj);
    expect(bpStr.startsWith('0')).toBe(true);

    const decoded = await decodeBlueprintString(bpStr);
    expect(decoded.label).toBe('Oil Refinery Block');
    expect(decoded.entities).toHaveLength(3);
    expect(decoded.entities[0].width).toBe(5);
    expect(decoded.entities[0].height).toBe(5);
    expect(decoded.entities[2].width).toBe(3);
    expect(decoded.entities[2].height).toBe(2);

    const rot = rotateBlueprintFootprint(decoded, 1);
    expect(rot.entities[2].width).toBe(2);
    expect(rot.entities[2].height).toBe(3);
    expect(rot.width).toBe(decoded.height);
    expect(rot.height).toBe(decoded.width);
  });
});
