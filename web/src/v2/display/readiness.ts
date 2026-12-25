/**
 * Readiness of the display: what is still owed to the map on screen, and the marks of the render request.
 *
 * The sheets and the render board wait on `pendingWork() === 0` and on `settled()` before they capture.
 * The page's spinner only waits for the first coverage of the render request. The marks go to the last `set()`
 * (`fields-ready` and `programs-ready` come from the passes and the ground layer, groundProducts.ts).
 *
 * A failure (a ground program, a layer the view shows, the compositor) is terminal for the request: it is not pending
 * work, `visible-complete` is never marked over it, and `settled()` rejects with it.
 */
import { liveStats } from '../../render/live/liveStats';
import type { LiveStats } from '../../render/live/contract';
import type { View } from '../../render/view';
import { isTilted } from '../../render/world/camera';
import { GpuStageError } from '../../render/gpu/submission';
import type { DisplayParts, DrawnFrame, ViewStatus } from './contract';
import type { MapState } from './mapState';

/** What the last frame on screen shows, for the "frame drawn" signal (`__v2Test.settled()`, `frameProblems`). */
export interface FrameState {
  /** The render request of the last set() (one per look), and whether it reached `visible-complete`. */
  request?: number;
  visibleComplete: boolean;
  /** The appearance passes of a new look run: the frozen picture of the previous look is on screen. */
  preparing: boolean;
  pendingWork: number;
  /** Why the request cannot complete: its ground program, or a contributor the view shows, failed. */
  programError?: string;
  frame?: DrawnFrame;
  /** `compositor`, `holding: <why>` (the compositor keeps its last picture), or why the fallback view drew the frame. */
  live?: string;
  compositor: {
    active: boolean;
    reason?: string;
    rest?: LiveStats['rest'];
    /** Material tile readiness and transitions for the last frame. */
    /** `coarse`: the ledger refused the bake scratch of finer tiers, or the view asks for more tiles than its pages hold
     * (live/groundLayer.ts scratchRefused, slotsFull), so the view settles, complete, at the coarser tiers already baked;
     * reported rather than waited on. */
    ground?: { ready: boolean; pending: number; fading: boolean; tier?: number; coarse?: true };
    /** The picture on screen still dissolves into the last frame. */
    dissolving?: boolean;
    /** Layers with background work still pending (tiles to bake, meshes to upload). */
    pending: string[];
    errors: Record<string, string>;
    /** Map drape tiles the last tilted frame still wants. */
    drapePending?: number;
  };
}

/** Live layers whose work in the top view only prepares a tilt. */
const TILT_PREPARATION = ['buildings', 'trees', 'banks', 'cave'];
const near = (a = 0, b = 0): boolean => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
/** The frame shows this camera (centre, scale, tilt, eye). */
const sameView = (a: View, b: View): boolean => near(a.cx, b.cx) && near(a.cy, b.cy) && near(a.scale, b.scale) && near(a.pitch, b.pitch) && near(a.yaw, b.yaw) && near(a.eye, b.eye) && near(a.lens, b.lens);

/** Why `state` is not yet a complete frame of the render request `wanted.request` (the last look asked of the map) and of
 * the camera `wanted.view` (empty: it is). A look only requested, tiles of another look or still
 * fading in, a moving camera or pending work are all refusals. */
export function frameProblems(state: FrameState, wanted: { view?: View; request?: number } = {}): string[] {
  const problems: string[] = [],
    { frame, compositor } = state;
  if (state.programError) problems.push(`program error: ${state.programError}`);
  if (state.preparing) problems.push('appearance passes running');
  if (state.pendingWork) problems.push(`display work pending: ${state.pendingWork}`);
  if (!state.visibleComplete) problems.push('render request not visible-complete');
  if (!frame) return [...problems, 'no frame drawn'];
  if (frame.moving) problems.push('camera moving');
  if (wanted.view && !sameView(frame.view, wanted.view)) problems.push('the last frame shows another camera');
  if (wanted.request !== undefined && frame.request !== wanted.request) problems.push(`the last frame belongs to render request ${frame.request ?? '?'}, not ${wanted.request}`);
  if (frame.presenter === 'none') problems.push('no view presented the frame');
  if (frame.presenter === 'fallback' && state.live !== 'no hardware WebGL2') problems.push(`fallback view: ${state.live ?? '?'}`);
  if (frame.presenter === 'composed') {
    if (compositor.dissolving) problems.push('resting picture dissolving in');
    if (!compositor.active) problems.push(`compositor did not present the last frame (${compositor.reason ?? '?'})`);
    if (state.live?.startsWith('holding')) problems.push(state.live);
    const ground = compositor.ground;
    if (!ground?.ready) problems.push('ground tiles not ready');
    else if (ground.pending) problems.push(`ground tiles pending: ${ground.pending}`);
    else if (ground.fading) problems.push('ground tiles fading in');
    const tilted = isTilted(frame.view),
      // In the top view the tilt-only layers prepare a later tilt (the volumes are counted by the view's own pending work).
      pending = tilted ? compositor.pending : compositor.pending.filter(name => !TILT_PREPARATION.includes(name));
    if (pending.length) problems.push(`layers pending: ${pending.join(', ')}`);
    const errors = Object.entries(compositor.errors);
    if (errors.length) problems.push(`layer errors: ${errors.map(([name, error]) => `${name}: ${error}`).join('; ')}`);
    if (tilted && compositor.drapePending) problems.push(`drape tiles pending: ${compositor.drapePending}`);
    if (!tilted && compositor.rest && compositor.rest.picture !== 'live') problems.push(`picture at rest: ${compositor.rest.picture}`);
  }
  return problems;
}

