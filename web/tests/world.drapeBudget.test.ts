import { describe, expect, it, vi } from 'vitest';
import { DirectCache } from '../src/render/live/directCache';
import { roofFrame } from '../src/render/city/buildingLook';
import { city3dBuildings } from '../src/render/city3d/display';
import type { GroveInstances } from '../src/render/city3d/groveInstances';
import { gpuContext } from '../src/render/gpu/context';
import type { LiveFrame, LiveLayerStats } from '../src/render/live/contract';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { createWorldBankPlantsLayer } from '../src/render/world/bankPlantsLayer';
import { createWorldBuildingsLayer } from '../src/render/world/buildingsLayer';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import type { DrapeSource, DrapeTile, DrapeTiles } from '../src/render/world/contract';
import { DrapedGround } from '../src/render/world/drapedGround';
import { DrapeAtlas } from '../src/render/world/drapeAtlas';
import { TilePyramid } from '../src/render/world/tilePyramid';
import { drapeFootprintDepth, drapeLevels, drapePriority, drapeTier } from '../src/render/world/footprint';
import { WorldGroveLayer } from '../src/render/world/groveLayer';
import { TerrainHeights } from '../src/render/world/heights';
import { DRAPE_COARSE_TIERS, MapDrape, drapeLayers } from '../src/render/world/mapDrape';
import { MAX_PATCHES, PatchList, lodEyeHeight, patchLevels, patchRatio, selectPatches, type PatchQuery } from '../src/render/world/patches';
import { SQUARE_FLOATS } from '../src/render/world/terrainMesh';
import { MAX_SQUARE_FADES } from '../src/render/world/squareFades';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { MAX_SCALE, type View } from '../src/render/view';
import { batch, sources } from './helpers/worldBuildings';

const MAP = 40000,
  TILE = 512;

/** Drape tiles the squares of a tilted frame ask for (drapedGround.ts `select`), on a flat 40 km map. */
function requests(view: View, cssW: number, cssH: number, dpr: number, quality: 'full' | 'light') {
  const camera = createFrameCamera(),
    width = cssW * dpr,
    height = cssH * dpr;
  frameCamera(camera, view, cssW, cssH, width, height, dpr);
  const finest = Math.ceil(Math.log2((MAX_SCALE * dpr) / (TILE / MAP)) - 1e-9);
  const query: PatchQuery = {
      mapSize: MAP,
      levels: Math.max(patchLevels(2048), drapeLevels(camera.focal, lodEyeHeight(camera), MAP, TILE, finest)),
      ratio: patchRatio(camera.focal / dpr, quality),
      low: 0,
      high: 0,
      tanX: width / (2 * camera.focal),
      tanY: height / (2 * camera.focal),
    },
    list = new PatchList();
  selectPatches(list, camera, query);
  const tiles = Array.from({ length: list.count }, (_, i) => ({
    tier: list.tier[i],
    x: list.ix[i],
    y: list.iy[i],
    wanted: drapeTier(camera.focal, drapeFootprintDepth(list.depth[i], lodEyeHeight(camera)), MAP, TILE, list.tier[i], finest),
    priority: drapePriority(list.depth[i], camera.distance, list.centreOffset[i]),
  }));
  return { frame: { camera, width, height, dpr, quality, moving: false, view } as unknown as LiveFrame, tiles };
}
function tilesWanted(view: View, cssW: number, cssH: number, dpr: number, quality: 'full' | 'light'): number {
  const { tiles } = requests(view, cssW, cssH, dpr, quality);
  return new Set(tiles.map(({ tier, x, y, wanted }) => `${wanted}/${x >> (tier - wanted)}/${y >> (tier - wanted)}`)).size;
}
function most(cssW: number, cssH: number, dpr: number, quality: 'full' | 'light', pitches: readonly number[]): number {
  let max = 0;
  for (const pitch of pitches) for (const scale of [0.05, 0.2, 0.6, 1.5, 6, 30]) for (const yaw of [0, 0.7, 2.4]) max = Math.max(max, tilesWanted({ cx: 20000, cy: 20000, scale, pitch: (pitch * Math.PI) / 180, yaw }, cssW, cssH, dpr, quality));
  return max;
}
/** Tiles the drape holds besides the coarse tiers (4^0 + 4^1 tiles) and the layer of the bake under way. */
const room = (quality: 'full' | 'light'): number => drapeLayers(quality) - 1 - (4 ** DRAPE_COARSE_TIERS - 1) / 3;

describe('budget of the map drape', () => {
  it('refines the visible foreground first and favours the centre at equal depth', () => {
    expect(drapePriority(100, 400, 1.4)).toBeLessThan(drapePriority(200, 400, 0));
    expect(drapePriority(200, 400, 0)).toBeLessThan(drapePriority(200, 400, 0.8));
  });
  it('resolves foreground water above the height-grid tier and spends fewer texels at the horizon', () => {
    expect(drapeLevels(1000, 100, MAP, TILE, 16)).toBeGreaterThan(patchLevels(256));
    expect(drapeFootprintDepth(100, 100)).toBe(100);
    expect(drapeFootprintDepth(400, 100)).toBe(800);
    // A cliff faces the eye: no grazing loss, and its stretched texels refine by a tier.
    expect(drapeFootprintDepth(400, 100, 2)).toBe(200);
  });
  it('holds every tile a 1600 x 1000 tilted view asks for, up to the steepest tilt', () => {
    const pitches = [20, 40, 55, 62, 70];
    // The numbers of the header of mapDrape.ts.
    expect(most(1600, 1000, 1, 'full', [55])).toBe(41);
    expect(most(1600, 1000, 1, 'full', pitches)).toBe(59);
    expect(most(1600, 1000, 2, 'full', [55])).toBe(75);
    expect(most(1600, 1000, 2, 'full', pitches)).toBe(102);
    expect(most(1600, 1000, 2, 'full', pitches)).toBeLessThanOrEqual(room('full'));
    expect(most(1600, 1000, 2, 'light', pitches)).toBeLessThanOrEqual(room('light'));
  });
  it('holds the near tiles of a 2560 x 1440 view at both pixel ratios', () => {
    expect(most(2560, 1440, 1, 'full', [55, 70])).toBeLessThanOrEqual(room('full'));
    expect(most(2560, 1440, 2, 'full', [55, 70])).toBeLessThanOrEqual(room('full'));
  });
});

