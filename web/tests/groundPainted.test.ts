import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { ILLUSTRATION_FAMILY } from '../src/render/ground/families/illustration';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { illustrationWash, type IllustrationRecipe } from '../src/render/ground/modules/illustration/illustration';
import { FAMILY_ROW, familyId, floraClimate, halve, paintedAtlasTexture, paintedFloraTexture } from '../src/render/ground/modules/painted/paintedAtlas';
import type { AnyGroundBakeContext } from '../src/render/ground/module';
import { paintedCommon, paintedContext, type PaintedMapRecipe } from '../src/render/ground/modules/painted/painted';

function stampSheet(cell: number, height = 10 * cell): Uint8Array {
  const width = 16 * cell;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  const stride = 1 + width * 4;
  const rows = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    if (y < cell) for (let x = 0; x < cell; x++) rows.set([cell, 20, 0, 255], y * stride + 1 + 4 * x);
    if (y >= 9 * cell) for (let x = 11 * cell; x < 12 * cell; x++) rows.set([cell, 160, 0, 255], y * stride + 1 + 4 * x);
  }
  const chunk = (name: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const len = Buffer.alloc(4);
    const checksum = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, checksum]);
  };
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

describe('painted map on the GPU', () => {
  it('stacks the five atlas levels with the decoded 32 and 64 px PNGs', () => {
    // The app fetches the PNGs by URL (loadPaintedAtlas); the test hands the file bytes over.
    const png = (cell: number) => new Uint8Array(readFileSync(new URL(`../src/render/assets/painted-trees/runtime/trees-${cell}.png`, import.meta.url)));
    const atlas = paintedAtlasTexture({ png32: png(32), png64: png(64) });
    expect([atlas.width, atlas.height]).toEqual([16 * 64, 10 * 4 * 31]);
    const data = atlas.data as Uint8Array;
    // Every level holds some coverage, and B (unused by the brushes) stays zero in the derived levels.
    for (let level = 0; level < 5; level++) {
      const top = 40 * (2 ** level - 1),
        rows = 10 * (4 << level),
        width = 16 * (4 << level);
      let cover = 0;
      for (let y = top; y < top + rows; y++) for (let x = 0; x < width; x++) cover += data[(y * atlas.width + x) * 4 + 3];
      expect(cover).toBeGreaterThan(0);
    }
  });

  it('rejects a 64 px source missing its final row', () => {
    expect(() => paintedAtlasTexture({ png32: stampSheet(32), png64: stampSheet(64, 9 * 64) })).toThrow(/64 px cells require a 1024×640 PNG, got 1024×576/);
  });

  it('keeps the first and last brush addressable across all five shader levels', () => {
    const atlas = paintedAtlasTexture({ png32: stampSheet(32), png64: stampSheet(64) });
    const source = assembleFamily(PAINTED_MAP_FAMILY).find(pass => pass.pass === 'painted-trees')!.source;
    expect(source).toMatch(/int cell\s*=\s*4\s*<<\s*level/);
    expect(source).toMatch(/brush\.index\s*%\s*16\s*\*\s*cell\s*,\s*brush\.index\s*\/\s*16\s*\*\s*cell\s*\+\s*40\s*\*\s*\(\(1\s*<<\s*level\)\s*-\s*1\)/);
    const texel = (x: number, y: number) => Array.from((atlas.data as Uint8Array).subarray((y * atlas.width + x) * 4, (y * atlas.width + x) * 4 + 4));
    for (let level = 0; level < 5; level++) {
      const cell = 4 << level;
      const top = 40 * ((1 << level) - 1);
      const shade = level === 4 ? 64 : 32;
      for (const [brush, ink] of [
        [0, 20],
        [155, 160],
      ]) {
        const x = (brush % 16) * cell;
        const y = top + Math.floor(brush / 16) * cell;
        expect(texel(x, y)).toEqual([shade, ink, 0, 255]);
        expect(texel(x + cell - 1, y + cell - 1)).toEqual([shade, ink, 0, 255]);
        expect(texel(x + cell, y)).toEqual([0, 0, 0, 0]);
      }
    }
  });

  it('halves like tree_brushes.rs: coverage-weighted shade, mean ink and coverage', () => {
    const quad = new Uint8Array([200, 40, 0, 255, 100, 0, 0, 0, 0, 80, 0, 255, 50, 0, 0, 0]);
    expect([...halve(quad, 2, 2)]).toEqual([100, 30, 0, 128]);
  });

  it('lays out the flora tables and the biome edges', () => {
    const flora = paintedFloraTexture();
    const data = flora.data as Float32Array;
    // Temperate woods, broadleaf: four entries totalling 10.
    expect([data[4 * 4], data[4 * 4 + 1]]).toEqual([4, 10]);
    expect(data[0]).toBe(familyId('broadleaf-large'));
    expect(data[(FAMILY_ROW + familyId('spruce')) * 5 * 4]).toBe(12);
    const { biomes } = floraClimate(12, 850, 0.5);
    expect(biomes[6]).toBeCloseTo(1, 5);
  });

  it('prepares the shared Physical recipe and assembles every pass', () => {
    const paint = { grain: 0.02 } as unknown as PaintedMapRecipe['paintedMap']['paint'];
    const recipe = { schemaVersion: 1, kind: 'paintedMap', paintedMap: { seed: 7, climate: { temperature: 12, rainfall: 850, date: 0.5 }, water: { visible: true, lakes: true, waves: 1 }, forest: true, paint } } as unknown as PaintedMapRecipe;
    const mapped = paintedContext({ recipe } as never).recipe;
    expect(mapped.kind).toBe('physical');
    expect(mapped.water.waves).toBe(0);
    expect(mapped.water.seaInMaterial).toBe(false);
    expect(assembleFamily(PAINTED_MAP_FAMILY).map(p => p.pass)).toEqual(['painted-ground', 'painted-cover', 'painted-trees', 'water-river', 'water-fresh', 'water-look', 'water-ice', 'painted-compose']);
  });

  it('bakes the Illustration wash in one pass and binds its recipe', () => {
    expect(ILLUSTRATION_FAMILY.matches({ kind: 'illustration' } as never)).toBe(true);
    expect(assembleFamily(ILLUSTRATION_FAMILY).map(p => p.pass)).toEqual(['illustration-wash']);
    const recipe = { schemaVersion: 1, kind: 'illustration', seed: 0x12345678, paper: [0.9, 0.85, 0.7], wash: { atlas: 'ink', climate: { temperature: 11, rainfall: 700 } } } as IllustrationRecipe;
    const uniforms = illustrationWash.uniforms({ recipe } as never);
    expect(uniforms.uIllusWash).toEqual([1, 1, 11, 700]);
    expect(uniforms.uIllusSeed).toEqual([0x5678, 0x1234]);
  });

  it('binds every module of every pass through the family context hook', () => {
    const grey = [0.5, 0.5, 0.5] as const;
    const paint = {
      ...Object.fromEntries(['grass', 'moss', 'dryGrass', 'stone', 'town', 'sand', 'seaDeep', 'seaMiddle', 'seaShallow', 'waterLine', 'fieldInk', 'orchard', 'wood', 'crownInk'].map(k => [k, grey])),
      crops: [grey, grey, grey, grey],
      crowns: [grey, grey, grey, grey],
      grain: 0.02,
      beachWidth: 13,
      shelfWidth: 95,
      crownSpacing: 18,
      rowSpacing: 8,
    };
    const water = { visible: true, lakes: true, waves: 1, coldOffset: 0, thaw: 0, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: grey, bed: grey };
    const recipe = { schemaVersion: 1, kind: 'paintedMap', paintedMap: { seed: 303, climate: { temperature: 12, rainfall: 850, date: 0.5 }, water, forest: true, paint } };
    const height = { x: 0, y: 0, width: 256, n: 4, data: new Float32Array(16) };
    const context = { recipe, source: { height }, configuration: { recipe, heightEncoding: { min: 0, span: 1 }, waterGeometryKey: '', riverRegime: true }, heightEncoding: { min: 0, span: 1 } } as unknown as AnyGroundBakeContext;
    const mapped = PAINTED_MAP_FAMILY.context!(context);
    expect(mapped.recipe.kind).toBe('physical');
    expect(paintedCommon.uniforms(paintedContext(context as never)).uPaintModelledTrees).toBe(0);
    expect(paintedCommon.uniforms(paintedContext({ ...context, recipe: context.recipe as PaintedMapRecipe, modelledTrees: true })).uPaintModelledTrees).toBe(1);
    for (const pass of assembleFamily(PAINTED_MAP_FAMILY))
      for (const module of pass.modules) {
        const uniforms = module.uniforms(mapped);
        for (const [name, value] of Object.entries(uniforms)) expect([name, [value].flat().every(Number.isFinite)]).toEqual([name, true]);
      }
  });
});
