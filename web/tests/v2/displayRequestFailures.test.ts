import { afterEach, expect, it, vi } from 'vitest';
import { GpuStageError } from '../../src/render/gpu/submission';
import { ComposedView } from '../../src/v2/display/composedView';
import { DisplayReadiness, frameProblems } from '../../src/v2/display/readiness';
import { GroundProducts } from '../../src/v2/display/groundProducts';
import { MaterialTiles } from '../../src/v2/display/materialTiles';

// The compositor and the ground layer as fakes: the display's answers to their results are what is tested.
const compositor = vi.hoisted(() => ({ cause: 'refused' as 'unsupported' | 'refused' | 'software', create: vi.fn((options: { unavailable?(cause: string): void }): unknown => void options.unavailable?.(compositor.cause)) }));
vi.mock('../../src/render/live/compositor', () => ({ createLiveCompositor: (options: { unavailable?(cause: string): void }) => compositor.create(options) }));
vi.mock('../../src/render/live/groundLayer', () => ({ createLiveGroundLayer: () => ({ name: 'ground' }) }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  compositor.create.mockClear();
  compositor.cause = 'refused';
});

const request = (id = 1) => {
  const marks = new Set<string>();
  return { id, marks, mark: vi.fn((phase: string) => marks.add(phase)), has: (phase: string) => marks.has(phase) };
};

it('waits once for the current ground coverage while later trees and navigation remain pending', () => {
  const map = { preparing: true, request: request(), webglUnavailable: false };
  const ground = { materialRevision: 4, materialPresentedRevision: 3, waitingForGroundFields: false };
  const parts = { ground, contours: { pending: () => 0 } };
  let pending = 0;
  const view = { drawnFrame: () => true, pendingViewOnly: () => pending };
  const readiness = new DisplayReadiness(map as never, parts as never, () => view as never);
  readiness.noteCovered();
  expect(readiness.initialBakePending()).toBe(true);
  map.preparing = false;
  readiness.noteCovered();
  expect(readiness.initialBakePending()).toBe(true);
  ground.materialPresentedRevision = 4;
  pending = 8;
  readiness.noteCovered();
  expect(readiness.initialBakePending()).toBe(false);
  expect(readiness.pendingWork()).toBe(8);
  ground.materialRevision = 5;
  pending = 12;
  expect(readiness.initialBakePending()).toBe(false);
  map.request = request(2);
  expect(readiness.initialBakePending()).toBe(true);
  ground.materialPresentedRevision = 5;
  readiness.noteCovered();
  expect(readiness.initialBakePending()).toBe(false);
  map.request = request(3);
  ground.waitingForGroundFields = true;
  readiness.noteCovered();
  expect(readiness.initialBakePending()).toBe(true);
  ground.waitingForGroundFields = false;
  ground.materialRevision = 6;
  expect(readiness.initialBakePending()).toBe(true);
  ground.materialPresentedRevision = 6;
  readiness.noteCovered();
  expect(readiness.initialBakePending()).toBe(false);
  map.request = request(4);
  expect(readiness.initialBakePending()).toBe(false);
});

