import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolvedValues, type AppearanceInput, type RenderTarget } from '../src/render/appearanceRecipe';
import { DEFAULT_CITY_LAYERS } from '../src/render/style/defaults';
import { resolveStyle } from '../src/render/style/resolve';
import { AMBIENCES, groundVariants, PRESET_IDS, lookOfVariant, presetComposition, withCompositionQuality, type PresetId } from '../src/render/composition';
import { PALETTES, STYLE_LIST } from '../src/render/styles';
import { TERRAIN_STYLE_LIST, terrainStyle, type TerrainStyle } from '../src/render/terrainStyle';
import { lookVariant } from '../src/ui/terrain/variant';
import type { TerrainLook } from '../src/ui/terrain/contract';
import { resolveSettingsAppearance, resolvedDisplayOptions } from '../src/v2/appearance';
import { applySceneClock, DEFAULT_SCENE } from '../src/v2/sceneClock';
import { codeBaseline, decodeCityCode } from '../src/v2/cityCode';
import { climatePalette } from '../src/render/biomes';
import { brushColorMatrix } from '../src/render/brushes';
import { cavernWallFill } from '../src/render/caverns';
import { castShadowFill, roofFrame } from '../src/render/city/buildingLook';
import { usesSatelliteTown } from '../src/render/city/farTown';
import type { CityPalette } from '../src/render/city/model/contract';
import { planFrame, wallLook } from '../src/render/city/planLook';
import { streetInk } from '../src/render/city/streetLook';
import { cityBuildingAppearance, smoothTownBuildings, volumeTownBuildings } from '../src/render/cityDrawOptions';
import { cityOverlayLandKey } from '../src/render/cityEnvironment';
import { forestLandPaint } from '../src/render/landuseForestTone';
import { setMapClimateZone, setMapSeason } from '../src/render/seasonPalette';
import { mapFreshTone } from '../src/render/waterPalette';
import { regimeInk } from '../src/ui/vectorWaterRender';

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

describe('V2 recipe boundaries', () => {
  it.each(['atlas', 'parchment'] as const)('keeps the recipe-less %s project on the settings fallback when setting the clock', style => {
    const settings = codeBaseline();
    settings.options.style = style;
    delete settings.appearance;
    const before = resolveSettingsAppearance(settings, undefined, 'export');
    expect(before.composition.recipe.preset).toBe(style === 'atlas' ? 'atlas' : 'parchment');
    applySceneClock(settings, DEFAULT_SCENE);
    const after = resolveSettingsAppearance(settings, undefined, 'export');
    expect(after.composition.recipe.ground).toEqual(before.composition.recipe.ground);
    expect(after.ground.lighting.azimuth).not.toBe(before.ground.lighting.azimuth);
  });

  it('uses the hidden Illustration substitution before applying the scene clock', () => {
    const settings = codeBaseline();
    settings.options.style = 'atlas';
    settings.appearance = { style: 'atlas', composition: presetComposition('illustration') };
    expect(resolveSettingsAppearance(settings, undefined, 'export').composition.recipe.preset).toBe('parchment');
    applySceneClock(settings, DEFAULT_SCENE);
    const after = resolveSettingsAppearance(settings, undefined, 'export');
    expect(after.composition.recipe.preset).toBe('parchment');
    expect(after.ground.lighting.azimuth).toBe(settings.appearance!.composition!.effects.lighting.azimuth);
    expect(settings.appearance!.composition!.preset).toBe('parchment');
  });

  it('preserves the decoded default share-code recipe at the V2 settings boundary', () => {
    const settings = decodeCityCode('magnas').settings;
    for (const target of targets) {
      expect(digest(resolveSettingsAppearance(settings, undefined, target))).toBe(digest(resolveSettingsAppearance(codeBaseline(), undefined, target)));
    }
  });
});

// Captured from bd7e625d before changing the renderer readers.
function* styleConsumerCases(): Generator<[string, unknown]> {
  for (const { id } of STYLE_LIST) {
    const palette = PALETTES[id];
    yield [`palette/${id}`, [climatePalette(palette, 'underdark'), climatePalette(palette, 'desert'), brushColorMatrix(palette), cavernWallFill(palette), forestLandPaint(palette)]];
  }
  try {
    for (const season of [0, 0.5]) {
      setMapSeason(season, 'nordic');
      for (const id of [...TERRAIN_STYLE_LIST.map(style => style.id), 'copernicus'] as const) {
        yield [`water/${id}/${season}`, [mapFreshTone(id, '#353b57'), regimeInk(id, '#726451')]];
      }
      const townPalettes: CityPalette[] = ['parchment', 'ink', 'atlas', 'growth', 'terrain'];
      for (const palette of townPalettes) {
        for (const night of [false, true]) {
          const { C, outline, naturalGround, blend, tone, softLine, slush } = planFrame({ palette, view: 'buildings', lod: 'near', layers: DEFAULT_CITY_LAYERS, width: 0.6, groundBlend: true, night });
          const roofs = roofFrame({ palette, mpp: 0.5, dpr: 1, night, diagnostic: 'none', rendered: true });
          yield [
            `town/${palette}/${season}/${night}`,
            [C, outline, naturalGround, blend, tone, softLine, slush, roofs, streetInk('ford', 1, palette), streetInk('bridge', 1, palette), streetInk('road', 1, palette), wallLook('wall', palette, 'near', 0.5), castShadowFill(palette, night)],
          ];
        }
      }
    }
  } finally {
    setMapClimateZone(undefined);
    setMapSeason(0.5);
  }

  const base = { mapStyle: 'parchment' as const };
  for (const preset of PRESET_IDS)
    for (const variant of groundVariants(presetComposition(preset).ground.look)) {
      const outputs = AMBIENCES.flatMap(ambience =>
        (['view2d', 'view3d'] as const).map(target => {
          const composition = presetComposition(preset);
          composition.ground.variant = variant;
          composition.effects.ambience = ambience;
          composition.buildings.look = 'detailed-volumes';
          const look = resolveStyle({ style: base.mapStyle, composition, city: { view: 'buildings' } }, base, { nativeCities: true }, target);
          return [volumeTownBuildings(look), smoothTownBuildings(look), usesSatelliteTown(look), cityOverlayLandKey(look), cityBuildingAppearance(look)];
        }),
      );
      yield [`drawing/${preset}/${variant}`, outputs];
    }
}

it('preserves the drawing choices consumed by town, cartography and water renderers', () => {
  const expected = JSON.parse(readFileSync(new URL('./fixtures/style-drawing.json', import.meta.url), 'utf8')) as Record<string, string>;
  const actual = Object.fromEntries(Array.from(styleConsumerCases(), ([name, value]) => [name, digest(value)]));
  expect(Object.keys(actual)).toEqual(Object.keys(expected));
  for (const [name, hash] of Object.entries(actual)) expect(hash, name).toBe(expected[name]);
});
