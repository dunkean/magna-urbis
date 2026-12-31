import { describe, expect, it, vi } from 'vitest';
import { createLiveGroundLayer } from '../src/render/live/groundLayer';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, type LiveFrame, type MaterialGroundTiles } from '../src/render/live/contract';
import { FLAT_FAMILY } from '../src/render/ground/families/flat';
import type { AnyGroundBakeContext } from '../src/render/ground/module';
import type { MaterialConfiguration } from '../src/render/ground/source';
import type { MaterialRecipe } from '../src/render/style/spec';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { DEFAULT_TERRAIN_LIGHTING } from '../src/render/terrainLighting';
import { roofPlaneLight, roofSceneSun } from '../src/render/roofPlaneLight';
import { roofSnowShare } from '../src/render/roofSnow';
import { gpuContext } from '../src/render/gpu/context';
import { groundBaker } from '../src/render/ground/baker';
import { GroundStorageError } from '../src/render/ground/storage';
import { PREWARM_FAMILIES } from '../src/render/ground/registry';

const PREWARM_FAMILY = PREWARM_FAMILIES[0];
import { noteGenerationRun } from '../src/render/generationActivity';
import { MaterialTiles } from '../src/v2/display/materialTiles';

const NO_ERROR = 0,
  OUT_OF_MEMORY = 0x505,
  INVALID_FRAMEBUFFER_OPERATION = 0x506;
/** The WebGL2 constants the layer compares results with; every other constant is a distinct function object. */
const CONSTANTS: Record<string, number> = {
  NO_ERROR,
  FRAMEBUFFER_COMPLETE: 0x8cd5,
  ALREADY_SIGNALED: 0x911a,
  TIMEOUT_EXPIRED: 0x911b,
  CONDITION_SATISFIED: 0x911c,
  WAIT_FAILED: 0x911d,
  MAX_TEXTURE_SIZE: 0xd33,
  MAX_ARRAY_TEXTURE_LAYERS: 0x88ff,
  MAX_RENDERBUFFER_SIZE: 0x84e8,
  MAX_SAMPLES: 0x8d57,
};
const ROOT_SIDE = MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER;

interface Script {
  /** Exercise physical tree coverage with the mock's inexpensive flat bake. */
  forestSlope?: TerrainHeights;
  cutForest?: boolean;
  /** Program links: false makes every program fail, 'bake' only those after the layer's own (the family's). */
  links?: boolean | 'bake';
  /** Results of getError, in order; NO_ERROR once exhausted. */
  errors?: number[];
  /** GL_MAX_ARRAY_TEXTURE_LAYERS (2048 by default). */
  maxLayers?: number;
  /** The first getError after the next draw returns this (a bake that raised an error). */
  drawError?: number;
  /** The context is lost by the next read of the miniature's pixel-pack buffer. */
  loseOnRead?: boolean;
  /** clientWaitSync answer. */
  fence?: number;
}

/** A WebGL2 mock that records calls, with scripted errors, handles and fences, and a canvas whose loss can be fired. */
function fixture(script: Script = {}, material?: MaterialGroundTiles) {
  let programs = 0,
    drawn = false,
    lost = false;
  const listeners: (() => void)[] = [];
  const calls = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const answer = (name: PropertyKey) => {
    switch (name) {
      case 'getUniformLocation':
        return (_: unknown, uniform: string) => uniform;
      case 'getProgramParameter':
        return () => script.links === undefined || script.links === true || (script.links === 'bake' && programs++ === 0);
      case 'getError':
        return () => {
          if (!drawn || script.drawError === undefined) return script.errors?.shift() ?? NO_ERROR;
          const code = script.drawError;
          script.drawError = undefined;
          drawn = false;
          return code;
        };
      case 'getBufferSubData':
        return () => {
          if (script.loseOnRead) lost = true;
        };
      case 'drawArrays':
        return () => {
          drawn = script.drawError !== undefined;
        };
      case 'clientWaitSync':
        return () => script.fence ?? CONSTANTS.ALREADY_SIGNALED;
      case 'checkFramebufferStatus':
        return () => CONSTANTS.FRAMEBUFFER_COMPLETE;
      case 'getParameter':
        return (p: number) => (p === CONSTANTS.MAX_ARRAY_TEXTURE_LAYERS ? (script.maxLayers ?? 2048) : p === CONSTANTS.MAX_SAMPLES ? 4 : 16384);
      case 'isContextLost':
        return () => lost;
      case 'getExtension':
        return () => null;
      default:
        return () => ({});
    }
  };
  const get = (name: PropertyKey) => {
    let mock = calls.get(name);
    if (!mock) calls.set(name, (mock = vi.fn(answer(name))));
    return mock;
  };
  const canvas = { addEventListener: (type: string, listener: () => void) => type === 'webglcontextlost' && listeners.push(listener) };
  const gl = new Proxy({}, { get: (_, name) => (name === 'canvas' ? canvas : typeof name === 'string' && name in CONSTANTS ? CONSTANTS[name] : get(name)) }) as WebGL2RenderingContext;
  const frame: LiveFrame = {
    gl,
    view: { cx: 768, cy: 768, scale: 0.6 },
    worldToClip: new Float32Array(9),
    worldToPixel: [0.6, 0.6, -161, -161],
    camera: createFrameCamera(),
    drape: undefined,
    target: null,
    now: 0,
    moving: false,
    quality: 'full',
    cssW: 600,
    cssH: 600,
    dpr: 1,
    width: 600,
    height: 600,
    rect: { minX: 268, minY: 268, maxX: 1268, maxY: 1268 },
  };
  let revision = 1,
    heightMin = 5,
    mapSize = 1024;
  const sun = roofSceneSun(DEFAULT_TERRAIN_LIGHTING);
  const light = () => ({ ...sun, night: false, exaggeration: 2, heightMin, heightSpan: 300, mode: 'unlit' as const });
  const recipe: MaterialRecipe = script.forestSlope ? ({ schemaVersion: 1, kind: 'physical' } as MaterialRecipe) : { schemaVersion: 1, kind: 'flat', albedo: [0.4, 0.5, 0.6], height: 0 };
  const source = { height: { x: 0, y: 0, width: 1024, n: 4, data: new Float32Array(16) } };
  const contexts = new Map<number, AnyGroundBakeContext>();
  const context = () => contexts.get(revision) ?? contexts.set(revision, { recipe, source, configuration: { recipe, heightEncoding: { min: heightMin, span: 300 }, waterGeometryKey: '', riverRegime: false }, heightEncoding: { min: heightMin, span: 300 } }).get(revision)!;
  const rootBaked = vi.fn();
  const bakeFailed = vi.fn();
  const milestone = vi.fn();
  let family = FLAT_FAMILY;
  const renderer: MaterialGroundTiles = { contentRevision: () => revision, lighting: light, groundBake: () => ({ context: context(), family }), rootBaked, bakeFailed, milestone };
  const coverage = { revision: () => (script.cutForest ? 2 : 1), covers: () => !script.cutForest, coversPart: () => !!script.cutForest, reach: () => 300 };
  const layer = createLiveGroundLayer(gl, { renderer: () => material ?? renderer, mapSize: () => mapSize, paper: () => '#fff', terrain: () => script.forestSlope, treeCoverage: script.forestSlope ? () => coverage : undefined, invalidate: () => {} });
  // Without KHR_parallel_shader_compile (this mock) a family links one program per slice: two slices start and link the
  // Flat family's single pass and bake; a third polls the miniature copy.
  const work = (view = frame) => {
    layer.work!(100, view);
    layer.work!(100, view);
    return layer.work!(100, view);
  };
  /** Layers of the page the bakes drew into, in order (the baker attaches plane p of a tile at layer + p * stride). */
  const bakedLayers = () => get('framebufferTextureLayer').mock.calls.map(call => call[4]);
  const lose = () => {
    lost = true;
    listeners.forEach(listener => listener());
    layer.contextLost!();
    lost = false;
  };
  const change = (newEncoding = true) => {
    revision++;
    if (newEncoding) heightMin = revision * 5;
  };
  /** Another family baking the same planes. */
  const changeFamily = () => {
    family = { ...family, name: `${family.name}+` };
    change(false);
  };
  return { gl, get, frame, layer, work, rootBaked, bakeFailed, milestone, script, bakedLayers, lose, change, changeFamily, resize: (size: number) => (mapSize = size) };
}

