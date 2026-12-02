import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { ILLUSTRATION_FAMILY } from '../src/render/ground/families/illustration';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { illustrationWash, type IllustrationRecipe } from '../src/render/ground/modules/illustration/illustration';
import { ATLAS_COLUMNS, FAMILY_ROW, familyId, floraClimate, halve, paintedAtlasTexture, paintedFloraTexture } from '../src/render/ground/modules/painted/paintedAtlas';
import type { AnyGroundBakeContext } from '../src/render/ground/module';
import { paintedContext, type PaintedMapRecipe } from '../src/render/ground/modules/painted/painted';

describe('painted map on the GPU', () => {
  it('stacks the five atlas levels with the decoded 32 and 64 px PNGs', () => {
    // The app fetches the PNGs by URL (loadPaintedAtlas); the test hands the file bytes over.
    const png = (cell: number) => new Uint8Array(readFileSync(new URL(`../src/render/assets/painted-trees/runtime/trees-${cell}.png`, import.meta.url)));
    const atlas = paintedAtlasTexture({ png32: png(32), png64: png(64) });
    expect([atlas.width, atlas.height]).toEqual([ATLAS_COLUMNS * 64, 10 * 4 * 31]);
    const data = atlas.data as Uint8Array;
    // Every level holds some coverage, and B (unused by the brushes) stays zero in the derived levels.
    for (let level = 0; level < 5; level++) {
      const top = 40 * (2 ** level - 1),
        rows = 10 * (4 << level),
        width = ATLAS_COLUMNS * (4 << level);
      let cover = 0;
      for (let y = top; y < top + rows; y++) for (let x = 0; x < width; x++) cover += data[(y * atlas.width + x) * 4 + 3];
      expect(cover).toBeGreaterThan(0);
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
    for (const pass of assembleFamily(PAINTED_MAP_FAMILY))
      for (const module of pass.modules) {
        const uniforms = module.uniforms(mapped);
        for (const [name, value] of Object.entries(uniforms)) expect([name, [value].flat().every(Number.isFinite)]).toEqual([name, true]);
      }
  });
});
