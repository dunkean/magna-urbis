import { expect, it, vi } from 'vitest';
import { createOverlayLayer } from '../src/render/live/overlayLayer';
import { createLiveRasterizer } from '../src/render/gpu/liveRasterizer';
import type { LiveRasterizer } from '../src/render/gpu/contract';
import type { LiveFrame } from '../src/render/live/contract';
import { CartographyContext } from '../src/render/cartography/context';
import { LandRecording } from '../src/render/cartography/landRecording';
import { createMapRecording, hasRetainedInk, isLiveMapRecording } from '../src/render/cartography/mapRecording';
import { RecordingCanvas } from '../src/render/gpu/recorder';
import { drawVectorSteps } from '../src/render/cartography/vector';
import { applySeason, seasonPaint } from '../src/render/seasonPalette';
import { PALETTES } from '../src/render/styles';
import { fakeWorld } from '../scripts/fakeworld';
import { captureContext } from './render.compositorFixture';

vi.mock('../src/render/gpu/liveRasterizer', () => ({ createLiveRasterizer: vi.fn(), vectorSubmission: () => 0 }));

it('keeps water in the live drawing when separate contour geometry is unavailable', () => {
  const live = createMapRecording(20, 20, false).getContext('2d')!,
    separate = createMapRecording(20, 20, true).getContext('2d')!,
    capture = new RecordingCanvas(20, 20).getContext('2d')!;
  expect([live, separate, capture].map(isLiveMapRecording)).toEqual([true, true, false]);
  expect([live, separate, capture].map(hasRetainedInk)).toEqual([false, true, false]);
});

it('replays the same world drawing during a fling and on the terrain drape', () => {
  const canvas = createMapRecording(6000, 6000),
    ctx = canvas.getContext('2d')!;
  ctx.fillRect(0, 0, 6000, 6000);
  const list = canvas.finish();
  const record = vi.fn(function* () {
    yield;
    return { list, rebound: false };
  });
  const replayLive = vi.fn<LiveRasterizer['replayLive']>();
  const prepareSteps = vi.fn<LiveRasterizer['prepareSteps']>(function* () {
    yield;
  });
  const raster = { warm: () => true, prepareSteps, replayLive, bytes: () => 0, lastStats: () => ({ drawCalls: 1, triangles: 2, ms: 1 }), liveTally: () => ({ fan: 0, stroke: 0, sprite: 0, late: 0 }), dispose() {} } as unknown as LiveRasterizer;
  vi.mocked(createLiveRasterizer).mockReturnValue(raster);
  let content = 0,
    style = 'style';
  const gl = new Proxy({}, { get: () => vi.fn() }) as WebGL2RenderingContext;
  const layer = createOverlayLayer(gl, { size: 6000, active: () => true, key: light => `${style}:${light}`, drapeInputs: () => [style, content], contentRevision: () => content, contentChanges: () => undefined, record, invalidate() {}, now: () => 0 })!;
  const before = { gl, view: { cx: 3000, cy: 3000, scale: 2 }, camera: { tilted: false }, quality: 'light', width: 1000, height: 800, dpr: 1, worldToPixel: [2, 2, -5500, -5600], target: null, moving: false } as unknown as LiveFrame;
  expect(layer.work!(10, before)).toBe(false);
  expect(layer.ready(before)).toBe(true);
  expect(layer.requiresIsolation!(before)).toBe(false);
  const fling = { ...before, view: { cx: 4500, cy: 4200, scale: 0.3 }, worldToPixel: [0.3, 0.3, -850, -860] as const, moving: true };
  layer.work!(10, fling);
  layer.draw(fling);
  expect(replayLive.mock.lastCall![0][0]).toMatchObject({ list, post: [0.3, 0, 0, 0.3, -850, -860] });
  expect(record).toHaveBeenCalledOnce();
  expect(prepareSteps).toHaveBeenCalledOnce();
  content++;
  layer.work!(10, fling);
  expect(layer.ready(fling)).toBe(true);
  expect(record).toHaveBeenCalledTimes(2);
  const tile = { rect: { minX: 1200, minY: 4000, maxX: 1456, maxY: 4256 }, scale: 0.75, pixels: 256, step: 0, group: () => ({}), putGroup: vi.fn(), put: vi.fn() };
  expect(layer.drape!.ready(tile)).toBe(true);
  const drapeRevision = layer.drape!.revision!();
  layer.work!(10, { ...fling, moving: false, camera: { ...fling.camera, tilted: true } });
  expect(layer.drape!.revision!()).toBe(drapeRevision);
  expect(record).toHaveBeenCalledTimes(2);
  layer.drape!.paint(tile);
  expect(replayLive.mock.lastCall![0][0]).toMatchObject({ list, post: [1, 0, 0, 1, -1200, -4000], dpr: 4 / 3 });
  expect(tile.putGroup).toHaveBeenCalledWith(1);
  const cancel = vi.fn();
  prepareSteps.mockImplementationOnce(function* () {
    try {
      yield 'worker';
    } finally {
      cancel();
    }
  });
  style = 'other';
  expect(layer.work!(10, before)).toBe(true);
  style = 'style';
  expect(layer.work!(10, before)).toBe(false);
  expect(cancel).toHaveBeenCalledOnce();
  expect(layer.ready(before)).toBe(true);
  layer.dispose();
});

