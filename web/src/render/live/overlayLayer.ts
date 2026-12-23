import { DrapeCoverage } from '../world/contract';
import { Retained } from './retained';
/** One prepared world drawing serves both the overhead map and the terrain drape. */
import { resetLiveState, type LiveFrame, type LiveLayer, type LiveLayerStats, type CoverageQuery } from './contract';
import { CRISP_MARK, WATER_MARK, SHEET_TREES_BEGIN, SHEET_TREES_END, TUFT_MARK, type DisplayList, type DrawOp, type GeometryPreparationStep, type LivePart } from '../gpu/contract';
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
  grass?(): CoverageQuery | undefined;
  sheetTrees?(): CoverageQuery | undefined;
  /** Draws over the water of an overhead frame, under its roads: the crowns of the bank trees painted in the ground below.
   * Undefined when this frame has none. */
  overWater?(frame: LiveFrame): (() => void) | undefined;
}

interface Drawing {
  whole: DisplayList;
  above: DisplayList;
  over?: DisplayList;
  below?: DisplayList;
  /** The last part, `over` or else `above`, cut after its water, for `overWater`. */
  aroundCrowns?: readonly [DisplayList, DisplayList];
  isolated: boolean;
  multiplyGroup: boolean;
  directInk: boolean;
  paint: readonly unknown[];
  coveredOps: ReadonlyMap<DrawOp, number>;
  coverageMask: number;
}

/** Re-preparations of the drawing after presentation errors before the failure is reported and sticks. */
const PRESENT_RETRIES = 2;