function drapeGl() {
  const loss: (() => void)[] = [];
  const enabled = new Set<number>();
  const noop = () => {};
  const state = {
    NO_ERROR: 0,
    MAX_TEXTURE_SIZE: 0x0d33,
    MAX_ARRAY_TEXTURE_LAYERS: 0x88ff,
    MAX_SAMPLES: 0x8d57,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    FRAMEBUFFER: 0x8d40,
    READ_FRAMEBUFFER: 0x8ca8,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    DEPTH_TEST: 0x0b71,
    STENCIL_TEST: 0x0b90,
    BLEND: 0x0be2,
    POLYGON_OFFSET_FILL: 0x8037,
    LESS: 0x0201,
    LEQUAL: 0x0203,
    TEXTURE0: 0x84c0,
    TEXTURE_2D_ARRAY: 0x8c1a,
    canvas: { addEventListener: (_type: string, listener: () => void) => loss.push(listener) },
    getError: vi.fn(() => 0),
    getParameter: (key: number) => (key === 0x88ff ? 256 : key === 0x8d57 ? 4 : 2048),
    isContextLost: () => false,
    getExtension: () => null,
    getProgramParameter: () => true,
    getUniformLocation: (_: unknown, name: string) => name,
    createTexture: () => ({}),
    createFramebuffer: () => ({}),
    createRenderbuffer: () => ({}),
    createProgram: () => ({}),
    createShader: () => ({}),
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    checkFramebufferStatus: vi.fn(() => 0x8cd5),
    texStorage3D: vi.fn(),
    bufferSubData: vi.fn(),
    texSubImage2D: vi.fn(),
    uniform3f: vi.fn(),
    uniform4f: vi.fn(),
    deleteTexture: vi.fn(),
    copyTexSubImage3D: vi.fn(),
    bindVertexArray: vi.fn(),
    depthFunc: vi.fn(),
    depthMask: vi.fn(),
    stencilMask: vi.fn(),
    polygonOffset: vi.fn(),
    drawArrays: vi.fn(),
    drawElements: vi.fn(),
    drawElementsInstanced: vi.fn(),
    enable: (cap: number) => enabled.add(cap),
    disable: (cap: number) => enabled.delete(cap),
  };
  // The recorder only needs stable GL symbols and the state used to decide whether to publish a tile.
  const gl = new Proxy(state, {
    get(target, key, receiver) {
      if (key in target) return Reflect.get(target, key, receiver);
      return typeof key === 'string' && key === key.toUpperCase() ? Symbol.for(key) : noop;
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, state, enabled, lose: () => loss.forEach(listener => listener()) };
}

const source: DrapeSource = { key: () => ['test'], ready: () => true, paint: () => undefined };
const out: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 0 };
const center: View = { cx: 20000, cy: 20000, scale: 1.5, pitch: (70 * Math.PI) / 180, yaw: 0.7 };
const MiB = 1048576;

function drawDrape(drape: MapDrape, scene: ReturnType<typeof requests>) {
  drape.tiles.begin();
  return scene.tiles.map(({ tier, x, y, wanted, priority }) => {
    expect(drape.tiles.resolve(tier, x, y, wanted, priority, out)).toBe(true);
    return out.span;
  });
}

function settleDrape(drape: MapDrape, scene: ReturnType<typeof requests>, paint = source) {
  let pending = true;
  for (let slice = 0; slice < 100 && pending; slice++) {
    drawDrape(drape, scene);
    pending = drape.work(100, scene.frame, [paint]);
  }
  expect(pending).toBe(false);
  drawDrape(drape, scene);
}

describe('resident map drape', () => {
  it('can shrink a resident atlas whose post-shrink depth still needs multiple pages', () => {
    const { gl, state } = drapeGl();
    const atlas = new DrapeAtlas(gl, 32);
    const pyramid = new TilePyramid(2);
    const target = gl.createFramebuffer()!;
    expect(atlas.resize(320, target, pyramid)).toBe(true);
    const slot = pyramid.spare(0, 0, 0);
    expect(pyramid.baked(0, 0, 0, slot)).toBeDefined();
    expect(atlas.resize(280, target, pyramid)).toBe(true);
    expect(atlas.layers).toBe(280);
    expect(atlas.pageCount).toBe(2);
    expect(state.texStorage3D.mock.calls.map(call => call.at(-1))).toEqual([256, 64, 256, 24]);
    expect(pyramid.read(0, 0, 0, 0, out)).toBe(true);
    atlas.release(false);
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });
  it('prepares only coarse coverage overhead and keeps it available on the first tilted frame', () => {
    const { gl } = drapeGl();
    const invalidate = vi.fn();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate });
    const { frame } = requests(center, 1600, 1000, 1, 'full');
    const overhead = { ...frame, camera: { tilted: false, pitch: 0 }, view: { cx: MAP * 0.75, cy: MAP * 0.75 } };
    const painted: number[][] = [];
    let prepared = false;
    const paint: DrapeSource = {
      ...source,
      ready: () => prepared,
      prepare: () => (prepared = true),
      paint: ({ rect }) => {
        painted.push([rect.minX, rect.minY, rect.maxX - rect.minX]);
      },
    };
    expect(drape.work(100, { ...overhead, moving: true }, [paint])).toBe(false);
    expect(drape.stats.baked).toBe(0);
    for (let i = 0; i < 5; i++) expect(drape.work(100, overhead, [paint])).toBe(i < 4);
    expect(painted).toHaveLength(5);
    expect(painted.slice(0, 2)).toEqual([
      [0, 0, MAP],
      [MAP / 2, MAP / 2, MAP / 2],
    ]);
    expect(drape.stats.bytes).toBe(6 * MiB);
    expect(invalidate).not.toHaveBeenCalled();

    drape.tiles.begin();
    expect(drape.tiles.resolve(6, 32, 12, 6, 0, out)).toBe(true);
    drape.work(100, { ...frame, moving: true }, [paint]);
    expect(drape.stats.baked).toBe(5);
    drape.dispose();
  });

  it('keeps painted tiles across DPR and quality changes and equivalent source replacement', () => {
    const { gl } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate: () => {} });
    const { frame } = requests(center, 1600, 1000, 2, 'full');
    const product = {};
    const original: DrapeSource = { ...source, key: () => ['roads', product, 'black'] };
    let prepared = false;
    const replacement: DrapeSource = { ...source, key: () => (prepared ? ['roads', product, 'black'] : undefined), paint: vi.fn() };
    const scene = { frame, tiles: [{ tier: 3, x: 2, y: 1, wanted: 3, priority: 1 }] };
    drape.work(100, frame, [original]);
    settleDrape(drape, scene, original);
    const baked = drape.stats.baked,
      layer = out.layer,
      capacity = drape.stats.capacity;
    expect(drape.work(100, frame, [replacement])).toBe(true);
    drawDrape(drape, scene);
    expect(out.layer).toBe(layer);
    prepared = true;
    Object.assign(frame, { dpr: 1, quality: 'light' });
    settleDrape(drape, scene, replacement);
    expect(drape.stats).toMatchObject({ baked, capacity, repainted: 0 });
    expect(out.layer).toBe(layer);
    expect(replacement.paint).not.toHaveBeenCalled();

    const recolour: DrapeSource = { ...replacement, key: () => ['roads', product, 'blue'] };
    settleDrape(drape, scene, recolour);
    expect(drape.stats.repainted).toBeGreaterThan(0);
    expect(drape.stats.invalidatedBy).toBe('roads');
    drape.dispose();
  });

  it('reclaims the unused overhead target before settling a tilted road patch on a coarse ancestor', () => {
    const { gl } = drapeGl();
    const ledger = gpuContext(gl).ledger;
    ledger.limit = 64 * 1024 ** 2;
    const overhead = ledger.charge({ owner: 'compositor:isolated-bounds', priority: 'required', bytes: 55 * 1024 ** 2 })!;
    const releaseFlatTargets = vi.fn(() => overhead.release());
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate: () => {}, releaseFlatTargets });
    const { frame } = requests(center, 2560, 1440, 1.5, 'full');
    const scene = { frame, tiles: [{ tier: 4, x: 7, y: 7, wanted: 4, priority: 1 }] };
    drape.work(100, frame, [source]);
    settleDrape(drape, scene, source);
    expect(releaseFlatTargets).toHaveBeenCalledOnce();
    expect(out.span).toBe(1);
    expect(ledger.stats().over).toBe(0);
    drape.dispose();
  });

  it('keeps visited tiles across alternating views while there is atlas room', () => {
    const { gl } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate: () => {} });
    const { frame } = requests(center, 1600, 1000, 1, 'full');
    const at = (start: number) => ({ frame, tiles: Array.from({ length: 6 }, (_, i) => ({ tier: 4, x: start + i, y: 1, wanted: 4, priority: i })) });
    const west = at(0),
      east = at(8);
    drape.work(100, frame, [source]);
    settleDrape(drape, west);
    settleDrape(drape, east);
    // The 5 coarse tiles, 12 wanted tiles, 4 tier-2 covers and 6 parents warmed for the next zoom out.
    const baked = drape.stats.baked;
    expect(baked).toBe(27);
    for (const scene of [west, east]) {
      drawDrape(drape, scene);
      drape.work(100, { ...frame, moving: true }, [source]);
      settleDrape(drape, scene);
    }
    expect(drape.stats.baked).toBe(baked);
    expect(drape.stats.repainted).toBe(0);
    drape.dispose();
  });

  it('keeps the tiles of the view just left when the other owners hold more than the context limit', () => {
    const { gl } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate: () => {} });
    const { frame } = requests(center, 1600, 1000, 1, 'full');
    const at = (start: number) => ({ frame, tiles: Array.from({ length: 24 }, (_, i) => ({ tier: 5, x: start + (i % 8), y: 1 + (i >> 3), wanted: 5, priority: i })) });
    const west = at(0),
      east = at(16);
    drape.work(100, frame, [source]);
    const { ledger } = gpuContext(gl);
    const filler = ledger.charge({ owner: 'ground:page', priority: 'required', bytes: ledger.limit })!;
    settleDrape(drape, west);
    settleDrape(drape, east);
    const { baked } = drape.stats;
    drawDrape(drape, west);
    settleDrape(drape, west);
    expect(drape.stats.baked).toBe(baked);
    expect(drape.stats.bytes).toBeLessThanOrEqual(192 * MiB);
    filler.release();
    drape.dispose();
  });

  it('B2 refines every deep river patch when only the extra layers fit the GPU budget', () => {
    const { gl, state } = drapeGl();
    gpuContext(gl).ledger.limit = 94 * MiB;
    const { frame } = requests({ ...center, scale: 8, pitch: 0.96 }, 2560, 1440, 1.5, 'full');
    const scene = { frame, tiles: Array.from({ length: 88 }, (_, i) => ({ tier: 8, x: 100 + (i % 11), y: 92 + Math.floor(i / 11), wanted: 8, priority: i })) };
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    drape.work(100, frame, [source]);
    settleDrape(drape, scene);
    expect(drawDrape(drape, scene)).toEqual(scene.tiles.map(() => 1));
    expect(drape.stats.pending).toBe(0);
    expect(drape.stats.full).toBe(0);
    expect(state.copyTexSubImage3D).not.toHaveBeenCalled();
    drape.dispose();
  });

  it('grows to the tiles a steep tilt needs even when the other owners left no optional room', () => {
    const { gl } = drapeGl();
    const ledger = gpuContext(gl).ledger;
    ledger.limit = 96 * MiB;
    const filler = ledger.charge({ owner: 'test:others', priority: 'required', bytes: 90 * MiB })!;
    const { frame } = requests({ ...center, scale: 8, pitch: 1.2 }, 2794, 1296, 1, 'full');
    const scene = { frame, tiles: Array.from({ length: 64 }, (_, i) => ({ tier: 8, x: 100 + (i % 8), y: 92 + Math.floor(i / 8), wanted: 8, priority: i })) };
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    drape.work(100, frame, [source]);
    settleDrape(drape, scene);
    // Every square shows its own tile: none is left on a cover or the coarse tiers at the edge of the view.
    expect(drawDrape(drape, scene)).toEqual(scene.tiles.map(() => 1));
    expect(drape.stats.capacity).toBeGreaterThanOrEqual(64 + 5);
    filler.release();
    drape.dispose();
  });

  it('B3 repaints every visible contour tile after a height revision with the same paint key', () => {
    const { gl } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    const { frame } = requests({ ...center, pitch: 0.83 }, 2560, 1440, 1.5, 'full');
    let revision = 0;
    const painted = new Set<number>();
    const contour: DrapeSource = {
      ...source,
      key: () => ['contours'],
      revision: () => revision,
      paint: ({ rect }) => {
        if (rect.maxX - rect.minX === MAP / 16) painted.add(rect.minX);
      },
    };
    const scene = { frame, tiles: Array.from({ length: 8 }, (_, x) => ({ tier: 4, x, y: 5, wanted: 4, priority: x })) };
    drape.work(100, frame, [contour]);
    settleDrape(drape, scene, contour);
    painted.clear();
    revision++;
    settleDrape(drape, scene, contour);
    expect([...painted].sort((a, b) => a - b)).toEqual(scene.tiles.map(t => (t.x * MAP) / 16));
    drape.dispose();
  });

  it('bakes the other tiles of a view while one waits for its source, then that one once ready', () => {
    const { gl } = drapeGl(),
      drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    const { frame } = requests(center, 2560, 1440, 1.5, 'full'),
      side = MAP / 16;
    const scene = { frame, tiles: [0, 1, 2].map(x => ({ tier: 4, x, y: 5, wanted: 4, priority: x })) };
    let blocked = true;
    const painted: number[] = [];
    // A town whose new plan is under way over tile 0 only (townLayer.ts drapeDeferred).
    const town: DrapeSource = {
      ...source,
      ready: ({ rect }) => !(blocked && rect.maxX - rect.minX === side && rect.minX === 0),
      paint: ({ rect }) => {
        if (rect.maxX - rect.minX === side) painted.push(rect.minX / side);
      },
    };
    drape.work(100, frame, [town]);
    for (let slice = 0; slice < 30; slice++) {
      drawDrape(drape, scene);
      drape.work(100, frame, [town]);
    }
    expect(painted).toEqual([1, 2]);
    expect(drape.work(100, frame, [town])).toBe(true);
    blocked = false;
    const later = performance.now() + 1000;
    const clock = vi.spyOn(performance, 'now').mockReturnValue(later);
    try {
      settleDrape(drape, scene, town);
    } finally {
      clock.mockRestore();
    }
    expect(painted).toEqual([1, 2, 0]);
    drape.dispose();
  });

  it('publishes the new field and garden and restores both on undo without repainting a neighbouring roof', () => {
    const { gl } = drapeGl(),
      drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    const { frame } = requests(center, 2560, 1440, 1.5, 'full'),
      side = MAP / 16;
    const scene = { frame, tiles: [0, 1, 7].map(x => ({ tier: 4, x, y: 5, wanted: 4, priority: x })) };
    let edit = 0,
      standing = true;
    const records = new Map<number, string[]>();
    const coverage = { revision: () => edit, covers: (x: number) => standing && x === 0 };
    const ink: DrapeSource = {
      ...source,
      key: () => ['field and garden'],
      revision: () => edit,
      coverage: [{ channel: 0, query: () => coverage }],
      contentChanges: () => [{ minX: side * 0.25, minY: 5.25 * side, maxX: 1.75 * side, maxY: 5.75 * side }],
      paint: ({ rect, coverage }) => {
        if (rect.maxX - rect.minX !== side) return;
        const x = rect.minX / side,
          seen = records.get(x) ?? [];
        seen.push(x === 0 ? (coverage ? 'woodland' : 'field') : x === 1 ? (standing ? 'garden' : 'roof shadow') : 'neighbouring roof');
        records.set(x, seen);
      },
    };
    drape.work(100, frame, [ink]);
    settleDrape(drape, scene, ink);
    for (const present of [false, true]) {
      standing = present;
      edit++;
      settleDrape(drape, scene, ink);
    }
    expect(records.get(0)).toEqual(['woodland', 'field', 'woodland']);
    expect(records.get(1)).toEqual(['garden', 'roof shadow', 'garden']);
    expect(records.get(7)).toEqual(['neighbouring roof']);
    drape.dispose();
  });

  it('B4 makes room for the second paper footprint after a tilted look filled the ledger, and invalidates both on edit', () => {
    const { gl } = drapeGl(),
      ledger = gpuContext(gl).ledger,
      gridBytes = (Math.ceil(80 * 1.15) + 4) * (Math.ceil(50 * 1.15) + 4) * 4;
    ledger.limit = 2 * gridBytes;
    const tilted = ledger.charge({ owner: 'ground:fine', priority: 'optional', bytes: gridBytes })!;
    const yieldPages = vi.fn(() => tilted.release()),
      cache = new DirectCache(gl, yieldPages),
      pass = vi.fn();
    const draw = (scale: number, key: string) => {
      expect(cache.draw({ width: 80, height: 50, mapSize: 2048, now: 0, worldToPixel: [scale, scale, -200, -200] }, null, [key], pass, true)).toBe(true);
      return cache.rendered;
    };
    expect(draw(0.85, 'town')).toBeGreaterThan(0);
    expect(yieldPages).not.toHaveBeenCalled();
    expect(draw(4, 'town')).toBeGreaterThan(0);
    expect(yieldPages.mock.calls).toEqual([[gridBytes]]);
    expect(draw(0.85, 'town')).toBe(0);
    expect(draw(4, 'town')).toBe(0);
    expect(draw(4, 'edited')).toBeGreaterThan(0);
    expect(draw(0.85, 'edited')).toBeGreaterThan(0);
    cache.dispose();
    expect(gpuContext(gl).ledger.used()).toBe(0);
  });

  it('B4 keeps both town zooms when their union exceeds the historical atlas target', () => {
    const { gl } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    const at = (tier: number, scale: number) => ({ frame: requests({ ...center, scale }, 2560, 1440, 1.5, 'full').frame, tiles: Array.from({ length: tier === 8 ? 128 : 80 }, (_, i) => ({ tier, x: i % 10, y: Math.floor(i / 10), wanted: tier, priority: i })) });
    const near = at(8, 4),
      far = at(6, 0.85);
    drape.work(100, near.frame, [source]);
    settleDrape(drape, near);
    settleDrape(drape, far);
    const baked = drape.stats.baked;
    for (const scene of [near, far, near]) {
      settleDrape(drape, scene);
      expect(drawDrape(drape, scene)).toEqual(scene.tiles.map(() => 1));
      expect(drape.stats.baked).toBe(baked);
    }
    drape.dispose();
  });

  it('grows from coarse coverage and keeps it through pan, tilt, demotion, resize and restore', () => {
    const { gl, state, lose } = drapeGl();
    let mapSize = MAP;
    const drape = new MapDrape(gl, { mapSize: () => mapSize, invalidate: () => {} });
    const broad = requests(center, 2560, 1440, 2, 'full');
    drape.work(100, broad.frame, [source]);
    expect(drape.stats.bytes).toBe(6 * MiB);
    settleDrape(drape, broad);
    expect(drape.stats.capacity).toBeGreaterThan(5);
    expect(drape.stats.pending).toBe(0);
    expect(state.copyTexSubImage3D).not.toHaveBeenCalled();
    expect(drape.tiles.pageCount()).toBeGreaterThan(1);

    const east = requests({ ...center, cx: 21000, yaw: 2.4 }, 1600, 1000, 2, 'full');
    const west = requests({ ...center, cx: 18000, yaw: 0, pitch: 0.96 }, 2560, 1440, 1, 'full');
    for (const scene of [east, west]) {
      drawDrape(drape, scene);
      drape.work(100, { ...scene.frame, moving: true }, [source]);
      settleDrape(drape, scene);
    }

    const fullBytes = drape.stats.bytes;
    const ledger = gpuContext(gl).ledger;
    const filler = ledger.charge({ owner: 'test:pressure', priority: 'required', bytes: 190 * MiB })!;
    ledger.limit = 192 * MiB;
    const moving = requests(center, 1600, 1000, 1, 'full');
    drawDrape(drape, moving);
    state.copyTexSubImage3D.mockClear();
    drape.work(100, { ...moving.frame, moving: true }, [source]);
    drape.work(100, moving.frame, [source]); // brief pause before reversing the wheel
    expect(drape.stats.bytes).toBe(fullBytes);
    expect(state.copyTexSubImage3D).not.toHaveBeenCalled();
    const light = requests(center, 1600, 1000, 2, 'light');
    const presented = drawDrape(drape, light),
      baked = drape.stats.baked;
    drape.work(100, { ...light.frame, moving: true }, [source]);
    expect(drape.stats.bytes).toBeLessThan(fullBytes);
    expect(state.copyTexSubImage3D).toHaveBeenCalled();
    expect(drawDrape(drape, light)).toEqual(presented);
    expect(drape.stats.baked).toBe(baked);
    filler.release();

    mapSize = MAP / 2;
    drape.work(100, light.frame, [source]);
    expect(drape.tiles.mapSize()).toBe(MAP / 2);
    expect(ledger.stats().owners['drape:layers'].bytes).toBe(drape.stats.bytes);
    for (let cycle = 0; cycle < 2; cycle++) {
      const deleted = state.deleteTexture.mock.calls.length;
      lose();
      drape.contextLost();
      expect(drape.tiles.pageCount()).toBe(0);
      expect(ledger.used()).toBe(0);
      expect(state.deleteTexture).toHaveBeenCalledTimes(deleted);
      drape.work(100, light.frame, [source]);
      expect(drape.tiles.resolve(8, 41, 5, 8, 0, out)).toBe(true);
    }
    drape.dispose();
    drape.dispose();
    expect(ledger.used()).toBe(0);
  });

  it('reaches the exact requested vector tile in every visible patch after a high-DPR zoom burst and its reversal', () => {
    const { gl } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate() {} });
    const sceneAt = (scale: number) => requests({ ...center, scale }, 2560, 1440, 1.5, 'full');
    drape.work(100, sceneAt(center.scale).frame, [source]);
    for (const scale of [center.scale, center.scale * 3.8, center.scale]) {
      const scene = sceneAt(scale);
      drawDrape(drape, scene);
      drape.work(100, { ...scene.frame, moving: true }, [source]);
      settleDrape(drape, scene);
      expect(drawDrape(drape, scene)).toEqual(scene.tiles.map(({ tier, wanted }) => 2 ** (wanted - tier)));
    }
    drape.dispose();
  });

  it('keeps the previous texture and charge when a larger framebuffer is incomplete', () => {
    const { gl, state } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate: () => {} });
    const scene = requests(center, 1600, 1000, 2, 'full');
    drape.work(100, scene.frame, [source]);
    const coarse = drape.tiles.page(0);
    state.checkFramebufferStatus.mockReturnValue(0x8cd6);
    let later = performance.now() + 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => later);
    try {
      let pending = true;
      for (let i = 0; i < 8 && pending; i++) {
        drawDrape(drape, scene);
        pending = drape.work(100, scene.frame, [source]);
        later += 1000;
      }
      expect(pending).toBe(false);
    } finally {
      clock.mockRestore();
    }
    expect(drape.tiles.page(0)).toBe(coarse);
    expect(drape.stats.bytes).toBe(6 * MiB);
    expect(gpuContext(gl).ledger.used()).toBe(6 * MiB);
    expect(drape.stats.withheld).toBeGreaterThan(0);
    expect(state.deleteTexture.mock.calls.length).toBeGreaterThan(0);
    expect(state.deleteTexture.mock.calls.length).toBeLessThanOrEqual(10);
    drape.dispose();
  });

  it('restores volume draw state when a grove draw throws', () => {
    const { gl, state, enabled } = drapeGl();
    const layer = new WorldGroveLayer(gl);
    const grove: GroveInstances = { light: true, blocks: [{ origin: [0, 0], bounds: [-1, -1, -1, 1, 1, 1], trunks: new Float32Array(12), lobes: new Float32Array(0) }] };
    const { frame } = requests(center, 1600, 1000, 1, 'full');
    frame.camera.target.fill(0);
    frame.camera.targetViewProjection.fill(0);
    layer.work(grove, Infinity);
    state.drawElementsInstanced.mockImplementationOnce(() => {
      expect(enabled.has(state.POLYGON_OFFSET_FILL)).toBe(true);
      throw new Error('injected grove draw failure');
    });
    const stats = { triangles: 0, drawCalls: 0 } as LiveLayerStats;
    expect(() => layer.draw(grove, frame, 1, 0, stats)).toThrow('injected grove draw failure');
    expect([...enabled]).toEqual([state.BLEND]);
    expect(state.depthFunc).toHaveBeenLastCalledWith(state.LESS);
    expect(state.depthMask).toHaveBeenLastCalledWith(true);
    expect(state.bindVertexArray).toHaveBeenLastCalledWith(null);
    expect(layer.draw(grove, frame, 1, 0, stats)).toBe(true);
    layer.clear();
  });
});

