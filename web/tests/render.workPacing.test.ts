import { afterEach, expect, it, vi } from 'vitest';
import { captureContext } from './render.compositorFixture';
import { gpuContext } from '../src/render/gpu/context';
import { createLiveCompositor } from '../src/render/live/compositor';
import type { LiveFrame, LiveLayer } from '../src/render/live/contract';
import { liveStats } from '../src/render/live/liveStats';

const { quadDraw, drapeWork } = vi.hoisted(() => ({ quadDraw: vi.fn(), drapeWork: vi.fn(() => false) }));
vi.mock('../src/render/live/rasterQuad', () => ({ createRasterQuad: () => ({ draw: quadDraw, dispose() {} }), uploadFurniture: vi.fn() }));
vi.mock('../src/render/world/mapDrape', () => ({
  MapDrape: class {
    stats = {};
    tiles = { pageCount: () => 0 };
    work = drapeWork;
    submittedWork() {
      return false;
    }
    forget() {}
    contextLost() {}
    dispose() {}
  },
}));

const view = { cx: 500, cy: 500, scale: 1 };
const tile = { view, width: 8, height: 8, x: 0, y: 0 };
const compositorDisposals: (() => void)[] = [];

afterEach(() => {
  for (const dispose of compositorDisposals.splice(0)) dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  quadDraw.mockClear();
  drapeWork.mockClear();
});

function fixture(quality: 'full' | 'light' = 'full', samples = [4]) {
  let now = 0,
    submitted = true,
    restPending = true,
    visiblePending = false;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const mock = captureContext();
  mock.calls.getInternalformatParameter.mockReturnValue(new Int32Array(samples));
  const { gl, canvas } = mock;
  vi.stubGlobal('document', { createElement: () => canvas });
  const animation = vi.fn((_callback: FrameRequestCallback) => 1);
  const cancel = vi.fn((_id: number) => {});
  vi.stubGlobal('requestAnimationFrame', animation);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  const invalidate = vi.fn();
  const compositor = createLiveCompositor({ invalidate, quality: () => quality, relief: () => undefined, mapSize: () => 1000, restPending: () => restPending, visiblePending: () => visiblePending })!;
  compositorDisposals.push(compositor.dispose);
  const work = vi.fn((_budgetMs: number) => {
    now += submitted ? 0.1 : 2;
    return false;
  });
  const overlay = { name: 'overlay', ready: () => true, work, submittedWork: () => submitted, draw() {}, dispose() {} } satisfies LiveLayer;
  compositor.setLayer('overlay', overlay);
  return {
    ...mock,
    compositor,
    overlay,
    work,
    animation,
    cancel,
    invalidate,
    time(ms: number) {
      now = ms;
    },
    cpuOnly() {
      submitted = false;
    },
    startAppearance() {
      visiblePending = true;
    },
    finishRest() {
      restPending = false;
    },
  };
}

it('coalesces rest preparation onto animation frames and cancels it when paused', () => {
  const f = fixture();
  f.cpuOnly();
  f.compositor.lookChanged();
  expect(f.animation).toHaveBeenCalledOnce();
  f.compositor.setPaused(true);
  expect(f.cancel).toHaveBeenCalledWith(1);
  f.compositor.setPaused(false);
  f.compositor.setPaused(false);
  expect(f.animation).toHaveBeenCalledTimes(2);
  f.animation.mock.calls[1][0](16);
  expect(f.work).toHaveBeenCalledOnce();
  expect(f.animation).toHaveBeenCalledTimes(2);
});

it('prepares the overhead drape only in idle slices after the visible scene settles', () => {
  const f = fixture();
  f.cpuOnly();
  f.compositor.setLayer('overlay', { ...f.overlay, drape: { ready: () => true, paint() {}, key: () => ['overlay'] } });
  f.compositor.draw(view, 8, 8, 1, true);
  f.animation.mock.calls.at(-1)?.[0](16);
  f.compositor.draw(view, 8, 8, 1, false);
  f.animation.mock.calls.at(-1)![0](32);
  expect(drapeWork).not.toHaveBeenCalled();

  f.finishRest();
  f.compositor.draw(view, 8, 8, 1, false);
  expect(drapeWork).not.toHaveBeenCalled();
  f.invalidate.mockClear();
  f.animation.mock.calls.at(-1)![0](48);
  expect(drapeWork).toHaveBeenCalledOnce();
  expect(drapeWork).toHaveBeenCalledWith(3, expect.objectContaining({ camera: { tilted: false, pitch: 0 }, view: { cx: view.cx, cy: view.cy }, moving: false }), expect.any(Array));
  expect(f.invalidate).not.toHaveBeenCalled();
});

