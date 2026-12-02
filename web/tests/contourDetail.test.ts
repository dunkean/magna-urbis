import { expect, it, vi } from 'vitest';
import { contourDetailCovers, contourDetailRect } from '../src/render/contourDetail';
import { gpuContext } from '../src/render/gpu/context';
import { createContourInk } from '../src/render/live/contourInk';
import type { LiveFrame } from '../src/render/live/contract';
import { captureContext } from './render.compositorFixture';

const view = { minX: 100, minY: 200, maxX: 450, maxY: 425 };

it('covers the viewport at device resolution, with space for a same-scale pan and a bounded target', () => {
  const patch = contourDetailRect(view, 6000, 8, 4096)!;
  expect(patch.density).toBe(8);
  expect(patch.width).toBeGreaterThan(2800);
  expect(contourDetailCovers(patch, { ...view, minX: 110, maxX: 460 }, 6000, 8)).toBe(true);
  expect(contourDetailCovers(patch, view, 6000, 9)).toBe(false);
  expect(contourDetailCovers(patch, { ...view, minX: 40 }, 6000, 8)).toBe(false);
  const atShore = contourDetailRect({ ...view, minX: -500, minY: -10 }, 6000, 64, 4096)!;
  expect(atShore).toMatchObject({ minX: 0, minY: 0 });
  expect(Math.max(atShore.width, atShore.height)).toBeLessThanOrEqual(4096);
});

it('draws one detailed texture after rest, defers work during a gesture and rebuilds on DPR change', async () => {
  const { gl, calls } = captureContext();
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  const paint = vi.fn(async () => bitmap);
  const source = { terrain: {}, list: { width: 0, height: 0, ops: [], stats: { calls: 0, ops: 0, paths: 0, sprites: 0, recordMs: 0 } }, detail: { size: 6000, density: 8192 / 6000, paint } };
  const ink = createContourInk(gl, () => source)!;
  const frame = { gl, rect: view, view: { cx: 275, cy: 312.5, scale: 4 }, moving: true, width: 2800, height: 1800, dpr: 2, worldToPixel: [8, 8, -800, -1600] } as unknown as LiveFrame;
  for (let i = 0; i < 10; i++) ink.work(10, frame);
  expect(paint).not.toHaveBeenCalled();
  const atRest = { ...frame, moving: false };
  const ledger = gpuContext(gl).ledger;
  const limit = ledger.limit;
  ledger.limit = 0;
  expect(ink.work(10, atRest)).toBe(false);
  expect(paint).not.toHaveBeenCalled();
  ledger.limit = limit;
  expect(ink.work(10, atRest)).toBe(true);
  expect(ink.submittedWork!()).toBe(false);
  expect(paint).toHaveBeenCalledWith(expect.objectContaining({ density: 8 }), 4);
  await Promise.resolve();
  expect(ink.work(10, atRest)).toBe(false);
  expect(ink.submittedWork!()).toBe(true);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(ink.detailReady!(atRest)).toBe(true);
  ink.draw(atRest);
  expect(ink.stats()).toMatchObject({ drawCalls: 1, triangles: 2 });
  ink.draw({ view: atRest.view, quality: atRest.quality, worldToPixel: atRest.worldToPixel, target: atRest.target, width: atRest.width, height: atRest.height });
  expect(ink.stats().drawCalls).toBe(0);
  expect(ink.work(10, atRest)).toBe(false);
  expect(paint).toHaveBeenCalledOnce();
  expect(ink.detailReady!({ ...atRest, dpr: 1 })).toBe(false);
  expect(gpuContext(gl).ledger.used()).toBeGreaterThan(0);
  ink.dispose();
  expect(calls.deleteTexture).toHaveBeenCalledOnce();
  expect(gpuContext(gl).ledger.used()).toBe(0);
});