describe('live material ground', () => {
  it('reuses the lit tiles after zooming away and back, but resolves them again under a new sun', () => {
    const material = new MaterialTiles({ invalidate: vi.fn(), failed: vi.fn(), milestone: vi.fn() });
    const { frame, layer, get } = fixture({}, material);
    const source = { height: { x: 0, y: 0, width: 1024, n: 4, data: new Float32Array(16) } };
    const configuration: MaterialConfiguration = { recipe: { schemaVersion: 1, kind: 'flat', albedo: [0.2, 0.3, 0.4], height: 0 }, heightEncoding: { min: 0, span: 300 }, waterGeometryKey: '', riverRegime: false };
    const light = { ...roofSceneSun(DEFAULT_TERRAIN_LIGHTING), exaggeration: 2, night: false, heightMin: 0, heightSpan: 300 };
    const resolves = () => get('uniform2f').mock.calls.filter(([name]) => name === 'uResolve').length;
    const settle = (scale: number) => {
      const view: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale }, worldToPixel: [scale, scale, 300 - 512 * scale, 300 - 512 * scale] };
      for (let i = 0; i < 20; i++) {
        layer.work(100, view);
        layer.draw(view);
      }
    };
    material.configure(source, configuration, light);
    settle(3.2);
    expect(resolves()).toBeGreaterThan(0);
    settle(0.2);
    const before = resolves();
    settle(3.2);
    expect(resolves()).toBe(before);
    material.configure(source, configuration, { ...light, strength: light.strength + 0.1 });
    settle(3.2);
    expect(resolves()).toBeGreaterThan(before);
    layer.dispose();
    material.dispose();
  });

  it.each(['unchanged', 'water', 'terrain', 'pinned overwrite', 'context loss'] as const)('returns from a direct look to the pinned overview after %s', change => {
    const milestone = vi.fn();
    const failed = vi.fn();
    const material = new MaterialTiles({ invalidate: vi.fn(), failed, milestone });
    const { frame, layer, lose } = fixture({}, material);
    const source = { height: { x: 0, y: 0, width: 1024, n: 4, data: new Float32Array(16) } };
    const encoding = { min: 0, span: 300 };
    const first: MaterialConfiguration = { recipe: { schemaVersion: 1, kind: 'flat', albedo: [0.2, 0.3, 0.4], height: 0 }, heightEncoding: encoding, waterGeometryKey: 'before', riverRegime: false };
    const direct: MaterialConfiguration = { ...first, recipe: { schemaVersion: 1, kind: 'flat', albedo: [0.8, 0.8, 0.8], height: 0 } };
    // The test GL has no Paper atlas pipeline. Use the same one-pass shader for both roots,
    // with distinct family objects so the direct bake still takes the incompatible-family path.
    const directFamily = { ...FLAT_FAMILY, name: 'direct-fixture' };
    const groundBake = material.groundBake.bind(material);
    vi.spyOn(material, 'groundBake').mockImplementation(() => {
      const bake = groundBake();
      return bake && bake.context.recipe === direct.recipe ? { ...bake, family: directFamily } : bake;
    });
    const lighting = { ...roofSceneSun(DEFAULT_TERRAIN_LIGHTING), exaggeration: 2, night: false, heightMin: 0, heightSpan: 300 };
    const view: LiveFrame = { ...frame, quality: 'light', view: { cx: 512, cy: 512, scale: 3.2 }, worldToPixel: [3.2, 3.2, 300 - 512 * 3.2, 300 - 512 * 3.2] };
    const settle = () => {
      for (let i = 0; i < 20; i++) {
        layer.work(100, view);
        layer.draw(view);
      }
    };
    material.configure(source, first, lighting);
    settle();
    const initialRevision = material.contentRevision();
    const baked = layer.stats!().baked;
    expect(layer.stats!()).toMatchObject({ tier: 2, tiles: 21, pending: 0, presentedRevision: initialRevision });

    material.configure(source, direct, lighting);
    layer.yieldTopView();
    for (let i = 0; i < 32; i++) {
      layer.work(100, undefined, true);
      if (layer.stats!().materialPending === 0) break;
    }
    expect(failed).not.toHaveBeenCalled();
    expect(layer.stats!().materialPending).toBe(0);
    expect(layer.stats!().tiles).toBe(1);
    if (change === 'pinned overwrite') settle();
    if (change === 'context loss') lose();
    const beforeReturn = layer.stats!().baked;

    const nextSource = change === 'terrain' ? { height: { ...source.height, data: new Float32Array(16).fill(1) } } : source;
    material.configure(nextSource, change === 'water' ? { ...first, waterGeometryKey: 'after' } : first, lighting);
    const revision = material.contentRevision();
    expect(revision).toBeGreaterThan(initialRevision);
    if (change === 'unchanged') {
      layer.work(100, view);
      layer.draw(view);
      expect(layer.stats!()).toMatchObject({ tier: 2, tiles: 21, pending: 0, presentedRevision: revision, baked });
      expect(milestone).toHaveBeenCalledWith(expect.objectContaining({ kind: 'root-presented', revision }));
    } else {
      settle();
      expect(layer.stats!()).toMatchObject({ pending: 0, presentedRevision: revision });
      expect(layer.stats!().baked).toBeGreaterThan(beforeReturn);
    }
    layer.dispose();
    material.dispose();
  });

  it('updates light without creating a material revision or changing shared raster geometry', () => {
    const invalidate = vi.fn();
    const producer = new MaterialTiles({ invalidate, failed: vi.fn(), milestone: vi.fn() });
    const data = new Float32Array(16);
    const source = { height: { x: 0, y: 0, width: 1024, n: 4, data } };
    const configuration = { recipe: { schemaVersion: 1, kind: 'flat', albedo: [0.2, 0.3, 0.4], height: 0 }, heightEncoding: { min: 0, span: 300 }, waterGeometryKey: '', riverRegime: false } as const;
    const light = { ...roofSceneSun(DEFAULT_TERRAIN_LIGHTING), exaggeration: 2, night: false, heightMin: 0, heightSpan: 300 };
    producer.configure(source, configuration, light);
    const revision = producer.contentRevision();
    producer.configure({ height: { ...source.height } }, configuration, { ...light, night: true });
    expect(producer.contentRevision()).toBe(revision);
    expect(producer.lighting().night).toBe(true);
    expect(invalidate).toHaveBeenCalledTimes(2);
    producer.dispose();
  });

  it('bakes the root on the GPU, copies its albedo for the miniature without a synchronous read, and rebuilds after context loss', () => {
    const { get, gl, frame, layer, work, rootBaked, lose } = fixture();
    expect(layer.ready(frame)).toBe(false);
    work();
    expect(layer.ready(frame)).toBe(true);
    // The root page holds the shown root and the candidate of the next revision, each with two mip levels below it.
    expect(get('texStorage3D').mock.calls[0].slice(1)).toEqual([3, expect.anything(), ROOT_SIDE, ROOT_SIDE, 6]);
    expect(gpuContext(gl).ledger.stats().owners['ground:root'].bytes).toBe((ROOT_SIDE ** 2 + (ROOT_SIDE / 2) ** 2 + (ROOT_SIDE / 4) ** 2) * 6 * 4);
    // Read into a pixel-pack buffer (offset 0), never into client memory in the slice that bakes.
    expect(get('readPixels').mock.calls[0][6]).toBe(0);
    expect(get('getBufferSubData')).toHaveBeenCalledTimes(1);
    expect(get('clientWaitSync').mock.calls[0].slice(1)).toEqual([0, 0]);
    expect(rootBaked).toHaveBeenCalledTimes(1);
    expect(rootBaked.mock.calls[0][0]).toBe(1);
    expect(rootBaked.mock.calls[0][2]).toBe(ROOT_SIDE);
    expect(get('texSubImage3D')).not.toHaveBeenCalled();
    layer.draw(frame);
    expect(layer.stats!().presentedRevision).toBe(1);

    lose();
    expect(gpuContext(gl).ledger.used()).toBe(0);
    expect(layer.ready(frame)).toBe(false);
    work();
    expect(layer.ready(frame)).toBe(true);
    expect(rootBaked).toHaveBeenCalledTimes(2);
  });

  it('replaces the root and its height encoding with the new revision, through the spare root slot', () => {
    const { get, frame, layer, work, change, bakedLayers, milestone } = fixture();
    work();
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ presentedRevision: 1, materialPending: 0 });
    // Slot 0 of the root page: planes at layers 0, 2, 4.
    expect(bakedLayers().slice(0, 3)).toEqual([0, 2, 4]);
    const before = bakedLayers().length;
    change();
    work();
    // Slot 1: the root on screen was not drawn over.
    expect(bakedLayers().slice(before, before + 3)).toEqual([1, 3, 5]);
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ presentedRevision: 2, materialPending: 0 });
    expect(
      get('uniform3f')
        .mock.calls.filter(call => call[0] === 'uMaterialRelief')
        .at(-1)
        ?.slice(1),
    ).toEqual([10, 300, 2]);
    expect(milestone.mock.calls.map(([event]) => [event.kind, event.revision])).toEqual([
      ['family-ready', 1],
      ['root-presented', 1],
      ['family-ready', 2],
      ['root-presented', 2],
    ]);
  });

  it('keeps visible tiles and nearby levels through a content update with the same material recipe', () => {
    const { frame, layer, work, change, changeFamily, get } = fixture();
    for (let i = 0; i < 10; i++) work();
    layer.draw(frame);
    const { triangles, tiles, baked } = layer.stats!();
    // The four tier-1 tiles of the view and the cover prefetched around it.
    expect(triangles).toBe(8);
    expect(tiles).toBeGreaterThan(5);
    const uploads = get('bufferData').mock.calls.length;
    change(false);
    // The budget fits the new root. Nearby resident tiles can stand in for the same look on the next pan or zoom.
    layer.work!(0, frame);
    layer.draw(frame);
    layer.work!(0, frame);
    expect(layer.stats!()).toMatchObject({ triangles, tiles, baked, presentedRevision: 2 });
    expect(layer.stats!().pending).toBeGreaterThan(0);
    work();
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ triangles, pending: 0 });
    expect(get('bufferData').mock.calls).toHaveLength(uploads);
    // Another family's planes do not light as this one's: none of its tiles stays.
    changeFamily();
    layer.work!(0, frame);
    expect(layer.stats!().tiles).toBe(1);
  });

  it('reports a family that cannot link instead of baking', () => {
    const { frame, layer, work, bakeFailed } = fixture({ links: 'bake' });
    work();
    expect(bakeFailed).toHaveBeenCalledTimes(1);
    expect(bakeFailed.mock.calls[0][0]).toMatchObject({ stage: 'link', owner: 'ground', revision: 1 });
    expect(layer.ready(frame)).toBe(false);
    expect(layer.stats!().materialFailed).toBe(1);
    expect(layer.failure!()).toBe(bakeFailed.mock.calls[0][0]);
  });

  it('routes a display program that does not link to the request instead of throwing', () => {
    const { frame, layer, work, bakeFailed, change } = fixture({ links: false });
    expect(() => work()).not.toThrow();
    expect(bakeFailed).toHaveBeenCalledTimes(1);
    expect(bakeFailed.mock.calls[0][0]).toMatchObject({ stage: 'program', revision: 1 });
    expect(layer.ready(frame)).toBe(false);
    change();
    work();
    expect(bakeFailed).toHaveBeenCalledTimes(2);
    expect(bakeFailed.mock.calls[1][0]).toMatchObject({ stage: 'program', revision: 2 });
  });

  it('reaches the request with the first-ever failure: a root page the device refuses', () => {
    const { frame, gl, get, layer, work, bakeFailed } = fixture({ maxLayers: 4 });
    work();
    expect(bakeFailed).toHaveBeenCalledTimes(1);
    expect(bakeFailed.mock.calls[0][0]).toMatchObject({ stage: 'allocate', owner: 'ground', revision: 1 });
    expect(layer.ready(frame)).toBe(false);
    expect(get('texStorage3D')).not.toHaveBeenCalled();
    expect(gpuContext(gl).ledger.stats().owners['ground:root'].bytes).toBe(0);
  });

  it('surfaces a persistent scratch failure on the first root once, without marking it ready', () => {
    const { frame, gl, layer, work, bakeFailed } = fixture();
    const spy = vi.spyOn(groundBaker(gl), 'bake').mockImplementation(() => {
      throw new GroundStorageError(gl, 'bake:scratch', 'incomplete');
    });
    try {
      work();
      work();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(bakeFailed).toHaveBeenCalledTimes(1);
      expect(bakeFailed.mock.calls[0][0]).toMatchObject({ stage: 'allocate', owner: 'bake:scratch', revision: 1 });
      expect(layer.ready(frame)).toBe(false);
    } finally {
      spy.mockRestore();
      layer.dispose();
    }
  });

  it('keeps the last good root when a replacement raises out-of-memory or an incomplete framebuffer, without throwing', () => {
    for (const code of [OUT_OF_MEMORY, INVALID_FRAMEBUFFER_OPERATION]) {
      const { frame, layer, work, change, bakeFailed, rootBaked, script, get } = fixture();
      work();
      layer.draw(frame);
      change();
      script.drawError = code;
      expect(() => work()).not.toThrow();
      expect(bakeFailed).toHaveBeenCalledTimes(1);
      expect(bakeFailed.mock.calls[0][0]).toMatchObject({ stage: 'bake', revision: 2, code });
      // Nothing of revision 2 became resident: the root of revision 1 is still drawn, with its own encoding.
      expect(layer.ready(frame)).toBe(true);
      layer.draw(frame);
      expect(layer.stats!()).toMatchObject({ presentedRevision: 1, materialPending: 1, materialFailed: 1 });
      expect(
        get('uniform3f')
          .mock.calls.filter(call => call[0] === 'uMaterialRelief')
          .at(-1)
          ?.slice(1, 3),
      ).toEqual([5, 300]);
      expect(rootBaked.mock.calls.map(call => call[0])).toEqual([1]);
    }
  });

  it('drops a late miniature copy of a replaced root and keeps polling without blocking the frame', () => {
    const { frame, layer, work, change, rootBaked, script } = fixture({ fence: CONSTANTS.TIMEOUT_EXPIRED });
    work();
    expect(layer.ready(frame)).toBe(true);
    expect(rootBaked).not.toHaveBeenCalled();
    // Pending copy work is not reported as pending tiles.
    layer.draw(frame);
    change();
    work();
    script.fence = CONSTANTS.ALREADY_SIGNALED;
    layer.work!(100, frame);
    expect(rootBaked.mock.calls.map(call => call[0])).toEqual([2]);
  });

  it('drops a copy in flight on context loss, and copies the new root after a map size change', () => {
    const { get, frame, layer, work, rootBaked, script, lose, resize } = fixture({ fence: CONSTANTS.TIMEOUT_EXPIRED });
    work();
    lose();
    script.fence = CONSTANTS.ALREADY_SIGNALED;
    work();
    // Only the copy of the restored context's root arrives; the lost one is never read.
    expect(get('getBufferSubData')).toHaveBeenCalledTimes(1);
    expect(rootBaked.mock.calls.map(call => call[0])).toEqual([1]);
    resize(2048);
    work();
    expect(layer.ready({ ...frame })).toBe(true);
    expect(rootBaked).toHaveBeenCalledTimes(2);
  });

  it('charges coarse pages and the pages its view needs as required coverage, and sheds only the other fine pages under pressure', () => {
    const { frame, gl, layer, work } = fixture();
    // A tier above the pinned cover, with more visible tiles than one fine page holds.
    const near: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale: 8 }, worldToPixel: [8, 8, -2596, -2596], cssW: 3000, cssH: 3000, width: 3000, height: 3000 };
    const ledger = gpuContext(gl).ledger,
      pages = () => ledger.stats().owners['ground:page']?.count ?? 0;
    ledger.limit = 1;
    for (let i = 0; i < 4; i++) work(near);
    const need = layer.stats!().viewPages;
    expect(need).toBeGreaterThan(1);
    expect(pages()).toBeGreaterThan(0);
    expect(pages()).toBeLessThanOrEqual(need);
    expect(ledger.stats().owners['ground:cover'].count).toBe(2);
    expect(layer.ready(near)).toBe(true);
    ledger.limit = 2 ** 40;
    for (let i = 0; i < 12; i++) work(near);
    expect(pages()).toBeGreaterThan(1);
    // Under pressure the pages past the view's need go, the draw shifting to retained pages first.
    ledger.limit = 1;
    layer.draw(near);
    for (let i = 0; i < 12; i++) {
      layer.work!(100, near);
      layer.draw(near);
    }
    expect(pages()).toBeLessThanOrEqual(need);
    const owners = ledger.stats().owners;
    expect(layer.stats!().bytes).toBe(owners['ground:root'].bytes + owners['ground:cover'].bytes + (owners['ground:page']?.bytes ?? 0));
  });

  it('B4 yields one inactive tilted page to an overhead paper grid and retains the other zoom tiles', () => {
    const { frame, gl, layer, work } = fixture();
    const scale = 8,
      centre = 512,
      size = 3000;
    const near: LiveFrame = { ...frame, view: { cx: centre, cy: centre, scale }, worldToPixel: [scale, scale, size / 2 - centre * scale, size / 2 - centre * scale], cssW: size, cssH: size, width: size, height: size };
    for (let i = 0; i < 16; i++) work(near);
    const camera = createFrameCamera();
    const view = { ...near.view, pitch: 0.75 };
    frameCamera(camera, view, size, size, size, size, 1);
    layer.draw({ ...near, camera, view });
    const ledger = gpuContext(gl).ledger,
      fine = () => ledger.stats().owners['ground:page']!;
    const before = fine().count;
    expect(before).toBeGreaterThan(1);
    layer.yieldTopView();
    expect(fine().count).toBe(before);
    ledger.limit = ledger.used();
    layer.yieldTopView(1);
    expect(fine().count).toBe(before - 1);
    expect(ledger.fits(1)).toBe(true);
    layer.dispose();
  });

  it('covers a tilt two tiers up before baking its finest tiles, so the foreground never waits on the root', () => {
    const flags = globalThis as { __muLayerDiagnostics?: boolean; __muGroundBakes?: { tier: number; ix: number; iy: number }[] };
    flags.__muLayerDiagnostics = true;
    try {
      const { frame, layer, work } = fixture();
      work(frame);
      const camera = createFrameCamera(),
        view = { cx: 512, cy: 512, scale: 8, pitch: 1 };
      frameCamera(camera, view, 600, 600, 600, 600, 1);
      const tilted: LiveFrame = { ...frame, camera, view };
      const bakes: NonNullable<typeof flags.__muGroundBakes> = [];
      flags.__muGroundBakes = bakes;
      for (let i = 0; i < 400 && (i < 2 || layer.stats!().pending); i++) {
        layer.draw(tilted);
        layer.work(100, tilted);
      }
      expect(layer.stats!().pending).toBe(0);
      const finest = Math.max(...bakes.map(bake => bake.tier));
      const first = bakes.findIndex(bake => bake.tier === finest);
      const { ix, iy } = bakes[first];
      expect(bakes.slice(0, first).some(bake => bake.tier === finest - 2 && bake.ix === ix >> 2 && bake.iy === iy >> 2)).toBe(true);
      layer.dispose();
    } finally {
      delete flags.__muLayerDiagnostics;
      delete flags.__muGroundBakes;
    }
  });

  it('keeps the resident forest floor through a multi-tier zoom before any new bake', () => {
    const heights = new TerrainHeights(new Float32Array(128 * 128).fill(20), 128, 1024, 0, 1);
    const { frame, layer, work, script } = fixture({ forestSlope: heights });
    const at = (scale: number, now: number): LiveFrame => {
      const camera = createFrameCamera(),
        view = { cx: 512, cy: 512, scale, pitch: 0.6 };
      frameCamera(camera, view, 600, 600, 600, 600, 1, heights);
      return { ...frame, camera, view, now };
    };
    try {
      const wide = at(1.5, 0);
      work(wide);
      for (let i = 0; i < 120; i++) {
        const f = { ...wide, now: 20 * i };
        layer.draw(f);
        if (!layer.work(100, f) && i > 4 && !layer.stats!().pending) break;
      }
      expect(layer.stats!().treeCovered).toBeGreaterThan(0);
      expect(layer.stats!().pending).toBe(0);
      const baked = layer.stats!().baked;
      // Only floor tiles were requested in this footprint. When the
      // radius crosses it the outside map can be a coarser ancestor.
      script.cutForest = true;
      layer.draw({ ...wide, now: 2900, moving: true });
      expect(layer.stats!().treeCovered).toBeGreaterThan(0);
      expect(layer.stats!().crownsUnderTrees).toBe(0);
      script.cutForest = false;
      for (const [i, scale] of [24, 12, 1.5, 18].entries()) {
        layer.draw({ ...at(scale, 3000 + 20 * i), moving: true });
        expect(layer.stats!().treeCovered).toBeGreaterThan(0);
        expect(layer.stats!().crownsUnderTrees).toBe(0);
        expect(layer.stats!().baked).toBe(baked);
      }
    } finally {
      layer.dispose();
    }
  });

  it.each([
    ['shared', 128],
    ['discrete', 128],
    ['discrete', 512],
  ] as const)('settles a steep forest walk without cycling through unusable ancestors (%s, %i controls)', (device, n) => {
    const heights = new TerrainHeights(
      Float32Array.from({ length: n * n }, (_, i) => 200 + 110 * Math.sin((Math.floor(i / n) * 0.18 * 128) / n)),
      n,
      4000,
      0,
      1.5,
    );
    const flags = globalThis as { __muLayerDiagnostics?: boolean };
    const diagnostics = flags.__muLayerDiagnostics;
    flags.__muLayerDiagnostics = true;
    const { frame, gl, layer, work, resize } = fixture({ forestSlope: heights });
    if (device === 'discrete') {
      vi.spyOn(gpuContext(gl), 'renderer').mockReturnValue('NVIDIA GeForce RTX 3090');
      gpuContext(gl).ledger.limit = 4 * 2 ** 30;
    }
    resize(4000);
    const camera = createFrameCamera(),
      view = { cx: 2200, cy: 1100, eye: 0, scale: 1.5, pitch: 1.19, yaw: 0.05 };
    frameCamera(camera, view, 1440, 900, 1440, 900, 1, heights);
    const tilted = { ...frame, camera, view, width: 1440, height: 900, cssW: 1440, cssH: 900 };
    try {
      work(tilted);
      for (let i = 0; i < 180; i++) {
        const f = { ...tilted, now: i * 20 };
        layer.draw(f);
        const more = layer.work(100, f);
        // A visible view can be sharp while spare pages are still being
        // filled with the other crown mode and the upcoming zoom-out.
        if (i > 4 && !more && !layer.stats!().pending) break;
      }
      const stats = layer.stats!();
      expect(stats.treeCovered).toBeGreaterThan(0);
      expect(stats.pending).toBe(0);
      expect(stats.withheld).toBe(0);
      // Once prefetch has finished, an idle view must stop baking.
      const baked = stats.baked;
      for (let i = 0; i < 8; i++) {
        const f = { ...tilted, now: 4000 + i * 20 };
        layer.draw(f);
        layer.work(100, f);
      }
      expect(layer.stats!().baked).toBe(baked);
      expect(layer.stats!().otherTier).toBe(0);
    } finally {
      flags.__muLayerDiagnostics = diagnostics;
      layer.dispose();
    }
  });

  it('B1 reprojects the displayed road patch through a four-tier zoom-out before new tiles can bake', () => {
    const { frame, layer, work, change, get } = fixture();
    const at = (scale: number): LiveFrame => ({ ...frame, now: 10_000, view: { cx: 512, cy: 512, scale }, worldToPixel: [scale, scale, 300 - 512 * scale, 300 - 512 * scale] });
    const near = at(24),
      far = at(1.5);
    for (let i = 0; i < 32; i++) work(near);
    layer.draw(near);
    const tierAtRoad = () => {
      const upload = get('bufferData')
        .mock.calls.filter(c => c[1] instanceof Float32Array && c[4] > 0)
        .at(-1)!;
      const data = upload[1] as Float32Array;
      let finest = -1;
      for (let i = 0; i < upload[4]; i += 10) if (data[i] <= 515 && data[i + 1] <= 515 && data[i + 2] > 515 && data[i + 3] > 515) finest = Math.max(finest, Math.round(Math.log2((1024 * (data[i + 6] - data[i + 4])) / (data[i + 2] - data[i]))));
      return finest;
    };
    const displayed = tierAtRoad();
    expect(displayed).toBeGreaterThanOrEqual(5);
    // Keep only the material revision's displayed patches. Its root is ready before the requested intermediate tiers.
    change(false);
    layer.work!(0, near);
    layer.draw({ ...far, now: 10_016, moving: true });
    expect(tierAtRoad()).toBe(displayed);
  });

  it('pins a complete tier 3 on a small full-quality map and prepares both zoom-out rings after visible work', () => {
    const { frame, gl, layer, work } = fixture();
    const close: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale: 20 }, worldToPixel: [20, 20, -9940, -9940] };
    const bake = vi.spyOn(groundBaker(gl), 'bake');
    for (let i = 0; i < 32; i++) work(close);
    const levels = bake.mock.calls.map(call => call[3].level);
    expect(levels.filter(level => level === 3)).toHaveLength(64);
    expect(levels).toContain(4);
    expect(levels).toContain(5);
    expect(gpuContext(gl).ledger.stats().owners['ground:wide-cover'].count).toBe(4);
    const covered: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale: 4 }, worldToPixel: [4, 4, -1748, -1748] };
    layer.draw(covered);
    expect(layer.stats!()).toMatchObject({ tier: 3, triangles: 8 });
    bake.mockRestore();
  });

  it.each(['budget', 'incomplete'] as const)('keeps the root and waits for a view change after a refinement scratch refusal (%s)', reason => {
    const { gl, frame, layer, work, bakeFailed } = fixture();
    work();
    const baker = groundBaker(gl),
      bake = baker.bake.bind(baker);
    const spy = vi.spyOn(baker, 'bake').mockImplementation((context, family, target, address) => {
      if (address.level > 0) throw new GroundStorageError(gl, 'bake:scratch', reason);
      bake(context, family, target, address);
    });
    const refined = () => spy.mock.calls.filter(call => call[3].level > 0).length;
    const near: LiveFrame = { ...frame, view: { ...frame.view, scale: 2.2 }, worldToPixel: [2.2, 2.2, -1389.6, -1389.6] };
    expect(layer.work!(100, near)).toBe(false);
    const asked = refined();
    expect(asked).toBe(1);
    expect(bakeFailed).not.toHaveBeenCalled();
    expect(layer.ready(near)).toBe(true);
    expect(layer.stats!()).toMatchObject({ scratchRefused: 1, pending: 0, materialFailed: 0 });
    // Same view, same room: no new attempt.
    layer.work!(100, near);
    expect(refined()).toBe(asked);
    const changed = { ...near, view: { ...near.view, cx: 700 } };
    const clock = vi.spyOn(performance, 'now');
    try {
      if (reason === 'incomplete') {
        for (let i = 1; i <= 8; i++) layer.work!(100, { ...near, moving: true, view: { ...near.view, scale: 2.2 + i / 10 } });
        layer.work!(100, changed);
        expect(refined()).toBe(asked);
        clock.mockReturnValue(performance.now() + 1000);
        layer.work!(100, near);
        expect(refined()).toBe(asked); // Time alone cannot restart a failed refinement.
      }
      layer.work!(100, changed);
      expect(refined()).toBe(asked + 1);
      layer.work!(100, { ...changed, exportBackground: false });
      expect(layer.stats!().pending).toBeGreaterThan(0);
      expect(layer.failure!()).toBeUndefined();
    } finally {
      clock.mockRestore();
      spy.mockRestore();
      layer.dispose();
    }
  });

  it('keeps other looks out of a two second wheel pause and resumes at rest', () => {
    const { gl, frame, layer, work } = fixture();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const end = noteGenerationRun();
    try {
      work();
      layer.draw({ ...frame, moving: true });
    } finally {
      end();
    }
    const warm = vi.spyOn(groundBaker(gl), 'warm');
    const otherStyle = () => warm.mock.calls.some(([family]) => family === PREWARM_FAMILY);
    try {
      clock.mockReturnValue(2100);
      work();
      expect(otherStyle()).toBe(false);
      clock.mockReturnValue(3200);
      for (let i = 0; i < 300 && !otherStyle(); i++) layer.work!(100, frame);
      expect(otherStyle()).toBe(true);
    } finally {
      clock.mockRestore();
      layer.dispose();
    }
  });

  it('links the default family early, holds its warm-up draws until the generation chain ends, then warms one per slice', () => {
    const { gl, frame, layer, work } = fixture();
    const chain = noteGenerationRun(),
      run = noteGenerationRun();
    work();
    const baker = groundBaker(gl);
    const link = vi.spyOn(baker, 'link'),
      warm = vi.spyOn(baker, 'warm');
    const prewarmed = () => warm.mock.calls.filter(([family]) => family === PREWARM_FAMILY).length;
    for (let i = 0; i < 300; i++) layer.work!(100, frame);
    expect(link.mock.calls.some(([family]) => family === PREWARM_FAMILY)).toBe(true);
    expect(baker.link(PREWARM_FAMILY!)).toBe('ready');
    expect(prewarmed()).toBe(0);
    // A run of the chain ended, the chain goes on: still held.
    run();
    layer.work!(100, frame);
    expect(prewarmed()).toBe(0);
    // The chain ended: the next slices at rest warm it, one pass each (nobody waits for that look, and a cold compile
    // can block the page for a second).
    chain();
    layer.work!(100, frame);
    expect(prewarmed()).toBe(1);
    for (let i = 0; i < 100; i++) layer.work!(100, frame);
    expect(baker.warm(PREWARM_FAMILY!)).toBe(true);
  });

  it('keeps the pages a full-quality view made when the frames turn light, the cap limiting growth only', () => {
    const { gl, frame, layer } = fixture();
    const ledger = gpuContext(gl).ledger;
    // Tier 4 over the whole map width: 128 tiles, eight pages.
    const big: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale: 8 }, worldToPixel: [8, 8, 0, -2048], cssW: 8192, cssH: 4096, width: 8192, height: 4096 };
    const pages = () => ledger.stats().owners['ground:page']?.count ?? 0;
    for (let i = 0; i < 30; i++) {
      layer.work!(100, big);
      layer.draw(big);
    }
    const full = pages();
    expect(full).toBeGreaterThan(5);
    for (let i = 0; i < 10; i++) {
      layer.work!(100, { ...big, quality: 'light' });
      layer.draw({ ...big, quality: 'light' });
    }
    expect(pages()).toBe(full);
  });

  it('converges under the context limit on a light demotion once the draw has moved to retained pages', () => {
    const { gl, frame, layer } = fixture();
    const ledger = gpuContext(gl).ledger,
      MIB = 1048576;
    // A large view at tier 4: several pages of tiles.
    const big: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale: 8 }, worldToPixel: [8, 8, -1536, -2656], cssW: 5120, cssH: 2880, width: 5120, height: 2880 };
    const pages = () => ledger.stats().owners['ground:page']?.count ?? 0;
    const settle = (view: LiveFrame, rounds: number) => {
      for (let i = 0; i < rounds; i++) {
        layer.work!(100, view);
        layer.draw(view);
      }
    };
    settle(big, 30);
    const full = pages(),
      fullTier = layer.stats!().tier;
    expect(full).toBeGreaterThanOrEqual(4);
    // Another owner holds what the light profile leaves; the ground must give its optional pages back.
    ledger.charge({ owner: 'compositor:isolated', priority: 'required', bytes: 200 * MIB });
    ledger.limit = 288 * MIB;
    const light: LiveFrame = { ...big, quality: 'light' };
    settle(light, 30);
    expect(ledger.used()).toBeLessThanOrEqual(ledger.limit);
    expect(pages()).toBe(0);
    expect(layer.stats!().tier).toBeLessThan(fullTier);
    expect(layer.ready(light)).toBe(true);
    // Stable: no page comes back while a whole one does not fit, nothing is baked again and again.
    const baked = layer.stats!().baked;
    settle(light, 20);
    expect(pages()).toBe(0);
    expect(layer.stats!().baked - baked).toBeLessThanOrEqual(8);
    // Room again: pages come back one at a time.
    ledger.limit = 2 ** 40;
    settle(big, 30);
    expect(pages()).toBeGreaterThan(1);
  });

  it('recovers silently from a context lost by the miniature readback', () => {
    const { frame, layer, work, rootBaked, bakeFailed, script, lose } = fixture();
    script.loseOnRead = true;
    work();
    expect(bakeFailed).not.toHaveBeenCalled();
    expect(rootBaked).not.toHaveBeenCalled();
    expect(layer.failure!()).toBeUndefined();
    script.loseOnRead = false;
    lose();
    work();
    expect(bakeFailed).not.toHaveBeenCalled();
    expect(layer.ready(frame)).toBe(true);
    expect(rootBaked.mock.calls.map(call => call[0])).toEqual([1]);
  });

  it('keeps the coarse tiers a zoom out falls back on while other tiles can make room', () => {
    (globalThis as { __muLayerDiagnostics?: boolean }).__muLayerDiagnostics = true;
    try {
      const { gl, frame, layer } = fixture();
      const at = (scale: number, cx = 512, cy = 512): LiveFrame => ({ ...frame, view: { cx, cy, scale }, worldToPixel: [scale, scale, 300 - cx * scale, 300 - cy * scale] });
      const settle = (view: LiveFrame, rounds = 6) => {
        for (let i = 0; i < rounds; i++) {
          layer.work!(100, view);
          layer.draw(view);
        }
      };
      // Four refinement pages (64 slots): tiers 1 and 2 are kept while other tiles can go.
      gpuContext(gl).ledger.limit = ROOT_SIDE * ROOT_SIDE * 6 * 4 + 4 * 536 * 536 * 48 * 4 + 4 * 1048576;
      const overview = at(0.6);
      settle(overview);
      expect(layer.stats!().otherTier).toBe(0);
      // Deep zooms at several places evict whatever is least recently drawn.
      for (const [cx, cy] of [
        [200, 200],
        [800, 300],
        [300, 800],
        [850, 850],
      ])
        settle(at(8, cx, cy), 8);
      // Back to the overview without any bake: its tiles are all still there.
      layer.draw(overview);
      expect(layer.stats!().tier).toBe(1);
      expect(layer.stats!().otherTier).toBe(0);
    } finally {
      delete (globalThis as { __muLayerDiagnostics?: boolean }).__muLayerDiagnostics;
    }
  });

  it('never leaves part of an oversized top view blank: past the instance limit it draws coarser', () => {
    const { frame, layer, work } = fixture();
    work();
    // 16000 px square at 20 px/m: tier 6 (16 m tiles), about 50 x 50 of them, more than one instance list holds.
    const huge: LiveFrame = { ...frame, view: { cx: 512, cy: 512, scale: 20 }, worldToPixel: [20, 20, 8000 - 512 * 20, 8000 - 512 * 20], cssW: 16000, cssH: 16000, width: 16000, height: 16000, exportBackground: true };
    layer.draw(huge);
    const { tier, triangles } = layer.stats!();
    expect(tier).toBeLessThan(6);
    // Every view tile of the tier drawn has an item: (16000 / 20 / 32)^2 = 25^2 tiles at tier 5.
    expect(triangles / 2).toBeGreaterThanOrEqual(25 * 25);
    expect(triangles / 2).toBeLessThanOrEqual(2048);
  });

  it('fills a wide full-quality view at its native tier when the ledger admits enough pages', () => {
    (globalThis as { __muLayerDiagnostics?: boolean }).__muLayerDiagnostics = true;
    try {
      const { frame, gl, layer, resize } = fixture();
      resize(6000);
      // 224 tiles, 14 pages: past the ground's share of the full profile's limit, within that of a 4 GiB one.
      gpuContext(gl).ledger.limit = 4 * 2 ** 30;
      const wide: LiveFrame = { ...frame, view: { cx: 3000, cy: 3000, scale: 0.36 }, worldToPixel: [0.72, 0.72, 840, -460], dpr: 2, cssW: 3000, cssH: 1700, width: 6000, height: 3400 };
      for (let i = 0; i < 64; i++) {
        layer.work!(100, wide);
        layer.draw(wide);
      }
      expect(layer.stats!()).toMatchObject({ tier: 4, pending: 0, otherTier: 0, triangles: 448 });
    } finally {
      delete (globalThis as { __muLayerDiagnostics?: boolean }).__muLayerDiagnostics;
    }
  });

  it('draws the rest tier during a zoom, bakes only the rounded tier, and fades detail in at rest; a pan bakes the view tier', () => {
    const { frame, layer, work } = fixture();
    const at = (cx: number, cy: number, scale: number, moving = false): LiveFrame => ({ ...frame, moving, view: { cx, cy, scale }, worldToPixel: [scale, scale, 300 - cx * scale, 300 - cy * scale] });
    work(at(800, 800, 17));
    // log2(18 / 0.5) = 5.17: the view draws tier 6 moving or not; a zoom bakes tier 5, which stands in as ancestors.
    const moving = at(200, 200, 18, true);
    layer.draw(moving);
    expect(layer.stats!().tier).toBe(6);
    const baked = layer.stats!().baked;
    work(moving);
    const missing = layer.stats!().pending;
    expect(missing).toBeGreaterThan(0);
    expect(layer.stats!().baked).toBeGreaterThan(baked);
    work(moving);
    layer.draw(moving);
    expect(layer.stats!()).toMatchObject({ tier: 6, pending: missing });
    // The whole map's coarse pyramid bakes first (groundLayer nextRequest): a second slice finishes the view.
    work(at(200, 200, 18));
    work(at(200, 200, 18));
    const now = performance.now() + 5;
    layer.draw({ ...at(200, 200, 18), now });
    expect(layer.stats!()).toMatchObject({ tier: 6, pending: 0 });
    expect(layer.stats!().fading).toBeGreaterThan(0);
    layer.draw({ ...at(200, 200, 18), now: now + 100 });
    expect(layer.stats!().fading).toBe(0);
    // A pan at that scale bakes tier 6 at once: nothing refines when it stops.
    work(at(500, 500, 18, true));
    work(at(500, 500, 18));
    layer.draw({ ...at(500, 500, 18), now: now + 200 });
    expect(layer.stats!()).toMatchObject({ tier: 6, pending: 0, fading: 0 });
  });

  it('shows resident ground immediately when alternating between two sharp zoom levels', () => {
    const { frame, layer, work } = fixture();
    const at = (scale: number): LiveFrame => ({ ...frame, view: { cx: 512, cy: 512, scale }, worldToPixel: [scale, scale, 300 - 512 * scale, 300 - 512 * scale] });
    const far = at(2.2);
    const near = at(17);
    for (let i = 0; i < 32; i++) work(far);
    for (let i = 0; i < 32; i++) work(near);
    const bakes = layer.stats!().baked;
    const now = performance.now() + 200;
    layer.draw({ ...near, now });
    expect(layer.stats!()).toMatchObject({ tier: 6, farItems: 0, fading: 0 });
    layer.draw({ ...far, now: now + 16, moving: true });
    expect(layer.stats!()).toMatchObject({ tier: 3, farItems: 0, fading: 0 });
    layer.draw({ ...near, now: now + 32, moving: true });
    expect(layer.stats!()).toMatchObject({ tier: 6, farItems: 0, fading: 0, baked: bakes });
  });

  it('reveals all four regional quarters together over the provisional ground at rest', () => {
    const { frame, layer } = fixture();
    for (let i = 0; i < 10 && !layer.ready(frame); i++) layer.work!(100, frame);
    // The first slice holds the root and at most three of its four quarters.
    expect(layer.stats!().tiles).toBeGreaterThan(1);
    expect(layer.stats!().tiles).toBeLessThan(5);
    const now = performance.now() + 500;
    layer.draw({ ...frame, now });
    expect(layer.stats!()).toMatchObject({ tier: 0, triangles: 2 });
    layer.work!(100, frame);
    layer.draw({ ...frame, now: now + 16 });
    expect(layer.stats!()).toMatchObject({ tier: 1, fading: 4 });
    layer.draw({ ...frame, now: now + 300 });
    expect(layer.stats!()).toMatchObject({ tier: 1, triangles: 8, fading: 0 });
  });

  it('keeps the same physical forest cover at region fit and one notch closer', () => {
    const { frame, layer, work } = fixture({ forestSlope: new TerrainHeights(new Float32Array(16), 4, 1024, 0, 1) });
    const at = (scale: number): LiveFrame => ({ ...frame, width: 1200, height: 900, view: { cx: 512, cy: 512, scale }, worldToPixel: [scale, scale, 600 - 512 * scale, 450 - 512 * scale] });
    for (let i = 0; i < 12; i++) work(at(0.82));
    const now = performance.now() + 500;
    layer.draw({ ...at(0.82), now });
    expect(layer.stats!()).toMatchObject({ tier: 2, triangles: 32, pending: 0 });
    layer.draw({ ...at(1.13), now: now + 16, moving: true });
    expect(layer.stats!()).toMatchObject({ tier: 2, fading: 0 });
  });

  it('keeps a complete cover in a town zoom and blends both ways without scheduling frames at rest', () => {
    const { frame, layer, work } = fixture({ forestSlope: new TerrainHeights(new Float32Array(16), 4, 1024, 0, 1) });
    const at = (scale: number): LiveFrame => ({ ...frame, width: 1200, height: 900, view: { cx: 512, cy: 512, scale }, worldToPixel: [scale, scale, 600 - 512 * scale, 450 - 512 * scale] });
    const now = performance.now() + 500;
    // Stop at the first complete level, before idle prefetch fills tier 3.
    for (let i = 0; i < 12 && (layer.stats!().tiles ?? 0) < 21; i++) work(at(1.7));
    layer.draw({ ...at(1.7), now });
    const rest = at(2.28);
    layer.draw({ ...rest, moving: true, now: now + 16 });
    expect(layer.stats!().tier).toBe(2);
    for (let i = 0; i < 18; i++) work(rest);
    layer.draw({ ...rest, now: now + 50 });
    expect(layer.stats!().tier).toBe(3);
    layer.draw({ ...rest, now: now + 500 });
    expect(layer.stats!().fading).toBe(0);
    const triangles = layer.stats!().triangles;
    layer.draw({ ...at(3.1), now: now + 516 });
    layer.draw({ ...rest, moving: true, now: now + 532 });
    expect(layer.stats!()).toMatchObject({ tier: 3, triangles, fading: 0 });
  });

  it('keeps the same regional ground during a small zoom-out even with finer cached tiles', () => {
    const { frame, layer, work } = fixture();
    for (let i = 0; i < 16; i++) work();
    const now = performance.now() + 500;
    layer.draw({ ...frame, now });
    const still = layer.stats!();
    expect(still.tiles).toBeGreaterThan(5);
    expect(still.triangles).toBe(8);
    const moving = { ...frame, view: { ...frame.view, scale: 0.59 }, worldToPixel: [0.59, 0.59, -153, -153] as LiveFrame['worldToPixel'], moving: true, now: now + 16 };
    layer.draw(moving);
    expect(layer.stats!()).toMatchObject({ tier: 1, triangles: 8, fading: 0 });
    layer.draw({ ...moving, moving: false, now: now + 32 });
    expect(layer.stats!()).toMatchObject({ tier: 1, triangles: 8, fading: 0 });
  });

  it('keeps the finer view tier a little past its boundary when zooming out, never when zooming in', () => {
    const { frame, layer, work } = fixture();
    const at = (scale: number): LiveFrame => ({ ...frame, view: { cx: 512, cy: 512, scale }, worldToPixel: [scale, scale, 300 - 512 * scale, 300 - 512 * scale] });
    const tierAt = (scale: number) => {
      layer.draw(at(scale));
      return layer.stats!().tier;
    };
    work(at(2.2));
    // log2(2.2 / 0.5) = 2.14: tier 3.
    expect(tierAt(2.2)).toBe(3);
    // 1.93: just under the boundary, tier 3 stays, through the gesture and after it; 1.58: past the hold, tier 2.
    layer.draw({ ...at(1.9), moving: true });
    expect(layer.stats!().tier).toBe(3);
    expect(tierAt(1.9)).toBe(3);
    expect(tierAt(1.5)).toBe(2);
    // Zooming in switches at the boundary itself.
    expect(tierAt(1.9)).toBe(2);
    expect(tierAt(2.1)).toBe(3);
  });

  it('moves roof highlights and slope snow when the scene sun turns', () => {
    const west = roofSceneSun({ ...DEFAULT_TERRAIN_LIGHTING, azimuth: 270, elevation: 25 });
    const east = roofSceneSun({ ...DEFAULT_TERRAIN_LIGHTING, azimuth: 90, elevation: 25 });
    const pan = [-0.6, 0, 0.8];
    const lit = roofPlaneLight(pan, west) - 1,
      shade = roofPlaneLight(pan, east) - 1;
    expect(lit).toBeGreaterThan(0);
    expect(shade).toBeLessThan(0);
    expect(roofSnowShare(pan, lit, 0.65, 'slate')).toBeLessThan(roofSnowShare(pan, shade, 0.65, 'slate'));
    expect(roofPlaneLight([0, 0, 1], west)).toBe(1);
    expect(roofPlaneLight(pan, { ...west, strength: 0 })).toBe(1);
  });
});
