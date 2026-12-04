import { expect, it, vi } from 'vitest';
import { fakeWorld, mockCanvas, MockPath2D } from '../scripts/fakeworld';
import { createCanvasRenderer, type CanvasLike } from '../src/render/canvas';
import { CartographyContext } from '../src/render/cartography/context';
import { markDatedDrawing } from '../src/render/gpu/recorder';
import { createMapRecording } from '../src/render/cartography/mapRecording';
import { drawTexture } from '../src/render/cartography/symbols';
import { createOverlayLayer, type OverlayHost } from '../src/render/live/overlayLayer';
import { PALETTES } from '../src/render/styles';
import { GpuResources, RECORDED_TOLERANCE } from '../src/render/gpu/resources';
import { SPRITE_STRIDE } from '../src/render/gpu/contract';
import type { DisplayList } from '../src/render/gpu/contract';
import type { BrushImages } from '../src/render/brushes';
import { CartographyProducts } from '../src/v2/display/cartographyProducts';
import { passKeys } from '../src/v2/passes/pass';
import { resolveStyle } from '../src/render/style/resolve';
import { presetComposition } from '../src/render/composition';
import { buildScene, type Scene } from '../src/render/scene';
import type { RoadLook } from '../src/render/composition';
import { setDisplayQualityPreference } from '../src/render/displayQuality';
import { forestLandPaint } from '../src/render/landuseForestTone';

