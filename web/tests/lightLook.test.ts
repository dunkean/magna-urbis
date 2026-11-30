import { afterEach, describe, expect, it } from 'vitest';
import { setDisplayAppearanceQuality, setDisplayQualityPreference } from '../src/render/displayQuality';
import { lookVariant, mapPasses, speculativePrewarmAllowed, terrainDrawQuality } from '../src/ui/terrain/variant';
import { captureFrame, lookPalettes, paintedWaterLook, separateWaterLayer } from '../src/ui/terrain/redraw';
import { writeLookParams, type LookBindings, type LookParamsState } from '../src/ui/terrain/lookParams';
import { DEFAULT_TERRAIN_LAYERS, DEFAULT_TERRAIN_LIGHTING } from '../src/render/terrainLighting';
import { DEFAULT_FRACTAL_DETAIL } from '../../rust/bridge/terrainAdjust';
import type { TerrainLook } from '../src/ui/terrain/contract';
import { landPainters, paintLandUseSteps } from '../src/render/cartography/landuse';
import { paintTextureLayerSteps } from '../src/render/cartography/symbols';
import { paintFieldTexture } from '../src/render/cartography/fields';
import { cityOverlayLandKinds, cityCountrysideCanvasOptions } from '../src/render/cityEnvironment';
import { presetComposition } from '../src/render/composition';
import { resolveStyle } from '../src/render/style/resolve';
import { PALETTES } from '../src/render/styles';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { city3dBuildings } from '../src/render/city3d/display';
import { BlockGrouping, TownAltitudes, blockHidden, blockLevel, blockPart, lookBoxing, worldPaint, worldSeat } from '../src/render/world/buildingsBlocks';
import { buildingBatches } from '../src/render/world/buildingsMesh';
import { TerrainHeights } from '../src/render/world/heights';
import { ROOF_MODES } from '../src/render/roofMode';

const lookOf = (style: TerrainLook['style']): TerrainLook => ({
  style,
  lighting: DEFAULT_TERRAIN_LIGHTING,
  layers: DEFAULT_TERRAIN_LAYERS,
  mapWidth: 10000,
  globalMin: -10,
  globalMax: 400,
  contours: false,
  contourStep: 10,
  flatRelief: false,
  refine: true,
  sourceCell: 20,
  seed: 1,
  detail: DEFAULT_FRACTAL_DETAIL,
  floor: 0,
  frame: false,
  background: '#fff',
  groundCover: true,
  independentCanopy: true,
  waterLook: 'natural',
});
afterEach(() => {
  setDisplayAppearanceQuality('full');
  setDisplayQualityPreference('auto');
});

describe('paper map tree symbols on the ground', () => {
  it('draw in the full shaded paper ground, on the brush atlas variant, never in the light one or on other modes', () => {
    const paper = { ...lookOf('parchment'), groundCover: false, treeSymbols: { palette: PALETTES.parchment, conifer: 0.14, palm: 0, larch: 0 } };
    setDisplayQualityPreference('full');
    expect(lookVariant(paper, false)).toEqual({ mode: 0, v2: 0, forest: false, brushes: true });
    expect(lookVariant({ ...paper, style: 'copernicus' }, false).brushes).toBe(false);
    setDisplayAppearanceQuality('light');
    expect(lookVariant(paper, false)).toEqual({ mode: 0, v2: 0, forest: false, brushes: false });
    expect(lookVariant(captureFrame(paper, { x: 0, y: 0, width: 512 }, 512).look, false).brushes).toBe(true);
  });
});

