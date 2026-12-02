import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveFrame } from '../../src/render/live/contract';
import type { LiveCityTowns } from '../../src/render/city/live/contract';
import type { CityBuildings, CityScene } from '../../src/render/city/model/contract';
import { resolveStyle } from '../../src/render/style/resolve';
import { presetComposition } from '../../src/render/composition';
import { createLiveCityLayer } from '../../src/render/city/live/townLayer';
import { selectCityLod } from '../../src/render/city/levels';
import type { CityGlDrawOptions } from '../../src/render/city/gl/contract';

// The GPU town renderer and the layer's GL extras as fakes: the test counts what the layer builds, not pixels.
const renderer = vi.hoisted(() => {
  const tables = new Set<string>();
  const key = (o: CityGlDrawOptions): string => JSON.stringify([o.lod, o.palette, o.buildingsVisible, o.live?.night, o.live?.cave, o.live?.urban, o.live?.survey]);
  let commit: (() => void) | undefined;
  const fake = {
    programsLinked: true,
    ready: false,
    buildingsReady: false,
    packing: false,
    pendingUpload: false,
    programsStep: vi.fn(() => false),
    step: () => false,
    uploadedBuildings: undefined as unknown,
    upload: vi.fn(() => {
      commit?.();
      fake.pendingUpload = false;
      commit = undefined;
    }),
    reset() {
      tables.clear();
      fake.ready = fake.buildingsReady = fake.pendingUpload = false;
      fake.uploadedBuildings = commit = undefined;
    },
    stats: () => ({ gpuBytes: 0 }),
    setScene: vi.fn(async (_plan: unknown, buildings?: unknown) => {
      fake.pendingUpload = true;
      commit = () => {
        tables.clear();
        fake.ready = true;
        fake.buildingsReady = !!buildings;
        fake.uploadedBuildings = buildings;
      };
    }),
    setBuildings: vi.fn(async (buildings: unknown) => {
      fake.pendingUpload = true;
      commit = () => {
        for (const table of tables) if (JSON.parse(table)[2]) tables.delete(table);
        fake.buildingsReady = true;
        fake.uploadedBuildings = buildings;
      };
    }),
    setYards: () => {},
    prepareSteps: vi.fn(function* (options: CityGlDrawOptions) {
      tables.add(key(options));
    }),
    check: (options: CityGlDrawOptions) => (tables.has(key(options)) ? '' : 'paint tables'),
    roofPaintKey: key,
    prepare: () => {},
    draw: vi.fn((_options: CityGlDrawOptions) => ({ drawCalls: 0, triangles: 0, instances: 0 })),
    dispose: () => {},
  };
  return fake;
});
vi.mock('../../src/render/city/gl/renderer', () => ({ createCityGlRendererOn: () => renderer }));
vi.mock('../../src/render/city/live/farRasters', () => ({
  FarRasters: class {
    linked = true;
    bytes = 0;
    count = 0;
    examined = 0;
    missingIn() {
      return false;
    }
    link() {}
    drop() {}
    draw() {}
    work() {
      return false;
    }
    clearPlan() {}
    preparePlan() {
      return false;
    }
  },
}));
vi.mock('../../src/render/city/live/treeStamps', () => ({
  TreeStamps: class {
    linked = true;
    bytes = 0;
    ready() {
      return true;
    }
    link() {}
    draw() {}
    drop() {}
  },
}));
vi.mock('../../src/render/city/live/canopyDiscs', () => ({
  CanopyDiscs: class {
    linked = true;
    bytes = 0;
    link() {}
    drop() {}
    draw() {}
    drawWalkways() {}
    ready() {
      return true;
    }
    set() {
      return false;
    }
  },
}));
vi.mock('../../src/render/city/live/nightLamps', () => ({
  NightLamps: class {
    ready() {
      return true;
    }
    step() {
      return false;
    }
    drop() {}
    paint() {}
    draw() {}
  },
}));
vi.mock('../../src/render/city/live/houseShadows', () => ({
  LiveHouseShadows: class {
    bytes = 0;
    ready() {
      return true;
    }
    step() {
      return true;
    }
    draw() {
      return { drawCalls: 0, instances: 0 };
    }
    drop() {}
  },
}));
vi.mock('../../src/render/world/buildingsGrain', () => ({
  CoverGrainTexture: class {
    texture = undefined;
    step() {
      return true;
    }
    dispose() {}
    lost() {}
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  renderer.reset();
});

/** A WebGL2 context that records nothing and answers every query; checked creation (gpu/targets.ts) sees no error and
 * complete framebuffers. */
const gl = new Proxy({ NO_ERROR: 0, getError: () => 0, FRAMEBUFFER_COMPLETE: 0x8cd5, checkFramebufferStatus: () => 0x8cd5 } as unknown as WebGL2RenderingContext, {
  get: (target, name) => {
    const t = target as unknown as Record<string | symbol, unknown>;
    if (!(name in t)) t[name] = name === 'isContextLost' ? () => false : String(name).startsWith('create') ? () => ({}) : () => undefined;
    return t[name];
  },
});

describe('live town layer across styles', () => {
  it('builds the plan once and the flat buildings once, whatever the styles switched to and back', async () => {
    const plan = { layouts: [], blocks: [], parcels: [], streets: [], extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 } } as unknown as CityScene,
      buildings = { items: [] } as unknown as CityBuildings;
    const sceneSteps = vi.fn(function* (planOnly?: boolean) {
      yield;
      return planOnly ? { plan } : { plan, buildings };
    });
    const towns: LiveCityTowns = {
      sceneSteps,
      layers: a => a.city.layers,
      farTowns: () => [],
      houses: () => [],
      enclosures: () => [],
      canopies: () => [],
      yardTreeSteps: function* () {
        return [];
      },
      biome: () => undefined,
      refused: () => new Set(),
    };
    // Satellite stands the buildings as volumes (the layer draws the plan only), the topographic map draws them flat.
    const looks = (['satellite', 'topographic', 'painted-map'] as const).map(style => ({ volumes: style === 'satellite', appearance: resolveStyle({ style: 'parchment', composition: presetComposition(style) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d') }));
    let shown = looks[0];
    const layer = createLiveCityLayer(gl, { appearance: () => shown.appearance, visibility: () => undefined, volumeBuildings: () => shown.volumes, invalidate: () => {} }, towns);
    const frame = { view: { cx: 50, cy: 50, scale: 1 }, width: 64, height: 64, dpr: 1, worldToPixel: [1, 1, 0, 0], camera: { tilted: false }, moving: false, quality: 'full', target: null } as unknown as LiveFrame;
    const settle = async () => {
      for (let i = 0; i < 64 && layer.work!(Infinity, frame); i++) await new Promise(resolve => setTimeout(resolve, 0));
    };
    await settle();
    expect(renderer.prepareSteps.mock.calls.map(([options]) => options.lod)).toEqual([selectCityLod(1)]);
    frame.view.scale = 0.05;
    await settle();
    expect(renderer.prepareSteps.mock.calls.map(([options]) => options.lod)).toEqual([selectCityLod(1), selectCityLod(20)]);
    frame.view.scale = 1;
    await settle();
    expect(renderer.prepareSteps).toHaveBeenCalledTimes(2);
    expect(layer.ready(frame)).toBe(true);
    layer.draw(frame);
    const volumePalette = renderer.draw.mock.lastCall?.[0].palette;
    shown = looks[1];
    const moving = { ...frame, moving: true };
    expect(layer.ready({ ...moving, exportBackground: false })).toBe(false);
    expect(layer.ready(moving)).toBe(true);
    layer.draw(moving);
    expect(renderer.draw.mock.lastCall?.[0]).toMatchObject({ palette: volumePalette, buildingsVisible: false });
    expect(layer.presented(false)).toBe(false);
    expect(layer.drape!.ready({ rect: plan.extent, scale: 1, pixels: 64 } as never)).toBe(false);
    for (const style of [1, 0, 1, 0, 1]) {
      shown = looks[style];
      await settle();
      expect(layer.ready(frame)).toBe(true);
      layer.draw(frame);
      expect(layer.presented(false)).toBe(true);
    }
    shown = looks[2];
    await settle();
    expect(layer.ready(frame)).toBe(true);
    layer.draw(frame);
    expect(renderer.draw.mock.lastCall?.[0]).toMatchObject({ roofEdges: true });
    const composition = presetComposition('painted-map');
    composition.buildings.edges = false;
    shown = { volumes: false, appearance: resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d') };
    await settle();
    expect(layer.ready(frame)).toBe(true);
    layer.draw(frame);
    expect(renderer.draw.mock.lastCall?.[0]).toMatchObject({ roofEdges: false });
    expect(sceneSteps.mock.calls.map(call => call[0])).toEqual([true, false]);
    expect(renderer.setScene).toHaveBeenCalledTimes(1);
    expect(renderer.setBuildings).toHaveBeenCalledTimes(1);
    expect(renderer.setBuildings).toHaveBeenCalledWith(buildings);
    layer.dispose();
  });
  it('draws the complete resident tier before upload and the prepared replacement immediately after it', async () => {
    const plan = { layouts: [], blocks: [], parcels: [], streets: [], extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 } } as unknown as CityScene;
    const first = { items: [] } as unknown as CityBuildings;
    const detail = { items: [] } as unknown as CityBuildings;
    let buildings = first;
    const towns: LiveCityTowns = {
      *sceneSteps() {
        return { plan, buildings };
      },
      buildingsFor: () => buildings,
      layers: a => a.city.layers,
      farTowns: () => [],
      houses: () => [],
      enclosures: () => [],
      canopies: () => [],
      *yardTreeSteps() {
        return [];
      },
      biome: () => undefined,
      refused: () => new Set(),
    };
    const appearance = resolveStyle({ style: 'parchment', composition: presetComposition('painted-map') }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
    const layer = createLiveCityLayer(gl, { appearance: () => appearance, visibility: () => undefined, invalidate: () => {} }, towns);
    const frame = { view: { cx: 50, cy: 50, scale: 1 }, width: 64, height: 64, dpr: 1, worldToPixel: [1, 1, 0, 0], camera: { tilted: false }, moving: false, quality: 'full', target: null } as unknown as LiveFrame;
    const raster = () => {
      expect(layer.ready(frame)).toBe(true);
      layer.draw(frame);
      expect(renderer.draw.mock.lastCall?.[0].buildingsVisible).toBe(true);
      return renderer.uploadedBuildings;
    };
    for (let i = 0; i < 32 && layer.work!(Infinity, frame); i++) await Promise.resolve();
    expect(raster()).toBe(first);
    expect(layer.presented(false)).toBe(true);
    const setBuildings = renderer.setBuildings.getMockImplementation()!;
    let finishPacking!: () => void;
    const packed = new Promise<void>(resolve => {
      finishPacking = resolve;
    });
    renderer.setBuildings.mockImplementationOnce(async next => {
      await packed;
      await setBuildings(next);
    });
    buildings = detail;
    expect(layer.work!(Infinity, frame)).toBe(true);
    expect(renderer.pendingUpload).toBe(false);
    expect(raster()).toBe(first);
    expect(layer.presented(false)).toBe(false);
    finishPacking();
    await packed;
    expect(renderer.pendingUpload).toBe(true);
    expect(raster()).toBe(first);
    expect(layer.presented(false)).toBe(false);
    const before = renderer.prepareSteps.mock.calls.length;
    expect(layer.work!(Infinity, frame)).toBe(true);
    expect(renderer.pendingUpload).toBe(false);
    expect(raster()).toBe(detail);
    expect(layer.presented(false)).toBe(true);
    expect(renderer.setScene).toHaveBeenCalledTimes(1);
    expect(renderer.setBuildings).toHaveBeenCalledTimes(1);
    expect(renderer.upload).toHaveBeenCalledTimes(2);
    expect(renderer.prepareSteps.mock.calls.length - before).toBe(1);
    layer.dispose();
  });
  it('prepares surface night, Underdark and Cadastre on the same retained city', async () => {
    renderer.prepareSteps.mockClear();
    const plan = { layouts: [], blocks: [], parcels: [], streets: [], extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 } } as unknown as CityScene;
    const buildings = { items: [] } as unknown as CityBuildings;
    const towns: LiveCityTowns = {
      *sceneSteps() {
        return { plan, buildings };
      },
      layers: a => a.city.layers,
      farTowns: () => [],
      houses: () => [],
      enclosures: () => [],
      canopies: () => [],
      *yardTreeSteps() {
        return [];
      },
      biome: () => undefined,
      refused: () => new Set(),
    };
    const planFor = (style: 'satellite' | 'cadastre', underdark: boolean, night: boolean) => {
      const composition = presetComposition(style);
      composition.effects.ambience = night ? 'night' : 'day';
      composition.landuse.urban = 'categorical';
      const appearance = resolveStyle({ style: 'parchment', composition }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
      return { ...appearance, underdark };
    };
    let appearance = planFor('satellite', false, true);
    const layer = createLiveCityLayer(gl, { appearance: () => appearance, visibility: () => undefined, invalidate: () => {} }, towns);
    const frame = { view: { cx: 50, cy: 50, scale: 2.4 }, width: 64, height: 64, dpr: 1, worldToPixel: [2.4, 2.4, 0, 0], camera: { tilted: false }, moving: false, quality: 'full', target: null } as unknown as LiveFrame;
    for (const [style, cave, night] of [
      ['satellite', false, true],
      ['satellite', true, false],
      ['cadastre', false, false],
    ] as const) {
      appearance = planFor(style, cave, night);
      layer.invalidate!();
      for (let i = 0; i < 32 && layer.work!(Infinity, frame); i++) await new Promise(resolve => setTimeout(resolve, 0));
      expect(layer.ready(frame)).toBe(true);
      expect(renderer.prepareSteps.mock.lastCall?.[0].live).toMatchObject({ night: night || cave, cave, urban: { look: 'categorical' }, survey: style === 'cadastre' });
    }
    layer.dispose();
  });
  it('reports a failed town instead of completing without it, and tries again on new towns and on a new context', async () => {
    const plan = { layouts: [], blocks: [], parcels: [], streets: [], extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 } } as unknown as CityScene,
      buildings = { items: [] } as unknown as CityBuildings;
    const towns: LiveCityTowns = {
      *sceneSteps() {
        return { plan, buildings };
      },
      layers: a => a.city.layers,
      farTowns: () => [],
      houses: () => [],
      enclosures: () => [],
      canopies: () => [],
      *yardTreeSteps() {
        return [];
      },
      biome: () => undefined,
      refused: () => new Set(),
    };
    const appearance = resolveStyle({ style: 'parchment', composition: presetComposition('topographic') }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
    const invalidate = vi.fn();
    const layer = createLiveCityLayer(gl, { appearance: () => appearance, visibility: () => undefined, invalidate }, towns);
    const frame = { view: { cx: 50, cy: 50, scale: 1 }, width: 64, height: 64, dpr: 1, worldToPixel: [1, 1, 0, 0], camera: { tilted: false }, moving: false, quality: 'full', target: null } as unknown as LiveFrame;
    renderer.programsStep.mockImplementationOnce(() => {
      throw new Error('simulated link failure');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(layer.work!(Infinity, frame)).toBe(false);
    } finally {
      warn.mockRestore();
    }
    expect(layer.failure!()).toMatchObject({ stage: 'link', owner: 'town', message: 'simulated link failure' });
    expect(invalidate).toHaveBeenCalled();
    // The failure is reported, not waited on: neither the frame nor the drape keep asking for work.
    expect(layer.ready(frame)).toBe(false);
    expect(layer.work!(Infinity, frame)).toBe(false);
    expect(() => layer.drape!.ready({ rect: plan.extent, scale: 1, pixels: 64 } as never)).toThrow('simulated link failure');
    // A new context starts again from a new renderer, and the drape is made again.
    layer.contextLost!();
    expect(layer.failure!()).toBeUndefined();
    for (let i = 0; i < 32 && layer.work!(Infinity, frame); i++) await new Promise(resolve => setTimeout(resolve, 0));
    expect(layer.failure!()).toBeUndefined();
    expect(layer.ready(frame)).toBe(true);
    expect(layer.contributes!(frame)).toBe(true);
    // A town wholly outside the frame paints nothing: no isolated group is owed for it.
    expect(layer.contributes!({ ...frame, worldToPixel: [1, 1, -500, 0] } as LiveFrame)).toBe(false);
    layer.dispose();
  });
  it('gives each look its own house shadows: the sun pass in Satellite, none when it has no sun, the fixed ones elsewhere', async () => {
    const plan = { layouts: [], blocks: [], parcels: [], streets: [], extent: { minX: 0, minY: 0, maxX: 100, maxY: 100 } } as unknown as CityScene,
      buildings = { items: [] } as unknown as CityBuildings;
    const towns: LiveCityTowns = {
      *sceneSteps() {
        return { plan, buildings };
      },
      layers: a => a.city.layers,
      farTowns: () => [],
      houses: () => [],
      enclosures: () => [],
      canopies: () => [],
      *yardTreeSteps() {
        return [];
      },
      biome: () => undefined,
      refused: () => new Set(),
    };
    const resolved = (style: 'satellite' | 'parchment') => resolveStyle({ style: 'parchment', composition: presetComposition(style) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
    let appearance = resolved('satellite');
    const layer = createLiveCityLayer(gl, { appearance: () => appearance, visibility: () => undefined, invalidate: () => {} }, towns);
    const frame = { view: { cx: 50, cy: 50, scale: 1 }, rect: { minX: 0, minY: 0, maxX: 64, maxY: 64 }, width: 64, height: 64, dpr: 1, worldToPixel: [1, 1, 0, 0], camera: { tilted: false }, moving: false, quality: 'full', target: null } as unknown as LiveFrame;
    const shadowsOfDraw = async () => {
      layer.invalidate!();
      for (let i = 0; i < 32 && layer.work!(Infinity, frame); i++) await new Promise(resolve => setTimeout(resolve, 0));
      // The town draws at once: the sun's walls are optional and never hold it.
      expect(layer.ready(frame)).toBe(true);
      layer.draw(frame);
      return (renderer.draw.mock.lastCall as unknown as [CityGlDrawOptions] | undefined)?.[0].houseShadows;
    };
    expect(typeof (await shadowsOfDraw())).toBe('function');
    appearance = { ...appearance, ground: { ...appearance.ground, lighting: { ...appearance.ground.lighting, azimuth: appearance.ground.lighting.azimuth + 120 } } };
    expect(typeof (await shadowsOfDraw())).toBe('function');
    // Switched off, the Satellite shadows do not fall back to the fixed ones.
    appearance = { ...appearance, city: { ...appearance.city, painted: false } };
    expect(await shadowsOfDraw()).toBe('none');
    appearance = resolved('parchment');
    expect(await shadowsOfDraw()).toBeUndefined();
    layer.dispose();
  });
});
