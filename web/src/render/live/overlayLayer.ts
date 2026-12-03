/** One prepared world drawing serves both the overhead map and the terrain drape. */
import { resetLiveState, type LiveFrame, type LiveLayer, type LiveLayerStats, type TreeCoverageQuery } from './contract';
import { CRISP_MARK, TUFT_MARK, type DisplayList, type DrawOp, type GeometryPreparationStep, type LivePart } from '../gpu/contract';
import { contextGeneration } from '../gpu/context';
import { markIndex, splitList } from '../gpu/listTools';
import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import { GpuStageError } from '../gpu/submission';
import { RegionalRevision } from '../regionalRevision';
import type { Rect4 } from '../view';
import type { OverlayInk } from './contourInk';

export interface OverlayHost {
  readonly size: number;
  readonly ink?: OverlayInk;
  active(): boolean;
  key(light: boolean): string;
  drapeInputs(light: boolean): readonly unknown[];
  contentRevision(): number;
  contentChanges(since: number): readonly Rect4[] | undefined;
  record(light: boolean): Generator<void, { list: DisplayList; rebound: boolean }>;
  invalidate(): void;
  now(): number;
  /** Where the Parchment's 3D grass stands (render/world/treesLayer.ts): the drape leaves the flat pen tufts there. */
  grass?(): TreeCoverageQuery | undefined;
}

interface Drawing {
  whole: DisplayList;
  above: DisplayList;
  over?: DisplayList;
  below?: DisplayList;
  isolated: boolean;
  multiplyGroup: boolean;
  directInk: boolean;
  paint: readonly unknown[];
  /** The grass tuft batches (TUFT_MARK), left out of the drape tiles the 3D grass covers. */
  tufts: ReadonlySet<DrawOp>;
}

/** Re-preparations of the drawing after presentation errors before the failure is reported and sticks. */
const PRESENT_RETRIES = 2;

