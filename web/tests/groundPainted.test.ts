import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { ILLUSTRATION_FAMILY } from '../src/render/ground/families/illustration';
import { PHYSICAL_FAMILY } from '../src/render/ground/families/physical';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { illustrationWash, type IllustrationRecipe } from '../src/render/ground/modules/illustration/illustration';
import { loadPaintedAtlas } from '../src/render/ground/modules/painted/paintedAtlas';
import { paperBrushTextures } from '../src/render/ground/modules/paper/paperBrushes';
import { paperMarkCover } from '../src/render/ground/modules/paper/paper';
import {
  VEGETATION_BILLBOARD_BASE,
  VEGETATION_BILLBOARD_CELL,
  VEGETATION_BILLBOARD_COLUMNS,
  VEGETATION_BILLBOARD_ROWS,
  VEGETATION_COUNT,
  VEGETATION_CROWN_COLUMNS,
  VEGETATION_CROWN_ROWS,
  VEGETATION_FAMILIES,
  VEGETATION_SPRITE_META,
  loadVegetationBillboards,
  loadVegetationSprites,
} from '../src/render/ground/modules/vegetationAtlas';
import { VEGETATION_FAMILY_ROW, vegetationFamilyId, vegetationFloraTexture, vegetationMarks, vegetationMix, vegetationPick, vegetationZone } from '../src/render/ground/modules/vegetationMix';
import { ochreHerb } from '../src/render/ground/modules/climate';
import { PAINTED_WOODS, paintedWoodsCell, paintedWoodsCells, paintedWoodsGap, paintedWoodsKeep, paintedWoodsRoot } from '../src/render/ground/modules/painted/paintedPlacement';
import type { AnyGroundBakeContext } from '../src/render/ground/module';
import { paintedCommon, paintedContext, paintedHerb, type PaintedMapRecipe } from '../src/render/ground/modules/painted/painted';
import { ground as paintedMap } from '../src/render/style/styles/painted-map';

// Vite's browser asset plugin inlines these PNGs. Vitest's server transform substitutes path strings.
const { inlinePng } = vi.hoisted(() => ({
  async inlinePng(file: string) {
    const { readFileSync } = await import('node:fs');
    const data = readFileSync(new URL(`../src/render/assets/vegetation/${file}`, import.meta.url));
    return { default: `data:image/png;base64,${data.toString('base64')}` };
  },
}));
vi.mock('../src/render/assets/vegetation/painted-crowns.png?inline', () => inlinePng('painted-crowns.png'));
vi.mock('../src/render/assets/vegetation/paper-crowns.png?inline', () => inlinePng('paper-crowns.png'));
vi.mock('../src/render/assets/vegetation/painted-billboards.png?inline', () => inlinePng('painted-billboards.png'));
vi.mock('../src/render/assets/vegetation/paper-billboards.png?inline', () => inlinePng('paper-billboards.png'));
vi.mock('../src/render/assets/vegetation/painted-inked-crowns.png?inline', () => inlinePng('painted-inked-crowns.png'));
vi.mock('../src/render/assets/vegetation/painted-inked-billboards.png?inline', () => inlinePng('painted-inked-billboards.png'));