/** The next animation frame, or the abort of `signal` (rejecting with its reason; the frame callback is cancelled). */
export function nextFrame(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = (): void => {
      cancelAnimationFrame(frame);
      reject(signal!.reason);
    };
    const frame = requestAnimationFrame(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class DisplayReadiness {
  constructor(
    private readonly map: MapState,
    private readonly parts: DisplayParts,
    private readonly view: () => ViewStatus,
  ) {}

  /** Initial coverage of the requested look. Navigation and detail streaming cannot reopen this request. */
  initialBakePending(): boolean {
    const request = this.map.request;
    const ground = this.parts.ground;
    return !!request && !request.has('first-covered-frame') && !this.map.webglUnavailable && !ground.programError && this.groundBakePending();
  }

  private groundBakePending(): boolean {
    const { waitingForGroundFields, materialRevision, materialPresentedRevision } = this.parts.ground;
    return !!waitingForGroundFields || (materialRevision !== undefined && materialPresentedRevision !== materialRevision);
  }

  noteCovered(): void {
    if (!this.map.preparing && (this.map.webglUnavailable || !this.groundBakePending())) this.map.request?.mark('first-covered-frame');
  }

  /** Display work still owed to the map on screen; 0 once it is complete. */
  pendingWork(): number {
    const { ground, contours } = this.parts,
      view = this.view();
    if (this.map.webglUnavailable) return Number(this.map.preparing);
    return Number(!view.drawnFrame()) + Number(this.map.preparing) + Number(!!ground.forestJob) + Number(!!ground.programWork) + view.pendingViewOnly() + contours.pending();
  }
  /** Why the request on display cannot complete (undefined: nothing failed). Without WebGL2 the fallback view owes no
   * GPU work. */
  failure(): unknown {
    if (this.map.webglUnavailable) return undefined;
    return this.parts.ground.programError ?? this.view().failure();
  }
  /** A picture of the view at rest was presented. */
  notePresented(): void {
    if (this.map.preparing) return;
    const request = this.map.request;
    request?.mark('first-useful-frame');
    if (this.pendingWork() === 0 && !this.failure() && !request?.has('visible-complete')) {
      requestAnimationFrame(() => {
        if (this.map.request === request && this.pendingWork() === 0 && !this.failure()) request?.mark('visible-complete');
      });
    }
  }
  /** The state of the last frame on screen (frameProblems): read from the counters the display keeps, no work. */
  frameState(): FrameState {
    const stats = liveStats(),
      ground = stats.layers.ground,
      error = this.failure();
    return {
      request: this.map.request?.id,
      visibleComplete: !!this.map.request?.has('visible-complete'),
      preparing: this.map.preparing,
      pendingWork: this.pendingWork(),
      // The failed stage and owner, for the page's error and the probes.
      ...(error ? { programError: error instanceof GpuStageError ? `${error.owner} ${error.stage}: ${error.message}` : error instanceof Error ? error.message : String(error) } : {}),
      frame: this.view().drawnFrame(),
      live: typeof this.map.stats.live === 'string' ? this.map.stats.live : undefined,
      compositor: {
        active: stats.active,
        ...(stats.reason ? { reason: stats.reason } : {}),
        ...(stats.rest ? { rest: { ...stats.rest } } : {}),
        ...(stats.dissolving ? { dissolving: true } : {}),
        ...(ground
          ? {
              ground: {
                ready: ground.ready,
                pending: Math.max(Number(ground.materialPending ?? 0), Number(ground.pending ?? 0)),
                fading: !!ground.fading,
                ...(typeof ground.tier === 'number' ? { tier: ground.tier } : {}),
                ...(ground.scratchRefused === 1 || ground.slotsFull === 1 ? { coarse: true as const } : {}),
              },
            }
          : {}),
        pending: Object.entries(stats.pending)
          .filter(([, pending]) => pending)
          .map(([name]) => name),
        errors: { ...stats.errors },
        ...(stats.drape ? { drapePending: stats.drape.pending } : {}),
      },
    };
  }
  /** Resolves once the progressive updates (woods after a town build) are on screen. `signal` ends the wait (and its
   * repaints) early, rejecting with its reason. */
  async settled(signal?: AbortSignal): Promise<void> {
    this.map.compose();
    while (!this.map.disposed && (this.pendingWork() || !this.map.request?.has('visible-complete'))) {
      signal?.throwIfAborted();
      const failure = this.failure();
      if (failure) throw failure;
      await nextFrame(signal);
    }
  }
}