it('keeps charged terrain height storage until its replacement uploads, then releases it on loss and disposal', () => {
  const { gl, state, lose } = drapeGl();
  const tiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => MAP,
    finestTier: () => 0,
    revision: () => 0,
    begin() {},
    resolve: () => false,
    pageCount: () => 0,
    page: () => {
      throw new Error('No tile pages');
    },
  };
  const draped = new DrapedGround(gl, tiles);
  const previous = new TerrainHeights(new Float32Array(4), 2, MAP, 0, 1);
  const next = new TerrainHeights(new Float32Array(9), 3, MAP, 0, 1);
  const ledger = gpuContext(gl).ledger;
  expect(draped.prepare(previous)).toBe(true);
  expect(ledger.stats().owners['world:fields']).toMatchObject({ bytes: 20, count: 2 });
  state.texSubImage2D.mockImplementationOnce(() => {
    expect(ledger.stats().owners['world:fields']).toMatchObject({ bytes: 56, count: 3 });
    state.getError.mockReturnValueOnce(0x505);
  });
  expect(() => draped.prepare(next)).toThrow('Could not upload the terrain height grid');
  expect(draped.prepared(previous)).toBe(true);
  expect(draped.prepared(next)).toBe(false);
  expect(ledger.stats().owners['world:fields']).toMatchObject({ bytes: 20, peak: 56, count: 2 });
  expect(state.deleteTexture).toHaveBeenCalledTimes(1);

  expect(draped.prepare(next)).toBe(true);
  expect(draped.prepared(next)).toBe(true);
  expect(ledger.stats().owners['world:fields']).toMatchObject({ bytes: 40, count: 2 });
  expect(state.deleteTexture).toHaveBeenCalledTimes(2);
  lose();
  draped.contextLost();
  expect(ledger.used()).toBe(0);
  expect(draped.prepared(next)).toBe(false);
  expect(state.deleteTexture).toHaveBeenCalledTimes(2);
  expect(draped.prepare(undefined)).toBe(true);
  expect(ledger.stats().owners['world:fields']).toMatchObject({ bytes: 4, count: 1 });
  draped.dispose();
  draped.dispose();
  expect(ledger.used()).toBe(0);
});

