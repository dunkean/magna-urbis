import { afterEach, expect, it, vi } from 'vitest';
import { liveStats } from '../../src/render/live/liveStats';
import type { View } from '../../src/render/view';
import { MapView } from '../../src/v2/display/mapView';
import type { DisplayParts } from '../../src/v2/display/contract';
import type { MapState } from '../../src/v2/display/mapState';
import type { DisplayReadiness } from '../../src/v2/display/readiness';

class CanvasOrContainer {
  style = { cssText: '', position: '', visibility: '' };
  dataset: Record<string, string> = {};
  width = 300;
  height = 150;
  append() {}
  remove() {}
  getContext() {
    return { drawImage() {} };
  }
}

const treeWork = vi.hoisted(() => ({ blocks: false, field: false, error: undefined as Error | undefined }));

vi.mock('../../src/v2/display/composedView', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/v2/display/composedView')>();
  class CompositorFixture {
    pitch = 0;
    yaw = 0;
    live = { failure: () => undefined };
    trees = { pendingPresentation: () => treeWork.blocks };
    volumes = { vegetationPending: () => treeWork.field, vegetationFailure: () => treeWork.error };
    constructor(
      _map: MapState,
      readonly parts: DisplayParts,
    ) {}
    prepare() {}
    standBy() {}
    thaw() {}
    syncWork() {}
    draw(view: View) {
      this.pitch = view.pitch ?? 0;
    }
    blocked() {
      return undefined;
    }
    tiltMoving() {
      return false;
    }
    townPresented() {
      return true;
    }
    volumesUnderWay() {
      return false;
    }
    frozenSources() {
      return [new CanvasOrContainer()];
    }
  }
  // Exercise the real handover checks against controlled ground and tree submissions.
  Object.setPrototypeOf(CompositorFixture.prototype, actual.ComposedView.prototype);
  return { ...actual, ComposedView: CompositorFixture };
});

afterEach(() => {
  delete liveStats().pending.ground;
  delete liveStats().layers.ground;
  delete liveStats().layers.trees;
  Object.assign(treeWork, { blocks: false, field: false, error: undefined });
  vi.unstubAllGlobals();
});

function fixture(vegetationRevision: string | undefined, trees3d: boolean, pitch = 1) {
  vi.stubGlobal('document', { createElement: () => new CanvasOrContainer() });
  const map = { world: {}, paper: '#fff', frameRevision: 1, stats: { live: '' }, request: { id: 1 }, resolved: { city: { trees3d } }, repaint: vi.fn(), preparing: false };
  const ground = { materialRevision: 1, vegetationRevision };
  const submissions = liveStats().layers;
  submissions.ground = { configured: true, ready: true, drawCalls: 1, triangles: 4, ms: 0, presentedRevision: 1 };
  submissions.trees = { configured: true, ready: true, drawCalls: Number(trees3d && pitch > 0), triangles: 0, ms: 0 };
  const view = new MapView(map as unknown as MapState, { ground } as unknown as DisplayParts, { noteCovered() {}, notePresented() {} } as DisplayReadiness);
  const camera = { cx: 500, cy: 800, scale: 4, pitch };
  const draw = (pan = false) => view.draw(pan ? { ...camera, cx: 540 } : camera, 700, 500, 1);
  const switchTo = (id: number, vegetation: string | undefined, standing: boolean) => {
    view.beginAppearanceChange(true);
    map.request = { id };
    ground.vegetationRevision = vegetation;
    ground.materialRevision = id;
    map.resolved.city.trees3d = standing;
    view.endAppearanceChange();
  };
  draw();
  return { map, view, draw, switchTo, ground: submissions.ground, trees: submissions.trees };
}

it.each([0, 1])('presents the first current flat root while its fine tiles bake at pitch %s', pitch => {
  const display = fixture(undefined, false, pitch);
  display.switchTo(2, 'forest', false);
  liveStats().pending.ground = true;
  display.draw();
  expect(display.view.drawnFrame()?.request).toBe(1);
  expect(display.map.stats.live).toBe('holding: replacement vegetation');

  display.ground.presentedRevision = 2;
  display.draw();
  expect(display.view.drawnFrame()?.request).toBe(2);
  expect(display.map.stats.live).toBe('compositor');
  expect(liveStats().pending.ground).toBe(true);
});

it.each([false, true])('holds the visible tilted counterpart when trees are disabled, with camera movement %s', pan => {
  const map = fixture('forest', true);
  map.switchTo(2, 'forest', false);
  map.ground.presentedRevision = 2;
  map.trees.drawCalls = 0;
  liveStats().pending.ground = true;
  map.draw();
  expect(map.view.drawnFrame()?.request).toBe(1);
  liveStats().pending.ground = pan;
  map.draw(pan);
  expect(map.view.drawnFrame()).toMatchObject({ request: 2, view: { cx: pan ? 540 : 500 } });
});

it('waits for new standing trees at the displayed camera', () => {
  const display = fixture(undefined, false);
  display.switchTo(2, 'forest', true);
  display.ground.presentedRevision = 2;
  treeWork.blocks = true;
  display.draw();
  expect(display.view.drawnFrame()?.request).toBe(1);

  treeWork.blocks = false;
  display.trees.drawCalls = 1;
  display.draw();
  expect(display.view.drawnFrame()?.request).toBe(2);
});

it('waits for compatible ground and standing trees through a failed replacement and a reversal', () => {
  const map = fixture('woods-a', true);
  map.switchTo(2, 'woods-b', true);
  map.ground.presentedRevision = 2;
  liveStats().pending.ground = true;
  treeWork.blocks = true;
  map.draw();
  expect(map.view.drawnFrame()?.request).toBe(1);

  treeWork.blocks = false;
  treeWork.error = new Error('forest replacement failed');
  liveStats().pending.ground = false;
  map.draw();
  expect(map.view.drawnFrame()?.request).toBe(1);

  map.switchTo(3, 'woods-a', true);
  treeWork.error = undefined;
  map.draw();
  expect(map.view.drawnFrame()?.request).toBe(1);

  map.ground.presentedRevision = 3;
  treeWork.blocks = true;
  map.draw();
  expect(map.view.drawnFrame()?.request).toBe(1);
  treeWork.blocks = false;
  map.draw();
  expect(map.view.drawnFrame()?.request).toBe(3);
});
