import { describe, expect, it, vi } from 'vitest';
import type { AnyGroundBakeContext } from '../src/render/ground/module';
import { packRivers } from '../src/render/ground/modules/rivers';
import type { FrameCamera } from '../src/render/world/contract';
import { TerrainHeights } from '../src/render/world/heights';
import { RiverBed, RiverWindow } from '../src/render/world/riverBed';

const height = { x: 1000, y: 2000, width: 512, n: 4, data: new Float32Array(16).fill(10) };
const rivers = new Float32Array([
  10, 64, 240, 64, 4, 4, 1, 1, 0,
  100, 0, 100, 240, 4, 4, 1, 1, 0,
  10, 90, 240, 90, 4, 4, 0, 0, 0,
  10, 120, 240, 120, 4, 4, 1, 1, -1,
]);
const pack = packRivers({ ...height, visible: true, regime: true, rivers });
const terrain = () => new TerrainHeights(height.data, height.n, height.width, 0, 2);

describe('river relief', () => {
  it('keeps the water level across the full width and raises only the dry bank', () => {
    const ground = terrain(), bed = new RiverBed(pack, { height }, ground);
    expect(bed.levelAt(50, 64, 20)).toBeCloseTo(19.88);
    expect(bed.levelAt(100, 64, 20)).toBeCloseTo(19.88);
    expect(bed.levelAt(50, 66, 20)).toBeCloseTo(19.88);
    expect(bed.levelAt(50, 66.8, 20)).toBeCloseTo(20);
    expect(bed.levelAt(50, 68, 20)).toBe(20);
    ground.riverBed = bed;
    expect(ground.heightAt(50, 64)).toBeCloseTo(19.88);
    expect(ground.groundAt(50, 64)).toBeCloseTo(20);
    expect(ground.naturalAt(50, 64)).toBeCloseTo(20);
  });

  it('removes a cross slope but retains the downstream grade', () => {
    const slope = Float32Array.from(height.data, (_, i) => 50 - i % 4 + 5 * Math.floor(i / 4));
    const ground = new TerrainHeights(slope, height.n, height.width, 0, 1);
    ground.riverBed = new RiverBed(pack, { height: { ...height, data: slope } }, ground);
    expect(ground.heightAt(140, 62)).toBeCloseTo(ground.heightAt(140, 66), 5);
    expect(ground.heightAt(150, 64)).toBeLessThan(ground.heightAt(140, 64));
    expect(ground.heightAt(140, 61.2) - ground.heightAt(140, 64)).toBeCloseTo(.12);
  });

  it('leaves dry reaches, plumes, lakes and sea alone', () => {
    const bed = new RiverBed(pack, { height }, terrain());
    expect(bed.levelAt(50, 90, 0)).toBe(0);
    expect(bed.levelAt(50, 120, 0)).toBe(0);
    const mask = { ...height, n: 1 };
    for (const layer of [
      { coast: { ...mask, data: new Float32Array([1]) } },
      { lake: { ...mask, data: new Float32Array([1, 0, 0, 0]) } },
      { lakeCoverage: { ...mask, data: new Uint8Array([255]) } },
    ]) expect(new RiverBed(pack, { height, ...layer }, terrain()).levelAt(50, 64, 0)).toBe(0);
  });

  it('keeps the same samples through window shifts and clears dry windows', () => {
    const bed = new RiverBed(pack, { height }, terrain());
    const bytes = new Float32Array(2 * 512 * 512);
    expect(bed.raster(0, 0, bytes)).toBe(true);
    expect(bytes[2 * (128 * 512 + 100)]).toBeCloseTo(19.88);
    const edge = bytes[2 * (134 * 512 + 100) + 1];
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
    expect(bed.raster(16, 0, bytes)).toBe(true);
    expect(bytes[2 * (134 * 512 + 68) + 1]).toBe(edge);
    expect(bed.raster(256, 256, bytes)).toBe(false);
    expect(bytes.some(Boolean)).toBe(false);
  });

  it('skips high views and reuses a local window through small orbits and wrapped contexts', () => {
    const context = {
      source: { height }, configuration: { rivers, riverRegime: true, waterGeometryKey: 'river-window-test' },
      recipe: { kind: 'physical', water: { visible: true } },
    } as unknown as AnyGroundBakeContext;
    const eye = new Float64Array([380, 380, 150]);
    const camera = { eye, rise: 1 } as FrameCamera;
    const gl = {} as WebGL2RenderingContext;
    const window = new RiverWindow(), ground = terrain();
    const raster = vi.spyOn(RiverBed.prototype, 'raster');
    try {
      window.prepare(gl, ground, camera, context);
      expect(raster).not.toHaveBeenCalled();
      eye[2] = 23;
      window.prepare(gl, ground, camera, context);
      eye[0] += 16;
      window.prepare(gl, ground, camera, { ...context });
      expect(raster).toHaveBeenCalledTimes(1);
      eye[0] += 32;
      window.prepare(gl, ground, camera, context);
      expect(raster).toHaveBeenCalledTimes(2);
      window.prepare(gl, ground, camera);
      expect(ground.riverBed).toBeUndefined();
    } finally {
      raster.mockRestore();
    }
  });
});
