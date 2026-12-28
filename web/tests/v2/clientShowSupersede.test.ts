import { describe, expect, it, vi } from 'vitest';

// A style switch (satellite -> parchment) followed at once by a language redraw left the satellite look under a
// "Parchment" selector: an older show() must never put its look back over a newer one, and bench sets never interleave.
const bench = vi.hoisted(() => ({ releases: [] as (() => void)[], looks: [] as string[] }));
vi.mock('../../src/v2/engine.worker?worker', () => ({
  default: class {
    postMessage(): void {}
    addEventListener(): void {}
    terminate(): void {}
  },
}));
vi.mock('../../../rust/bridge/renderGeometry', () => ({ renderGeometryReady: () => true, loadRenderGeometry: async () => {} }));
vi.mock('../../src/v2/mapRenderer', () => ({
  MapRenderer: class {
    element = {};
    set(_world: unknown, settings: { look: string }): Promise<void> {
      bench.looks.push(settings.look);
      return new Promise(resolve => {
        bench.releases.push(resolve);
      });
    }
  },
}));

import { StudioClient } from '../../src/v2/client';

function makeClient() {
  bench.releases = [];
  bench.looks = [];
  const viewer = { setDirectSource: vi.fn(), contentChanged: vi.fn(), setRelief: vi.fn(), setWalkCollisions: vi.fn() };
  const client = Object.assign(Object.create(StudioClient.prototype), {
    viewer,
    canvas: { dataset: {} },
    world: null,
    mapActive: false,
    mapPreparing: 0,
    showRequest: 0,
    drawingId: 0,
    resolutions: [],
    presentations: new WeakMap(),
    display: {},
    appearanceSettings: { look: 'satellite' },
    resolve: () => ({}),
    presentWorld: (world: unknown) => world,
  }) as StudioClient;
  const state = client as unknown as Record<string, unknown>;
  return { client, viewer, state };
}
const world = { mapSize: 6000, stats: {}, options: {} } as never;

describe('StudioClient.show', () => {
  it('runs map sets one at a time and ends on the newest look', async () => {
    const { client, viewer, state } = makeClient();
    const satellite = client.show(world, true);
    await vi.waitFor(() => expect(bench.looks).toEqual(['satellite']));
    expect(state.canvas).toMatchObject({ dataset: { viewActivity: 'drawing' } });
    state.appearanceSettings = { look: 'parchment' };
    const parchment = client.show(world, true);
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(bench.looks).toEqual(['satellite']); // the newer set waits for the one in flight
    bench.releases[0]();
    await satellite;
    // The relief alone is shown so far: the superseded look never takes the view.
    expect(state.mapActive).toBe(false);
    await vi.waitFor(() => expect(bench.looks).toEqual(['satellite', 'parchment']));
    bench.releases[1]();
    await parchment;
    expect(state.mapActive).toBe(true);
    expect(state.canvas).toMatchObject({ dataset: { viewActivity: 'idle' } });
  });
});
