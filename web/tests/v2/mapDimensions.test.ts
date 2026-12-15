import { describe, expect, it } from 'vitest';
import { fitView, clampView } from '../../src/render/view';
import { readHeightmap, heightmapPng } from '../../src/ui/terrainHeightmap';
import { encodeCityCode, decodeCityCode } from '../../src/v2/cityCode';
import { terrainCacheKey } from '../../src/v2/engine';
import { acceptHeightmap } from '../../src/v2/heightmapModel';
import { mapBounds, mapRect, inMap, setMapDimensions } from '../../src/v2/mapDimensions';
import { parseProject, serializeProject, validateSettings } from '../../src/v2/project';
import { regionalPopulation } from '../../src/v2/regionalPopulation';
import { defaultSettings } from '../../src/v2/settings';
import { effectiveTerrainSettings, validateTerrainSettings } from '../../src/v2/terrainSettings';
import { orthographicExportFrame } from '../../src/v2/uvtt';

describe('physical map dimensions', () => {
  it('uses the same metre frame for population, placement, camera and export', () => {
    const settings = defaultSettings();
    setMapDimensions(settings, 9000, 3000);
    const world = { mapSize: 9000, options: settings.options };
    const bounds = mapBounds(world);
    expect(settings.extent).toBe(9000);
    expect(bounds).toEqual({ minX: 0, minY: 3000, maxX: 9000, maxY: 6000 });
    expect(inMap(world, { x: 10, y: 3100 })).toBe(true);
    expect(inMap(world, { x: 10, y: 2900 })).toBe(false);
    expect(inMap(world, { x: 10, y: 3100 }, 11)).toBe(false);
    expect(regionalPopulation(settings).areaKm2).toBe(27);
    const { coastProfile } = effectiveTerrainSettings(settings, world.mapSize);
    expect(coastProfile?.aspect).toBe(3);
    expect(() => validateTerrainSettings({ coastProfile }, true)).not.toThrow();
    expect(() => validateTerrainSettings({ coastProfile })).toThrow();
    expect(() => validateTerrainSettings({ coastProfile: { aspect: 0 } }, true)).toThrow();
    expect(fitView(9000, 924, 424, bounds)).toEqual({ cx: 4500, cy: 4500, scale: 0.1 });
    expect(clampView({ cx: 800, cy: 0, scale: 10 }, 9000, 924, 424, undefined, bounds).cy).toBe(3000);
    expect(orthographicExportFrame(mapRect(world), 1200)).toMatchObject({ width: 1200, height: 400 });
    const key = terrainCacheKey(settings);
    setMapDimensions(settings, 3000, 9000);
    expect(terrainCacheKey(settings)).not.toBe(key);
    expect(orthographicExportFrame(mapRect(world), 1200)).toMatchObject({ width: 400, height: 1200 });
    setMapDimensions(settings, 9000, 9000);
    expect(settings.options.mapDimensions).toBeUndefined();
    expect(mapRect(world)).toEqual({ x: 0, y: 0, width: 9000, height: 9000 });
  });

  it('retains arbitrary sides, portrait orientation and pin coordinates in projects and codes', () => {
    const settings = defaultSettings();
    setMapDimensions(settings, 3555, 12345);
    settings.pins = [{ x: 6000, y: 12311 }];
    const dimensions = { width: 3555, height: 12345 };
    for (const restored of [parseProject(serializeProject(settings)).settings, decodeCityCode(encodeCityCode(settings)).settings]) {
      expect(restored.options.mapDimensions).toEqual(dimensions);
      expect(restored.extent).toBe(12345);
      expect(restored.pins).toEqual(settings.pins);
    }
    settings.options.mapDimensions!.width = 0;
    expect(() => validateSettings(settings)).toThrow();
    settings.options.mapDimensions = dimensions;
    settings.extent = 15000;
    expect(() => validateSettings(settings)).toThrow();
  });

  it('round-trips just the visible rows of a 16-bit heightmap at the original scale', async () => {
    const dimensions = { width: 6000, height: 3000 };
    const heights = Array.from({ length: 32 * 32 }, (_, i) => Math.floor(i / 32));
    const png = heightmapPng({ version: 1, resolution: 32, heights }, 6000, dimensions);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([32, 16]);
    const loaded = await readHeightmap(new File([new Uint8Array(png).buffer], 'frame.png'));
    const settings = defaultSettings();
    acceptHeightmap(settings, loaded, 'frame.png');
    expect(settings.options.mapDimensions).toEqual(dimensions);
    expect(loaded.terrain.heights[8 * 32]).toBeCloseTo(8, 3);
    expect(loaded.terrain.heights[23 * 32]).toBeCloseTo(23, 3);
  });
});
