import { unzlibSync } from 'fflate';
import { expect, it } from 'vitest';
import { exportTiledPng, readFramePixels } from '../../src/render/live/readback';

it('preserves one crop projection and writes each pixel once across padded tile edges', async () => {
  const width = 1040;
  const height = 1052;
  const view = { cx: 2055.25, cy: 1487.5, scale: 2.5 };
  const pixelsAt = (x: number, y: number) => [(x * 7) & 255, (y * 17) & 255, (x ^ y) & 255, (x + y) & 255];
  let tiles = 0;
  const png = await exportTiledPng({ width, height, view }, async (tile, pixels) => {
    tiles++;
    expect(tile.view.scale).toBe(view.scale);
    expect(tile.view.cx - tile.width / (2 * view.scale)).toBeCloseTo(view.cx + (tile.x - width / 2) / view.scale, 8);
    expect(tile.view.cy - tile.height / (2 * view.scale)).toBeCloseTo(view.cy + (tile.y - height / 2) / view.scale, 8);
    for (let y = 0; y < tile.height; y++) for (let x = 0; x < tile.width; x++) pixels.set(pixelsAt(tile.x + x, tile.y + y), (y * tile.width + x) * 4);
  });
  expect(tiles).toBe(4);
  const bytes = new Uint8Array(await png.arrayBuffer());
  const header = new DataView(bytes.buffer);
  expect([header.getUint32(16), header.getUint32(20)]).toEqual([width, height]);
  const chunks: number[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = header.getUint32(at);
    if (header.getUint32(at + 4) === 0x49444154) {
      for (const byte of bytes.subarray(at + 8, at + 8 + length)) chunks.push(byte);
    }
    at += length + 12;
  }
  const filtered = unzlibSync(Uint8Array.from(chunks));
  const stride = 4 * width + 1;
  expect(filtered.length).toBe(stride * height);
  let mismatches = 0;
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    expect(filtered[row]).toBe(1);
    for (let x = 0; x < width; x++) {
      const expected = pixelsAt(x, y);
      for (let c = 0; c < 4; c++) {
        const index = row + 1 + x * 4 + c;
        if (x) filtered[index] += filtered[index - 4];
        if (filtered[index] !== expected[c]) mismatches++;
      }
    }
  }
  expect(mismatches).toBe(0);
});

it('reads bottom-first premultiplied GPU pixels as straight PNG scanlines', () => {
  const gl = { readPixels: (_x: number, _y: number, _w: number, _h: number, _format: number, _type: number, bytes: Uint8Array) => bytes.set([30, 60, 90, 255, 0, 0, 0, 0, 50, 25, 0, 128, 1, 2, 3, 255]), isContextLost: () => false } as unknown as WebGL2RenderingContext;
  const pixels = new Uint8Array(16);
  readFramePixels(gl, 2, 2, pixels);
  expect([...pixels]).toEqual([100, 50, 0, 128, 1, 2, 3, 255, 30, 60, 90, 255, 0, 0, 0, 0]);
});
