import { describe, expect, it, vi } from 'vitest';
import type { GroveInstances } from '../src/render/city3d/groveInstances';
import { gpuContext } from '../src/render/gpu/context';
import type { LiveFrame, LiveLayerStats } from '../src/render/live/contract';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import type { DrapeSource, DrapeTile } from '../src/render/world/contract';
import { drapeFootprintDepth, drapeLevels, drapeTier } from '../src/render/world/footprint';
import { WorldGroveLayer } from '../src/render/world/groveLayer';
import { DRAPE_COARSE_TIERS, MapDrape, drapeLayers } from '../src/render/world/mapDrape';
import { PatchList, lodEyeHeight, patchLevels, patchRatio, selectPatches, type PatchQuery } from '../src/render/world/patches';
import { MAX_SCALE, type View } from '../src/render/view';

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
  const tiles = Array.from({ length: list.count }, (_, i) => ({ tier: list.tier[i], x: list.ix[i], y: list.iy[i], wanted: drapeTier(camera.focal, drapeFootprintDepth(list.depth[i], lodEyeHeight(camera)), MAP, TILE, list.tier[i], finest), priority: list.centreOffset[i] }));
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
  it('resolves foreground water above the height-grid tier and spends fewer texels at the horizon', () => {
    expect(drapeLevels(1000, 100, MAP, TILE, 16)).toBeGreaterThan(patchLevels(256));
    expect(drapeFootprintDepth(100, 100)).toBe(100);
    expect(drapeFootprintDepth(400, 100)).toBe(800);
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
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    POLYGON_OFFSET_FILL: 0x8037,
    LESS: 0x0201,
    LEQUAL: 0x0203,
    TEXTURE_2D_ARRAY: 0x8c1a,
    canvas: { addEventListener: (_type: string, listener: () => void) => loss.push(listener) },
    getError: () => 0,
    getParameter: (key: number) => (key === 0x88ff ? 256 : key === 0x8d57 ? 4 : 2048),
    isContextLost: () => false,
    getExtension: () => null,
    getProgramParameter: () => true,
    getUniformLocation: () => ({}),
    createTexture: () => ({}),
    createFramebuffer: () => ({}),
    createProgram: () => ({}),
    createShader: () => ({}),
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    checkFramebufferStatus: vi.fn(() => 0x8cd5),
    texStorage3D: vi.fn(),
    deleteTexture: vi.fn(),
    copyTexSubImage3D: vi.fn(),
    bindVertexArray: vi.fn(),
    depthFunc: vi.fn(),
    depthMask: vi.fn(),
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

const source: DrapeSource = { revision: () => 0, ready: () => true, paint: () => undefined };
const out: DrapeTile = { page: 0, layer: 0, u0: 0, v0: 0, span: 0 };
const center: View = { cx: 20000, cy: 20000, scale: 1.5, pitch: (70 * Math.PI) / 180, yaw: 0.7 };
const MiB = 1048576;

function drawDrape(drape: MapDrape, scene: ReturnType<typeof requests>) {
  drape.tiles.begin();
  for (const { tier, x, y, wanted, priority } of scene.tiles) expect(drape.tiles.resolve(tier, x, y, wanted, priority, out)).toBe(true);
}

function settleDrape(drape: MapDrape, scene: ReturnType<typeof requests>) {
  let pending = true;
  for (let slice = 0; slice < 100 && pending; slice++) {
    drawDrape(drape, scene);
    pending = drape.work(100, scene.frame, [source]);
  }
  expect(pending).toBe(false);
  drawDrape(drape, scene);
}

describe('resident map drape', () => {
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
    expect(state.copyTexSubImage3D).toHaveBeenCalled();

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
    const light = requests(center, 1600, 1000, 2, 'light');
    drawDrape(drape, light);
    drape.work(100, { ...light.frame, moving: true }, [source]);
    expect(drape.stats.bytes).toBe(6 * MiB);
    expect(drape.stats.bytes).toBeLessThan(fullBytes);
    settleDrape(drape, light);
    expect(drape.stats.full).toBe(1);
    expect(drape.stats.pending).toBe(0);
    filler.release();

    mapSize = MAP / 2;
    drape.work(100, light.frame, [source]);
    expect(drape.tiles.mapSize()).toBe(MAP / 2);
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

  it('keeps the previous texture and charge when a larger framebuffer is incomplete', () => {
    const { gl, state } = drapeGl();
    const drape = new MapDrape(gl, { mapSize: () => MAP, invalidate: () => {} });
    const scene = requests(center, 1600, 1000, 2, 'full');
    drape.work(100, scene.frame, [source]);
    const coarse = drape.tiles.page(0);
    state.checkFramebufferStatus.mockReturnValue(0x8cd6);
    settleDrape(drape, scene);
    expect(drape.tiles.page(0)).toBe(coarse);
    expect(drape.stats.bytes).toBe(6 * MiB);
    expect(gpuContext(gl).ledger.used()).toBe(6 * MiB);
    expect(state.deleteTexture).toHaveBeenCalledTimes(2);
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
