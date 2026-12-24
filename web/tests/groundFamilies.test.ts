import { describe, expect, it } from 'vitest';
import { lookOfVariant, presetComposition } from '../src/render/composition';
import { prepareMaterialRecipe, resolveStyle } from '../src/render/style/resolve';
import { TERRAIN_STYLE_LIST } from '../src/render/terrainStyle';
import { GROUND_FAMILIES, gpuFamilyFor } from '../src/render/ground/registry';
import type { MaterialRecipe, MaterialWorldInputs } from '../src/render/style/spec';

const water = { coldOffset: 0, thaw: 0, seaIce: null, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: [0.12, 0.38, 0.3], bed: [0.63, 0.46, 0.28] } as const;
const physicalWorld = { kind: 'physical', seed: 303, climate: { temperature: 12, rainfall: 850 }, heightRange: [-20, 900], water } as const satisfies MaterialWorldInputs;
const flatWorld = { kind: 'flat', height: 0 } as const satisfies MaterialWorldInputs;
const VARIANTS = [...TERRAIN_STYLE_LIST.map(style => style.id), 'copernicus'] as const;

/** Every recipe the styles emit on a surface world, the Underdark biomes, flat worlds, with the water hidden and with
 * the relief switched off (a plain sheet then bakes as one flat colour). */
function* recipes(): Generator<[string, MaterialRecipe]> {
  for (const variant of VARIANTS)
    for (const biome of [undefined, 'underdark', 'underdark-caverns'])
      for (const [waterVisible, relief] of [
        [true, true],
        [false, true],
        [true, false],
      ]) {
        const composition = presetComposition(lookOfVariant(variant));
        composition.ground.variant = variant;
        if (!relief) composition.effects.relief = false;
        const style = resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d', biome ? { biome } : undefined).stack.material;
        const material = (style.kind === 'physical' || style.kind === 'paintedMap') && !waterVisible ? { ...style, water: undefined } : style;
        for (const world of [physicalWorld, flatWorld]) {
          const recipe = prepareMaterialRecipe(material, world);
          if (recipe) yield [`${variant} ${biome ?? 'surface'} ${waterVisible ? 'water' : 'dry'} ${relief ? 'relief' : 'plain'} ${world.kind}`, recipe];
        }
      }
}

describe('ground family selection', () => {
  it('bakes every recipe the styles emit with exactly one family per priority', () => {
    const seen = new Set<string>();
    for (const [label, recipe] of recipes()) {
      const family = gpuFamilyFor(recipe);
      expect(family, label).toBeDefined();
      seen.add(family!.name);
      // Families of equal priority must not both claim a recipe: the order between them would decide.
      const claims = GROUND_FAMILIES.filter(f => f.matches(recipe) && (f.priority ?? 0) === (family!.priority ?? 0));
      expect(
        claims.map(f => f.name),
        label,
      ).toEqual([family!.name]);
    }
    expect([...seen].sort()).toEqual(['cavern', 'flat', 'illustration', 'painted-map', 'paper', 'physical', 'physical-looks']);
  });

  it('keeps Satellite and its diagnostics on the Physical fast path and the authored looks on physical-looks', () => {
    const familyOf = (variant: (typeof VARIANTS)[number]) => {
      const composition = presetComposition(lookOfVariant(variant));
      composition.ground.variant = variant;
      const recipe = prepareMaterialRecipe(resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d').stack.material, physicalWorld);
      return recipe && gpuFamilyFor(recipe)?.name;
    };
    for (const variant of ['render-v2', 'render-v2-substrate', 'render-v2-moisture', 'render-v2-vegetation', 'render-v2-snow'] as const) expect(familyOf(variant), variant).toBe('physical');
    for (const variant of ['render', 'render3d', 'render3d-brush'] as const) expect(familyOf(variant), variant).toBe('physical-looks');
    // Painted satellite is Satellite washed with its paper when lit: same family, same tiles.
    expect(familyOf('parchment-render')).toBe('physical');
  });

  it('gives every non-cavern Physical recipe the fast path refuses to physical-looks', () => {
    const satellite = prepareMaterialRecipe(resolveStyle({ style: 'parchment', composition: presetComposition('satellite') }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d').stack.material, physicalWorld)!;
    if (satellite.kind !== 'physical') throw new Error('Expected a Physical recipe');
    expect(gpuFamilyFor({ ...satellite, water: { ...satellite.water, riverWidth: 'cartographic' } })?.name).toBe('physical-looks');
    expect(gpuFamilyFor({ ...satellite, water: { ...satellite.water, look: { kind: 'cave' } }, appearance: { kind: 'neural' } })?.name).toBe('physical-looks');
  });
});