it('draws the configured mesh relief and casts shadows at the natural terrain scale', () => {
  const { gl, state } = drapeGl();
  const tiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => MAP,
    finestTier: () => 0,
    revision: () => 0,
    begin() {},
    resolve: (_tier, _ix, _iy, _wanted, _priority, tile) => {
      Object.assign(tile, { page: 0, layer: 0, u0: 0, v0: 0, span: 1 });
      return true;
    },
    pageCount: () => 1,
    page: () => ({}),
  };
  const draped = new DrapedGround(gl, tiles);
  const heights = new TerrainHeights(new Float32Array(4).fill(20), 2, MAP, 0, 3);
  const { frame } = requests(center, 1600, 1000, 1, 'full');
  expect(draped.prepare(heights)).toBe(true);
  draped.draw(frame, heights, [1, 1, 1], undefined, false, { direction: [0, 0, 1], fill: [0, 0, 1], strength: 1, night: false, heightMin: -20, heightSpan: 100, exaggeration: 2 });
  expect(state.uniform4f).toHaveBeenCalledWith('uGrid', 2 / MAP, 2, 0, 3 * frame.camera.rise);
  expect(state.uniform3f).toHaveBeenCalledWith('uMaterialRelief', -20, 100, 1);
  draped.dispose();
});

