import { afterEach, expect, it, vi } from 'vitest';
import { liveStats } from '../../src/render/live/liveStats';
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

vi.mock('../../src/v2/display/composedView', () => ({
  GROUND_WARMING: 'ground warming',
  ComposedView: class {
    prepare() {}
    standBy() {}
    thaw() {}
    syncWork() {}
    draw() {}
    blocked() {
      return undefined;
    }
    tiltMoving() {
      return false;
    }
    townPresented() {
      return true;
    }
    frozenSources() {
      return [new CanvasOrContainer()];
    }
  },
}));

afterEach(() => {
  delete liveStats().pending.ground;
  vi.unstubAllGlobals();
});

it.each([false, true])('holds the settled tilted frame for replacement detail, with camera movement %s', pan => {
  vi.stubGlobal('document', { createElement: () => new CanvasOrContainer() });
  const map = { world: {}, paper: '#fff', frameRevision: 1, stats: { live: '' }, request: { id: 1 }, resolved: { city: { trees3d: true } }, repaint: vi.fn(), preparing: false };
  const view = new MapView(map as unknown as MapState, {} as DisplayParts, { notePresented() {} } as DisplayReadiness);
  const camera = { cx: 500, cy: 800, scale: 4, pitch: 1 };
  view.draw(camera, 700, 500, 1);
  view.beginAppearanceChange(true);
  map.request = { id: 2 };
  map.resolved = { city: { trees3d: false } };
  view.endAppearanceChange();
  liveStats().pending.ground = true;
  view.draw(camera, 700, 500, 1);
  expect(view.drawnFrame()?.request).toBe(1);
  expect(map.stats.live).toBe('holding: replacement ground');

  liveStats().pending.ground = pan;
  view.draw(pan ? { ...camera, cx: 540 } : camera, 700, 500, 1);
  expect(view.drawnFrame()).toMatchObject({ request: 2, view: { cx: pan ? 540 : 500 } });
});
