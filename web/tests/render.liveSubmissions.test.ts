import { expect, it, vi } from 'vitest';
import type { LiveFrame, LiveTextPlacement } from '../src/render/live/contract';
import { createStampLayer } from '../src/render/live/stampLayer';
import { STAMP_HEADER, STAMP_STRIDE } from '../src/render/live/stampProducts';
import { createLiveTextLayer } from '../src/render/live/textLayer';
import type { WaterInk } from '../src/render/live/waterInk';
import { createWaterLayer } from '../src/render/live/waterLayer';
import { PALETTES } from '../src/render/styles';
import { captureContext } from './render.compositorFixture';

vi.mock('../src/render/fantasyBrushAssets', () => ({ fantasyLibraries: { 'fantasy-ink': { frames: [] } } }));

const view = { cx: 0, cy: 0, scale: 1 };
const frameFor = (gl: WebGL2RenderingContext) => ({ gl, camera: { tilted: false }, view, dpr: 1, moving: false }) as LiveFrame;

it('marks water compiles and uploads while leaving polls and empty lists free of group work', () => {
  const { gl, calls } = captureContext();
  const parallel = { COMPLETION_STATUS_KHR: -1 };
  let linked = false;
  calls.getExtension.mockReturnValue(parallel);
  calls.getProgramParameter.mockImplementation((_program, key) => key === gl.LINK_STATUS || (key === parallel.COMPLETION_STATUS_KHR && linked));
  let ink: WaterInk = { paint() {} };
  const layer = createWaterLayer(
    gl,
    () => ink,
    () => {},
  )!;
  const frame = frameFor(gl);
  expect(layer.work!(10, frame)).toBe(true);
  expect(layer.submittedWork!()).toBe(true);
  expect(layer.work!(10, frame)).toBe(true);
  expect(layer.submittedWork!()).toBe(false);

  linked = true;
  expect(layer.work!(10, frame)).toBe(false);
  expect(layer.ready(frame)).toBe(true);
  expect(layer.submittedWork!()).toBe(false);
  expect(layer.contributes!(frame)).toBe(false);

  ink = { paint: ctx => ctx.fillRect(0, 0, 1, 1) };
  expect(layer.work!(100, frame)).toBe(false);
  expect(layer.submittedWork!()).toBe(true);
  expect(layer.contributes!(frame)).toBe(true);
  expect(layer.work!(10, frame)).toBe(false);
  expect(layer.submittedWork!()).toBe(false);
  const zoomed = { ...frame, dpr: 2, view: { cx: 300, cy: -200, scale: 8 } };
  expect(layer.work!(10, zoomed)).toBe(false);
  expect(layer.ready(zoomed)).toBe(true);
  expect(layer.submittedWork!()).toBe(false);
  layer.dispose();
});

it('draws the committed water through a gesture and an incomplete replacement upload', () => {
  const { gl, calls } = captureContext();
  const parallel = { COMPLETION_STATUS_KHR: -1 };
  calls.getExtension.mockReturnValue(parallel);
  calls.getProgramParameter.mockImplementation((_program, key) => key === gl.LINK_STATUS || key === parallel.COMPLETION_STATUS_KHR);
  const original: WaterInk = { paint: ctx => ctx.fillRect(0, 0, 24, 24) },
    replacement: WaterInk = {
      paint(ctx) {
        ctx.fillRect(16, 16, 24, 24);
        ctx.fillStyle = '#008080';
        ctx.fillRect(30, 30, 24, 24);
      },
    };
  let ink: WaterInk | undefined = original;
  const layer = createWaterLayer(gl, () => ink, vi.fn())!;
  const frame: LiveFrame = { ...frameFor(gl), width: 64, height: 64, worldToPixel: [1, 1, 0, 0], target: null };
  const tile = { rect: { minX: 0, minY: 0, maxX: 64, maxY: 64 }, scale: 1, pixels: 64, step: 0, group: () => ({}), putGroup: vi.fn(), put: vi.fn() };
  expect(layer.work!(10, frame)).toBe(false);
  expect(layer.drape!.key(0)).toEqual(['water', original]);

  ink = replacement;
  const moving = { ...frame, moving: true };
  // A replacement now prepares in moving slices too; a zero budget leaves its upload incomplete mid-gesture.
  expect(layer.work!(0, moving)).toBe(true);
  expect(layer.ready(moving)).toBe(true);
  expect(layer.contributes!(moving)).toBe(true);
  layer.draw(moving);
  const shownDraws = layer.stats!().drawCalls;
  expect(shownDraws).toBeGreaterThan(0);
  expect(layer.work!(0, frame)).toBe(true);
  expect(layer.drape!.key(0)).toBeUndefined();
  expect(layer.drape!.ready(tile)).toBe(false);
  layer.draw(frame);
  expect(layer.stats!().drawCalls).toBe(shownDraws);

  expect(layer.work!(10, frame)).toBe(false);
  expect(layer.drape!.key(0)).toEqual(['water', replacement]);
  expect(layer.drape!.ready(tile)).toBe(true);
  layer.draw(frame);
  expect(layer.stats!().drawCalls).toBeGreaterThan(shownDraws);
  layer.drape!.paint(tile);
  expect(tile.putGroup).toHaveBeenCalledWith(1);
  ink = undefined;
  expect(layer.work!(10, frame)).toBe(false);
  expect(layer.ready(frame)).toBe(true);
  expect(layer.contributes!(frame)).toBe(false);
  layer.dispose();
});

it('marks a stamp storage command even when work throws after the asset wait', async () => {
  const { gl, calls } = captureContext();
  let atlasArrived = () => {};
  const layer = createStampLayer(gl, () => atlasArrived());
  layer.setContent({ atlas: 'ink', plan: new Float32Array(STAMP_HEADER + STAMP_STRIDE), size: 1 });
  const ready = new Promise<void>(resolve => {
    atlasArrived = resolve;
  });
  expect(layer.work!(10, undefined)).toBe(false);
  expect(layer.submittedWork!()).toBe(false);
  await ready;
  calls.texStorage3D.mockImplementationOnce(() => {
    throw new Error('partial atlas storage');
  });
  expect(() => layer.work!(10, undefined)).toThrow('partial atlas storage');
  expect(layer.submittedWork!()).toBe(true);
  layer.setContent(undefined);
  expect(layer.work!(10, undefined)).toBe(false);
  expect(layer.submittedWork!()).toBe(false);
  layer.dispose();
});

it('marks a text compile even when preparation ends in the same slice', () => {
  const { gl } = captureContext();
  const placement: LiveTextPlacement = { placed: [], view, w: 8, h: 8, palette: PALETTES.parchment, family: 'serif', revision: 1 };
  const layer = createLiveTextLayer(gl, { placement: () => placement, terrain: () => undefined, invalidate() {} });
  const frame = frameFor(gl);
  expect(layer.work!(100, frame)).toBe(false);
  expect(layer.submittedWork!()).toBe(true);
  expect(layer.work!(10, frame)).toBe(false);
  expect(layer.submittedWork!()).toBe(false);
  layer.dispose();
});