it('continues pending ground work between movement frames under the existing submission fence', () => {
  const f = fixture();
  const work = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  f.compositor.setLayer('ground', { name: 'ground', ready: () => true, work, submittedWork: () => true, draw() {}, dispose() {} });
  f.compositor.draw(view, 8, 8, 1, true);
  expect(work).toHaveBeenCalledOnce();
  f.animation.mock.calls.at(-1)![0](16);
  expect(work).toHaveBeenCalledOnce();
  f.complete();
  f.animation.mock.calls.at(-1)![0](32);
  expect(work).toHaveBeenCalledTimes(2);
});

it('fences fast GPU submissions, then polls without waiting before the next rest slice', () => {
  const f = fixture();
  expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
  expect(f.calls.fenceSync).toHaveBeenCalledOnce();
  expect(f.calls.flush).toHaveBeenCalledOnce();
  expect(f.compositor.advanceLayer('overlay', 3)).toBe(true);
  expect(f.work).toHaveBeenCalledOnce();
  expect(liveStats().pending.overlay).toBe(true);
  expect(f.calls.clientWaitSync).toHaveBeenLastCalledWith(expect.anything(), 0, 0);
  f.complete();
  expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
  expect(f.work).toHaveBeenCalledTimes(2);
  expect(f.calls.deleteSync).toHaveBeenCalledOnce();
  expect(liveStats().pending.overlay).toBe(false);
});

it('leaves slow CPU-only polls unfenced', () => {
  const f = fixture();
  f.cpuOnly();
  for (let i = 0; i < 3; i++) expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
  expect(f.work).toHaveBeenCalledTimes(3);
  expect(f.calls.fenceSync).not.toHaveBeenCalled();
  expect(f.calls.clientWaitSync).not.toHaveBeenCalled();
});

it('keeps preparing an out-of-time layer between camera frames without requesting an early draw', () => {
  const f = fixture('light');
  f.cpuOnly();
  const ground = vi
    .fn()
    .mockImplementationOnce(() => (f.time(10), true))
    .mockReturnValue(false);
  f.compositor.setLayer('ground', { name: 'ground', ready: () => true, work: ground, submittedWork: () => false, draw() {}, dispose() {} });
  f.compositor.draw(view, 8, 8, 1, true);
  expect(f.work).not.toHaveBeenCalled();
  expect(f.invalidate).not.toHaveBeenCalled();
  expect(liveStats().pending.overlay).toBe(true);
  f.animation.mock.calls.at(-1)![0](16);
  expect(f.work).toHaveBeenCalledOnce();
  expect(liveStats().pending.overlay).toBe(false);
});

it('gives ground a minimum slice behind cadence in light mode, even after tilted preparation runs long', () => {
  const f = fixture('light');
  f.cpuOnly();
  const work = vi.fn((_budget: number) => false);
  f.compositor.setLayer('ground', { name: 'ground', ready: () => true, work, submittedWork: () => false, draw() {}, dispose() {} });
  f.compositor.draw(view, 8, 8, 1, true);
  f.time(10);
  f.compositor.draw(view, 8, 8, 1, true);
  f.compositor.setLayer('trees', { name: 'trees', tilts: true, ready: () => true, work: () => (f.time(54), false), submittedWork: () => false, draw() {}, dispose() {} });
  f.time(50);
  f.compositor.draw({ ...view, pitch: 0.5 }, 8, 8, 1, true);
  expect(work).toHaveBeenCalledTimes(3);
  expect(work.mock.calls[0][0]).toBeGreaterThan(0.5);
  expect(work.mock.calls[2][0]).toBe(0.5);
});