it('drapes the whole map at maximum dezoom with the tiles its density needs, not the tier of its squares', () => {
  const { gl } = drapeGl();
  const finest = Math.ceil(Math.log2((MAX_SCALE * 2) / (TILE / MAP)) - 1e-9);
  const asked: { square: number; wanted: number }[] = [];
  const tiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => MAP,
    finestTier: () => finest,
    revision: () => 0,
    begin() {},
    resolve: (square, _ix, _iy, wanted, _priority, tile) => {
      asked.push({ square, wanted });
      Object.assign(tile, { page: 0, layer: 0, u0: 0, v0: 0, span: 1 });
      return true;
    },
    pageCount: () => 1,
    page: () => ({}),
  };
  const draped = new DrapedGround(gl, tiles);
  // 2560 x 1440 at DPR 2, zoomed out to the limit (view.ts clampView), at 45 degrees: the walk draws 16 squares of tier 2.
  const { frame } = requests({ cx: MAP / 2, cy: MAP / 2, scale: (0.8 * (1440 - 24)) / MAP, pitch: Math.PI / 4, yaw: 0.4 }, 2560, 1440, 2, 'full');
  expect(draped.prepare(undefined)).toBe(true);
  draped.draw(frame, undefined, [1, 1, 1]);
  expect(asked.every(({ square, wanted }) => wanted <= square)).toBe(true);
  // Their nearest quadrants need tier 3: drawn split with their own tiles rather than a tier-2 tile magnified twice.
  expect(Math.max(...asked.map(({ wanted }) => wanted))).toBe(3);
  expect(draped.stats.patches).toBeGreaterThan(16);
  draped.dispose();
});