describe('fast look buildings', () => {
  it('draws every building the full look draws, elven tree dwellings with their own mesh', () => {
    const ring = Array.from({ length: 16 }, (_, i) => ({ x: 300 + 6 * Math.cos((i * Math.PI) / 8), y: 300 + 6 * Math.sin((i * Math.PI) / 8) })),
      footprint = [{ outer: ring, holes: [] }];
    const dwelling = {
      id: 'elven-1',
      parcel_id: 'elven-1',
      function: 'domestic',
      culture: { culture: 'elven', pack: '', mode: 'inspired', borrowing: null },
      recipe_id: 'silhouette',
      variant_id: '',
      ground_z_m: 0,
      footprint,
      roof_footprint: footprint,
      volumes: [],
      structural_features: [],
      transform: { origin: { x: 0, y: 0 }, orientation_deg: 0 },
      programme: {
        role: 'dwelling.house',
        massing: [{ floors: 1, eave_m: 11.5, rise_m: 5.7, roof: 'dome', ridges: [], cover: 'turf', wall: 'wood', volumes: [{ ring: ring.map(p => [p.x, p.y]), eave_m: 11.5, rise_m: 5.7, roof: 'dome', ridges: [], form: 'tree', tree_seed: 'elven-1' }] }],
      },
    } as unknown as PlacedBuilding;
    const scene = city3dBuildings({ schema_version: '1', generator_version: 'silhouette', buildings: [dwelling], refusals: [], open_spaces: [] }, { heightAt: () => 0 })!,
      heights = new TerrainHeights(new Float32Array(16 * 16), 16, 4000, 0, 1),
      grouping = new BlockGrouping(scene, heights, 1);
    expect(grouping.step(Infinity)).toBe(true);
    const tree = scene.buildings.find(b => b.volumes?.some(v => v.envelope === 'open'))!;
    expect(tree).toBeDefined();
    const block = grouping.blocks.find(b => b.buildings.includes(tree))!,
      seat = worldSeat(heights, 1),
      hidden = blockHidden(block);
    for (const roof of ROOF_MODES) {
      const paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none', roof }, new TownAltitudes()),
        own = roof === 'minimal' ? 0 : buildingBatches([tree], block.origin, paint, false, undefined, undefined, seat).reduce((n, batch) => n + batch.data.length, 0);
      for (const pixels of [40, 8, 4, 2, 0.5]) {
        const full = blockLevel(block, pixels, lookBoxing(roof, false)),
          light = blockLevel(block, pixels, lookBoxing(roof, true));
        expect(light === hidden).toBe(full === hidden);
        if (light === hidden) continue;
        const drawn = blockPart(block, light, paint, seat, 0, block.buildings.length).length;
        expect(drawn).toBeGreaterThan(0);
        // At the box level a tree dwelling keeps its own mesh, never a solid column.
        if (light === 2) expect(drawn).toBeGreaterThanOrEqual(own);
      }
    }
  });
});

