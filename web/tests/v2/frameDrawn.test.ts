import { describe, expect, it } from 'vitest';
import { frameProblems, type FrameState } from '../../src/v2/display/readiness';
import { beginRequestCapture, captureRequest, endRequestCapture } from '../../src/v2/requestCapture';

const view = { cx: 500, cy: 400, scale: 1.4 };
const complete = (): FrameState => ({
  request: 3,
  visibleComplete: true,
  preparing: false,
  pendingWork: 0,
  frame: { view: { ...view }, w: 1400, h: 1000, dpr: 1, presenter: 'composed', moving: false, request: 3 },
  live: 'compositor',
  compositor: { active: true, rest: { picture: 'live' }, ground: { ready: true, pending: 0, fading: false }, pending: [], errors: {} },
});

describe('frame drawn signal', () => {
  it('accepts a complete composed frame of the wanted camera', () => {
    expect(frameProblems(complete(), { view, request: 3 })).toEqual([]);
  });
  it('settles at the coarser tiers when the ledger refused finer bake scratch, and says so', () => {
    const coarse = complete();
    coarse.compositor.ground = { ready: true, pending: 0, fading: false, coarse: true };
    expect(frameProblems(coarse, { view, request: 3 })).toEqual([]);
  });
  it('refuses a frame of an older render request and tiles still fading in', () => {
    expect(frameProblems(complete(), { view, request: 4 })).toEqual(['the last frame belongs to render request 3, not 4']);
    const fading = complete();
    fading.compositor.ground!.fading = true;
    expect(frameProblems(fading, { view })).toEqual(['ground tiles fading in']);
  });
  it('refuses unfinished ground, tiles of another look, a look still preparing and another camera', () => {
    const loading = complete();
    loading.compositor.ground = { ready: false, pending: 4, fading: false };
    expect(frameProblems(loading, { view })).toContain('ground tiles not ready');
    const stale = complete();
    stale.compositor.ground = { ready: true, pending: 2, fading: false };
    expect(frameProblems(stale, { view })).toContain('ground tiles pending: 2');
    const requested = { ...complete(), preparing: true, visibleComplete: false };
    expect(frameProblems(requested, { view })).toEqual(['appearance passes running', 'render request not visible-complete']);
    expect(frameProblems(complete(), { view: { ...view, cx: 900 } })).toEqual(['the last frame shows another camera']);
  });
  it('accepts the fallback view only in its own cases', () => {
    const fallback = complete();
    fallback.frame!.presenter = 'fallback';
    fallback.live = 'no hardware WebGL2';
    expect(frameProblems(fallback, { view })).toEqual([]);
    fallback.live = 'ground warming';
    expect(frameProblems(fallback, { view })).toEqual(['fallback view: ground warming']);
  });
  it('ignores tilt preparation in the top view, not when tilted', () => {
    const top = complete();
    top.compositor.pending = ['trees'];
    expect(frameProblems(top, { view })).toEqual([]);
    const tilted = complete();
    tilted.frame!.view.pitch = 0.8;
    tilted.compositor.pending = ['trees'];
    tilted.compositor.drapePending = 3;
    expect(frameProblems(tilted, { view: { ...view, pitch: 0.8 } })).toEqual(['layers pending: trees', 'drape tiles pending: 3']);
    // A yaw alone is a tilted camera (render/world/camera.ts isTilted).
    const turned = complete();
    turned.frame!.view.yaw = 0.5;
    turned.compositor.drapePending = 1;
    expect(frameProblems(turned, { view: { ...view, yaw: 0.5 } })).toEqual(['drape tiles pending: 1']);
  });
});

describe('request capture', () => {
  it('costs nothing when off and counts calls while keeping only the last request per stage and town', () => {
    captureRequest('quarters', 'main', { seed: 'a' });
    expect(endRequestCapture()).toBeUndefined();
    beginRequestCapture(true);
    captureRequest('quarters', 'main', { seed: 'a' }, { n: 2, width: 100 });
    captureRequest('quarters', 'main', { seed: 'b' }, { n: 2, width: 100 });
    captureRequest('parcels', 'main', { seed: 'c' });
    captureRequest('quarters', 'other', { seed: 'd' });
    expect(endRequestCapture()).toEqual([
      { stage: 'quarters', town: 'main', count: 2, request: { seed: 'b', n: 2, width: 100 } },
      { stage: 'parcels', town: 'main', count: 1, request: { seed: 'c' } },
      { stage: 'quarters', town: 'other', count: 1, request: { seed: 'd' } },
    ]);
    expect(endRequestCapture()).toBeUndefined();
  });
});