it('draws a square the standing trees cover in part twice, crowned beyond their reach and crown-free within', () => {
  const { gl } = drapeGl();
  let bareLayer = -1;
  const tiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => MAP,
    finestTier: () => 0,
    revision: () => bareLayer,
    begin() {},
    resolve: (_tier, _ix, _iy, _wanted, _priority, tile) => {
      Object.assign(tile, { page: 0, layer: 0, u0: 0, v0: 0, span: 1, bareLayer, barePage: 0 });
      return true;
    },
    pageCount: () => 1,
    page: () => ({}),
    crownReach: () => 400,
  };
  const draped = new DrapedGround(gl, tiles);
  const { frame } = requests(center, 1600, 1000, 1, 'full');
  expect(draped.prepare(undefined)).toBe(true);
  draped.draw(frame, undefined, [1, 1, 1]);
  const whole = draped.stats.patches;
  bareLayer = 3;
  draped.draw(frame, undefined, [1, 1, 1]);
  expect(draped.stats.patches).toBe(2 * whole);
  draped.dispose();
});

it('draws all consecutive terrain fades on the same atlas pages in one instanced pass', () => {
  const { gl, state } = drapeGl();
  let source = { slot: 0 };
  const tiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => MAP,
    finestTier: () => 0,
    revision: () => source.slot,
    begin() {},
    resolve: (_tier, _ix, _iy, _wanted, _priority, out) => {
      Object.assign(out, { page: 0, layer: source.slot, source, u0: 0, v0: 0, span: 1 });
      return true;
    },
    hold: () => true,
    pageCount: () => 1,
    page: () => ({}),
  };
  const draped = new DrapedGround(gl, tiles);
  const { frame } = requests(center, 1600, 1000, 1, 'full');
  try {
    expect(draped.prepare(undefined)).toBe(true);
    draped.draw({ ...frame, moving: true, now: 0 }, undefined, [1, 1, 1]);
    state.drawElementsInstanced.mockClear();
    source = { slot: 1 };
    draped.draw({ ...frame, moving: true, now: 16 }, undefined, [1, 1, 1]);
    const { patches, drawCalls } = draped.stats;
    const fading = Math.min(MAX_SQUARE_FADES, patches, MAX_PATCHES - patches);
    expect(fading).toBeGreaterThan(1);
    expect(drawCalls).toBe(2);
    expect(state.drawElementsInstanced.mock.calls.map(call => call[4])).toEqual([patches, fading]);
    draped.draw({ ...frame, moving: false, now: 32 }, undefined, [1, 1, 1]);
    expect(draped.fading).toBe(fading);
    draped.draw({ ...frame, moving: false, now: 300 }, undefined, [1, 1, 1]);
    expect(draped.fading).toBe(0);
  } finally {
    draped.dispose();
  }
});