it('requires a presentation before a second in-flight slice and gates capture on the same limit', () => {
  const f = fixture();
  const output = { background: false, groundOnly: false };
  f.compositor.advanceLayer('overlay', 3);
  expect(f.compositor.readTile(tile, new Uint8Array(256), output)).toBe(false);
  expect(f.work).toHaveBeenCalledOnce();
  // The preparation steps aside for the picture that waits, then goes on when nobody asks again.
  f.compositor.draw(view, 8, 8, 1, true);
  expect(f.work).toHaveBeenCalledOnce();
  f.time(1000);
  f.compositor.draw(view, 8, 8, 1, true);
  expect(f.work).toHaveBeenCalledTimes(2);
  expect(f.calls.fenceSync).toHaveBeenCalledTimes(2);
  f.compositor.draw(view, 8, 8, 1, true);
  expect(f.compositor.readTile(tile, new Uint8Array(256), output)).toBe(false);
  expect(f.work).toHaveBeenCalledTimes(2);
  expect(f.calls.fenceSync).toHaveBeenCalledTimes(2);

  f.complete();
  expect(f.compositor.readTile(tile, new Uint8Array(256), output)).toBe(true);
  expect(f.work).toHaveBeenCalledTimes(3);
  expect(f.calls.fenceSync).toHaveBeenCalledTimes(3);
  expect(f.calls.deleteSync).toHaveBeenCalledTimes(2);
  f.compositor.dispose();
  expect(f.calls.deleteSync).toHaveBeenCalledTimes(3);
});

it.each(['insert', 'poll'] as const)('reports a fence %s failure and stops preparation while retaining presentation', when => {
  const f = fixture();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  if (when === 'insert') f.calls.fenceSync.mockReturnValueOnce(null);
  f.compositor.advanceLayer('overlay', 3);
  if (when === 'poll') {
    f.calls.clientWaitSync.mockReturnValueOnce(f.gl.WAIT_FAILED);
    expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
    expect(f.calls.deleteSync).toHaveBeenCalledOnce();
  }
  expect(f.compositor.failure()).toMatchObject({ stage: 'context', message: expect.stringMatching(/fence/) });
  expect(f.compositor.draw(view, 8, 8, 1, false)).toBe(true);
  expect(f.work).toHaveBeenCalledOnce();
  expect(f.calls.fenceSync).toHaveBeenCalledOnce();
  expect(() => f.compositor.readTile(tile, new Uint8Array(256), { background: false, groundOnly: false })).toThrow(/fence/);
});

it('fences GPU commands even when a layer throws after submitting', () => {
  const f = fixture();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  f.work.mockImplementationOnce(() => {
    throw new Error('partial upload');
  });
  expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
  expect(f.calls.fenceSync).toHaveBeenCalledOnce();
  expect(f.compositor.failure('overlay')).toMatchObject({ stage: 'upload', message: 'partial upload' });
  expect(f.compositor.hasLayer('overlay')).toBe(false);
});

it('forgets fences on loss and admits work in the next context generation', () => {
  const f = fixture();
  f.compositor.advanceLayer('overlay', 3);
  f.lose();
  expect(f.compositor.active()).toBe(false);
  expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
  expect(f.calls.deleteSync).not.toHaveBeenCalled();
  f.restore();
  expect(f.compositor.advanceLayer('overlay', 3)).toBe(false);
  expect(f.calls.fenceSync).toHaveBeenCalledTimes(2);
  f.compositor.dispose();
  expect(f.calls.deleteSync).toHaveBeenCalledOnce();
});

it('reserves the larger rest slice for a new appearance', () => {
  const f = fixture();
  f.compositor.draw(view, 8, 8, 1, false);
  expect(f.work.mock.calls[0][0]).toBe(8);
  f.complete();
  f.startAppearance();
  f.compositor.draw(view, 8, 8, 1, false);
  expect(f.work.mock.calls[1][0]).toBe(14);
});

it('keeps the dissolve alive while an upload waits without redrawing static layers', async () => {
  const f = fixture();
  f.work.mockReturnValue(true);
  f.compositor.draw(view, 8, 8, 1, true);
  f.complete();
  f.time(70);
  f.compositor.draw(view, 8, 8, 1, false);
  await Promise.resolve();
  expect(f.compositor.layerPending('overlay')).toBe(true);
  expect(f.invalidate).toHaveBeenLastCalledWith('dissolve');
  f.time(440);
  f.compositor.presentDissolve();
  f.time(510);
  f.compositor.presentDissolve();
  expect(liveStats().dissolving).toBe(true);
});

