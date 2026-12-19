import polygonClipping from 'polygon-clipping';
import { afterEach, expect, it, vi } from 'vitest';
import '../vectorWaterWasm';
import { settlementRaster } from '../../../rust/bridge/settlements';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';
import { effectiveRegion } from '../../src/v2/regionSettings';
import { resampleRegionalRaster } from '../../src/v2/region';
import { randomInitialSettings } from '../../src/v2/startup';
import { defaultSettings } from '../../src/v2/settings';
import { setTerrainClimateChoice } from '../../src/v2/terrainControls';
import { generateTerrain, generateTowns, planRegion } from '../../src/v2/engine';
import type { V2TerrainLayer } from '../../src/v2/terrainProjection';

afterEach(() => vi.unstubAllGlobals());

it('places the lowered 5b41vk outpost with its yard above a one-metre cave flood', async () => {
  vi.stubGlobal('location', new URL('http://localhost/v2.html?profile=web&threads=off'));
  vi.stubGlobal('requestIdleCallback', () => 1);
  let sequence = 6006;
  const settings = randomInitialSettings(defaultSettings(), () => (sequence = (Math.imul(sequence, 1664525) + 1013904223) >>> 0) / 4294967296);
  settings.extent = 500;
  setTerrainClimateChoice(settings, 'underdark');
  settings.runtime = { ...settings.runtime, backend: 'rust', compute: 'cpu', source: 'procedural' };
  expect(settings.options.seed).toBe('5b41vk');
  const world = await generateTerrain(settings, undefined, undefined, undefined, undefined, { prepareDisplay: false, includeLandCover: false });
  const { resolution } = effectiveRegion(settings);
  const raster = resampleRegionalRaster(settlementRaster((world.terrain as V2TerrainLayer).v2NativeTerrain!, resolution), resolution);
  const { n, water, rock, height, waterLevel } = raster;
  const head = new Float64Array(n * n).fill(-Infinity);
  const queue: number[] = [];
  for (let i = 0; i < head.length; i++)
    if (water[i] && !rock?.[i]) {
      head[i] = waterLevel[i] + 1;
      queue.push(i);
    }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    for (const j of [i % n ? i - 1 : -1, i % n < n - 1 ? i + 1 : -1, i - n, i + n]) {
      if (j >= 0 && j < head.length && !rock?.[j] && head[j] < head[i] && height[j] < head[i]) {
        head[j] = head[i];
        queue.push(j);
      }
    }
  }
  const region = await planRegion(world, settings);
  const main = region.settlements!.find(s => s.main)!;
  expect(main.population).toBe(8);
  const cell = raster.width / n;
  for (let y = Math.floor((main.center.y - 6) / cell); y <= Math.floor((main.center.y + 6) / cell); y++)
    for (let x = Math.floor((main.center.x - 6) / cell); x <= Math.floor((main.center.x + 6) / cell); x++) {
      const i = y * n + x;
      expect([water[i], rock?.[i], head[i]]).toEqual([0, 0, -Infinity]);
    }
  const town = await generateTowns(region, settings);
  expect(town.seed).toBe('5b41vk');
  const city = (town.debug!.v2RustCities as Record<string, RustTownSnapshot>)[main.key];
  const shapes = city.scene!.buildings.flatMap(b => b.footprint);
  expect(shapes.length).toBeGreaterThan(0);
  for (const shape of shapes) {
    const polygon: polygonClipping.Polygon = [shape.outer, ...(shape.holes ?? [])].map(ring => ring.map(p => [p.x, p.y]));
    const xs = shape.outer.map(p => p.x / cell),
      ys = shape.outer.map(p => p.y / cell);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) {
        const i = y * n + x;
        if (water[i] === 0 && !rock?.[i] && !Number.isFinite(head[i])) continue;
        const tile: polygonClipping.Polygon = [
          [
            [x * cell, y * cell],
            [(x + 1) * cell, y * cell],
            [(x + 1) * cell, (y + 1) * cell],
            [x * cell, (y + 1) * cell],
          ],
        ];
        expect(polygonClipping.intersection(polygon, tile)).toHaveLength(0);
      }
  }
}, 120000);
