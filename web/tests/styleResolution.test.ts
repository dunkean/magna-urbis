import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolvedValues, type AppearanceInput, type RenderTarget } from '../src/render/appearanceRecipe';
import { resolveStyle } from '../src/render/style/resolve';
import { AMBIENCES, groundVariants, PRESET_IDS, lookOfVariant, presetComposition, withCompositionQuality, type PresetId } from '../src/render/composition';
import { STYLE_LIST } from '../src/render/styles';
import { TERRAIN_STYLE_LIST, terrainStyle, type TerrainStyle } from '../src/render/terrainStyle';
import { lookVariant } from '../src/ui/terrain/variant';
import type { TerrainLook } from '../src/ui/terrain/contract';
import { resolvedDisplayOptions } from '../src/v2/appearance';

const fixture = new URL('./fixtures/style-resolution.json', import.meta.url);
const seasons = [0, 0.25, 0.5, 0.75, 1];
const tiers = ['full', 'light'] as const;
const targets: RenderTarget[] = ['view2d', 'view3d', 'export'];
const base = { mapStyle: 'parchment' as const };
const overrides: Partial<AppearanceInput> = {
  colors: { building: '#876543', buildingEdge: '#112233', waterShore: '#224466', groundHigh: '#ededed' },
  city: { layers: { blocks: true, places: true, lotEnclosures: false }, readableGardens: true },
  forest: { enabled: true, density: 0.7 },
  rural: { concreteFieldBoundaries: true },
};

// Baseline captured at aa7dcc73 before moving the tables. Hash every complete result independently,
// including explicit undefined properties and the verbatim pass keys.
const digest = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(value, (_key, entry) => (entry === undefined ? { $undefined: true } : entry)))
    .digest('hex');

function* resolutionCases(): Generator<[string, unknown]> {
  yield ['style lists', [STYLE_LIST, TERRAIN_STYLE_LIST.map(style => style.id), PRESET_IDS]];
  for (const id of [...TERRAIN_STYLE_LIST.map(style => style.id), 'copernicus'] as const) yield [`definition/${id}`, [lookOfVariant(id), terrainStyle(id)]];

  for (const preset of PRESET_IDS) {
    const defaults = presetComposition(preset);
    yield [`preset/${preset}`, defaults];
    for (const variant of groundVariants(defaults.ground.look)) yield* combinations(preset, variant);
  }
  yield* combinations('atlas', 'night');
  yield* combinations('parchment', 'copernicus');
}

function* combinations(preset: PresetId, variant: TerrainStyle): Generator<[string, unknown]> {
  for (const season of seasons)
    for (const ambience of AMBIENCES)
      for (const tier of tiers)
        for (const target of targets) {
          const composition = withCompositionQuality(presetComposition(preset), tier);
          composition.ground.variant = variant;
          Object.assign(composition.effects, { season, ambience });
          const input = { style: base.mapStyle, composition };
          const normal = resolveStyle(input, base, { nativeCities: true }, target);
          const program = lookVariant(
            {
              style: normal.ground.style,
              layers: normal.ground.layers,
              groundCover: normal.composition.vegetation.procedural,
              independentCanopy: true,
              treeSymbols: normal.ground.style === 'parchment' && normal.cartography.landuse ? { palette: terrainStyle('parchment').palette, conifer: 0, palm: 0, larch: 0 } : undefined,
              displayLight: normal.quality === 'light',
            } as TerrainLook,
            false,
          );
          yield [`${preset}/${variant}/${season}/${ambience}/${tier}/${target}`, [normal, resolvedValues(normal), resolvedDisplayOptions(normal), program]];

          // Exercise saved advanced fields, pass switches and target-specific exceptions on the same grid.
          Object.assign(composition.buildings, { look: 'simple-volumes', parcels: true, blocks: false, districts: true });
          Object.assign(composition.landuse, { rural: 'categorical', urban: 'subtle', classes: { field: true, forest: false } });
          Object.assign(composition.effects, { relief: false, lighting: { ...composition.effects.lighting, azimuth: 75 } });
          composition.ground.contours = true;
          composition.ground.contourDetail = 'zoom';
          composition.networks.water.waves = false;
          composition.networks.roads.emphasis = 0.75;
          const tuned = { ...input, ...overrides };
          const capabilities = { nativeCities: false, parcels: false, urbanLanduse: false, paintedTextures: false };
          yield [
            `${preset}/${variant}/${season}/${ambience}/${tier}/${target}/overrides`,
            [resolveStyle(tuned, base, capabilities, target), resolveStyle(tuned, base, capabilities, target, { biome: 'underdark' }), resolveStyle(tuned, base, capabilities, target, { preview: true })],
          ];
        }
}

describe('style resolution against the pre-spec resolver', () => {
  it('preserves each preset, variant, season sample, ambience, tier and target', () => {
    const actual = Object.fromEntries(Array.from(resolutionCases(), ([name, value]) => [name, digest(value)]));
    const expected = JSON.parse(readFileSync(fixture, 'utf8')) as Record<string, string>;
    expect(Object.keys(actual)).toEqual(Object.keys(expected));
    for (const [name, hash] of Object.entries(actual)) expect(hash, name).toBe(expected[name]);
  });
});
