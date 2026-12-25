import { afterEach, expect, it, vi } from 'vitest';
import { ComposedView } from '../src/v2/display/composedView';
import { DisplayReadiness } from '../src/v2/display/readiness';
import * as liveMeasurements from '../src/render/live/liveStats';

// Fake `volumes` carry `vegetationPending` since 8b7858cd4 (ComposedView.treePresentationPending reads WorldVolumes.vegetationPending).
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('does not complete first presentation between a finished paint job and its final 2D frame', () => {
  const frame: (() => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frame.push(cb));
  const view = Object.assign(Object.create(ComposedView.prototype), { pitch: 0, yaw: 0, standing: false, live: { active: () => true }, rest: 'due', motion: { restOwed: false }, awaited: undefined, townPending: false, drawnFrame: () => ({}), failure: () => undefined });
  const request = { mark: vi.fn(), has: () => false };
  const map = { preparing: false, request };
  const parts = { ground: {}, water: { vectorPending: false }, contours: { pending: () => 0 } };
  const readiness = new DisplayReadiness(map as never, parts as never, () => view);
  readiness.notePresented();
  expect(readiness.pendingWork()).toBeGreaterThan(0);
  expect(frame).toHaveLength(0);
  view.rest = 'live';
  readiness.notePresented();
  expect(readiness.pendingWork()).toBe(0);
  frame.forEach(cb => cb());
  expect(request.mark).toHaveBeenCalledWith('visible-complete');
});

it('does not wait for an unused top-view paint in tilted or fallback rendering', () => {
  const view = Object.assign(Object.create(ComposedView.prototype), {
    pitch: 1,
    yaw: 0,
    standing: false,
    live: { active: () => true, layerPending: () => false },
    rest: 'due',
    motion: { restOwed: false },
    awaited: undefined,
    townPending: false,
    volumes: { pending: () => false, vegetationPending: () => false },
  });
  expect(view.pendingViewOnly()).toBe(0);
  view.pitch = 0;
  view.live.active = () => false;
  expect(view.pendingViewOnly()).toBe(0);
});

it('keeps visible forest preparation pending only in the active tilted view', () => {
  const view = Object.assign(Object.create(ComposedView.prototype), {
    pitch: 1,
    yaw: 0,
    standing: false,
    live: { active: () => true, layerPending: () => false },
    rest: 'live',
    motion: { restOwed: false },
    awaited: undefined,
    volumes: { pending: () => false, vegetationPending: () => false },
    trees: { pendingPresentation: () => true },
  });
  expect(view.pendingViewOnly()).toBe(1);
  view.live.active = () => false;
  expect(view.pendingViewOnly()).toBe(0);
  view.pitch = 0;
  view.live.active = () => true;
  expect(view.pendingViewOnly()).toBe(0);
});

it('waits for the stamps in the active projection', () => {
  const drape = { tiles: 0, pending: 1 };
  vi.spyOn(liveMeasurements, 'liveStats').mockReturnValue({ layers: { stamps: { ready: false } }, drape } as never);
  const view = Object.assign(Object.create(ComposedView.prototype), {
    pitch: 1,
    yaw: 0,
    standing: false,
    onPage: true,
    live: { active: () => true, layerPending: () => false },
    rest: 'live',
    motion: { restOwed: false },
    parts: { ground: { stampProduct: {} } },
    volumes: { pending: () => false, vegetationPending: () => false },
  });
  expect(view.pendingViewOnly()).toBe(1);
  drape.tiles = 4;
  drape.pending = 0;
  expect(view.pendingViewOnly()).toBe(0);
  view.pitch = 0;
  expect(view.pendingViewOnly()).toBe(1);
});

it('waits for the top-view buildings to be presented while deferring work outside the view', () => {
  const view = Object.assign(Object.create(ComposedView.prototype), {
    pitch: 0,
    yaw: 0,
    standing: false,
    live: { active: () => true, layerPending: () => true },
    rest: 'live',
    motion: { restOwed: false },
    volumeBuildings: true,
    volumes: { pending: () => false, vegetationPending: () => false },
    buildings: { presented: () => false },
    map: { exportLayers: {} },
  });
  expect(view.pendingViewOnly()).toBe(1);
  view.buildings.presented = () => true;
  expect(view.pendingViewOnly()).toBe(0);
  view.pitch = 1;
  expect(view.pendingViewOnly()).toBe(1);
});