it('keeps the overlay after a failed candidate upload and retries on invalidate', () => {
  const { gl } = captureContext();
  const canvas = createMapRecording(100, 100),
    ctx = canvas.getContext('2d')!;
  ctx.fillRect(0, 0, 100, 100);
  const original = canvas.finish(),
    replacement = { ...original };
  let content = 0;
  const prepareSteps = vi.fn<LiveRasterizer['prepareSteps']>(function* () {}),
    replayLive = vi.fn<LiveRasterizer['replayLive']>();
  const raster = { warm: () => true, prepareSteps, replayLive, bytes: () => 0, lastStats: () => ({ drawCalls: 1, triangles: 2, ms: 1 }), liveTally: () => ({ fan: 0, stroke: 0, sprite: 0, late: 0 }), dispose() {} } as unknown as LiveRasterizer;
  vi.mocked(createLiveRasterizer).mockReturnValue(raster);
  const layer = createOverlayLayer(gl, {
    size: 100,
    active: () => true,
    key: () => 'style',
    drapeInputs: () => [content],
    contentRevision: () => content,
    contentChanges: () => undefined,
    *record() {
      return { list: content ? replacement : original, rebound: false };
    },
    invalidate() {},
    now: () => 0,
  })!;
  const frame = { gl, camera: { tilted: false }, width: 100, height: 100, quality: 'full', worldToPixel: [1, 1, 0, 0], dpr: 1, target: null, moving: false } as unknown as LiveFrame;
  expect(layer.work!(10, frame)).toBe(false);
  const committed = layer.drape!.key(0);
  content++;
  prepareSteps.mockImplementationOnce(function* () {
    throw new Error('test allocation refusal');
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect(layer.work!(10, frame)).toBe(false);
    expect(layer.work!(10, frame)).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(prepareSteps).toHaveBeenCalledTimes(2);
    expect(layer.ready(frame)).toBe(true);
    expect(layer.failure!()).toBeUndefined();
    expect(layer.drape!.key(0)).toEqual(committed);
    layer.draw(frame);
    expect(replayLive.mock.lastCall![0][0].list).toBe(original);
    layer.invalidate!();
    expect(layer.work!(10, frame)).toBe(false);
    expect(layer.drape!.key(0)).not.toEqual(committed);
    layer.draw(frame);
    expect(replayLive.mock.lastCall![0][0].list).toBe(replacement);
  } finally {
    warn.mockRestore();
    layer.dispose();
  }
});

it('reuses land-use paths without repainting the previous drawing as a new date prepares', () => {
  const w = fakeWorld({ mapSize: 1600, buildings: 0, streets: 0, landAreas: 0 });
  w.urban = undefined;
  w.roads = [];
  w.terrain.rivers = [];
  w.options.landuse = true;
  const poly = [
    { x: 200, y: 200 },
    { x: 800, y: 200 },
    { x: 800, y: 800 },
    { x: 200, y: 800 },
  ];
  w.landuse!.areas = [{ kind: 'field', poly, strips: [poly], stripAngle: 0.63 }];
  const palette = (date: number) => applySeason(PALETTES.parchment, seasonPaint(date, 'nordic'));
  let pal = palette(0.75);
  const c = new CartographyContext(createMapRecording(900, 700), w, 'parchment', { dpr: 1, palette: () => pal, createCanvas: () => null, terrain: () => ({ width: 64, height: 64 }) as CanvasImageSource });
  const retained = new LandRecording();
  const record = (scale: number) => {
    const canvas = createMapRecording(900, 700);
    for (const _ of drawVectorSteps(c, { cx: 500, cy: 500, scale }, canvas, 'map', undefined, retained)) {
      /* finish the band */
    }
    const list = canvas.finish();
    expect(list.unsupported).toBeUndefined();
    const field = list.ops.find(op => op.type === 'fill' && op.paint.kind === 'stripes');
    if (field?.type !== 'fill' || field.paint.kind !== 'stripes') throw new Error('Missing furrow recording');
    const backdrop = list.ops.find(op => op.type === 'sprites');
    if (backdrop?.type !== 'sprites') throw new Error('Missing backdrop');
    return { list, field, paint: field.paint, backdrop };
  };
  const fall = record(2),
    fallInk = [...fall.paint.rgba];
  pal = palette(0);
  const winter = record(2);
  expect(winter.list.ops).toHaveLength(fall.list.ops.length);
  expect(winter.field.paths).toBe(fall.field.paths);
  expect([...winter.paint.rgba]).not.toEqual(fallInk);
  expect([...fall.paint.rgba]).toEqual(fallInk);
  expect(winter.paint.slot?.css).toBe(pal.furrow);
  expect(winter.backdrop.source).not.toBe(fall.backdrop.source);
  expect(record(3).field).not.toBe(fall.field);
});