it('rejects a request whose visible layer failed, never marks it complete, and leaves no pending work for it', async () => {
  const frames: (() => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
  const failure = new GpuStageError('upload', 'town', 'meshes refused', 0, 7);
  let failed: GpuStageError | undefined = failure;
  const view = { busy: () => false, pendingViewOnly: () => 0, drawnFrame: () => ({ view: { cx: 0, cy: 0, scale: 1 }, w: 1, h: 1, dpr: 1, presenter: 'composed' as const, moving: false, request: 1 }), failure: () => failed };
  const shown = request();
  const map = { preparing: false, request: shown, disposed: false, webglUnavailable: false, stats: {}, compose: () => {} };
  const parts = { ground: {}, contours: { pending: () => 0 } };
  const readiness = new DisplayReadiness(map as never, parts as never, () => view);
  readiness.notePresented();
  frames.splice(0).forEach(cb => cb());
  expect(shown.has('visible-complete')).toBe(false);
  expect(readiness.pendingWork()).toBe(0);
  expect(frameProblems(readiness.frameState())).toContain('program error: town upload: meshes refused');
  await expect(readiness.settled()).rejects.toBe(failure);
  // The same layer recovered (a new context, new towns): the request completes.
  failed = undefined;
  readiness.notePresented();
  frames.splice(0).forEach(cb => cb());
  expect(shown.has('visible-complete')).toBe(true);
  // Without WebGL2 the fallback view owes no GPU work: a GPU failure cannot hold it.
  failed = failure;
  map.webglUnavailable = true;
  expect(readiness.failure()).toBeUndefined();
});

it('marks programs-ready from the ground family on the GPU, not from the CPU publication', () => {
  const shown = request();
  const map = { request: shown, disposed: false, webglUnavailable: false, invalidate: vi.fn() };
  const products = new GroundProducts(map as never);
  let revision = 4;
  Object.defineProperty(products, 'materialRevision', { get: () => revision });
  const milestone = (event: { kind: 'family-ready' | 'root-presented'; revision: number; generation: number }) => (products as unknown as { milestone(e: object): void }).milestone({ ...event, at: 0 });
  products.prepareMaterial();
  expect(products.programWork).toBeDefined();
  expect(shown.has('programs-ready')).toBe(false);
  milestone({ kind: 'root-presented', revision: 4, generation: 0 });
  // An older revision's family is not this request's.
  milestone({ kind: 'family-ready', revision: 3, generation: 0 });
  expect(products.programWork).toBeDefined();
  // The enriched revision of the same request answers for the provisional one.
  milestone({ kind: 'family-ready', revision: 5, generation: 0 });
  expect(products.programWork).toBeUndefined();
  expect(shown.has('programs-ready')).toBe(true);
  // A later request on a revision whose family is ready is marked at once.
  const next = request(2);
  map.request = next;
  products.beginAppearance();
  revision = 5;
  products.prepareMaterial();
  expect(products.programWork).toBeUndefined();
  expect(next.has('programs-ready')).toBe(true);
});

it('keeps a terminal ground failure for its revision only, and clears it once a new context links the family', async () => {
  const map = { request: request(), disposed: false, webglUnavailable: false, invalidate: vi.fn() };
  const products = new GroundProducts(map as never);
  Object.defineProperty(products, 'ownsMaterialGround', { get: () => true });
  const failures: GpuStageError[] = [];
  // The same wiring as materialLookPass, without a terrain: the tiles' events reach the products.
  const tiles = new MaterialTiles({ invalidate: () => {}, failed: error => failures.push(error), milestone: event => (products as unknown as { milestone(e: object): void }).milestone(event) });
  tiles.bakeFailed(new GpuStageError('link', 'ground', 'link failed', 0, 1));
  expect(failures).toHaveLength(1);
  products.programError = failures[0];
  await expect(products.materialReady()).rejects.toBe(failures[0]);
  tiles.milestone({ kind: 'family-ready', revision: 1, generation: 0, at: 0 });
  expect(products.programError).toBe(failures[0]);
  tiles.milestone({ kind: 'family-ready', revision: 1, generation: 1, at: 0 });
  expect(products.programError).toBeUndefined();
  // A disposed revision reports nothing, and a late miniature of an older root keeps the newer one.
  tiles.rootBaked(3, new Uint8Array(4), 1);
  tiles.rootBaked(2, new Uint8Array(4), 1);
  expect((tiles as unknown as { root: { revision: number } }).root.revision).toBe(3);
  tiles.dispose();
  tiles.bakeFailed(new GpuStageError('bake', 'ground', 'late', 1, 3));
  expect(failures).toHaveLength(1);
});

it('tries a refused compositor once more before the fallback, and takes a software renderer as final at once', () => {
  vi.useFakeTimers();
  const map = { webglUnavailable: false, compose: () => {} };
  const view = Object.assign(Object.create(ComposedView.prototype), { map, parts: { ground: {} }, refusedUntil: 0, refusals: 0 }) as unknown as Pick<ComposedView, 'prepare' | 'blocked'> & { refusedUntil: number };
  expect(view.prepare()).toBeUndefined();
  expect(map.webglUnavailable).toBe(false);
  expect(view.blocked({ cx: 0, cy: 0, scale: 1 }, 1, 1, 1)).toBe('context lost');
  // The wait is over: still no context, the fallback view takes over.
  view.refusedUntil = 0;
  expect(view.prepare()).toBeUndefined();
  expect(map.webglUnavailable).toBe(true);
  expect(compositor.create).toHaveBeenCalledTimes(2);

  const software = { webglUnavailable: false, compose: () => {} };
  const other = Object.assign(Object.create(ComposedView.prototype), { map: software, refusedUntil: 0, refusals: 0 }) as ComposedView;
  compositor.cause = 'software';
  expect(other.prepare()).toBeUndefined();
  expect(software.webglUnavailable).toBe(true);
});

it('installs a dropped ground layer again for the same terrain once per request', () => {
  const layers: Record<string, unknown> = {};
  const live = { gl: {}, hasLayer: (name: string) => !!layers[name], setLayer: vi.fn((name: string, layer: unknown) => (layers[name] = layer)), invalidateLayer: () => {} };
  const terrain = {};
  const map = { native: terrain, request: request(1), planarTown: true, exportLayers: {}, compose: () => {} };
  const parts = { ground: { ownsMaterialStamps: false }, cartography: {}, town: {}, water: {} };
  const view = Object.assign(Object.create(ComposedView.prototype), { map, parts, owners: { text: true, water: false }, volumes: { trees: {} }, volumeBuildings: false }) as unknown as { syncLayers(live: unknown): void };
  const grounds = () => live.setLayer.mock.calls.filter(([name]) => name === 'ground').length;
  view.syncLayers(live);
  expect(grounds()).toBe(1);
  view.syncLayers(live);
  expect(grounds()).toBe(1);
  // The compositor dropped the layer (it threw): one new try for this request, then the failure stands.
  delete layers.ground;
  view.syncLayers(live);
  expect(grounds()).toBe(2);
  delete layers.ground;
  view.syncLayers(live);
  expect(grounds()).toBe(2);
  map.request = request(2);
  view.syncLayers(live);
  expect(grounds()).toBe(3);
});
