/**
 * The relief brush under the pointer: the left button (or a finger, or a pen) sculpts the map on screen while it moves, the
 * other buttons and the wheel keep moving the view. A stroke becomes the map when the button is released, as one undo step.
 */
import type { TerrainData } from '../../../../rust/bridge/terrain';
import type { Vec2, World } from '../../gen/types';
import type { SculptBrush } from './brush';
import { canSculpt, SculptSession } from './session';

export interface SculptPointerApi {
  map: HTMLElement;
  canvas: HTMLCanvasElement;
  groundAt(sx: number, sy: number): Vec2 | undefined;
  getWorld(): World | undefined;
  busy(): boolean;
  /** The brush while the tool is on, undefined while it is off. `invert`: raise and lower swapped. */
  brush(invert: boolean): SculptBrush | undefined;
  /** Shows a stroke in progress; false when the view cannot take it now. */
  follow(terrain: TerrainData): boolean;
  /** The last ground given to `follow` is on screen. */
  followed(): boolean;
  apply(next: World): Promise<void>;
  /** The brush moved, or left the map. */
  hover(point: Vec2 | undefined): void;
  refused(): void;
  /** `false`: the brush touched only locked ground. */
  done(changed: boolean): void;
  failed(error: unknown): void;
}
/** A brush held in place adds one whole dab in this time. */
const HOLD_MS = 90;
/** The view follows a stroke at most this often, and never more than a third of the time. */
const FOLLOW_MS = 30;
/** A ground not shown after this long no longer holds the next one back. */
const FOLLOW_LATE_MS = 1000;

export function mountSculptPointer(api: SculptPointerApi): { cancel(): boolean; active(): boolean } {
  let stroke: { session: SculptSession; pointer: number; at: Vec2; moved: boolean; time: number; next: number } | undefined,
    frame = 0,
    applying = false;

  const pointOf = (e: PointerEvent): Vec2 | undefined => {
    const r = api.map.getBoundingClientRect();
    return api.groundAt(e.clientX - r.left, e.clientY - r.top);
  };
  function step(now: number): void {
    frame = 0;
    if (!stroke) return;
    const elapsed = Math.min(100, now - stroke.time);
    stroke.time = now;
    if (stroke.moved) stroke.session.moveTo(stroke.at);
    else stroke.session.hold(elapsed / HOLD_MS);
    stroke.moved = false;
    if (now >= stroke.next && (api.followed() || now >= stroke.next + FOLLOW_LATE_MS)) {
      const started = performance.now();
      api.follow(stroke.session.preview());
      stroke.next = now + Math.max(FOLLOW_MS, 3 * (performance.now() - started));
    }
    frame = requestAnimationFrame(step);
  }
  function stop(): SculptSession | undefined {
    const session = stroke?.session;
    stroke = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    return session;
  }
  /** Drops the stroke in progress and shows the ground as it was. */
  function cancel(): boolean {
    const session = stop();
    if (!session) return false;
    const native = (session.world.terrain as { v2NativeTerrain?: TerrainData }).v2NativeTerrain!;
    if (session.changed && !api.follow(native)) void api.apply(session.world).catch(api.failed);
    return true;
  }
  async function finish(): Promise<void> {
    const session = stop();
    if (!session) return;
    // A run or another edit replaced the map during the stroke: it was made on ground that is gone.
    if (session.world !== api.getWorld()) return;
    const next = session.finish();
    if (!next) return api.done(false);
    applying = true;
    try {
      await api.apply(next);
      api.done(true);
    } catch (error) {
      api.failed(error);
    } finally {
      applying = false;
    }
  }

  api.map.addEventListener(
    'pointerdown',
    e => {
      if (e.target !== api.canvas || e.button !== 0) return;
      const brush = api.brush(e.shiftKey);
      if (!brush) return;
      e.stopPropagation();
      e.preventDefault();
      // A second finger is a gesture on the map, not a brush.
      if (stroke) return void cancel();
      const world = api.getWorld(),
        at = pointOf(e);
      if (!at || !world || applying || api.busy()) return;
      if (!canSculpt(world)) return api.refused();
      api.canvas.setPointerCapture(e.pointerId);
      const now = performance.now();
      stroke = { session: new SculptSession(world, brush, at), pointer: e.pointerId, at, moved: false, time: now, next: 0 };
      frame = requestAnimationFrame(step);
    },
    true,
  );
  api.map.addEventListener(
    'pointermove',
    e => {
      if (e.target !== api.canvas || !api.brush(false)) return;
      const at = pointOf(e);
      api.hover(at);
      if (!stroke) return;
      e.stopPropagation();
      if (e.pointerId !== stroke.pointer || !at) return;
      stroke.at = at;
      stroke.moved = true;
    },
    true,
  );
  api.map.addEventListener(
    'pointerup',
    e => {
      if (!stroke || e.pointerId !== stroke.pointer) return;
      e.stopPropagation();
      const at = pointOf(e);
      if (at) stroke.session.moveTo(at);
      void finish();
    },
    true,
  );
  api.map.addEventListener('pointercancel', e => {
    if (stroke?.pointer === e.pointerId) cancel();
  });
  api.canvas.addEventListener('pointerleave', () => {
    if (!stroke) api.hover(undefined);
  });
  return { cancel, active: () => !!stroke };
}
