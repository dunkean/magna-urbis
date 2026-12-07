import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolvedValues, type AppearanceInput, type RenderTarget } from '../src/render/appearanceRecipe';
import { DEFAULT_CITY_LAYERS } from '../src/render/style/defaults';
import { prepareMaterialRecipe, resolveStyle } from '../src/render/style/resolve';
import { type ResolvedStyle, type StylePass } from '../src/render/style/spec';
import { AMBIENCES, groundVariants, PRESET_IDS, lookOfVariant, presetComposition, withGroundVariant, type PresetId } from '../src/render/composition';
import { PALETTES, STYLE_LIST } from '../src/render/styles';
import { TERRAIN_STYLE_LIST, terrainStyle, type TerrainStyle } from '../src/render/terrainStyle';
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
import { streetEdgePx, streetInk } from '../src/render/city/streetLook';
import { cityPaletteLook } from '../src/render/style/cityPalette';
import { cityBuildingAppearance, smoothTownBuildings, volumeTownBuildings } from '../src/render/cityDrawOptions';
import { cityOverlayLandKey, cityOverlayLandKinds } from '../src/render/cityEnvironment';
import { forestLandPaint } from '../src/render/landuseForestTone';
import { setMapClimateZone, setMapSeason } from '../src/render/seasonPalette';
import { mapFreshTone } from '../src/render/waterPalette';
import { regimeInk } from '../src/ui/vectorWaterRender';

const fixture = new URL('./fixtures/style-resolution.json', import.meta.url);
// The stored digests cover the styles present at the checkpoint.
const baselineTerrainStyles = TERRAIN_STYLE_LIST.map(style => style.id).filter(style => style !== 'painted-map');
const baselinePresets = PRESET_IDS.filter(preset => preset !== 'painted-map');
const base = { mapStyle: 'parchment' as const };
const targets: RenderTarget[] = ['view2d', 'view3d', 'export'];

// Baseline captured at aa7dcc73 before moving the tables. Keep hashing the full renderer-facing shape,
// The material and presentation stack has its own assertions below.
const digest = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(value, (_key, entry) => (entry === undefined ? { $undefined: true } : entry)))
    .digest('hex');

function* resolutionCases(): Generator<[string, unknown]> {
  yield ['style lists', [STYLE_LIST, baselineTerrainStyles, baselinePresets]];
  for (const id of [...baselineTerrainStyles, 'copernicus'] as const) {
    if (id !== 'minimal') yield [`definition/${id}`, [lookOfVariant(id), terrainStyle(id)]];
  }
  for (const preset of baselinePresets) {
    // Brush parameters are preset inputs added after this checkpoint and tested by composition.test.ts.
    const { groundParams, ...recipe } = presetComposition(preset);
    yield [`preset/${preset}`, recipe];
  }
}