it('hands tile fades to the retained scene only for a stationary pose with time left to blend', () => {
  const f = fixture();
  const states: boolean[] = [];
  f.compositor.setLayer('city', { name: 'city', ready: () => true, draw: frame => states.push(!!frame.blendingScene), dispose() {} });
  f.compositor.draw(view, 8, 8, 1, true);
  f.complete();
  f.time(70);
  f.compositor.draw(view, 8, 8, 1, false);
  f.time(450);
  f.compositor.draw(view, 8, 8, 1, false);
  f.time(460);
  f.compositor.draw({ ...view, cx: 502 }, 8, 8, 1, true);
  expect(states).toEqual([false, true, false, false]);
});

it('blends the retained scene without submitting the layers again until another frame is due', async () => {
  const f = fixture();
  const draw = vi.fn();
  f.compositor.setLayer('city', { name: 'city', ready: () => true, draw, dispose() {} });
  f.compositor.draw(view, 8, 8, 1, true);
  f.complete();
  f.time(70);
  f.compositor.draw(view, 8, 8, 1, false);
  await Promise.resolve();
  expect(f.invalidate).toHaveBeenLastCalledWith('dissolve');
  const blits = f.calls.blitFramebuffer.mock.calls.length;
  quadDraw.mockClear();
  f.time(90);
  f.compositor.presentDissolve();
  expect(draw).toHaveBeenCalledTimes(2);
  expect(f.calls.blitFramebuffer).toHaveBeenCalledTimes(blits);
  expect(quadDraw).toHaveBeenCalledTimes(2);
  f.time(510);
  f.compositor.presentDissolve();
  expect(liveStats().dissolving).toBe(false);
  expect(draw).toHaveBeenCalledTimes(2);
  f.compositor.draw({ ...view, cx: 502 }, 8, 8, 1, true);
  expect(draw).toHaveBeenCalledTimes(3);
});

it('skips empty groups, retains lamps and applies opacity without affecting overlays', () => {
  const f = fixture();
  f.compositor.setPaused(true);
  const city = { name: 'city', isolated: true, ready: () => true, contributes: () => false, draw: vi.fn(), drawOver: vi.fn(), dispose() {} } satisfies LiveLayer;
  f.compositor.setLayer('city', city);
  f.compositor.draw(view, 8, 8, 1, false);
  expect(f.calls.clear).toHaveBeenCalledOnce();
  expect(f.calls.blitFramebuffer).toHaveBeenCalledOnce();
  expect(city.draw).not.toHaveBeenCalled();
  expect(city.drawOver).not.toHaveBeenCalled();
  expect(liveStats().layers.city).toMatchObject({ ready: true, drawCalls: 0 });

  f.compositor.setLayer('city', { ...city, contributes: () => true, opacity: () => 0.4, isolationBounds: () => ({ minX: 498, minY: 497, maxX: 502, maxY: 501 }) });
  f.compositor.draw(view, 8, 8, 1, false);
  expect(city.draw).toHaveBeenCalledOnce();
  expect(f.calls.clear).toHaveBeenCalledTimes(3);
  // The town is a vector layer: its group keeps four samples even when wide, so it resolves once and composes unfiltered.
  // One more copy: the view is at rest, and its next frames dissolve into the picture on screen (restDissolve.ts).
  expect(f.calls.blitFramebuffer).toHaveBeenCalledTimes(4);
  // The trailing false: this layer declares no multiply group, so the composite keeps plain source-over.
  expect(quadDraw).toHaveBeenNthCalledWith(2, expect.anything(), -0.5, -0.25, 0.5, 0.75, 0.4, 0, 0, 0.5, 0.5, false, false);
  expect(city.drawOver).toHaveBeenCalledOnce();

  f.compositor.setLayer('city', { ...city, contributes: () => true, opacity: () => 0 });
  f.compositor.draw(view, 8, 8, 1, false);
  expect(city.draw).toHaveBeenCalledOnce();
  expect(f.calls.clear).toHaveBeenCalledTimes(4);
  expect(f.calls.blitFramebuffer).toHaveBeenCalledTimes(5);
  expect(city.drawOver).toHaveBeenCalledTimes(2);
});

