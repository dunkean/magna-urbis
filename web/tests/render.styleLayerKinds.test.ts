import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRESET_IDS, presetComposition } from '../src/render/composition';
import { STYLE_SPECS } from '../src/render/style';
import { layerKindsTable, type LayerKindRow } from '../src/render/style/layerKinds';
import { resolveStyle } from '../src/render/style/resolve';

const docs = { en: new URL('../../docs/STYLE_LAYER_KINDS.md', import.meta.url), fr: new URL('../../docs/STYLE_LAYER_KINDS_FR.md', import.meta.url) };
const stackOf = (id: (typeof PRESET_IDS)[number], target: 'view2d' | 'view3d') => resolveStyle({ style: 'parchment', composition: presetComposition(id) }, { mapStyle: 'parchment' }, { nativeCities: true }, target).stack;

describe('style layer kinds', () => {
  it('attaches input and output kinds to every resolved pass', () => {
    for (const id of PRESET_IDS)
      for (const pass of stackOf(id, 'view3d').passes) {
        expect(pass.input.length, `${id}/${pass.id}`).toBeGreaterThan(0);
        expect(pass.output.length, `${id}/${pass.id}`).toBeGreaterThan(0);
      }
    // Canopy woods follow the forest field (R5-4); plain land-use fills do not.
    const symbols = presetComposition('atlas');
    symbols.vegetation.look = 'symbols';
    const canopy = resolveStyle({ style: 'parchment', composition: symbols }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d').stack;
    const landuse = (passes: typeof canopy.passes) => passes.find(pass => pass.id === 'landuse')!;
    expect(landuse(canopy.passes)).toMatchObject({ inputs: { woods: true }, input: ['raster', 'vector', 'multi-source', 'noise'], output: ['vector', 'brush'] });
    expect(landuse(stackOf('minimal', 'view2d').passes)).toMatchObject({ input: ['vector'], output: ['vector'] });
    expect(stackOf('satellite', 'view2d').passes[0]).toMatchObject({ id: 'ground', output: ['raster'] });
    expect(stackOf('satellite', 'view3d').passes[0]).toMatchObject({ id: 'ground', input: ['raster', 'multi-source', 'noise'], output: ['raster', '3d'] });
  });

  it('keeps the generated bilingual table in step with the recipes', () => {
    const rows: LayerKindRow[] = PRESET_IDS.map(id => ({
      style: STYLE_SPECS[id].label,
      passes: stackOf(id, 'view3d').passes.map(({ id, input, output }) => ({ id, input, output })),
    }));
    for (const lang of ['en', 'fr'] as const) {
      const table = layerKindsTable(rows, lang);
      if (process.env.UPDATE_STYLE_LAYERS) writeFileSync(docs[lang], table);
      expect(readFileSync(docs[lang], 'utf8').replace(/\r\n/g, '\n'), lang).toBe(table);
    }
  });
});
