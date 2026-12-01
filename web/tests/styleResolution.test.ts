import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolvedValues, type AppearanceInput, type RenderTarget } from '../src/render/appearanceRecipe';
import { DEFAULT_CITY_LAYERS } from '../src/render/style/defaults';
import { prepareMaterialRecipe, resolveStyle } from '../src/render/style/resolve';
import { decodeMaterialRecipe, type ResolvedStyle, type StylePass } from '../src/render/style/spec';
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
// The stored digests cover the styles present at the checkpoint.
const baselineTerrainStyles = TERRAIN_STYLE_LIST.map(style => style.id).filter(style => style !== 'painted-map');
const baselinePresets = PRESET_IDS.filter(preset => preset !== 'painted-map');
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

// Baseline captured at aa7dcc73 before moving the tables. Keep hashing the full renderer-facing shape,
// including explicit undefined properties and pass keys. The new stack has its own assertions below.
const digest = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(value, (_key, entry) => (entry === undefined ? { $undefined: true } : entry)))
    .digest('hex');

const rendererValues = ({ stack: _stack, ...resolved }: ResolvedStyle) => resolved;

function* resolutionCases(): Generator<[string, unknown]> {
  yield ['style lists', [STYLE_LIST, baselineTerrainStyles, baselinePresets]];
  for (const id of [...baselineTerrainStyles, 'copernicus'] as const) yield [`definition/${id}`, [lookOfVariant(id), terrainStyle(id)]];

  for (const preset of baselinePresets) {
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
          yield [`${preset}/${variant}/${season}/${ambience}/${tier}/${target}`, [rendererValues(normal), resolvedValues(normal), resolvedDisplayOptions(normal), program]];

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
            [resolveStyle(tuned, base, capabilities, target), resolveStyle(tuned, base, capabilities, target, { biome: 'underdark' }), resolveStyle(tuned, base, capabilities, target, { preview: true })].map(rendererValues),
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

const passById = (r: ResolvedStyle, id: StylePass['id']) => r.stack.passes.find(pass => pass.id === id)?.inputs;
const stackFor = (id: PresetId, patch?: (recipe: ReturnType<typeof presetComposition>) => void, target: RenderTarget = 'view2d', flags?: Parameters<typeof resolveStyle>[4]) => {
  const composition = presetComposition(id);
  patch?.(composition);
  return resolveStyle({ style: base.mapStyle, composition }, base, { nativeCities: true }, target, flags);
};

describe('backend style stack', () => {
  it.each([...TERRAIN_STYLE_LIST.map(style => style.id), 'copernicus'] as const)('resolves %s to a material and an ordered stack', variant => {
    const r = stackFor(lookOfVariant(variant), c => (c.ground.variant = variant));
    expect(r.stack.requestedVariant).toBe(variant);
    expect(r.stack.modules.length).toBeGreaterThan(0);
    const order = r.stack.passes.map(pass => pass.id);
    expect(order.at(0)).toBe('ground');
    expect(order.slice(-2)).toEqual(['text', 'furniture']);
    expect(new Set(order).size).toBe(order.length);
    if (r.stack.material.kind === 'physical' && r.stack.material.water) {
      expect(passById(r, 'water')).toMatchObject({ freshwater: false, sea: !r.stack.material.water.sea });
    }
  });

  it('resolves physical light as a detail change and keeps full-quality exports', () => {
    const trees = resolveStyle({ style: 'parchment', composition: presetComposition('satellite-light'), city: { trees3d: true } }, base, { nativeCities: true }, 'view3d');
    const full = stackFor('satellite');
    const exportStyle = stackFor('satellite-light', undefined, 'export', { effectiveQuality: 'light' });
    const demoted = stackFor('satellite', undefined, 'view2d', { effectiveQuality: 'light' });
    expect(trees.stack).toMatchObject({ look: 'satellite', effectiveVariant: 'render-v2', quality: { requested: 'light', effective: 'light' }, material: { kind: 'physical', forest: { floor: true, crowns: false, brushes: false } } });
    expect(passById(trees, 'trees')).toMatchObject({ enabled: true });
    expect(passById(trees, 'overlay')).toMatchObject({ simpleRoads: true });
    expect(exportStyle.stack.quality).toEqual({ requested: 'light', effective: 'full' });
    expect(exportStyle.stack.material).toEqual(full.stack.material);
    expect(demoted.stack.quality).toEqual({ requested: 'full', effective: 'light' });
    expect(demoted.stack.material).toEqual(trees.stack.material);
  });

  it('keeps light and night as parameters of paper looks', () => {
    const day = stackFor('parchment');
    const light = stackFor('parchment-light');
    const night = stackFor('parchment', c => (c.effects.ambience = 'night'));
    const direct = resolveStyle({ style: 'night' }, base, { nativeCities: true }, 'view2d');
    expect(day.stack.modules).toContain('symbols');
    expect(passById(day, 'landuse')).toMatchObject({ woods: false });
    expect(light.stack.modules).not.toContain('symbols');
    expect(passById(light, 'landuse')).toMatchObject({ simple: true });
    expect(night.stack).toMatchObject({ look: 'parchment', effectiveVariant: 'night', material: { kind: 'paper', paper: { color: '#0c111f', grain: 0.12 } } });
    expect(direct.stack).toMatchObject({ look: 'atlas', requestedVariant: 'night', ambience: 'night', effectiveVariant: 'night' });
    expect(passById(direct, 'city')).toMatchObject({ look: { plan: false } });
    expect(passById(night, 'city')).toMatchObject({ look: { plan: true } });
    expect(stackFor('white', c => (c.effects.ambience = 'night')).stack.ambience).toBe('day');
  });

  it('keeps sun and the night grade outside the physical recipe', () => {
    const day = stackFor('satellite');
    const night = stackFor('satellite', c => Object.assign(c.effects, { ambience: 'night', lighting: { ...c.effects.lighting, azimuth: 70 } }));
    expect(night.stack.material).toEqual(day.stack.material);
    expect(passById(night, 'ground')).toMatchObject({ moonlight: true, lighting: { azimuth: 70 } });
    expect(passById(night, 'buildings')).toMatchObject({ lamps: true });
    const pictured = stackFor('satellite-2');
    expect(pictured.stack.material).toMatchObject({ kind: 'physical', paper: { color: '#eee2c3' }, water: { sea: false, width: 'cartographic' } });
    expect(passById(pictured, 'water')).toMatchObject({ sea: true, freshwater: false });
  });

  it.each([
    ['fantasy-color', '#eee6ce', '#232d40'],
    ['fantasy-ink', '#faf9f4', '#25314c'],
  ] as const)('tints only the %s paper and keeps stamps above roads', (variant, dayPaper, nightPaper) => {
    const day = stackFor('illustration', c => (c.ground.variant = variant));
    const night = stackFor('illustration', c => {
      c.ground.variant = variant;
      c.effects.ambience = 'night';
    });
    expect(day.stack.material).toMatchObject({ kind: 'illustration', paper: dayPaper });
    expect(night.stack.material).toEqual({ ...day.stack.material, paper: nightPaper });
    const order = night.stack.passes.map(pass => pass.id);
    expect(order.indexOf('stamps')).toBeGreaterThan(order.indexOf('overlay'));
    expect(order.indexOf('stamps')).toBeLessThan(order.indexOf('city'));
    expect(passById(night, 'stamps')).toEqual(passById(day, 'stamps'));
    expect(passById(night, 'ground')).toMatchObject({ moonlight: false });
  });

  it('retains cave ambience on both cave biomes', () => {
    for (const biome of ['underdark', 'underdark-caverns']) {
      const day = stackFor('parchment', undefined, 'view3d', { biome });
      const night = stackFor('parchment', c => (c.effects.ambience = 'night'), 'view3d', { biome });
      expect(night.stack.material).toEqual(day.stack.material);
      expect(passById(day, 'cave')).toMatchObject({ visible: true, lamps: true });
      expect(passById(night, 'cave')).toMatchObject({ visible: true, lamps: false });
    }
  });

  it('binds physical variants and light to the shared material wire recipe', () => {
    const sat = stackFor('satellite');
    const world = {
      kind: 'physical',
      seed: 303,
      climate: { temperature: 12, rainfall: 850 },
      water: { coldOffset: 0, thaw: 0, seaIce: null, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: [0.12, 0.38, 0.3], bed: [0.63, 0.46, 0.28] },
    } as const;
    const physical = prepareMaterialRecipe(sat.stack.material, world);
    expect(physical).toMatchObject({ schemaVersion: 1, kind: 'physical', climate: { temperature: 12, rainfall: 850, date: 0.5 }, water: { visible: true, lakes: true, waves: 1 } });
    expect(decodeMaterialRecipe(JSON.stringify(physical))).toEqual(physical);
    expect(physical).not.toHaveProperty('appearance');
    expect(physical).not.toHaveProperty('forest');
    const light = prepareMaterialRecipe(stackFor('satellite-light').stack.material, world);
    expect(light).toMatchObject({ kind: 'physical', forest: { floor: true, crowns: false } });
    expect(decodeMaterialRecipe(JSON.stringify(light))).toEqual(light);
    const painted = prepareMaterialRecipe(stackFor('satellite-2').stack.material, world);
    expect(painted).toMatchObject({ kind: 'physical', appearance: { kind: 'paperWash', paper: [238 / 255, 226 / 255, 195 / 255], grain: 0.022 }, water: { seaInMaterial: false, riverWidth: 'cartographic', look: { kind: 'painted' } } });
    expect(decodeMaterialRecipe(JSON.stringify(painted))).toEqual(painted);
    const customized = resolveStyle({ style: 'parchment', composition: presetComposition('satellite-2'), colors: { paper: '#b2c1d4', river: '#70949f' } }, base, { nativeCities: true }, 'view2d');
    expect(prepareMaterialRecipe(customized.stack.material, world)).toMatchObject({ appearance: { kind: 'paperWash', paper: [178 / 255, 193 / 255, 212 / 255] }, water: { look: { kind: 'painted', river: [112 / 255, 148 / 255, 159 / 255] } } });
    const styles = [
      ['render-v2-substrate', { kind: 'diagnostic', channel: 'substrate' }],
      ['render-v2-moisture', { kind: 'diagnostic', channel: 'moisture' }],
      ['render-v2-vegetation', { kind: 'diagnostic', channel: 'vegetation' }],
      ['render-v2-snow', { kind: 'diagnostic', channel: 'snow' }],
      ['render', { kind: 'neural' }],
      ['render3d', { kind: 'multiscale', brushes: false }],
      ['render3d-brush', { kind: 'multiscale', brushes: true }],
    ] as const;
    for (const [variant, appearance] of styles) {
      const style = stackFor('satellite', composition => (composition.ground.variant = variant));
      const recipe = prepareMaterialRecipe(style.stack.material, world);
      expect(recipe, variant).toMatchObject({ kind: 'physical', appearance });
      expect(decodeMaterialRecipe(JSON.stringify(recipe))).toEqual(recipe);
    }
    const sheet = resolveStyle({ style: 'minimal', terrainLayers: { relief: false, hypsometry: false, frame: false } }, base, { nativeCities: true }, 'export');
    const flat = prepareMaterialRecipe(sheet.stack.material, { kind: 'flat', height: -8 });
    expect(flat).toEqual({ schemaVersion: 1, kind: 'flat', albedo: [244 / 255, 241 / 255, 234 / 255], height: -8 });
    expect(decodeMaterialRecipe(JSON.stringify(flat))).toEqual(flat);
    expect(() => decodeMaterialRecipe(JSON.stringify({ ...physical, schemaVersion: 2 }))).toThrow('Unsupported material recipe schema');
    expect(() => decodeMaterialRecipe(JSON.stringify({ ...flat, albedo: [1, 0] }))).toThrow('Invalid material recipe');
    expect(() => decodeMaterialRecipe(JSON.stringify({ ...physical, appearance: { kind: 'diagnostic', channel: 'height' } }))).toThrow('Invalid material recipe');
    expect(() => decodeMaterialRecipe(JSON.stringify({ ...physical, forest: { floor: false, crowns: true } }))).toThrow('Invalid material recipe');
  });

  it('decodes both recipes in the Rust contract fixture', () => {
    const shared = JSON.parse(readFileSync(new URL('../../rust/crates/terrain/src/material/contract_fixture.json', import.meta.url), 'utf8'));
    expect(decodeMaterialRecipe(JSON.stringify(shared.physical))).toEqual(shared.physical);
    expect(decodeMaterialRecipe(JSON.stringify(shared.flat))).toEqual(shared.flat);
    expect(() => decodeMaterialRecipe(JSON.stringify({ ...shared.physical, lighting: { azimuth: 70 } }))).toThrow('Invalid material recipe');
  });

  it('resolves Painted map with lit roof pans, owned water and a separate prepared recipe', () => {
    const shared = JSON.parse(readFileSync(new URL('../../rust/crates/terrain/src/material/contract_fixture.json', import.meta.url), 'utf8'));
    const { climate, water, seed } = shared.physical;
    const world = { kind: 'physical', seed, climate, water } as const;
    const top = stackFor('painted-map');
    const tilt = stackFor('painted-map', c => (c.effects.lighting.azimuth = 80), 'view3d');
    expect(top.stack).toMatchObject({ look: 'painted-map', effectiveVariant: 'painted-map', material: { kind: 'paintedMap', forest: true } });
    expect(top.city).toMatchObject({ palette: 'painted-map', layers: { enclosures: true, lotEnclosures: false } });
    expect(tilt.city.palette).toBe(top.city.palette);
    const withVolumeTrees = resolveStyle({ style: base.mapStyle, composition: tilt.composition.recipe, city: { trees3d: true } }, base, { nativeCities: true }, 'view3d');
    expect(passById(withVolumeTrees, 'trees')).toMatchObject({ enabled: false });
    expect(passById(top, 'water')).toMatchObject({ sea: false, freshwater: false });
    expect(passById(top, 'buildings')).toMatchObject({ roof: 'v1', lighting: { azimuth: 315 } });
    expect(passById(tilt, 'buildings')).toMatchObject({ roof: 'v1', lighting: { azimuth: 80 } });
    const recipe = prepareMaterialRecipe(top.stack.material, world);
    if (recipe?.kind !== 'paintedMap') throw new Error('Expected the Painted map wire recipe');
    expect(prepareMaterialRecipe(tilt.stack.material, world)).toEqual(recipe);
    expect(decodeMaterialRecipe(JSON.stringify(recipe))).toEqual(recipe);
    expect(() => decodeMaterialRecipe(JSON.stringify({ ...recipe, paintedMap: { ...recipe.paintedMap, paint: { ...recipe.paintedMap.paint, crownSpacing: 40 } } }))).toThrow('Invalid material recipe');
    expect(prepareMaterialRecipe(stackFor('satellite-2').stack.material, world)?.kind).toBe('physical');
    expect(streetInk('road', 1, top.city.palette)).toEqual({ fill: '#f0e5c7', casing: '#766e57' });
    expect(wallLook('wall', top.city.palette, 'far', 6)).toMatchObject({ outer: '#504d40', inner: { color: '#ddd6b9' }, tower: { stroke: '#4d483c' } });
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
      for (const id of [...baselineTerrainStyles, 'copernicus'] as const) {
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
  for (const preset of baselinePresets)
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