it('allocates and resolves cropped multisample storage while retaining scene pixel coordinates', () => {
  const f = fixture();
  f.compositor.setPaused(true);
  const draw = vi.fn((frame: LiveFrame) => {
    expect([frame.width, frame.height]).toEqual([512, 400]);
    f.gl.viewport(0, 0, frame.width, frame.height);
    f.gl.scissor(220, 210, 50, 20);
  });
  const city = { name: 'city', isolated: true, ready: () => true, draw, isolationBounds: () => ({ minX: 462, minY: 467, maxX: 517, maxY: 491 }), dispose() {} } satisfies LiveLayer;
  f.compositor.setLayer('city', city);
  f.compositor.draw(view, 512, 400, 1, false);
  expect(draw).toHaveBeenCalledOnce();
  expect(f.calls.renderbufferStorageMultisample).toHaveBeenCalledWith(f.gl.RENDERBUFFER, 4, f.gl.RGBA8, 64, 64);
  expect(f.calls.viewport).toHaveBeenCalledWith(-218, -209, 512, 400);
  expect(f.calls.viewport).toHaveBeenLastCalledWith(0, 0, 512, 400);
  expect(f.calls.scissor).toHaveBeenCalledWith(2, 1, 50, 20);
  expect(f.calls.blitFramebuffer).toHaveBeenNthCalledWith(1, 0, 0, 55, 24, 0, 0, 55, 24, f.gl.COLOR_BUFFER_BIT, f.gl.NEAREST);
  expect(f.calls.blitFramebuffer).toHaveBeenNthCalledWith(2, 0, 0, 512, 400, 0, 0, 512, 400, f.gl.COLOR_BUFFER_BIT, f.gl.NEAREST);
});

it.each([true, false])('keeps wide private blends antialiased without a second full-size four-sample clear (2× supported: %s)', twoSamples => {
  const f = fixture('full', twoSamples ? [4, 2] : [4]);
  f.compositor.setPaused(true);
  // A non-vector layer: the town and map ('city', 'overlay') deliberately keep a four-sample group when wide.
  f.compositor.setLayer('buildings', { name: 'buildings', isolated: true, ready: () => true, draw() {}, dispose() {} });
  f.compositor.draw(view, 512, 400, 1, false);
  expect(f.calls.renderbufferStorageMultisample.mock.calls.filter(call => call[1] === 4)).toHaveLength(2); // Only the scene's colour and depth.
  expect(f.calls.blitFramebuffer).toHaveBeenCalledTimes(twoSamples ? 2 : 1);
  expect(quadDraw).toHaveBeenNthCalledWith(1, expect.anything(), -1, -1, 1, 1, 1, 0, 0, 1, 1, !twoSamples, false);
});

it('keeps the visible camera and motion for continued work after an export tile', () => {
  const f = fixture();
  f.cpuOnly();
  const work = vi.fn((_budget: number, frame: LiveFrame | undefined) => false);
  f.compositor.setLayer('ground', { name: 'ground', ready: () => true, work, submittedWork: () => false, draw() {}, dispose() {} });
  f.compositor.draw(view, 8, 8, 1.5, true);
  expect(f.compositor.readTile({ ...tile, view: { ...view, cx: 300 } }, new Uint8Array(256), { background: true, groundOnly: true })).toBe(true);
  f.complete();
  f.compositor.advanceLayer('ground', 3);
  expect(work).toHaveBeenNthCalledWith(2, expect.any(Number), expect.objectContaining({ view: { ...view, cx: 300 }, dpr: 1, moving: false }));
  expect(work).toHaveBeenLastCalledWith(3, expect.objectContaining({ view, dpr: 1.5, moving: true }));
});

it('draws opaque source-over layers into one scene and resolves the scene once', () => {
  const f = fixture();
  f.compositor.setPaused(true);
  const targets: (WebGLFramebuffer | null)[] = [];
  const draw = (frame: LiveFrame) => {
    targets.push(frame.target);
  };
  const ground = { name: 'ground', ready: () => true, draw, dispose() {} } satisfies LiveLayer;
  const water = { ...ground, name: 'water', isolated: true } satisfies LiveLayer;
  const overlay = { ...water, name: 'overlay', requiresIsolation: () => false } satisfies LiveLayer;
  const city = { ...overlay, name: 'city', opacity: () => 1 } satisfies LiveLayer;
  f.compositor.setLayer('ground', ground);
  f.compositor.setLayer('water', water);
  f.compositor.setLayer('overlay', overlay);
  f.compositor.setLayer('city', city);
  f.compositor.draw(view, 8, 8, 1, false);
  const [target] = targets;
  expect(target).toBeTruthy();
  expect(targets).toEqual([target, target, target, target]);
  expect(f.calls.clear).toHaveBeenCalledOnce();
  expect(f.calls.blitFramebuffer).toHaveBeenCalledOnce();
});