export function createOverlayLayer(gl: WebGL2RenderingContext, host: OverlayHost): LiveLayer | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  const drawing = new Retained<string, Drawing>();
  let shownLight = false,
    checkLook = false,
    failed: GpuStageError | undefined,
    beforeWork = 0,
    inkSubmitted = false,
    /** Re-preparations asked by presentation errors since the last frame that drew; one is in flight while `retrying`. */
    presentRetries = 0,
    retrying = false;
  const drapeRevision = new RegionalRevision();
  const coverageVariants = new WeakMap<DisplayList, Map<number, DisplayList>>();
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
    const last = over ?? above,
      lastStart = list.ops.length - last.ops.length,
      waterEnd = host.overWater ? markIndex(list, WATER_MARK) : -1;
    const aroundCrowns = waterEnd > lastStart ? splitList(last, waterEnd - lastStart) : undefined;
    const paint = host.drapeInputs(light);
    yield* raster.prepareSteps(list, host.invalidate);
    const multiplyGroup = isolated && whole.ops.every(op => op.type !== 'clear' && (op.composite === 'source-over' || op.composite === 'multiply'));
    const coveredOps = new Map<DrawOp, number>();
    let coverageMask = 0;
    let treeStart = 0;
    for (const mark of list.marks ?? []) {
      if (mark.name === TUFT_MARK && list.ops[mark.at]?.type === 'sprites') {
        coverageMask |= 1 << DrapeCoverage.Grass;
        coveredOps.set(list.ops[mark.at], 1 << DrapeCoverage.Grass);
      } else if (mark.name === SHEET_TREES_BEGIN) treeStart = mark.at;
      else if (mark.name === SHEET_TREES_END && treeStart < mark.at) {
        coverageMask |= 1 << DrapeCoverage.SheetTrees;
        for (let i = treeStart; i < mark.at; i++) coveredOps.set(list.ops[i], 1 << DrapeCoverage.SheetTrees);
      }
    }
    return { whole, above, below, over, aroundCrowns, isolated, multiplyGroup, directInk: isolated && lastComposite < split, paint, coveredOps, coverageMask };
  };

  const fail = (error: unknown, stage: 'upload' | 'present', content = host.contentRevision()): void => {
    if (raster.lost) return;
    const message = error instanceof Error ? error.message : String(error);
    failed = new GpuStageError(stage, 'overlay', message, contextGeneration(gl), content, undefined, { cause: error });
    console.warn(`Live overlay: ${message}`);
  };

  type InkFrame = Pick<LiveFrame, 'view' | 'quality' | 'worldToPixel' | 'target' | 'width' | 'height' | 'dpr'>;
  const resetStats = (): void => {
    stats.drawCalls = stats.triangles = stats.ms = stats.clips = stats.ops = stats.fanTriangles = stats.solidTriangles = stats.strokeTriangles = stats.spriteTriangles = stats.late = 0;
  };
  const addStats = (part: LiveLayerStats): void => {
    for (const key of ['drawCalls', 'triangles', 'ms', 'clips', 'ops', 'fanTriangles', 'solidTriangles', 'strokeTriangles', 'spriteTriangles', 'late']) stats[key] += part[key] ?? 0;
  };
  /** Retain the same prepared ops, omitting symbols whose standing plants cover the drape tile. */
  const withCoverage = (list: DisplayList, shown: Drawing, coverage: number): DisplayList => {
    const mask = shown.coverageMask & coverage;
    if (!mask) return list;
    let variants = coverageVariants.get(list);
    if (!variants) coverageVariants.set(list, (variants = new Map()));
    let covered = variants.get(mask);
    if (!covered) {
      const ops = list.ops.filter(op => !((shown.coveredOps.get(op) ?? 0) & mask));
      covered = ops.length === list.ops.length ? list : { width: list.width, height: list.height, ops, stats: { ...list.stats, ops: ops.length } };
      variants.set(mask, covered);
    }
    return covered;
  };
  const draw = (frame: InkFrame, pass: 'group' | 'over' | 'drape', multiplyGroup = false, coverage = 0, crowns?: () => void): void => {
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
      const list = coverage && drawing.shown ? withCoverage(whole, drawing.shown, coverage) : whole;
      if (!list.ops.length) return;
      const part = (parts[0] ??= { list, post, scissor });
      part.list = list;
      part.dpr = frame.dpr;
      raster.replayLive(parts, frame.target, frame.width, frame.height, multiplyGroup);
      const { fan, solid, stroke, sprite, late } = raster.liveTally();
      const { drawCalls, triangles, ms, ops, clips } = raster.lastStats();
      addStats({ drawCalls, triangles, ms, ops, clips, fanTriangles: fan, solidTriangles: solid, strokeTriangles: stroke, spriteTriangles: sprite, late });
    };
    /** The last part of the drawing, with the crowns between its water and its roads. */
    const replayLast = (shown: Drawing): void => {
      if (!crowns || !shown.aroundCrowns) return replay(shown.over ?? shown.above);
      const [water, rest] = shown.aroundCrowns;
      replay(water);
      resetLiveState(gl, frame.target, frame.width, frame.height);
      crowns();
      resetLiveState(gl, frame.target, frame.width, frame.height);
      replay(rest);
    };
    if (pass === 'over') {
      const before = stats.late;
      if (drawing.shown?.directInk && host.ink?.visible()) {
        host.ink.draw(frame);
        addStats(host.ink.stats());
      }
      if (drawing.shown?.over) replayLast(drawing.shown);
      stats.lateTotal += stats.late - before;
      return;
    }
    if (host.ink?.visible() && !(pass === 'group' && drawing.shown?.directInk)) {
      if (drawing.shown?.below) replay(drawing.shown.below);
      host.ink.draw(pass === 'drape' ? { ...frame, drapeTile: true } : frame);
      addStats(host.ink.stats());
      if (drawing.shown?.over) replay(drawing.shown.above);
      else if (drawing.shown) replayLast(drawing.shown);
    } else if (drawing.shown && !drawing.shown.over && crowns) {
      if (drawing.shown.below) replay(drawing.shown.below);
      replayLast(drawing.shown);
    } else if (drawing.shown) replay(drawing.shown.whole);
    if (pass === 'drape' && drawing.shown?.over) replay(drawing.shown.over);
    stats.lateTotal += stats.late;
  };
  /** One presentation error keeps `drawing.shown` on screen and prepares the drawing again; only an error that survives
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
    drawing.invalidate();
    host.invalidate();
  };
  const failure = (): GpuStageError | undefined => (failed?.stage === 'present' || (!drawing.shown && !host.ink?.visible()) ? failed : undefined);
  const drawable = (): boolean => !failure() && !raster.lost && host.active() && (!!drawing.shown || !!host.ink?.visible());
  const invalidate = (): void => {
    drawing.invalidate();
    failed = undefined;
    presentRetries = 0;
    retrying = false;
  };

  return {
    name: 'overlay',
    isolated: true,
    requiresIsolation: () => !!drawing.shown?.isolated,
    multiplyGroup: () => !!drawing.shown?.multiplyGroup,
    failure,
    ready: frame => {
      if (frame?.exportBackground === undefined) return drawable();
      if (failed) throw failed;
      const light = frame.quality === 'light';
      return drawable() && drawing.matches(host.key(light), host.contentRevision()) && host.ink?.ready() !== false;
    },
    contributes: () => !!(drawing.shown?.whole.ops.length || drawing.shown?.over?.ops.length || host.ink?.visible()),
    submittedWork: () => inkSubmitted || vectorSubmission(gl) !== beforeWork,
    drape: {
      coverage: [
        { channel: DrapeCoverage.Grass, query: () => ((drawing.shown?.coverageMask ?? 0) & (1 << DrapeCoverage.Grass) ? host.grass?.() : undefined) },
        { channel: DrapeCoverage.SheetTrees, query: () => ((drawing.shown?.coverageMask ?? 0) & (1 << DrapeCoverage.SheetTrees) ? host.sheetTrees?.() : undefined) },
      ],
      key: () => {
        if (failed && !drawing.shown) throw failed;
        if (!host.active()) return ['overlay'];
        if (drawing.shown && host.ink?.ready() !== false) return ['overlay', ...drawing.shown.paint, host.ink?.content(), host.ink?.revision()];
      },
      revision: () => drapeRevision.value(),
      contentChanges: since => drapeRevision.changesSince(since),
      ready: () => {
        const error = failure();
        if (error) throw error;
        return !host.active() || (!!drawing.shown && drawing.matches(host.key(shownLight), host.contentRevision()) && (!host.ink || host.ink.ready()));
      },
      paint(tile) {
        if (!drawable()) return;
        const target = tile.group();
        const { rect, pixels, scale } = tile,
          s = pixels / (rect.maxX - rect.minX);
        draw({ view: { cx: (rect.minX + rect.maxX) / 2, cy: (rect.minY + rect.maxY) / 2, scale }, quality: 'full', worldToPixel: [s, s, -rect.minX * s, -rect.minY * s], target, width: pixels, height: pixels, dpr: s / scale }, 'drape', false, tile.coverage);
        tile.putGroup(1);
      },
    },
    draw(frame, multiplyGroup) {
      try {
        draw(frame, 'group', multiplyGroup, 0, host.overWater?.(frame));
        if (!retrying) presentRetries = 0;
      } catch (error) {
        presentFailed(error);
      } finally {
        resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    drawOver(frame) {
      if (!drawing.shown?.over && !drawing.shown?.directInk) return;
      try {
        draw(frame, 'over', false, 0, host.overWater?.(frame));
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
        // The quality controls the recorded world ink. A camera turn keeps the same drawing and drape revision.
        const light = frame.quality === 'light';
        content = host.contentRevision();
        if (frame.moving && drawing.current && !checkLook && content === drawing.version && light === shownLight) return inkWork;
        key = host.key(light);
        checkLook = false;
        const ticket = drawing.request(key, content);
        if (drawing.status === 'failed') return inkWork;
        failed = undefined;
        if (drawing.current) return inkWork;
        if (!raster.warm()) return true;
        const previousContent = drawing.version,
          previousKey = drawing.key;
        if (drawing.advance(ticket, () => prepare(light), deadline, host.now)) return true;
        shownLight = light;
        retrying = false;
        drapeRevision.bump(previousKey === key ? host.contentChanges(previousContent as number) : undefined);
        host.invalidate();
        return inkWork;
      } catch (error) {
        if (key !== undefined) drawing.reject(drawing.request(key, content));
        retrying = false;
        fail(error, 'upload', content);
        return inkWork;
      } finally {
        inkSubmitted = host.ink?.submittedWork?.() ?? false;
        stats.pending = Number((!drawing.current && drawing.status !== 'failed') || inkWork);
        stats.contourRevision = host.ink?.revision() ?? 0;
        stats.bytes = raster.bytes() + (host.ink?.stats().bytes ?? 0);
        if (inkSubmitted || vectorSubmission(gl) !== beforeWork) resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    invalidate,
    lookChanged() {
      checkLook = true;
      if (drawing.status === 'failed') drawing.invalidate();
      failed = undefined;
      presentRetries = 0;
      retrying = false;
    },
    contextLost() {
      invalidate();
      raster.dropContext();
      host.ink?.contextLost();
      drawing.reset();
    },
    stats: () => stats,
    dispose() {
      drawing.invalidate();
      raster.dispose();
    },
  };
}