it('keeps the visible ground and ink through a four-tier tilted retreat until their separate replacements arrive', () => {
  const { gl, state } = drapeGl();
  const table = () => {
    const pyramid = new TilePyramid(1);
    pyramid.reset(16);
    const bake = (tier: number) => {
      const xy = Math.floor(2 ** tier / 2);
      const slot = pyramid.spare(tier, xy, xy);
      pyramid.baked(tier, xy, xy, slot);
      return slot;
    };
    const tiles: DrapeTiles = {
      tilePixels: TILE,
      mapSize: () => MAP,
      finestTier: () => 14,
      revision: () => pyramid.revision,
      begin: () => pyramid.begin(),
      resolve: pyramid.resolve.bind(pyramid),
      recent: pyramid.recent.bind(pyramid),
      pageCount: () => 1,
      page: () => ({}),
    };
    bake(0);
    return { tiles, bake, initial: bake(9) };
  };
  const ground = table(),
    ink = table();
  const draped = new DrapedGround(gl, ground.tiles);
  const draw = (scale: number, moving = false) => {
    const { frame } = requests({ cx: MAP / 2, cy: MAP / 2, scale, pitch: 0.1, yaw: 0 }, 1600, 1000, 1, 'full');
    draped.draw({ ...frame, now: 1000, moving, drape: ink.tiles }, undefined, [1, 1, 1]);
    expect(draped.stats.patches).toBeLessThanOrEqual(MAX_PATCHES);
    const data = state.bufferSubData.mock.calls.at(-1)![2] as Float32Array;
    return Array.from({ length: draped.stats.patches }, (_, i) => {
      const o = i * SQUARE_FLOATS;
      return { ground: data[o + 3], ink: data[o + 10], step: data[o + 11] + 1 };
    });
  };
  try {
    expect(draped.prepare(undefined)).toBe(true);
    expect(draw(6)).toContainEqual({ ground: ground.initial, ink: ink.initial, step: 1 });
    const retained = { ground: ground.initial, ink: ink.initial, step: 8 };
    expect(draw(0.375, true)).toContainEqual(retained);
    expect(draw(0.375)).toContainEqual(retained);
    const base = ground.bake(5);
    expect(draw(0.375)).toContainEqual({ ...retained, ground: base });
    const final = ink.bake(5);
    const settled = draw(0.375);
    expect(settled).toContainEqual({ ground: base, ink: final, step: 1 });
    expect(settled.some(row => row.ink === ink.initial || row.ground === ground.initial)).toBe(false);
  } finally {
    draped.dispose();
  }
});