it('clears and reads a transparent capture directly with no blit and releases export charges', () => {
  const f = fixture();
  f.compositor.setPaused(true);
  f.compositor.setLayer('overlay', { ...f.overlay, isolated: true, contributes: () => false });
  f.cpuOnly();
  const pixels = new Uint8Array(256);
  expect(f.compositor.readTile(tile, pixels, { background: false, groundOnly: false })).toBe(true);
  expect(f.calls.clearColor).toHaveBeenCalledWith(0, 0, 0, 0);
  expect(f.calls.clear).toHaveBeenCalledOnce();
  expect(f.calls.blitFramebuffer).not.toHaveBeenCalled();
  expect(f.calls.readPixels).toHaveBeenCalledOnce();
  expect(f.calls.fenceSync).toHaveBeenCalledOnce();
  expect(gpuContext(f.gl).ledger.used()).toBe(8 * 8 * 8);
  f.compositor.finishReadback();
  expect(gpuContext(f.gl).ledger.used()).toBe(0);
});

it('charges live, capture and capture resolve storage through their overlap', () => {
  const f = fixture();
  f.compositor.setPaused(true);
  f.cpuOnly();
  f.compositor.setLayer('city', { name: 'city', isolated: true, ready: () => true, draw() {}, dispose() {} });
  f.compositor.draw(view, 8, 8, 1, false);
  expect(f.compositor.readTile(tile, new Uint8Array(256), { background: true, groundOnly: false })).toBe(true);
  const { ledger } = gpuContext(f.gl);
  // The live town group is a four-sample vector group (36 bytes per pixel, like the scene), no longer a single-sample one (8).
  expect(ledger.stats()).toMatchObject({ used: (36 + 36 + 8 + 36) * 64, peak: (36 + 36 + 8 + 36) * 64 });
  expect(f.calls.blitFramebuffer).toHaveBeenCalledTimes(3); // Scene, live town group and capture town group resolves.
  f.compositor.finishReadback();
  expect(ledger.used()).toBe((36 + 36) * 64);
});

it('gives coarse tilted coverage initial priority and reports a mandatory atlas refusal', () => {
  const f = fixture();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  f.compositor.setLayer('overlay', { ...f.overlay, drape: { ready: () => true, paint() {}, key: () => ['overlay'] } });
  f.compositor.draw({ ...view, pitch: 0.5 }, 8, 8, 1, false);
  expect(drapeWork).toHaveBeenCalledOnce();
  expect(drapeWork.mock.invocationCallOrder[0]).toBeLessThan(f.work.mock.invocationCallOrder[0]);
  expect(f.compositor.failure()).toMatchObject({ stage: 'allocate', owner: 'drape' });
});

it('restores shared depth, masks and framebuffer after a tilted layer throws', () => {
  const f = fixture();
  const { gl } = f;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let scene: WebGLFramebuffer | null = null;
  f.compositor.setLayer('buildings', {
    name: 'buildings',
    tilts: true,
    ready: () => true,
    draw(frame) {
      scene = frame.target;
      gl.disable(gl.BLEND);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, {});
      throw new Error('world draw');
    },
    dispose() {},
  });
  const text = vi.fn((frame: Parameters<LiveLayer['draw']>[0]) => {
    expect(scene).not.toBeNull();
    expect(frame.target).toBe(scene);
    expect(f.calls.disable).toHaveBeenCalledWith(gl.POLYGON_OFFSET_FILL);
    expect(f.calls.depthFunc).toHaveBeenLastCalledWith(gl.LESS);
    expect(f.calls.depthMask).toHaveBeenLastCalledWith(true);
    expect(f.calls.bindFramebuffer).toHaveBeenLastCalledWith(gl.FRAMEBUFFER, scene);
  });
  f.compositor.setLayer('text', { name: 'text', tilts: true, ready: () => true, draw: text, dispose() {} });
  f.compositor.draw({ ...view, pitch: 0.5 }, 8, 8, 1, false);
  expect(text).toHaveBeenCalledOnce();
  expect(f.calls.blitFramebuffer).toHaveBeenCalledOnce();
});
