import { describe, expect, it } from 'vitest';
import { zlibSync, strToU8 } from 'fflate';
import { acceptHeightmap, fitHeightmap, heightmapPixels, imageHeightmap, setHeightmapDefinition } from '../../src/v2/heightmapModel';
import { defaultSettings, adaptedExtent } from '../../src/v2/settings';
import { effectiveTerrainSettings, validateTerrainSettings } from '../../src/v2/terrainSettings';
import { serializeProject, parseProject, validateSettings } from '../../src/v2/project';
import { terrainCacheKey } from '../../src/v2/engine';
import { localeMessages } from '../../src/v2/localeMessages';
import { terrainStageValidityKeys } from '../../src/v2/stageValidity';
import { readHeightmap, heightmapPng } from '../../src/ui/terrainHeightmap';
import { sourceDefinition } from '../../../rust/bridge/terrainDefinition';

const fit = { black: 0, white: 1200, scale: 1, datum: 0, crop: 100 };
const raster = (n = 32) => ({ version: 1 as const, resolution: n, heights: Array.from({ length: n * n }, (_, i): number => (i % 2 ? 1200 : 0)), processing: 'surface' as const });
const nativeSpacing = (s: ReturnType<typeof defaultSettings>) => adaptedExtent(s) / heightmapPixels(s)!;
const png = (width: number, height: number, depth: number, colour: number, raw: Uint8Array, interlaced = false) => {
  const chunk = (name: string, bytes: Uint8Array) => {
    const out = new Uint8Array(bytes.length + 12);
    new DataView(out.buffer).setUint32(0, bytes.length);
    out.set(strToU8(name), 4);
    out.set(bytes, 8);
    return out;
  };
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = depth;
  header[9] = colour;
  header[12] = Number(interlaced);
  return new File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', header), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array())], 'heightmap.png');
};