describe('painted map on the GPU', () => {
  it('uses the filtered local stand for the coarse Satellite canopy even with occupation data', () => {
    const stand = assembleFamily(PHYSICAL_FAMILY).find(pass => pass.pass === 'land-stand')!.source;
    expect(stand).toContain('float macroCover = mean.cover * show * available');
  });

  it('binds warm desert washes to the detailed ground and overview, including recipes without an explicit zone', () => {
    const paint = paintedMap.paintedMap;
    const uniforms = (zone?: 'desert' | 'temperate') => {
      const recipe: PaintedMapRecipe = {
        schemaVersion: 1,
        kind: 'paintedMap',
        paintedMap: {
          seed: 7,
          climate: { temperature: 24, rainfall: 80, date: 0.5 },
          ...(zone && { terrain: { kind: 'surface', zone } }),
          water: { visible: true, lakes: true, waves: 1, coldOffset: 0, thaw: 0, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: [0.12, 0.38, 0.3], bed: [0.63, 0.46, 0.28] },
          forest: true,
          paint,
        },
      };
      return paintedCommon.uniforms(paintedContext({ recipe } as never));
    };
    const dry = uniforms('desert'),
      inferred = uniforms(),
      temperate = uniforms('temperate');
    for (const name of ['uPaintGrass', 'uPaintMoss', 'uPaintDryGrass'] as const) {
      const [red, green, blue] = dry[name] as readonly number[];
      expect(red).toBeGreaterThan(green);
      expect(green).toBeGreaterThan(blue);
      expect(inferred[name]).toEqual(dry[name]);
    }
    expect(temperate.uPaintGrass).toEqual(paint.grass);
    const tints = temperate.uPaintCrownTints as number[];
    expect(tints).toHaveLength(12);
    expect(tints.every(v => Number.isFinite(v) && v > 0)).toBe(true);
    expect(new Set(tints).size).toBeGreaterThan(4);
    expect(dry.uPaintCrops).toEqual(temperate.uPaintCrops);
    const passes = assembleFamily(PAINTED_MAP_FAMILY);
    expect(passes.find(pass => pass.pass === 'painted-ground')!.source).toContain('uPaintGrass');
    expect(passes.find(pass => pass.pass === 'painted-compose')!.source).toContain('uPaintGrass * PAINT_MAP_VALUE');
  });

  it('takes furrow direction from one plot in both physical and painted looks', () => {
    const physical = assembleFamily(PHYSICAL_FAMILY).find(pass => pass.pass === 'land-holding')!.source;
    const painted = assembleFamily(PAINTED_MAP_FAMILY).find(pass => pass.pass === 'painted-ground')!.source;
    // holdingAngle: the nearest texel's angle byte, never a filtered blend of two plots.
    for (const shader of [physical, painted]) expect(shader).toContain('return vec2(texelFetch(uLandDetail, nearest, 0).rg);');
    expect(physical).toContain('vec2 across = cropAcross(cropSample)');
    expect(painted).toContain('vec2 acrossRows = cropAcross(cropSample)');
  });
  it('keeps every paired crown addressable at each shader mip level', async () => {
    const ids = Object.values(VEGETATION_FAMILIES).flatMap(({ first, count }) => Array.from({ length: count }, (_, variant) => first + variant));
    expect(ids).toEqual(Array.from({ length: VEGETATION_COUNT }, (_, id) => id));
    const source = assembleFamily(PAINTED_MAP_FAMILY).find(pass => pass.pass === 'painted-trees')!.source;
    expect(source).toContain('texelFetch(uPaintedAtlas, a, 0)');
    for (const [atlas, firstCell] of [
      [await loadPaintedAtlas(), 4],
      [await loadPaintedAtlas('inked'), 4],
      [(await paperBrushTextures())[0], 8],
    ] as const) {
      expect([atlas.width, atlas.height]).toEqual([1024, VEGETATION_CROWN_ROWS * (128 - firstCell)]);
      const pixels = atlas.data as Uint8Array;
      for (let cell = firstCell; cell <= 64; cell *= 2) {
        const top = VEGETATION_CROWN_ROWS * (cell - firstCell);
        for (const id of ids) {
          const x = (id % VEGETATION_CROWN_COLUMNS) * cell;
          const y = top + Math.floor(id / VEGETATION_CROWN_COLUMNS) * cell;
          let coverage = 0,
            maxColorOverAlpha = 0;
          for (let j = y; j < y + cell; j++) {
            for (let i = x; i < x + cell; i++) {
              const at = (j * atlas.width + i) * 4;
              const alpha = pixels[at + 3];
              coverage += alpha;
              maxColorOverAlpha = Math.max(maxColorOverAlpha, pixels[at] - alpha, pixels[at + 1] - alpha);
            }
          }
          expect(coverage, `${atlas.name} cell ${id}, ${cell} px`).toBeGreaterThan(0);
          expect(maxColorOverAlpha).toBe(0);
        }
      }
    }
  });

  it('encodes a nonzero billboard size for every overhead crown, including broad acacias', async () => {
    for (const style of ['painted', 'inked', 'paper'] as const) {
      const { width, data } = await loadVegetationSprites(style);
      const meta = ((VEGETATION_SPRITE_META.y + 1) * width + VEGETATION_SPRITE_META.x) * 4;
      for (let id = 0; id < VEGETATION_COUNT; id++) expect(data[meta + id * 4 + 2], `${style} cell ${id}`).toBeGreaterThan(0);
    }
  });

  it('anchors every RGBA billboard above the base and keeps the mip gutters clear', async () => {
    const cell = VEGETATION_BILLBOARD_CELL,
      base = VEGETATION_BILLBOARD_BASE;
    for (const style of ['painted', 'paper'] as const) {
      const { width, height, data, maxMipLevel } = await loadVegetationBillboards(style);
      expect([width, height]).toEqual([cell * VEGETATION_BILLBOARD_COLUMNS, cell * VEGETATION_BILLBOARD_ROWS]);
      expect(cell >> maxMipLevel).toBe(8);
      for (let id = 0; id < VEGETATION_COUNT; id++) {
        const x = (id % VEGETATION_BILLBOARD_COLUMNS) * cell;
        const y = Math.floor(id / VEGETATION_BILLBOARD_COLUMNS) * cell;
        let foot = 0,
          spill = 0,
          maxColorOverAlpha = 0;
        for (let j = 0; j < cell; j++) {
          for (let i = 0; i < cell; i++) {
            const at = ((y + j) * width + x + i) * 4;
            const alpha = data[at + 3];
            if (j === base - 1 && Math.abs(i - cell / 2) <= 6) foot += alpha;
            if (j >= base || j < cell - base || i < cell - base || i >= base) spill += alpha;
            maxColorOverAlpha = Math.max(maxColorOverAlpha, data[at] - alpha, data[at + 1] - alpha, data[at + 2] - alpha);
          }
        }
        expect(foot, `${style} cell ${id}`).toBeGreaterThan(0);
        expect(spill).toBe(0);
        expect(maxColorOverAlpha).toBe(0);
      }
    }
  });

  it('lays out the zone vegetation tables', () => {
    const data = vegetationFloraTexture().data as Float32Array;
    // Temperate (zone 0) woods: broadleaf alone.
    expect([data[4 * 4], data[4 * 4 + 1]]).toEqual([1, 1]);
    expect(data[0]).toBe(vegetationFamilyId('broadleaf'));
    expect(data[(VEGETATION_FAMILY_ROW + vegetationFamilyId('conifer')) * 5 * 4]).toBe(VEGETATION_FAMILIES.conifer.first);
    // paintedCommon.glsl reads the family rows from here.
    expect(readFileSync(new URL('../src/render/ground/modules/painted/paintedCommon.glsl', import.meta.url), 'utf8')).toContain(`PAINT_FAMILY_ROW = ${VEGETATION_FAMILY_ROW};`);
  });

  it('stands firs in the Alps, flat-topped trees in an open savanna', () => {
    const families = (zone: Parameters<typeof vegetationPick>[0], needle: number) => new Set(Array.from({ length: 64 }, (_, i) => vegetationPick(zone, 0, needle, (i * 0x9e3779b9) >>> 0).family));
    expect(families('alpine', 1)).toEqual(new Set(['conifer']));
    expect([...families('savanna', 0)].every(f => f === 'savanna' || f === 'dead')).toBe(true);
    expect(vegetationMix('savanna')[1]).toBe(0);
    expect(vegetationMix('nordic')[1]).toBe(1);
    expect(vegetationMarks('alpine')[1]).toBe('conifer');
    expect(vegetationMarks('savanna')[0]).toBe('savanna');
    // Mediterranean woods: holm oaks, stone pines, olives and cypresses, never boreal spruce.
    expect(families('mediterranean', 0).has('conifer')).toBe(false);
    expect(families('mediterranean', 1)).toEqual(new Set(['stonePine', 'cypress']));
    expect(vegetationMarks('mediterranean').slice(0, 2)).toEqual(['holmOak', 'stonePine']);
    expect(vegetationZone(undefined, 26, 2600)).toBe('tropical');
  });

  it('draws shrubs and tufts under tree size, the same in the pick and the flora table', () => {
    const data = vegetationFloraTexture().data as Float32Array;
    const sizes = new Map<string, number>();
    for (let i = 0; i < 64; i++) {
      const pick = vegetationPick('temperate', 1, 0, (i * 0x9e3779b9) >>> 0);
      expect(data[((VEGETATION_FAMILY_ROW + vegetationFamilyId(pick.family)) * 5 + 1) * 4 + 3]).toBeCloseTo(pick.size, 6);
      sizes.set(pick.family, pick.size);
    }
    expect(sizes.get('shrub')).toBe(0.45);
    expect(sizes.get('broadleaf')).toBe(1);
  });

  it('places woods roots inside their turned cells, the same lattice in 2D and 3D', () => {
    const glsl = readFileSync(new URL('../src/render/ground/modules/painted/paintedTrees.glsl', import.meta.url), 'utf8');
    for (const name of ['woodsTurn', 'woodsJitter', 'clusterWavelength', 'clusterSalt', 'clusterGain']) expect(glsl).toContain(`uPaintedStamps_${name}`);
    for (const [cx, cy] of [
      [0, 0],
      [-7, 12],
      [301, -45],
    ]) {
      const root = paintedWoodsRoot(cx, cy, 303, 20);
      expect(paintedWoodsCell(root.x, root.y, 20)).toEqual([cx, cy]);
      expect(root.radius).toBeGreaterThanOrEqual(paintedWoodsGap(20) * 0.34 - 1e-9);
    }
    const range = paintedWoodsCells(0, 0, 96, 96, 20);
    expect(range.x1 - range.x0).toBeGreaterThan(6);
    expect(PAINTED_WOODS.jitter).toBeGreaterThan(0.9);
    // A sparse cover keeps fewer roots: the biome's openness is the stand cover's, never applied a second time.
    let dense = 0,
      sparse = 0,
      smallest = Infinity,
      largest = 0;
    for (let i = 0; i < 400; i++) {
      const root = paintedWoodsRoot(i % 20, Math.floor(i / 20), 9, 20);
      dense += +paintedWoodsKeep(root.h, 0.8, root.x, root.y, 9);
      sparse += +paintedWoodsKeep(root.h, 0.2, root.x, root.y, 9);
      smallest = Math.min(smallest, root.radius);
      largest = Math.max(largest, root.radius);
    }
    expect(sparse).toBeLessThan(0.7 * dense);
    expect(largest / smallest).toBeGreaterThan(2.3);
    expect(glsl).toContain('rmix(0.34, 0.84, f16)');
  });

  it('keeps the dry-season savanna grass ochre, not pink', () => {
    const [r, g, b] = ochreHerb([1.12 / 0.72, 1.0 / 1.14, 0.74 / 0.74]);
    expect(g).toBeGreaterThan(b);
    expect(r).toBeGreaterThan(g);
    // Temperate autumn keeps its own tint.
    expect(ochreHerb([1.1, 0.906, 0.848])).toEqual([1.1, 0.906, 0.848]);
  });

  it('turns a cold autumn sward straw, not orange, and leaves warm climates alone', () => {
    const savanna = [1.12 / 0.72, 1.0 / 1.14, 0.74 / 0.74];
    expect(paintedHerb(savanna, 24)).toEqual(ochreHerb(savanna));
    const [r, g] = paintedHerb([1.07, 0.9, 0.81], 2);
    expect(r / g).toBeLessThan(1.1);
  });

  it('gives a Parchment wood floor the mean cover of its marks', () => {
    expect(paperMarkCover(0.5)).toBeGreaterThan(0.6);
    expect(paperMarkCover(0.5)).toBeLessThan(0.7);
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
      ...Object.fromEntries(['grass', 'moss', 'dryGrass', 'stone', 'strata', 'town', 'sand', 'seaDeep', 'seaMiddle', 'seaShallow', 'waterLine', 'fieldInk', 'orchard', 'wood', 'crownInk'].map(k => [k, grey])),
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
