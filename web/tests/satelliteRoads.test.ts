import { describe, expect, it } from 'vitest';
import { ROAD_GRID, roadTerrain } from '../src/render/roadTerrain';
import { streetTraffic } from '../src/render/city/streetTraffic';
import { streetFrame, streetLook } from '../src/render/city/streetLook';
import type { CityStreet } from '../src/render/city/model/contract';
import { MID_SCALE, roadDetailShare } from '../src/render/lod';
import { paintedStreetGrain, streetBedClass, roadFeather } from '../src/render/roadStyle';
import { rangesOverlap, rangeTrees, type DrawRange } from '../src/render/gpu/drawRanges';
import type { Slice } from '../src/render/gpu/resources';

describe('satellite road materials', () => {
  it('skips the space between regional strokes while keeping a cap or join at the viewport edge', () => {
    const slice = {} as Slice;
    const part = (x: number, offset: number): DrawRange => ({ box: [x, 0, x + 5, 5], slice, offset, floats: 4 });
    const strips = rangeTrees([part(0, 0), part(90, 16)]);
    expect(rangesOverlap([strips, [], []], [40, 0, 50, 5])).toBe(false);
    expect(rangesOverlap([strips, [], [part(50, 32)]], [40, 0, 50, 5])).toBe(true);
    expect(rangesOverlap([strips, [], []], [94, 0, 100, 5])).toBe(true);
  });
  it('retains the Painted map street pigment and keeps it neutral on average', () => {
    const grain = paintedStreetGrain();
    expect(paintedStreetGrain()).toBe(grain);
    expect(grain.length).toBe(128 * 128);
    const mean = grain.reduce((sum, v) => sum + v, 0) / grain.length;
    expect(mean).toBeGreaterThan(122);
    expect(mean).toBeLessThan(133);
    expect(grain.some(v => v < 70)).toBe(true);
    expect(grain.some(v => v > 185)).toBe(true);
  });
  it('darkens a low bank, dries above a cliff and exposes stone on its face', () => {
    const n = 64,
      width = 640,
      height = new Float32Array(n * n),
      water = new Uint8Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        water[y * n + x] = x === 10 ? 3 : 0;
        height[y * n + x] = x >= 15 ? 24 : 0;
      }
    const raster = { n, width, height, water };
    const field = roadTerrain(raster);
    const value = (x: number) => field.exposure[ROAD_GRID * (ROAD_GRID >> 1) + Math.floor(((x + 0.5) * ROAD_GRID) / n)];
    expect(value(11)).toBeLessThan(value(13));
    expect(value(13)).toBeLessThan(0);
    expect(value(15)).toBeGreaterThan(0);
    expect(value(17)).toBe(0);
    expect(roadTerrain(raster)).toBe(field);
    expect(roadTerrain({ ...raster, rock: water }).exposure.some(v => v < 0)).toBe(false);
  });

  it('uses wheel wear only on cart-width earth streets and preserves the joined roadbed', () => {
    const lane = {
      role: 'lane',
      rank: 3,
      width: 3.8,
      street: {
        path: [
          { x: 0, y: 0 },
          { x: 24, y: 0 },
        ],
      },
    } as CityStreet;
    const frame = streetFrame({ lod: 'close', palette: 'atlas', mpp: 0.25, layers: {}, roadLook: 'rendered' });
    const wide = streetLook(frame, lane);
    expect(wide.surface!.fill.alpha).toBeGreaterThan(0.75);
    expect(wide.strokes.some(s => s.wheels)).toBe(true);
    expect(streetLook(frame, { ...lane, width: 1.8 }).strokes.some(s => s.wheels)).toBe(false);
    expect(streetTraffic({ ...lane, rank: 1 }, 'earth', 3000)).toBe('stone');
    expect(streetTraffic(lane, 'asphalt')).toBeUndefined();
    expect(streetTraffic({ ...lane, role: 'bridge' })).toBeUndefined();
  });

  it('keeps urban cobbles inside town and selects the regional soil or paving for its approaches', () => {
    const approach = { role: 'approach', rank: 1, width: 8 };
    expect(streetTraffic(approach, 'earth', 10000)).toBeUndefined();
    expect(streetBedClass('regional', 1, false)).toBe(4);
    expect(streetBedClass('approach', 2, true)).toBe(7);
    expect(streetBedClass('regional', 3, false)).toBe(9);
    expect(streetBedClass('lane', 3, true)).toBe(8);
    expect(roadDetailShare(MID_SCALE, MID_SCALE)).toBe(0);
    expect(roadDetailShare(MID_SCALE * 1.1, MID_SCALE)).toBeCloseTo(0.5);
    expect(roadDetailShare(MID_SCALE * 1.25, MID_SCALE)).toBe(1);
  });

  it('continues the compacted street bed to a bridge in both renderers', () => {
    const ramp = {
      role: 'approach',
      rank: 2,
      width: 5,
      street: {
        path: [
          { x: 0, y: 0 },
          { x: 12, y: 0 },
        ],
      },
    } as CityStreet;
    const frame = streetFrame({ lod: 'close', palette: 'atlas', mpp: 0.25, layers: {}, roadLook: 'rendered' });
    const surface = streetLook(frame, ramp, { pavement: 'earth' }).surface!;
    expect(surface.inner?.paint ?? surface.fill.paint).toMatchObject({ road: 'street', style: { urban: true } });
    expect(streetBedClass('approach', 2, false)).toBe(streetBedClass('street', 2, false));
    expect(streetBedClass('approach', 3, false)).toBe(streetBedClass('regional', 3, false));
  });

  it('reserves a continuous core and only opens the verge when its width resolves', () => {
    for (const metres of [1.35, 2.7, 4.05, 8]) {
      expect(roadFeather('path', metres, 1 / metres)).toBe(0);
      const margin = roadFeather('path', metres, 4);
      expect(margin).toBeGreaterThan(0);
      expect(metres - margin * 2).toBeGreaterThan(0.4 * metres);
    }
  });
});