export function createOverlayLayer(gl: WebGL2RenderingContext, host: OverlayHost): LiveLayer | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let shown: Drawing | undefined,
    shownKey: string | undefined,
    shownLight = false,
    checkLook = false,
    shownContent = -1,
    pending: Generator<GeometryPreparationStep, Drawing | undefined> | undefined,
    pendingKey: string | undefined,
    pendingContent = -1,
    failed: GpuStageError | undefined,
    failedKey: string | undefined,
    beforeWork = 0,
    inkSubmitted = false,
    /** Re-preparations asked by presentation errors since the last frame that drew; one is in flight while `retrying`. */
    presentRetries = 0,
    retrying = false;
  const drapeRevision = new RegionalRevision();
  /** The 3D grass area of the last drape key, and a stamp bumped with it: the tiles it enters or leaves are baked again. */
  let grassArea: Rect4 | undefined,
    grassStamp = 0;
  const tuftless = new WeakMap<DisplayList, DisplayList>();
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, clips: 0, ops: 0, fanTriangles: 0, solidTriangles: 0, strokeTriangles: 0, spriteTriangles: 0, late: 0, lateTotal: 0, bytes: 0, pending: 0, recorded: 0, recordMs: 0 };
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];

  const prepare = function* (light: boolean): Generator<GeometryPreparationStep, Drawing> {
    const recorded = yield* host.record(light);
    const { list } = recorded;
    if (list.unsupported) throw new Error(list.unsupported);
    if (!recorded.rebound) {
      stats.recorded++;
      stats.recordMs = Math.max(stats.recordMs, list.stats.recordMs);
    }
    const split = host.ink ? markIndex(list, CRISP_MARK) : 0;
    let lastComposite = -1;
    for (let i = 0; i < list.ops.length; i++) {
      const op = list.ops[i];
      if (op.type === 'clear' || op.composite !== 'source-over') lastComposite = i;
    }
    const isolated = lastComposite >= 0;
    // Only the prefix through the last erase or blend needs a private destination. Source-over
    // roads, walls and bridges go directly to the scene at its sample density.
    const end = Math.max(split, lastComposite + 1);
    const [whole, over] = isolated && end < list.ops.length ? splitList(list, end) : [list, undefined];
    const [below, above] = split > 0 ? splitList(whole, split) : [undefined, whole];
    const paint = host.drapeInputs(light);
    yield* raster.prepareSteps(list, host.invalidate);
    const multiplyGroup = isolated && whole.ops.every(op => op.type !== 'clear' && (op.composite === 'source-over' || op.composite === 'multiply'));
    const tufts = new Set<DrawOp>();
    for (const mark of list.marks ?? []) if (mark.name === TUFT_MARK && list.ops[mark.at]?.type === 'sprites') tufts.add(list.ops[mark.at]);
    return { whole, above, below, over, isolated, multiplyGroup, directInk: isolated && lastComposite < split, paint, tufts };
  };

  const cancel = (): void => {
    pending?.return(undefined);
    pending = undefined;
    pendingKey = undefined;
  };
  const fail = (error: unknown, stage: 'upload' | 'present'): void => {
    cancel();
    if (raster.lost) return;
    const message = error instanceof Error ? error.message : String(error);
    failed = new GpuStageError(stage, 'overlay', message, contextGeneration(gl), pendingContent, undefined, { cause: error });
    console.warn(`Live overlay: ${message}`);
  };

  type InkFrame = Pick<LiveFrame, 'view' | 'quality' | 'worldToPixel' | 'target' | 'width' | 'height' | 'dpr'>;
  const resetStats = (): void => {
    stats.drawCalls = stats.triangles = stats.ms = stats.clips = stats.ops = stats.fanTriangles = stats.solidTriangles = stats.strokeTriangles = stats.spriteTriangles = stats.late = 0;
  };
  const addStats = (part: LiveLayerStats): void => {
    for (const key of ['drawCalls', 'triangles', 'ms', 'clips', 'ops', 'fanTriangles', 'solidTriangles', 'strokeTriangles', 'spriteTriangles', 'late']) stats[key] += part[key] ?? 0;
  };
  /** `list` without its grass tuft batches: the same ops, so their prepared geometry and instances serve it. */
  const withoutTufts = (list: DisplayList, tufts: ReadonlySet<DrawOp>): DisplayList => {
    let bare = tuftless.get(list);
    if (!bare) {
      const ops = list.ops.filter(op => !tufts.has(op));
      tuftless.set(list, (bare = ops.length === list.ops.length ? list : { width: list.width, height: list.height, ops, stats: { ...list.stats, ops: ops.length } }));
    }
    return bare;
  };
  /** A new 3D grass area: the drape tiles of the old and the new one show their tufts again or leave them. */
  const noteGrass = (): void => {
    const area = host.grass?.()?.grassArea();
    if (area === grassArea || (area && grassArea && area.minX === grassArea.minX && area.minY === grassArea.minY && area.maxX === grassArea.maxX && area.maxY === grassArea.maxY)) return;
    drapeRevision.bump([grassArea, area].filter((box): box is Rect4 => !!box));
    grassArea = area;
    grassStamp++;
  };
  const draw = (frame: InkFrame, pass: 'group' | 'over' | 'drape', multiplyGroup = false, bareTufts = false): void => {
    const [sx, sy, tx, ty] = frame.worldToPixel;
    post[0] = sx;
    post[3] = sy;
    post[4] = tx;
    post[5] = ty;
    scissor[0] = tx;
    scissor[1] = ty;
    scissor[2] = sx * host.size + tx;
    scissor[3] = sy * host.size + ty;
    if (pass !== 'over') resetStats();
    const replay = (whole: DisplayList): void => {
      const list = bareTufts && shown?.tufts.size ? withoutTufts(whole, shown.tufts) : whole;
      if (!list.ops.length) return;
      const part = (parts[0] ??= { list, post, scissor });
      part.list = list;
      part.dpr = frame.dpr;
      raster.replayLive(parts, frame.target, frame.width, frame.height, multiplyGroup);
      const { fan, solid, stroke, sprite, late } = raster.liveTally();
      const { drawCalls, triangles, ms, ops, clips } = raster.lastStats();
      addStats({ drawCalls, triangles, ms, ops, clips, fanTriangles: fan, solidTriangles: solid, strokeTriangles: stroke, spriteTriangles: sprite, late });
    };
    if (pass === 'over') {
      const before = stats.late;
      if (shown?.directInk && host.ink?.visible()) {
        host.ink.draw(frame);
        addStats(host.ink.stats());
      }
      if (shown?.over) replay(shown.over);
      stats.lateTotal += stats.late - before;
      return;
    }
    if (host.ink?.visible() && !(pass === 'group' && shown?.directInk)) {
      if (shown?.below) replay(shown.below);
      host.ink.draw(pass === 'drape' ? { ...frame, drapeTile: true } : frame);
      addStats(host.ink.stats());
      if (shown) replay(shown.above);
    } else if (shown) replay(shown.whole);
    if (pass === 'drape' && shown?.over) replay(shown.over);
    stats.lateTotal += stats.late;
  };
  /** One presentation error keeps `shown` on screen and prepares the drawing again; only an error that survives
   * PRESENT_RETRIES re-preparations is sticky (a transient state of the vector engine must not remove the layer). */
  const presentFailed = (error: unknown): void => {
    if (retrying) return;
    if (presentRetries >= PRESENT_RETRIES) {
      fail(error, 'present');
      return;
    }
    presentRetries++;
    retrying = true;
    console.warn(`Live overlay: ${error instanceof Error ? error.message : String(error)} (preparing again)`);
    cancel();
    shownKey = undefined;
    host.invalidate();
  };
  const failure = (): GpuStageError | undefined => (failed?.stage === 'present' || (!shown && !host.ink?.visible()) ? failed : undefined);
  const drawable = (): boolean => !failure() && !raster.lost && host.active() && (!!shown || !!host.ink?.visible());
  const invalidate = (): void => {
    cancel();
    failed = undefined;
    presentRetries = 0;
    retrying = false;
    shownKey = undefined;
  };

  return {
    name: 'overlay',
    isolated: true,
    requiresIsolation: () => !!shown?.isolated,
    multiplyGroup: () => !!shown?.multiplyGroup,
    failure,
    ready: drawable,
    contributes: () => !!(shown?.whole.ops.length || shown?.over?.ops.length || host.ink?.visible()),
    submittedWork: () => inkSubmitted || vectorSubmission(gl) !== beforeWork,
    drape: {
      key: () => {
        if (failed && !shown) throw failed;
        if (!host.active()) return ['overlay'];
        if (shown?.tufts.size) noteGrass();
        if (shown && host.ink?.ready() !== false) return ['overlay', ...shown.paint, host.ink?.content(), host.ink?.revision(), grassStamp];
      },
      revision: () => drapeRevision.value(),
      contentChanges: since => drapeRevision.changesSince(since),
      ready: () => {
        const error = failure();
        if (error) throw error;
        return !host.active() || (!!shown && shownKey === host.key(shownLight) && shownContent === host.contentRevision() && (!host.ink || host.ink.ready()));
      },
      paint(tile) {
        if (!drawable()) return;
        const target = tile.group();
        const { rect, pixels, scale } = tile,
          s = pixels / (rect.maxX - rect.minX),
          bareTufts = !!shown?.tufts.size && !!grassArea && !!host.grass?.()?.coversGrass(rect.minX, rect.minY, rect.maxX, rect.maxY);
        draw({ view: { cx: (rect.minX + rect.maxX) / 2, cy: (rect.minY + rect.maxY) / 2, scale }, quality: 'full', worldToPixel: [s, s, -rect.minX * s, -rect.minY * s], target, width: pixels, height: pixels, dpr: s / scale }, 'drape', false, bareTufts);
        tile.putGroup(1);
      },
    },
    draw(frame, multiplyGroup) {
      try {
        draw(frame, 'group', multiplyGroup);
        if (!retrying) presentRetries = 0;
      } catch (error) {
        presentFailed(error);
      } finally {
        resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    drawOver(frame) {
      if (!shown?.over && !shown?.directInk) return;
      try {
        draw(frame, 'over');
      } catch (error) {
        presentFailed(error);
      } finally {
        resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    work(budget, frame) {
      beforeWork = vectorSubmission(gl);
      inkSubmitted = false;
      if (!frame || failed?.stage === 'present' || raster.lost || !host.active()) return false;
      const deadline = host.now() + budget;
      let key: string | undefined,
        content = -1,
        inkWork = false;
      try {
        const inkBefore = host.ink?.revision();
        inkWork = host.ink?.work(budget * 0.5, frame) ?? false;
        if (inkBefore !== host.ink?.revision()) {
          drapeRevision.bump();
          host.invalidate();
        }
        const light = frame.quality === 'light' && !frame.camera.tilted;
        content = host.contentRevision();
        if (frame.moving && shownKey !== undefined && !pending && !checkLook && content === shownContent && light === shownLight) return inkWork;
        key = host.key(light);
        checkLook = false;
        if (failed && failedKey === key && failed.revision === content) return inkWork;
        failed = undefined;
        if (shownKey === key && shownContent === content) {
          cancel();
          return inkWork;
        }
        if (!raster.warm()) return true;
        if (!pending || pendingKey !== key || pendingContent !== content) {
          cancel();
          pendingKey = key;
          pendingContent = content;
          pending = prepare(light);
        }
        do {
          const next = pending.next();
          if (!next.done) {
            if (next.value === 'worker') return true;
            continue;
          }
          const boxes = shownKey === key ? host.contentChanges(shownContent) : undefined;
          shown = next.value;
          shownLight = light;
          shownKey = key;
          shownContent = content;
          pending = undefined;
          retrying = false;
          drapeRevision.bump(boxes);
          host.invalidate();
          return inkWork;
        } while (host.now() < deadline);
        return true;
      } catch (error) {
        failedKey = key;
        pendingContent = content;
        retrying = false;
        fail(error, 'upload');
        return inkWork;
      } finally {
        inkSubmitted = host.ink?.submittedWork?.() ?? false;
        stats.pending = pending || !shown || inkWork ? 1 : 0;
        stats.contourRevision = host.ink?.revision() ?? 0;
        stats.bytes = raster.bytes() + (host.ink?.stats().bytes ?? 0);
        if (inkSubmitted || vectorSubmission(gl) !== beforeWork) resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    invalidate,
    lookChanged() {
      checkLook = true;
      failed = undefined;
      presentRetries = 0;
      retrying = false;
    },
    contextLost() {
      invalidate();
      raster.dropContext();
      host.ink?.contextLost();
      shown = undefined;
    },
    stats: () => stats,
    dispose() {
      cancel();
      raster.dispose();
    },
  };
}