vi.mock('../src/render/live/overlayLayer', () => ({ createOverlayLayer: vi.fn(() => ({ dispose() {} })) }));
const recordWorld = (host: OverlayHost) => {
  const record = host.record(false);
  let step = record.next();
  while (!step.done) step = record.next();
  return step.value;
};
function regionWorld() {
  const world = fakeWorld({ mapSize: 512, buildings: 0, streets: 0, landAreas: 0 });
  world.urban = undefined;
  world.terrain.rivers = [];
  world.options.landuse = true;
  world.roads = [
    {
      path: [
        { x: 10, y: 60 },
        { x: 240, y: 60 },
      ],
      kind: 'major',
      width: 5,
    },
  ];
  return world;
}
it('fills the light overlay forest and reuses each ownership-specific backdrop', () => {
  const world = regionWorld();
  world.roads = [];
  world.landuse!.areas.push({
    kind: 'forest',
    poly: [
      { x: 64, y: 64 },
      { x: 300, y: 64 },
      { x: 300, y: 300 },
      { x: 64, y: 300 },
    ],
  });
  const { canvas, log, reset } = mockCanvas(512, 512);
  const terrain = vi.fn((_world, _palette, _groundWoods: boolean) => null);
  let groundWoods = false;
  setDisplayQualityPreference('light');
  const overlay = createCanvasRenderer(canvas as CanvasLike, world, 'parchment', { raster: false, transparentBackground: true, Path2D: MockPath2D as unknown as new () => Path2D, terrain, groundTrees: () => groundWoods });
  try {
    const view = { cx: 256, cy: 256, scale: 1 };
    const forest = () => log.fills.filter(fill => fill.alpha === forestLandPaint(overlay.palette).alpha);
    overlay.draw(view, { stepwise: true });
    expect(forest()).toHaveLength(1);
    reset();
    groundWoods = true;
    overlay.draw(view, { stepwise: false });
    expect(forest()).toHaveLength(0);
    reset();
    groundWoods = false;
    overlay.draw(view, { stepwise: true });
    expect(forest()).toHaveLength(1);
    expect(terrain.mock.calls.map(([, , owned]) => owned)).toEqual([false, true]);
  } finally {
    overlay.dispose();
    setDisplayQualityPreference('auto');
  }
});
it('keeps the V2 overlay renderer and scene through a change of road colours', async () => {
  const scenes = new Map<string, Scene>();
  const get = (key: string, build: () => Scene) => {
    const held = scenes.get(key);
    if (held) return held;
    const scene = build();
    scenes.set(key, scene);
    return scene;
  };
  const resolve = (road: string) => resolveStyle({ style: 'parchment', composition: presetComposition('parchment'), colors: { road } }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
  const map = { world: regionWorld(), scene: { capabilities: { nativeCities: true }, revisions: { terrain: 1, names: 1 } }, resolved: resolve('#113355'), exportLayers: {}, shared: { cache: { get } }, stats: { cartographyUpdate: '' }, passes: { reset: vi.fn() } };
  vi.stubGlobal('document', { createElement: () => createMapRecording(256, 256) });
  try {
    const products = new CartographyProducts(map as never, { ground: { gpuActive: false }, water: { waterAboveLand: () => false, revision: 0 } } as never);
    await products.cartographyPass();
    const renderer = products.renderer!,
      scene = renderer.scene,
      overlay = products.overlay;
    expect(renderer.palette.roadFill).toBe('#113355');
    map.resolved = resolve('#aa4422');
    await products.cartographyPass();
    expect(products.renderer).toBe(renderer);
    expect(products.overlay).toBe(overlay);
    expect(renderer.scene).toBe(scene);
    expect(renderer.palette.roadFill).toBe('#aa4422');
    expect(map.stats.cartographyUpdate).toBe('retained');
    expect(scenes.size).toBe(1);
    products.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('keeps the retained map passes when only the fixed contour pigment changes', () => {
  const keys = (contour: string) => {
    const r = resolveStyle({ style: 'topographic', composition: presetComposition('topographic'), colors: { contour } }, { mapStyle: 'topographic' }, { nativeCities: true }, 'view2d');
    return passKeys({ r, material: JSON.stringify(r.stack.material), revisions: { terrain: 1, hydrology: 1, roads: 2, landuse: 3, settlements: 4, names: 5, cities: { town: 6 } }, layers: {}, effective: '', forestEffective: '', worldSig: '' });
  };
  expect(keys('#725028')).toEqual(keys('#995523'));
});
it('retains the unchanged roads when a world edit replaces one path', () => {
  const world = regionWorld();
  const farRoad = {
    ...world.roads![0],
    path: [
      { x: 310, y: 360 },
      { x: 485, y: 360 },
    ],
  };
  world.roads = [...world.roads!, farRoad];
  const second = { minX: 284, minY: 300, maxX: 508, maxY: 408 };
  const make = (source: typeof world) => {
    const draw = vi.fn();
    const renderer = createCanvasRenderer(createMapRecording(512, 512), source, 'parchment', {
      palette: () => PALETTES.parchment,
      transparentBackground: true,
      terrain: () => null,
      mask: { water: false },
      createCanvas: () => null,
      invalidate() {},
      semantic: { draw, look: () => 'roads', key: () => 'roads', arrivals: () => 0, provisional: () => 0 },
    });
    renderer.createLiveLayer({} as WebGL2RenderingContext);
    const host = vi.mocked(createOverlayLayer).mock.calls.at(-1)![1];
    return { renderer, record: () => recordWorld(host), draw };
  };
  const strokes = (list: DisplayList) => list.ops.flatMap(op => (op.type === 'stroke' ? op.paths : []));
  const points = (list: DisplayList) => strokes(list).map(path => path.geometry(1).points);
  const base = make(world);
  const old = base.record();
  const changed = {
    ...world,
    roads: [
      world.roads[0],
      {
        ...farRoad,
        path: [
          { x: 310, y: 358 },
          { x: 482, y: 391 },
        ],
      },
    ],
  };
  const nextScene = buildScene(changed, undefined, { mask: { water: false } });
  const reference = make(changed);
  try {
    expect(base.renderer.update(changed, { ...nextScene, dirty: [second] })).toBe(true);
    const updated = base.record();
    expect(updated.rebound).toBe(false);
    expect(points(updated.list)).not.toEqual(points(old.list));
    expect(points(updated.list)).toEqual(points(reference.record().list));
    expect(strokes(updated.list).some(path => strokes(old.list).includes(path))).toBe(true);
  } finally {
    base.renderer.dispose();
    reference.renderer.dispose();
  }
});
it('rebinds a world drawing to new road ink and retains its prepared paths', () => {
  const world = regionWorld(),
    palette = () => PALETTES.parchment;
  let roadLook: RoadLook = 'ink',
    emphasis = 1,
    materialColor: string | undefined;
  let dated = false;
  const draw = vi.fn((ctx: CanvasRenderingContext2D) => {
      if (dated) markDatedDrawing(ctx);
    }),
    sceneDeps = { draw, look: () => (dated ? 'dated' : 'roads'), key: () => (dated ? 'dated' : 'roads'), arrivals: () => 0, provisional: () => 0 };
  const renderer = createCanvasRenderer(createMapRecording(256, 256), world, 'parchment', {
    palette,
    transparentBackground: true,
    terrain: () => null,
    mask: { water: false },
    createCanvas: () => null,
    invalidate: () => {},
    semantic: sceneDeps,
    roadStyle: () => ({ look: roadLook, emphasis, night: false, colors: materialColor ? { road: materialColor } : undefined }),
  });
  renderer.createLiveLayer({} as WebGL2RenderingContext);
  const host = vi.mocked(createOverlayLayer).mock.calls.at(-1)![1];
  const record = () => {
    const { list } = recordWorld(host);
    expect(list?.unsupported).toBeUndefined();
    const op = list && [...list.ops].reverse().find(op => op.type === 'stroke' && op.paint.kind === 'color' && op.paint.slot);
    if (op?.type !== 'stroke' || op.paint.kind !== 'color') throw new Error('Missing slotted road stroke');
    return { paths: op.paths, widths: list!.ops.filter(op => op.type === 'stroke').map(op => op.width), paint: op.paint };
  };
  const first = record(),
    calls = draw.mock.calls.length,
    scene = renderer.scene;
  expect(calls).toBeGreaterThan(0);
  renderer.setLook({ palette, colors: { road: '#aabbcc' } });
  const second = record();
  expect(renderer.scene).toBe(scene);
  expect(draw).toHaveBeenCalledTimes(calls);
  expect(second.paths).toBe(first.paths);
  expect(second.paint.rgba).not.toEqual(first.paint.rgba);
  expect(second.paint.slot?.css).toBe('#aabbcc');
  roadLook = 'wash';
  const wash = record();
  expect(draw).toHaveBeenCalledTimes(calls + 1);
  expect(wash.widths).not.toEqual(second.widths);
  roadLook = 'ink';
  expect(record().paths).toBe(first.paths);
  expect(draw).toHaveBeenCalledTimes(calls + 1);
  dated = true;
  const datedBand = record();
  const before = draw.mock.calls.length;
  renderer.setLook({ palette, colors: { road: '#334455' } });
  const recoloured = record();
  expect(draw).toHaveBeenCalledTimes(before + 1);
  expect(recoloured.paths).toBe(datedBand.paths);
  expect(recoloured.paint.slot?.css).toBe('#334455');
  roadLook = 'rendered';
  materialColor = '#334455';
  const material = record();
  materialColor = '#229944';
  renderer.setLook({ palette, colors: { road: materialColor } });
  const changedBed = record();
  expect(changedBed.paint.slot?.css).toBe(materialColor);
  expect(changedBed.paths).toBe(material.paths);
  dated = false;
  // A material verge is a real bitmap even with an explicitly coloured bed.
  vi.stubGlobal('DOMMatrix', class {});
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return { createImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) }), putImageData() {} };
      }
    },
  );
  try {
    emphasis = 1.1;
    const textured = recordWorld(host),
      calls = draw.mock.calls.length;
    const verge = textured.list.ops.find(op => op.type === 'stroke' && op.paint.kind === 'pattern');
    expect(verge).toBeDefined();
    materialColor = '#bb7733';
    renderer.setLook({ palette, colors: { road: materialColor } });
    const rebound = recordWorld(host);
    expect(rebound.rebound).toBe(true);
    expect(draw).toHaveBeenCalledTimes(calls);
    expect(rebound.list.ops[textured.list.ops.indexOf(verge!)]).toBe(verge);
    expect(record().paint.slot?.css).toBe(materialColor);
    materialColor = undefined;
    renderer.setLook({ palette, colors: {} });
    expect(recordWorld(host).rebound).toBe(false);
    expect(draw).toHaveBeenCalledTimes(calls + 1);
  } finally {
    vi.unstubAllGlobals();
  }
  renderer.dispose();
});

