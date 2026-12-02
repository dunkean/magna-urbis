import { describe, expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { PAINTED_MAP_FAMILY } from '../src/render/ground/families/painted-map';
import { PAPER_FAMILY } from '../src/render/ground/families/paper';
import { GROUND_PARAMS, groundParamErrors, validateGroundParams } from '../src/render/ground/paramRegistry';
import { GROUND_STYLES } from '../src/render/style';
import { prepareMaterialRecipe, resolveStyle } from '../src/render/style/resolve';
import { presetComposition } from '../src/render/composition';
import { paintedContext, paintedCommon, type PaintedMapRecipe } from '../src/render/ground/modules/painted/painted';
import type { GroundBakeContext } from '../src/render/ground/module';

describe('named ground parameters', () => {
  it('declares every member as a plain uniform the paper and painted programs use', () => {
    const sources = [...assembleFamily(PAINTED_MAP_FAMILY), ...assembleFamily(PAPER_FAMILY)].map(pass => pass.source).join('\n');
    for (const params of GROUND_PARAMS.values())
      for (const name of Object.keys(params.uniforms())) {
        expect(sources).toMatch(new RegExp(`uniform \\w+ ${name}\\b`));
        // Used, not only declared.
        expect(sources.split(name).length).toBeGreaterThan(2);
      }
  });

  it('defaults to the literals and applies overrides by group and member', () => {
    const marks = GROUND_PARAMS.get('paperMarks')!;
    expect(marks.uniforms().uPaperMarks_autumnRed).toEqual([0.66, 0.3, 0.17]);
    expect(marks.uniforms().uPaperMarks_salt).toBe(0x51ed270b);
    const custom = marks.uniforms({ paperMarks: { autumnRed: [0.7, 0.2, 0.1] }, paperRock: { seamSalt: 5 } });
    expect(custom.uPaperMarks_autumnRed).toEqual([0.7, 0.2, 0.1]);
    expect(custom.uPaperMarks_spring).toEqual([0.65, 0.74, 0.45]);
    expect(GROUND_PARAMS.get('paintedStrokes')!.uniforms().uPaintedStrokes_wavelengths).toEqual([2.8, 11, 43, 168, 650, 2500]);
  });

  it('names the style and the member of an invalid override', () => {
    expect(groundParamErrors('painted-map', 'paintedMap', { paintedPigment: { mottleWavelength: 300, bloomSalt: 7 } })).toEqual([]);
    expect(groundParamErrors('painted-map', 'paintedMap', { paintedPigment: { mottle: 3 } })[0]).toMatch(/style 'painted-map': ground parameter paintedPigment\.mottle is unknown/);
    expect(groundParamErrors('painted-map', 'paintedMap', { paintedPigment: { grainSalt: 1.5 } })[0]).toMatch(/paintedPigment\.grainSalt must be an integer salt/);
    expect(groundParamErrors('parchment', 'paper', { paperMarks: { snow: [1, 1, 2] } })[0]).toMatch(/paperMarks\.snow must be \[r, g, b\]/);
    expect(groundParamErrors('parchment', 'paper', { paintedWash: { freshShelf: 20 } })[0]).toMatch(/belongs to paintedMap grounds, this style bakes paper/);
    expect(groundParamErrors('parchment', 'paper', { paperInk: {} })[0]).toMatch(/unknown ground parameter group 'paperInk'/);
    expect(() => validateGroundParams('parchment', 'paper', { paperRock: { seamWavelength: -1 } })).toThrow(/styles\/parchment\.ts/);
  });

  it('accepts every style file override', () => {
    for (const [style, spec] of Object.entries(GROUND_STYLES)) if (spec.groundParams) expect(groundParamErrors(style, spec.paintedMap ? 'paintedMap' : 'paper', spec.groundParams)).toEqual([]);
  });

  it('checks a shared override separately for each recipe kind', () => {
    const overrides = { paintedWash: { freshShelf: 20 } };
    expect(validateGroundParams('painted-map', 'paintedMap', overrides)).toBe(overrides);
    expect(() => validateGroundParams('parchment', 'paper', overrides)).toThrow(/paintedWash.*belongs to paintedMap grounds, this style bakes paper/);
    expect(validateGroundParams('another-painted-look', 'paintedMap', overrides)).toBe(overrides);
  });

  it('carries a style file override and a fixed season from the spec to the module uniforms', () => {
    const spec = GROUND_STYLES['painted-map'] as { groundParams?: unknown; fixedSeason?: number };
    Object.assign(spec, { groundParams: { paintedPigment: { mottleWavelength: 300 } }, fixedSeason: 0.8 });
    try {
      const r = resolveStyle({ style: 'parchment', composition: presetComposition('painted-map') }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
      const water = { coldOffset: 0, thaw: 0, seaIce: null, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: [0.12, 0.38, 0.3], bed: [0.63, 0.46, 0.28] } as const;
      const recipe = prepareMaterialRecipe(r.stack.material, { kind: 'physical', seed: 303, climate: { temperature: 12, rainfall: 450 }, water }) as PaintedMapRecipe;
      expect(recipe).toMatchObject({ kind: 'paintedMap', paintedMap: { climate: { date: 0.8 } }, params: { paintedPigment: { mottleWavelength: 300 } } });
      const context = paintedContext({ recipe } as GroundBakeContext<PaintedMapRecipe>);
      expect(paintedCommon.uniforms(context)).toMatchObject({ uPaintedPigment_mottleWavelength: 300, uPaintedPigment_bloomWavelength: 58 });
    } finally {
      delete spec.groundParams;
      delete spec.fixedSeason;
    }
  });
});