it('keeps the terrain instance buffer when a tile revision leaves the selection unchanged', () => {
  const { gl } = drapeGl();
  let version = 0,
    layer = 0;
  const tiles: DrapeTiles = {
    tilePixels: TILE,
    mapSize: () => MAP,
    finestTier: () => 0,
    revision: () => version,
    begin() {},
    resolve: (_tier, _ix, _iy, _wanted, _priority, tile) => {
      Object.assign(tile, { page: 0, layer, u0: 0, v0: 0, span: 1 });
      return true;
    },
    pageCount: () => 1,
    page: () => ({}),
  };
  const draped = new DrapedGround(gl, tiles);
  const { frame } = requests(center, 1600, 1000, 1, 'full');
  expect(draped.prepare(undefined)).toBe(true);
  draped.draw(frame, undefined, [1, 1, 1]);
  expect(draped.stats.uploads).toBe(1);
  version++;
  draped.draw(frame, undefined, [1, 1, 1]);
  expect(draped.stats.uploads).toBe(1);
  version++;
  layer++;
  draped.draw(frame, undefined, [1, 1, 1]);
  expect(draped.stats.uploads).toBe(2);
  draped.dispose();
});

it.each(['buildings', 'trees', 'banks'] as const)('reports a %s draw failure after restoring the shared state', name => {
  const { gl, state, enabled, lose } = drapeGl();
  const heights = new TerrainHeights(new Float32Array(16).fill(20), 4, 2400, 0, 1);
  const view = { cx: 300, cy: 300, scale: 8, pitch: 0.6, yaw: 0 };
  const { frame: initial } = requests(view, 1000, 800, 1, 'full');
  const camera = createFrameCamera();
  frameCamera(camera, view, 1000, 800, 1000, 800, 1, heights);
  const frame: LiveFrame = { ...initial, camera, sceneSun: { direction: [0.5, 0, 0.87], fill: [0, 0, 1], strength: 1 } };
  const inputs: TreeInputs = {
    field: { x: 0, y: 0, width: 2400, n: 1, rgba: new Uint8Array([235, 110, 80, 255]), key: 'forest' },
    seed: 5,
    climate: { temperature: 10, precipitation: 900 },
    climateZone: 'temperate',
    renderV2: 1,
    zone: 1,
    season: 0.5,
    water: x => (name === 'banks' && Math.abs(x - 300) < 6 ? 1 : 0),
    height: () => 20,
  };
  const options = { terrain: () => heights, inputs: () => inputs, distance: () => 600, shown: () => true, invalidate() {} };
  const look = { frame: roofFrame({ palette: 'painted-map', mpp: 1 / view.scale, dpr: 1, diagnostic: 'none' }), item: () => undefined };
  const buildings = name === 'buildings' ? city3dBuildings(batch(sources(1)), { heightAt: () => 20 }) : undefined;
  const layer =
    name === 'buildings' ? createWorldBuildingsLayer(gl, { ...options, scene: () => buildings, look: () => look, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }) }) : name === 'trees' ? createWorldTreesLayer(gl, options) : createWorldBankPlantsLayer(gl, options);
  for (let i = 0; i < 10 && !layer.stats!().drawCalls; i++) {
    layer.draw({ ...frame, now: i });
    layer.work!(Infinity, frame);
  }
  expect(layer.stats!().drawCalls).toBeGreaterThan(0);
  const failure = new Error('injected volume draw failure');
  const throwDraw = () => {
    expect(enabled.has(state.POLYGON_OFFSET_FILL)).toBe(true);
    if (name === 'buildings') {
      expect(state.stencilMask).toHaveBeenLastCalledWith(0x80);
      expect(state.depthMask).toHaveBeenLastCalledWith(false);
    }
    throw failure;
  };
  if (name === 'buildings') {
    state.drawArrays.mockImplementationOnce(throwDraw);
    state.drawElements.mockImplementationOnce(throwDraw);
  } else state.drawElementsInstanced.mockImplementationOnce(throwDraw);
  layer.draw({ ...frame, now: 10 });
  expect(layer.failure?.()).toMatchObject({ stage: 'present', owner: name, generation: 0, cause: failure });
  expect(layer.ready(frame)).toBe(false);
  expect(layer.work!(Infinity, frame)).toBe(false);
  expect(layer.submittedWork?.()).toBe(false);
  expect([...enabled]).toEqual([state.BLEND]);
  expect(state.depthFunc).toHaveBeenLastCalledWith(state.LESS);
  expect(state.depthMask).toHaveBeenLastCalledWith(true);
  expect(state.stencilMask).toHaveBeenLastCalledWith(0xff);
  expect(state.polygonOffset).toHaveBeenLastCalledWith(0, 0);
  expect(state.bindVertexArray).toHaveBeenLastCalledWith(null);
  lose();
  layer.contextLost?.();
  expect(layer.failure?.()).toBeUndefined();
  layer.dispose();
});