describe('style resolution against the pre-spec resolver', () => {
  it('preserves the style definitions and preset recipes', () => {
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
  it('draws contours by default for Topographic and Atlas, with an independent contour switch', () => {
    for (const id of ['topographic', 'atlas'] as const) {
      const style = stackFor(id);
      expect(style.ground.contours).toBe(true);
      expect(passById(style, 'overlay')).toMatchObject({ contours: { visible: true, detail: 'fixed' } });
      expect(stackFor(id, recipe => (recipe.ground.contours = false)).ground.contours).toBe(false);
    }
    expect(stackFor('atlas').city.plan).toBe(false);
  });

  it('keeps contours off in Painted satellite by default and honours explicit contour edits', () => {
    const composition = withGroundVariant(presetComposition('satellite'), 'parchment-render');
    const style = resolveStyle({ style: base.mapStyle, composition }, base, { nativeCities: true }, 'view2d');
    expect(style.stack).toMatchObject({ preset: 'satellite', look: 'satellite-2' });
    expect(passById(style, 'overlay')).toMatchObject({ contours: { visible: false } });
    expect(stackFor('satellite-2').ground.contours).toBe(false);
    expect(stackFor('satellite-2', recipe => (recipe.ground.contours = true)).ground.contours).toBe(true);
  });

  it('takes Atlas roof borders from Painted map and retains unwashed material colours', () => {
    const atlas = stackFor('atlas', undefined, 'view3d');
    const painted = stackFor('painted-map', undefined, 'view3d');
    expect(atlas.city.palette).toBe('atlas');
    expect(smoothTownBuildings(atlas)).toBe(false);
    const look = cityPaletteLook(atlas.city.palette);
    expect(look.roofInk).toEqual(cityPaletteLook(painted.city.palette).roofInk);
    expect(look.roofWash).toBeUndefined();
    expect(look.roofPaint).toBeUndefined();
  });

  it('uses shaded paper, plain land-use washes and flat town plans in Minimal', () => {
    for (const target of targets) {
      const minimal = stackFor('minimal', undefined, target);
      expect(minimal.stack.material).toMatchObject({ kind: 'paper', paper: { color: '#ffffff', shade: 0.8, grain: 0, hatch: 0 } });
      expect(passById(minimal, 'buildings')).toMatchObject({ look: 'footprints', meshes: 'none', roof: 'minimal', houseShadows: { opacity: 0.32 } });
      expect(minimal.city).toMatchObject({ palette: 'growth', layers: { blocks: true, parcels: true, parcelOverlay: true, lotEnclosures: false } });
      expect(volumeTownBuildings(minimal)).toBe(false);
      expect(cityOverlayLandKinds(minimal)).toBe(true);
      expect(passById(minimal, 'landuse')).toMatchObject({ visible: true, simple: true, woods: false });
      expect(forestLandPaint(PALETTES.minimal)).toMatchObject({ color: '#c4dab9', alpha: 0.65 });
      expect(passById(minimal, 'trees')).toMatchObject({ enabled: false });
      expect(passById(minimal, 'water')).toMatchObject({ look: 'ink', simpleRivers: true });
    }
    expect(passById(stackFor('parchment'), 'buildings')).toMatchObject({ houseShadows: { opacity: 0.3 } });
  });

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

  it('resolves Light quality as a detail change of the same style and keeps full-quality exports', () => {
    const tilted = resolveStyle({ style: 'parchment', composition: presetComposition('satellite'), city: { trees3d: true } }, base, { nativeCities: true }, 'view3d', { effectiveQuality: 'light' });
    const full = stackFor('satellite');
    const exportStyle = stackFor('satellite', undefined, 'export', { effectiveQuality: 'light' });
    const flat = stackFor('satellite', undefined, 'view2d', { effectiveQuality: 'light' });
    expect(tilted.quality).toBe('light');
    expect(tilted.stack).toMatchObject({ look: 'satellite', effectiveVariant: 'render-v2', quality: { requested: 'light', effective: 'light' }, material: { kind: 'physical', forest: { floor: true, crowns: false, brushes: false } } });
    expect(passById(tilted, 'trees')).toMatchObject({ enabled: false });
    expect(passById(tilted, 'buildings')).toMatchObject({ meshes: 'simple', roof: 'minimal' });
    expect(passById(tilted, 'overlay')).toMatchObject({ simpleRoads: true });
    expect(exportStyle.quality).toBe('full');
    expect(exportStyle.stack.quality).toEqual({ requested: 'light', effective: 'full' });
    expect(exportStyle.stack.material).toEqual(full.stack.material);
    expect(flat.stack.material).toEqual(tilted.stack.material);
    // The FMG embed's satellite: Light ground, Full building detail.
    const embed = stackFor('satellite', undefined, 'view2d', { effectiveQuality: 'light', fullTownAtLight: true, buildingDetail: 'crafted' });
    expect(embed.stack.material).toEqual(flat.stack.material);
    expect(passById(embed, 'buildings')).toMatchObject({ roof: 'crafted' });
    expect(passById(embed, 'buildings')).not.toMatchObject({ meshes: 'simple' });
  });

  it('keeps light and night as parameters of paper looks', () => {
    const day = stackFor('parchment');
    const light = stackFor('parchment', undefined, 'view2d', { effectiveQuality: 'light' });
    const night = stackFor('parchment', c => (c.effects.ambience = 'night'));
    const direct = resolveStyle({ style: 'night' }, base, { nativeCities: true }, 'view2d');
    expect(day.stack.modules).toContain('symbols');
    expect(passById(day, 'landuse')).toMatchObject({ woods: false });
    // Light keeps the engraved woods (the sheet's trees, and what the 3D trees stand on); it flattens the land use.
    expect(light.stack.modules).toContain('symbols');
    expect(passById(light, 'landuse')).toMatchObject({ simple: true });
    expect(night.stack).toMatchObject({ look: 'parchment', effectiveVariant: 'night', material: { kind: 'paper', paper: { color: '#0c111f', grain: 0.12 } } });
    expect(direct.stack).toMatchObject({ look: 'atlas', requestedVariant: 'night', ambience: 'night', effectiveVariant: 'night' });
    expect(passById(direct, 'city')).toMatchObject({ look: { plan: false } });
    expect(passById(night, 'city')).toMatchObject({ look: { plan: true } });
    expect(stackFor('minimal', c => (c.effects.ambience = 'night')).stack.ambience).toBe('day');
  });

  it('keeps sun and the night grade outside the physical recipe', () => {
    const day = stackFor('satellite');
    const night = stackFor('satellite', c => Object.assign(c.effects, { ambience: 'night', lighting: { ...c.effects.lighting, azimuth: 70 } }));
    expect(night.stack.material).toEqual(day.stack.material);
    expect(passById(night, 'ground')).toMatchObject({ moonlight: true, lighting: { azimuth: 70 } });
    expect(passById(night, 'buildings')).toMatchObject({ lamps: true });
    const pictured = stackFor('satellite-2');
    expect(pictured.stack.material).toMatchObject({ kind: 'physical', paper: { color: '#eee2c3' }, water: { sea: true, width: 'physical' } });
    expect(passById(pictured, 'water')).toMatchObject({ sea: false, freshwater: false });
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
    expect(physical).not.toHaveProperty('appearance');
    expect(physical).not.toHaveProperty('forest');
    const light = prepareMaterialRecipe(stackFor('satellite', undefined, 'view2d', { effectiveQuality: 'light' }).stack.material, world);
    expect(light).toMatchObject({ kind: 'physical', forest: { floor: true, crowns: false } });
    const painted = prepareMaterialRecipe(stackFor('satellite-2').stack.material, world);
    // Painted satellite bakes Satellite's recipe; its paper washes the lit planes (materialLight.ts).
    expect(painted).toEqual(prepareMaterialRecipe(stackFor('satellite').stack.material, world));
    const customized = resolveStyle({ style: 'parchment', composition: presetComposition('satellite-2'), colors: { paper: '#b2c1d4', river: '#70949f' } }, base, { nativeCities: true }, 'view2d');
    expect(customized.stack.material).toMatchObject({ kind: 'physical', paper: { color: '#b2c1d4' } });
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
    }
    const sheet = resolveStyle({ style: 'minimal', terrainLayers: { relief: false, hypsometry: false, frame: false } }, base, { nativeCities: true }, 'export');
    const flat = prepareMaterialRecipe(sheet.stack.material, { kind: 'flat', height: -8 });
    expect(flat).toEqual({ schemaVersion: 1, kind: 'flat', albedo: [1, 1, 1], height: -8 });
  });

  it('resolves Painted map with lit roof pans, owned water and a separate prepared recipe', () => {
    const climate = { temperature: 12, rainfall: 450 };
    const water = { coldOffset: 0, thaw: 0, seaIce: null, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: [0.12, 0.38, 0.3], bed: [0.63, 0.46, 0.28] } as const;
    const world = { kind: 'physical', seed: 303, climate, water } as const;
    const top = stackFor('painted-map');
    const tilt = stackFor('painted-map', c => (c.effects.lighting.azimuth = 80), 'view3d');
    expect(top.stack).toMatchObject({ look: 'painted-map', effectiveVariant: 'painted-map', material: { kind: 'paintedMap', forest: true } });
    expect(top.city).toMatchObject({ palette: 'painted-map', layers: { enclosures: true, lotEnclosures: false } });
    expect(tilt.city.palette).toBe(top.city.palette);
    // In Full, the Painted map's woods stand in the tilted view as atlas sprites (render/world/paintedTrees3d.ts).
    const withVolumeTrees = resolveStyle({ style: base.mapStyle, composition: tilt.composition.recipe, city: { trees3d: true } }, base, { nativeCities: true }, 'view3d');
    expect(passById(withVolumeTrees, 'trees')).toMatchObject({ enabled: true });
    expect(passById(top, 'water')).toMatchObject({ sea: false, freshwater: false });
    expect(passById(top, 'buildings')).toMatchObject({ edges: true, lighting: { azimuth: 315 } });
    expect(passById(tilt, 'buildings')).toMatchObject({ edges: true, lighting: { azimuth: 80 } });
    const recipe = prepareMaterialRecipe(top.stack.material, world);
    if (recipe?.kind !== 'paintedMap') throw new Error('Expected the Painted map wire recipe');
    expect(prepareMaterialRecipe(tilt.stack.material, world)).toEqual(recipe);
    expect(prepareMaterialRecipe(stackFor('satellite-2').stack.material, world)?.kind).toBe('physical');
    const look = cityPaletteLook(top.city.palette);
    expect(streetInk('road', 1, top.city.palette)).toEqual({ fill: '#e2d7bb', casing: '#453b30' });
    // The authored casing is the close one; from afar it narrows with the scale to an outline.
    expect(streetEdgePx('ink', 'close', look.street, 0.42)).toBe(2.65);
    expect(streetEdgePx('ink', 'far', look.street, 12)).toBeCloseTo(0.795);
    expect(wallLook('wall', top.city.palette, 'far', 6)).toMatchObject({ outer: '#454237', inner: { color: '#d7d2bf' }, tower: { fill: '#8d613f', stroke: '#3c3930' } });
    expect(look).toMatchObject({ townTrees: { yardScale: 1.7 }, buildingValue: 0.94, houseShadows: { opacity: 0.53, lengthScale: 1.12 }, roofFittings: { chimney: 1.1, skylight: 0.82 }, roofShadeFloor: -0.22, roofGrain: 1, stoneWall: { curtainWidth: 6.8, fineCrenels: true } });
    expect(top.palette.colors?.building).toBeUndefined();
    expect(roofFrame({ palette: top.city.palette, diagnostic: 'none', dpr: 1, mpp: 0.42, roof: 'v2' }).edge).toEqual(look.roofInk);
    expect(look.roofInk).toMatchObject({ innerWidthPx: 0.66, outerWidthPx: 0.84 });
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
  const targets: RenderTarget[] = ['view2d', 'view3d', 'export'];
  for (const preset of baselinePresets)
    for (const variant of groundVariants(presetComposition(preset).ground.look)) {
      const outputs = AMBIENCES.flatMap(ambience =>
        (['view2d', 'view3d'] as const).map(target => {
          const composition = presetComposition(preset);
          composition.ground.variant = variant;
          composition.effects.ambience = ambience;
          composition.buildings.look = 'detailed-volumes';
          const look = resolveStyle({ style: base.mapStyle, composition, city: { view: 'buildings' } }, base, { nativeCities: true }, target);
          const { houseShadows, ...paint } = cityBuildingAppearance(look);
          return [volumeTownBuildings(look), smoothTownBuildings(look), usesSatelliteTown(look), cityOverlayLandKey(look), houseShadows ? { ...paint, houseShadows } : paint];
        }),
      );
      yield [`drawing/${preset}/${variant}`, outputs];
    }
}

it('preserves the drawing choices consumed by town, cartography and water renderers', () => {
  const actual = Object.fromEntries(Array.from(styleConsumerCases(), ([name, value]) => [name, digest(value)]));
  const expected = JSON.parse(readFileSync(new URL('./fixtures/style-drawing.json', import.meta.url), 'utf8')) as Record<string, string>;
  expect(Object.keys(actual)).toEqual(Object.keys(expected));
    for (const [name, hash] of Object.entries(actual)) expect(hash, name).toBe(expected[name]);
});