describe('flat light look policy', () => {
  it.each(['satellite', 'satellite-light'] as const)('omits dashed town reserve outlines from %s, including exports', style => {
    for (const target of ['view2d', 'view3d', 'export'] as const) {
      const appearance = resolveStyle({ style: 'parchment', composition: presetComposition(style) }, { mapStyle: 'parchment' }, { nativeCities: true }, target);
      expect(appearance.city.plan).toBe(false);
      expect(cityCountrysideCanvasOptions(appearance, 4000).urbanPlan()).toBe(false);
    }
  });
  it('keeps the satellite material and water pass in the fast preset, without forest crowns or brushes', () => {
    const look = lookOf('render-v2');
    setDisplayQualityPreference('full');
    const full = lookVariant(look, true);
    expect(full.forest).toBe(true);
    setDisplayAppearanceQuality('light');
    expect(lookVariant(look, true)).toEqual({ ...full, forest: false, brushes: false });
    expect(mapPasses(lookVariant(look, true))).toEqual(['aux', 'map']);
    expect(lookVariant(captureFrame(look, { x: 0, y: 0, width: 512 }, 512).look, true)).toEqual(full);
  });
  it('keeps satellite ground uniforms identical across full and fast quality', () => {
    const values = new Map<string, unknown>(),
      bindings = new Proxy(
        {},
        {
          get:
            (_, name) =>
            (...args: unknown[]) =>
              values.set(String(name) + ':' + String(args[0]), args.slice(1)),
        },
      ) as LookBindings,
      look = lookOf('render-v2'),
      state: LookParamsState = { look, quality: 0, frame: { width: 512, height: 512, origin: [0, 0], px: 0.02 }, stylePixelRatio: 1, dpr: 1, scale: 50, palettes: lookPalettes(look), mode: 3, forest: true, coastal: false, lake: 0, lakeN: 1, overlay: false, city: false };
    writeLookParams(bindings, state);
    const full = new Map(values);
    values.clear();
    writeLookParams(bindings, { ...state, quality: 1 });
    expect(values).toEqual(full);
    expect(values.has('forest:true')).toBe(true);
  });
  it('keeps encoded rivers inside the material water pass when Satellite buildings use fast quality', () => {
    const look = lookOf('render-v2');
    setDisplayAppearanceQuality('light');
    const quality = terrainDrawQuality(look, 1);
    expect(quality).toBe(0);
    expect(quality === 0 && paintedWaterLook(look)).toBe(true);
    expect(quality === 0 && separateWaterLayer(look, lookVariant(look, true).forest)).toBe(true);
    expect(terrainDrawQuality(lookOf('parchment'), 1)).toBe(1);
  });
  it.each(['parchment'] as const)('removes optional ground passes for %s and preserves full capture variants', style => {
    setDisplayQualityPreference('full');
    const look = lookOf(style),
      full = lookVariant(look, true);
    setDisplayAppearanceQuality('light');
    const light = lookVariant(look, true);
    expect(light).toEqual({ mode: 0, v2: 0, forest: false, brushes: false });
    expect(mapPasses(light)).toEqual(['map']);
    expect(speculativePrewarmAllowed()).toBe(false);
    expect(lookVariant(captureFrame(look, { x: 0, y: 0, width: 512 }, 512).look, true)).toEqual(full);
  });
  it.each(['parchment'] as const)('writes no light noise or crown inputs even at close zoom (%s)', style => {
    const values = new Map<string, unknown>();
    const bindings = new Proxy(
      {},
      {
        get:
          (_, name) =>
          (...args: unknown[]) => {
            values.set(String(name) + ':' + String(args[0]), args.slice(1));
          },
      },
    ) as LookBindings;
    const look = lookOf(style);
    const state: LookParamsState = { look, quality: 1, frame: { width: 512, height: 512, origin: [0, 0], px: 0.02 }, stylePixelRatio: 1, dpr: 1, scale: 50, palettes: lookPalettes(look), mode: 0, forest: true, coastal: false, lake: 0, lakeN: 1, overlay: false, city: false };
    writeLookParams(bindings, state);
    for (const name of ['uRenderV2', 'uRefine', 'uOctaves', 'uEnhanced3d', 'uNaturalWater']) expect(values.get('int:' + name)).toEqual([0]);
    expect(values.has('forest:false')).toBe(true);
    expect(values.has('shoreRing:0')).toBe(true);
    values.clear();
    writeLookParams(bindings, { ...state, quality: 0 });
    expect(values.get('int:uRefine')).toEqual([1]);
    expect(values.get('int:uOctaves')).toEqual([8]);
  });
  it.each(['satellite', 'parchment'] as const)('keeps flat rural classes on %s light and preserves the full export policy', base => {
    const composition = presetComposition(`${base}-light`);
    const live = resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
    if (base === 'parchment') expect(cityOverlayLandKinds(live)).toBe(true);
    const exported = resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, 'export');
    const original = resolveStyle({ style: 'parchment', composition: presetComposition(base) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'export');
    expect(exported.quality).toBe('full');
    for (const kind of ['field', 'forest', 'meadow'] as const) {
      const accepts = (r: typeof live) => {
        const owns = cityOverlayLandKinds(r);
        return owns === true || owns(kind);
      };
      expect(accepts(exported)).toBe(accepts(original));
      if (base === 'satellite') expect(accepts(live)).toBe(accepts(original));
    }
    expect(composition.text).toEqual(presetComposition(base).text);
  });
  it('does not paint light-only polygons in a full capture of a light scene', () => {
    const c = {
      activeLight: false,
      deps: { fullLanduse: () => false },
      polyL: () => {
        throw new Error('Light-only polygon reached the full painter');
      },
    };
    expect([...paintLandUseSteps(c as never, { luOn: true } as never)]).toEqual([]);
  });
  it('uses one flat land fill and never constructs plant or furrow geometry in light', () => {
    const calls: unknown[][] = [];
    const c = { activeLight: true, ink: () => '#345', pal: { land: { forest: '#345' }, landOpacity: 0.4 }, deps: {}, world: { options: { landuse: true } } };
    const painters = landPainters(c as never, { fillPolys: (...args: unknown[]) => calls.push(args) } as never);
    expect([...painters.fillLandSteps('lu-field', 'field')]).toEqual([]);
    expect(calls).toHaveLength(1);
    expect([...paintTextureLayerSteps({ activeLight: true } as never, {} as never)]).toEqual([]);
    expect(() => paintFieldTexture({ activeLight: true } as never, {} as never, 'field')).not.toThrow();
  });
});