describe('imported heightmap footprint and elevations', () => {
  it('links Size and editable Definition through the fixed image pixels, independent of procedural spacing', () => {
    const s = defaultSettings();
    s.extent = 20000;
    s.terrain!.sampleSpacing = 100;
    const source = raster(512);
    acceptHeightmap(s, { terrain: source }, 'map.png');
    expect(s.extent).toBe(15360);
    expect(nativeSpacing(s)).toBe(30);
    s.extent = 40000;
    expect(nativeSpacing(s)).toBe(78.125);
    expect(setHeightmapDefinition(s, 25)).toBe(true);
    expect(s.extent).toBe(12800);
    expect(heightmapPixels(s)).toBe(512);
    expect(s.terrain!.sketch).toBe(source);
    expect(() => validateTerrainSettings(s.terrain)).not.toThrow();
    expect(() => validateSettings(s)).not.toThrow();
    expect(effectiveTerrainSettings(s, 12800).sampleSpacing).toBe(25);
    expect(setHeightmapDefinition(s, NaN)).toBe(false);
    const symbolic = defaultSettings();
    symbolic.terrain!.zones = { version: 1, resolution: 128, weights: Array(128 ** 2 * 5).fill(0) };
    expect(setHeightmapDefinition(symbolic, 25)).toBe(false);
  });

  it('retains the original 4096 samples and an unaltered physical source when river preparation is off', async () => {
    const n = 4096,
      stride = n + 1;
    const raw = new Uint8Array(n * stride);
    const index = 3100 * n + 1831;
    raw[3100 * stride + 1832] = 255;
    const imported = await readHeightmap(png(n, n, 8, 0, raw));
    const s = defaultSettings();
    acceptHeightmap(s, imported, 'ridge.png');
    s.terrain!.heightmap!.prepareRivers = false;
    const effective = effectiveTerrainSettings(s, adaptedExtent(s));
    expect(() => validateSettings(s)).not.toThrow();
    expect(terrainStageValidityKeys(s).get('relief-heightmap-fit')?.length).toBeLessThan(8000);
    expect(sourceDefinition(effective)).toMatchObject({ n, width: 122880, spacing: 30 });
    expect(effective).toMatchObject({ coastMask: 0, hydrology: { enabled: false } });
    expect(effective.sketch!.heights.slice(index - 1, index + 2)).toEqual([0, 1200, 0]);
    expect(s.terrain!.hydrology).toEqual({ engine: 'vector' });
  });

  it('restores embedded width and elevations from an exported PNG', async () => {
    const source = raster();
    source.heights[0] = -50;
    source.heights[1] = 1800;
    const loaded = await readHeightmap(new File([new Uint8Array(heightmapPng(source, 20000)).buffer], 'export.png'), 0, 1200);
    const s = defaultSettings();
    acceptHeightmap(s, loaded, 'export.png');
    expect(s.extent).toBe(20000);
    expect(loaded.elevationRange).toBeUndefined();
    expect(loaded.terrain.heights[0]).toBeCloseTo(-50, 1);
    expect(loaded.terrain.heights[1]).toBeCloseTo(1800, 1);
  });

  it('maps actual 8-bit PNG black and white to explicit signed metre elevations', async () => {
    const raw = new Uint8Array(8 * 9);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) raw[y * 9 + x + 1] = x % 2 ? 255 : 0;
    const loaded = await readHeightmap(png(8, 8, 8, 0, raw));
    expect(loaded.width).toBeUndefined();
    expect(loaded.elevationRange).toEqual([0, 1200]);
    const output = fitHeightmap(loaded.terrain, { ...fit, black: -50, white: 1800 }, loaded.elevationRange);
    expect(output.heights[0]).toBe(-50);
    expect(output.heights[1]).toBe(1800);
    const adjusted = fitHeightmap(loaded.terrain, { ...fit, black: -50, white: 1800, scale: 2, datum: 100 }, loaded.elevationRange);
    expect(adjusted.heights[0]).toBe(-300);
    expect(adjusted.heights[1]).toBe(3400);
  });

  it('crops and preserves neighbouring 16-bit samples in a filtered RGBA PNG', async () => {
    const stride = 10 * 8 + 1;
    const raw = new Uint8Array(8 * stride);
    for (let y = 0; y < 8; y++) {
      raw[y * stride] = 1;
      raw.set([1, 0, 1, 0, 1, 0, 255, 255], y * stride + 1);
      for (let x = 1; x < 10; x++) raw.set([0, 1, 0, 1, 0, 1, 0, 0], y * stride + 1 + x * 8);
    }
    const loaded = await readHeightmap(png(10, 8, 16, 6, raw), -50, 1800);
    const heightAt = (value: number) => -50 + (1850 * value) / 65535;
    expect(loaded.terrain.resolution).toBe(8);
    expect(loaded.terrain.heights[0]).toBeCloseTo(heightAt(257), 5);
    expect(loaded.terrain.heights[1]).toBeCloseTo(heightAt(258), 5);
  });

  it('reassembles Adam7 PNG samples in the correct positions', async () => {
    const raw: number[] = [];
    for (const [x0, y0, dx, dy] of [
      [0, 0, 8, 8],
      [4, 0, 8, 8],
      [0, 4, 4, 8],
      [2, 0, 4, 4],
      [0, 2, 2, 4],
      [1, 0, 2, 2],
      [0, 1, 1, 2],
    ]) {
      for (let y = y0; y < 8; y += dy) {
        raw.push(0);
        for (let x = x0; x < 8; x += dx) raw.push(1, y * 8 + x);
      }
    }
    const loaded = await readHeightmap(png(8, 8, 16, 0, Uint8Array.from(raw), true));
    expect(loaded.terrain.heights).toEqual(Array.from({ length: 64 }, (_, i) => Math.fround(((256 + i) * 1200) / 65535)));
  });

  it('drops the previous Azgaar river trace when a heightmap replaces the relief', () => {
    const settings = defaultSettings();
    settings.options.river = 'river';
    settings.terrain!.importedRiver = {
      points: [
        [0, 0.5],
        [1, 0.5],
      ],
      width: 30,
    };
    settings.terrain!.hydrology = { enabled: true, main: 'none', density: 0, coastalStreams: 0, lakes: 'none', widthScale: 2 };
    settings.naming = { labels: { 'river:1': { text: 'Previous river', mode: 'label' } } };
    acceptHeightmap(settings, { terrain: raster() }, 'new.png');
    expect(settings.terrain!.importedRiver).toBeUndefined();
    expect(settings.terrain!.hydrology).toEqual({ widthScale: 2 });
    expect(settings.naming.labels).toEqual({});
    expect(effectiveTerrainSettings(settings, 6000).hydrology?.main).toBe('auto');
  });

  it('uses the same black/white mapping for the general image importer', () => {
    const rgba = new Uint8Array(8 * 8 * 4);
    for (let i = 0; i < 64; i++) rgba.set(i % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], i * 4);
    const loaded = imageHeightmap({ w: 8, h: 8, rgba });
    const output = fitHeightmap(loaded.terrain, { ...fit, black: -100, white: 900 }, loaded.elevationRange);
    expect(output.heights[0]).toBe(-100);
    expect(output.heights[1]).toBeCloseTo(900);
  });

  it('crops actual source pixels and recomputes their native ground resolution', () => {
    const source = raster(64),
      cropped = fitHeightmap(source, { ...fit, crop: 50 });
    expect(cropped.resolution).toBe(32);
    expect(cropped.heights).toHaveLength(32 ** 2);
    expect(cropped.heights[0]).toBe(source.heights[16 * 64 + 16]);
    const s = defaultSettings();
    acceptHeightmap(s, { terrain: cropped }, 'crop.png');
    expect(nativeSpacing(s)).toBe(30);
    expect(fitHeightmap(source, fit).heights).toEqual(source.heights);
  });

  it('keeps import provenance and exact fitted elevations through recipe serialization', () => {
    const s = defaultSettings(),
      source = raster(64);
    acceptHeightmap(s, { terrain: source, width: 20000, elevationRange: [0, 1200] }, 'ordinary.png');
    const key = terrainCacheKey(s);
    const reopened = parseProject(serializeProject(s)).settings;
    expect(reopened.terrain!.heightmap).toEqual(s.terrain!.heightmap);
    expect(reopened.terrain!.sketch).toEqual(source);
    expect(nativeSpacing(reopened)).toBe(20000 / 64);
    expect(terrainCacheKey(reopened)).toBe(key);
    expect(effectiveTerrainSettings(reopened, 20000)).not.toHaveProperty('heightmap');
  });

  it('translates all new heightmap copy in the additional UI locales', () => {
    for (const catalog of Object.values(localeMessages))
      for (const text of [
        'No heightmap loaded yet. Import one from the sidebar.',
        'Elevation of black (m)',
        'Elevation of white (m)',
        'Size read from the file',
        'Values below 0 m become sea. Increasing the datum lowers the terrain.',
        'Image resolution: {resolution} {unit} per pixel',
        'The image has {pixels} × {pixels} pixels: its size and its resolution go together.',
        'Elevations, vertical scale, datum, crop',
      ])
        expect(catalog[text], text).toBeTruthy();
  });

  it('invalidates relief, fit and hydrology after Size, Definition or elevations change', () => {
    const s = defaultSettings();
    acceptHeightmap(s, { terrain: raster(64) }, 'map.png');
    let before = terrainStageValidityKeys(s);
    for (const edit of [
      () => {
        s.extent = 10000;
      },
      () => {
        setHeightmapDefinition(s, 50);
      },
      () => {
        s.terrain!.sketch!.heights[0] = -50;
      },
    ]) {
      edit();
      const after = terrainStageValidityKeys(s);
      for (const id of ['relief-source', 'relief-heightmap-fit', 'relief-refine', 'water-hydrology']) {
        expect(before.get(id), id).toBeDefined();
        expect(after.get(id), id).not.toBe(before.get(id));
      }
      before = after;
    }
  });
});