it('rebinds the sampled field motif in the world drawing without touching its geometry', () => {
  vi.stubGlobal(
    'DOMMatrix',
    class {
      scale(a: number) {
        return { a, d: a };
      }
    },
  );
  try {
    // Trace the atlas sample, crop and destination of every native motif stamp. The tint uses a single RGBA texel.
    const createCanvas = (width: number, height: number) => {
      const tile = { width, height, sample: [120, 96, 80, 255], stamps: [] as number[][] };
      const ctx = {
        globalAlpha: 1,
        drawImage(image: typeof tile, ...args: number[]) {
          if (args.length === 8) tile.stamps.push([...image.sample, this.globalAlpha, ...args]);
        },
        getImageData: () => ({ data: new Uint8ClampedArray(tile.sample) }),
        putImageData(data: ImageData) {
          tile.sample = Array.from(data.data);
        },
      };
      return Object.assign(tile, { getContext: () => ctx });
    };
    const brushes = { terrain: {}, vegetation: {}, sources: {} } as BrushImages;
    const world = regionWorld();
    world.landuse!.areas = [
      {
        kind: 'field',
        poly: [
          { x: 5, y: 5 },
          { x: 180, y: 5 },
          { x: 180, y: 140 },
          { x: 5, y: 140 },
        ],
      },
    ];
    const palette = () => PALETTES.engraving;
    const make = (forest: string) => {
      const draw = vi.fn();
      const renderer = createCanvasRenderer(createMapRecording(256, 256), world, 'engraving', {
        palette,
        brushes,
        colors: { forest },
        transparentBackground: true,
        terrain: () => null,
        mask: { water: false },
        createCanvas: (w, h) => createCanvas(w, h) as unknown as CanvasLike,
        invalidate() {},
        semantic: { draw, look: () => '', key: () => '', arrivals: () => 0, provisional: () => 0 },
      });
      renderer.createLiveLayer({} as WebGL2RenderingContext);
      const host = vi.mocked(createOverlayLayer).mock.calls.at(-1)![1];
      return { renderer, draw, record: () => recordWorld(host) };
    };
    const first = make('#779944'),
      cold = first.record();
    const motif = (list: DisplayList) => {
      const op = list.ops.find(op => op.type === 'fill' && op.paint.kind === 'pattern');
      if (op?.type !== 'fill' || op.paint.kind !== 'pattern') throw Error('Missing field pattern');
      return { op, paint: op.paint, tile: op.paint.source as unknown as ReturnType<typeof createCanvas> };
    };
    const old = motif(cold.list),
      originalStamps = structuredClone(old.tile.stamps);
    expect(originalStamps.length).toBeGreaterThan(0);
    first.renderer.setLook({ palette, colors: { forest: '#bb1177' } });
    const replay = first.record(),
      changed = motif(replay.list);
    expect(first.draw).toHaveBeenCalledTimes(1);
    expect(replay.rebound).toBe(true);
    expect(replay.list.width).toBe(world.mapSize);
    expect(changed.op.paths).toBe(old.op.paths);
    expect(changed.op.clip).toBe(old.op.clip);
    expect(changed.paint.transform).toBe(old.paint.transform);
    expect(changed.paint.source).not.toBe(old.paint.source);
    expect(changed.tile.stamps).not.toEqual(originalStamps);
    expect(old.tile.stamps).toEqual(originalStamps);
    const reference = make('#bb1177'),
      fresh = reference.record();
    expect(changed.tile.stamps).toEqual(motif(fresh.list).tile.stamps);
    expect(replay.list.ops.map(op => op.type)).toEqual(fresh.list.ops.map(op => op.type));
    first.renderer.setLook({ palette, fullLanduse: () => false });
    const transferred = first.record();
    expect(transferred.rebound).toBe(false);
    expect(transferred.list.ops.some(op => op.type === 'fill' && op.paint.kind === 'pattern')).toBe(false);
    first.renderer.dispose();
    reference.renderer.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps terrain out of cartography without a bitmap provider', () => {
  const createCanvas = vi.fn(() => null);
  const context = new CartographyContext(createMapRecording(512, 256), regionWorld(), 'parchment', { createCanvas });
  expect(context.getTerrain()).toBeNull();
  expect(createCanvas).not.toHaveBeenCalled();
});

it('reuses y-sorted world-space pen instances across pan, zoom and pigment changes, including GPU uploads', () => {
  const world = regionWorld();
  world.landuse!.areas = [
    {
      kind: 'meadow',
      poly: [
        { x: 2, y: 2 },
        { x: 255, y: 2 },
        { x: 255, y: 124 },
        { x: 2, y: 124 },
      ],
    },
  ];
  const createCanvas = (width: number, height: number) => ({ width, height, getContext: () => ({ createImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData() {} }) }) as unknown as CanvasLike;
  let pal = PALETTES.parchment;
  const c = new CartographyContext(createMapRecording(512, 256), world, 'parchment', { palette: () => pal, createCanvas });
  const layer = c.scene.textures.find(t => t.kind === 'meadow')!,
    rect = { minX: 0, minY: 0, maxX: 256, maxY: 128 };
  const record = (scale: number, tx: number) => {
    c.syncPalette();
    const target = createMapRecording(512, 256),
      ctx = target.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, tx, 0);
    drawTexture(c, ctx, layer, rect, 3, w => w);
    const list = target.finish();
    expect(list.unsupported).toBeUndefined();
    return list.ops.filter(op => op.type === 'sprites');
  };
  const a = record(1, 0);
  pal = { ...pal, grass: '#ff00ff' };
  const b = record(2, -32);
  // One 512 m pen block covers the 253 m meadow: its heath and gorse, then its grass tufts (the 3D grass stands those).
  expect(a).toHaveLength(2);
  expect(b).toHaveLength(2);
  const gl = { createBuffer: () => ({}), bindBuffer: vi.fn(), bufferData: vi.fn() };
  const gpu = new GpuResources(gl as unknown as WebGL2RenderingContext, RECORDED_TOLERANCE);
  a.forEach((op, i) => {
    expect(op.count).toBeGreaterThan(0);
    expect(op.clip?.path).toBe(b[i].clip?.path);
    expect(b[i].instances).toBe(op.instances);
    expect(b[i].source).toBe(op.source);
    expect(b[i].transform).toEqual([2, 0, 0, 2, -32, 0]);
    expect(b[i].tint?.[0].css).not.toBe(op.tint?.[0].css);
    let last = -Infinity;
    for (let j = 0; j < op.instances.length; j += SPRITE_STRIDE) {
      // Quads cut at the block edge no longer carry their mark's centre; only whole (square) quads show the sort key.
      if (op.instances[j + 6] !== op.instances[j + 7]) continue;
      const y = op.instances[j + 5] + op.instances[j + 7] / 2;
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
    gpu.uploadSprites(op);
    gpu.uploadSprites(b[i]);
  });
  expect(gl.bufferData).toHaveBeenCalledTimes(2);
});
