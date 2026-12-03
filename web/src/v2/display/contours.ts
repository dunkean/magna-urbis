/**
 * Contour lines of the map, retained as transparent coverage on the overlay (above the land-use tints and the parchment backdrop that
 * would hide a ground-shader line).
 *
 * The paths come from render/cityContours.ts, computed in a worker; this object holds the look decision, the Canvas
 * strokes and the wait for paths still in the worker. Called by the cartography's semantic hook and by the captures,
 * which await the paths of their scale first.
 */
import { GROUND_STYLES } from '../../render/style';
import { RecOnlyPath2D } from '../../render/gpu/path';
import { RecordingCanvas, RecordingContext } from '../../render/gpu/recorder';
import { ColorSlot, CONTOUR_THIN_OPACITY, type ContourTint } from '../../render/gpu/contract';
import { createContourInk, type ContourInkSource, type OverlayInk } from '../../render/live/contourInk';
import { terrainStyle } from '../../render/terrainStyle';
import type { TerrainData } from '../../../../rust/bridge/terrain';
import { effectiveTerrainSettings } from '../terrainSettings';
import { isFantasyStyle } from '../../../../rust/bridge/fantasyPainting';
import { contourDrawOf } from '../../render/composition';
import type { Rect } from '../../render/tileindex';
import { cityContourPaths, cityFineContours, cityContoursPending, cityContourPathsPending, cityContourPathsReady } from '../../render/cityContours';
import { CANVAS_MAP_STROKES, mapStrokeWidth } from '../../render/strokes';
import { countWork } from '../../render/workCount';
import { contourRaster, contourRasterSide, contourTint, paintContourRaster } from '../../render/contourRaster';
import type { Contours } from './contract';
import type { MapState } from './mapState';

/** Squares per side of the map a contour set is cut into: a paint strokes the chunks under its rectangle, not the
 * whole map's lines (a stroke of a map-wide path costs the whole path on every tile and in every band). */
const CHUNKS_PER_SIDE = 16;
interface ContourChunk {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  d: string;
  path?: Path2D;
  recorded?: Path2D;
  /** Decimated recordings by vertex spacing: the full-detail list reuses the far levels' uploaded geometry. */
  spaced?: Map<number, Path2D>;
}
type ContourSet = { thin: string; index: string };
/** The chunks of each set, kept as long as its cached strings. */
const CONTOUR_CHUNKS = new WeakMap<ContourSet, Partial<Record<'thin' | 'index', ContourChunk[]>>>();
/** Contour data is absolute M/L/Z only, written with fixed decimals. A character scan: map-wide sets hold megabytes,
 * which a regular expression and split parse an order of magnitude slower. `point` gets each vertex and the offset of
 * its command, `close` each Z. */
function scanContourPath(d: string, point: (move: boolean, x: number, y: number, at: number) => void, close?: () => void): void {
  const n = d.length;
  let i = 0;
  const num = (): number => {
    let sign = 1,
      whole = 0,
      frac = 0,
      div = 1,
      c = d.charCodeAt(i);
    if (c === 45) {
      sign = -1;
      i++;
    }
    while (i < n && (c = d.charCodeAt(i)) >= 48 && c <= 57) {
      whole = whole * 10 + c - 48;
      i++;
    }
    if (d.charCodeAt(i) === 46) {
      i++;
      while (i < n && (c = d.charCodeAt(i)) >= 48 && c <= 57) {
        frac = frac * 10 + c - 48;
        div *= 10;
        i++;
      }
    }
    return sign * (whole + frac / div);
  };
  while (i < n) {
    const at = i,
      c = d.charCodeAt(i++);
    if (c === 90) close?.();
    else if (c === 77 || c === 76) {
      const x = num();
      i++;
      const y = num();
      point(c === 77, x, y, at);
    }
  }
}
/** The GPU engine cannot record a native Path2D(string), so it gets the same lines as a RecPath2D. */
function recordedContourPath(d: string, spacing = 0): Path2D {
  const path = new RecOnlyPath2D();
  let x = 0,
    y = 0,
    endX = 0,
    endY = 0,
    omitted = false;
  const end = (): void => {
    if (omitted) path.lineTo(endX, endY);
    omitted = false;
  };
  scanContourPath(
    d,
    (move, px, py) => {
      if (move) {
        end();
        path.moveTo(px, py);
      } else if (spacing && (px - x) ** 2 + (py - y) ** 2 < spacing ** 2) {
        endX = px;
        endY = py;
        omitted = true;
        return;
      } else path.lineTo(px, py);
      x = px;
      y = py;
      omitted = false;
    },
    () => {
      end();
      path.closePath();
    },
  );
  end();
  return path;
}
/** The lines of a set cut by square, once per set: each line goes whole to the square of its centre and a chunk's box
 * is its lines' union, so the chunks that meet a rectangle hold every line that reaches it, each stroked as before. */
function contourChunks(set: ContourSet, kind: 'thin' | 'index', size: number): ContourChunk[] {
  let held = CONTOUR_CHUNKS.get(set);
  if (!held) CONTOUR_CHUNKS.set(set, (held = {}));
  const known = held[kind];
  if (known) return known;
  countWork('contour.chunkSplit');
  const d = set[kind],
    cell = size / CHUNKS_PER_SIDE,
    squares = new Map<number, { minX: number; minY: number; maxX: number; maxY: number; parts: string[] }>();
  let start = -1,
    minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const square = (v: number): number => Math.max(0, Math.min(CHUNKS_PER_SIDE - 1, Math.floor(v / cell)));
  const flush = (end: number): void => {
    if (start < 0 || !(maxX >= minX)) return;
    const key = square((minY + maxY) / 2) * CHUNKS_PER_SIDE + square((minX + maxX) / 2);
    let sq = squares.get(key);
    if (!sq) squares.set(key, (sq = { minX, minY, maxX, maxY, parts: [] }));
    sq.minX = Math.min(sq.minX, minX);
    sq.minY = Math.min(sq.minY, minY);
    sq.maxX = Math.max(sq.maxX, maxX);
    sq.maxY = Math.max(sq.maxY, maxY);
    sq.parts.push(d.slice(start, end));
  };
  scanContourPath(d, (move, x, y, at) => {
    if (move) {
      flush(at);
      start = at;
      minX = minY = Infinity;
      maxX = maxY = -Infinity;
    }
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });
  flush(d.length);
  return (held[kind] = [...squares.values()].map(({ parts, ...box }) => ({ ...box, d: parts.join('') })));
}
const spacedPath = (chunk: ContourChunk, spacing: number): Path2D => {
  let path = (chunk.spaced ??= new Map()).get(spacing);
  if (!path) chunk.spaced.set(spacing, (path = recordedContourPath(chunk.d, spacing)));
  return path;
};
const chunkPath = (chunk: ContourChunk, recording: boolean): Path2D => {
  if (recording) return (chunk.recorded ??= recordedContourPath(chunk.d));
  return (chunk.path ??= new Path2D(chunk.d));
};

/** The view scale (CSS px per metre) from which survey contours prepare their full-detail level, ahead of its 0.3 start. */
const SURVEY_DETAIL_SOON = 0.2;
type ContourLevel = { paths: ContourSet; min: number; max: number; spacing?: number };

function recordContourInk(levels: readonly ContourLevel[], size: number, topographic: boolean) {
  const canvas = new RecordingCanvas(size, size);
  const ctx = canvas.getContext('2d')! as unknown as RecordingContext;
  const pigment = new ColorSlot();
  const width = { contourThinW: 1, contourIndexW: 1 };
  ctx.strokeStyle = pigment;
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const { paths, min, max, spacing } of levels)
    for (const kind of ['thin', 'index'] as const) {
      ctx.globalAlpha = kind === 'thin' ? CONTOUR_THIN_OPACITY : 1;
      const widthAt = (scale: number): number => (scale >= min && scale < max ? contourWidths(width, scale, topographic)[kind] * scale : 0);
      ctx.strokePaths(
        contourChunks(paths, kind, size).map(chunk => (spacing ? spacedPath(chunk, spacing) : chunkPath(chunk, true))),
        widthAt,
      );
    }
  countWork('contour.record');
  return { list: canvas.finish(), pigment, width };
}

export class ContourInk implements Contours {
  revision = 0;
  private contourWaiters = new Map<TerrainData, Set<() => void>>();
  private liveInks = new Map<WebGL2RenderingContext, OverlayInk>();
  private landform?: { revision: number; settings: MapState['settings']; size: number; look: { landform: string } | undefined };
  private liveAppearance?: Pick<MapState, 'townContent' | 'native' | 'settings' | 'resolved' | 'exportLayers' | 'world'> & { contours: number; source?: ContourInkSource; tint?: ContourTint; thin?: number; index?: number; coarse?: boolean };
  private liveLists = new WeakMap<ContourSet, ReturnType<typeof recordContourInk>>();
  /** Survey sets whose full-detail level a near view asked for: from then on their list carries it. */
  private fullLists = new WeakMap<ContourSet, ReturnType<typeof recordContourInk>>();
  private platePaint?: { resolved: MapState['resolved']; tint: ContourTint };

  createLiveInk(gl: WebGL2RenderingContext): OverlayInk | undefined {
    let ink = this.liveInks.get(gl);
    if (!ink) {
      ink = createContourInk(
        gl,
        scale => this.liveSource(scale),
        () => this.map.invalidate(),
      );
      if (ink) this.liveInks.set(gl, ink);
    }
    return ink;
  }
  releaseLiveInk(gl: WebGL2RenderingContext): void {
    this.liveInks.get(gl)?.dispose();
    this.liveInks.delete(gl);
  }
  private liveSource(scale: number): ContourInkSource | null | undefined {
    const previous = this.liveAppearance;
    if (
      previous &&
      !(previous.coarse && scale >= SURVEY_DETAIL_SOON) &&
      previous.townContent === this.map.townContent &&
      previous.contours === this.revision &&
      previous.native === this.map.native &&
      previous.resolved === this.map.resolved &&
      previous.settings === this.map.settings &&
      previous.exportLayers === this.map.exportLayers &&
      previous.world === this.map.world
    )
      return previous.source;
    const appearance = { townContent: this.map.townContent, contours: this.revision, native: this.map.native, resolved: this.map.resolved, settings: this.map.settings, exportLayers: this.map.exportLayers, world: this.map.world };
    const look = this.contourLook();
    if (!look) {
      this.liveAppearance = appearance;
      return undefined;
    }
    const r = this.map.resolved!,
      terrain = this.map.native!,
      mode = contourDrawOf(r.composition.recipe);
    const topographic = !!GROUND_STYLES[r.composition.recipe.ground.variant].surveyContours;
    const fixed = topographic || mode.detail === 'fixed',
      scales = fixed ? [0] : [0.0625, 0.25, 1];
    const sets = scales.map(scale => cityContourPaths(terrain, look.landform, scale, topographic, this.contoursReady, mode.detail, mode.sparse));
    if (scales.some(scale => cityContourPathsPending(terrain, look.landform, scale, topographic, mode.detail, mode.sparse))) {
      return null;
    }
    const pal = terrainStyle(r.ground.style, r.palette.colors).palette;
    const paths = sets[0];
    // Large survey maps upload the full-detail level only once a view nears its scale; until it is ready the
    // 2 m-spaced level keeps drawing (the overlay ink shows its last list until the next one is prepared).
    const full = topographic && (this.fullLists.has(paths) || scale >= SURVEY_DETAIL_SOON),
      lists = full ? this.fullLists : this.liveLists;
    let ink = lists.get(paths);
    if (!ink) {
      const levels: ContourLevel[] = !fixed
        ? [
            { paths, min: 0, max: 0.125 },
            { paths: sets[1], min: 0.125, max: 0.5 },
            { paths: sets[2], min: 0.5, max: Infinity },
          ]
        : topographic
          ? // Survey contours are dense: a far level keeps about one vertex per 0.6 px of its finest scale, so the map-wide
            // view neither uploads nor strokes every survey vertex (each level is retained geometry of its own).
            [
              { paths, min: 0, max: 0.075, spacing: 8 },
              ...(full
                ? [
                    { paths, min: 0.075, max: 0.3, spacing: 2 },
                    { paths, min: 0.3, max: Infinity },
                  ]
                : [{ paths, min: 0.075, max: Infinity, spacing: 2 }]),
            ]
          : [{ paths, min: 0, max: Infinity }];
      ink = recordContourInk(levels, terrain.width, topographic);
      lists.set(paths, ink);
    }
    const binding = ink,
      tint = this.tint(pal, mode.opacity),
      thin = pal.contourThinW ?? 1,
      index = pal.contourIndexW;
    const source: ContourInkSource =
      previous?.source?.list === binding.list && previous.thin === thin && previous.index === index && previous.tint?.rgba.every((channel, i) => channel === tint.rgba[i])
        ? previous.source
        : {
            list: binding.list,
            applyLook() {
              binding.pigment.rgba.set(tint.rgba);
              binding.width.contourThinW = thin;
              binding.width.contourIndexW = index;
            },
          };
    this.liveAppearance = { ...appearance, source, tint, thin, index, coarse: topographic && !full };
    return source;
  }
  private tint(palette: Parameters<typeof contourTint>[0], opacity: number): ContourTint {
    if (this.platePaint?.resolved !== this.map.resolved) this.platePaint = { resolved: this.map.resolved, tint: contourTint(palette, opacity) };
    return this.platePaint!.tint;
  }
  dispose(): void {
    for (const ink of this.liveInks.values()) ink.dispose();
    this.liveInks.clear();
    this.liveAppearance = undefined;
    this.liveLists = new WeakMap();
    this.fullLists = new WeakMap();
  }

  constructor(private readonly map: MapState) {}

  pending(): number {
    return cityContoursPending(this.map.native) + this.contourWaiters.size;
  }
  private contoursReady = (): void => {
    if (this.map.disposed) return;
    this.revision++;
    this.map.invalidate();
  };
  private afterContours(ready: () => void): void {
    const terrain = this.map.native!;
    let callbacks = this.contourWaiters.get(terrain);
    if (callbacks) {
      callbacks.add(ready);
      return;
    }
    callbacks = new Set([ready]);
    this.contourWaiters.set(terrain, callbacks);
    const poll = (): void => {
      if (this.map.disposed) {
        this.contourWaiters.delete(terrain);
        return;
      }
      if (cityContoursPending(terrain)) {
        setTimeout(poll, 32);
        return;
      }
      this.contourWaiters.delete(terrain);
      for (const callback of callbacks!) callback();
    };
    setTimeout(poll, 32);
  }
  async contoursAt(scale: number, box: Rect): Promise<void> {
    const look = this.contourLook(),
      terrain = this.map.native;
    if (!look || !terrain) return;
    const topographic = !!GROUND_STYLES[this.map.resolved!.composition.recipe.ground.variant].surveyContours,
      mode = contourDrawOf(this.map.resolved!.composition.recipe);
    if (!topographic && mode.detail === 'zoom') cityFineContours(terrain, look.landform, scale, box);
    await cityContourPathsReady(terrain, look.landform, scale, topographic, mode.detail, mode.sparse);
    while (cityContoursPending(terrain)) await new Promise(resolve => setTimeout(resolve, 16));
  }
  pendingAt(mpp: number): boolean {
    const look = this.contourLook();
    if (!look) return false;
    const topographic = !!GROUND_STYLES[this.map.resolved!.composition.recipe.ground.variant].surveyContours,
      mode = contourDrawOf(this.map.resolved!.composition.recipe);
    // Other sets (fine blocks, ordinary zoom levels) are traced synchronously when painted: never missing.
    if (!topographic && mode.detail !== 'fixed') return false;
    // The fixed set has no scale (its key ignores it); scale 0 also keeps out the fine blocks warming for the view.
    return cityContourPathsPending(this.map.native!, look.landform, mode.detail === 'fixed' ? 0 : 1 / mpp, topographic, mode.detail, mode.sparse);
  }
  /** Contours are drawn on the vector overlay, above the land-use tints and the parchment backdrop that would hide a ground-shader line. */
  contourLook(): { landform: string } | undefined {
    const r = this.map.resolved,
      t = this.map.native,
      world = this.map.world;
    if (!r || !t || !world || !r.ground.contours || this.map.exportLayers.terrain === false || (!this.map.layers().relief && !GROUND_STYLES[r.composition.variant].surveyContours) || t.caveMask.length || isFantasyStyle(r.ground.style)) return undefined;
    // The appearance revision also changes when settings are edited in place. Deriving the entire terrain recipe
    // just to read its relief in every region-key/readiness query otherwise allocates on every navigation frame.
    if (!this.landform || this.landform.revision !== this.map.townContent || this.landform.settings !== this.map.settings || this.landform.size !== world.mapSize) {
      const landform = effectiveTerrainSettings(this.map.settings!, world.mapSize).relief;
      this.landform = { revision: this.map.townContent, settings: this.map.settings, size: world.mapSize, look: landform === 'cavern' ? undefined : { landform } };
    }
    return this.landform.look;
  }
  /** Same screen weight at every zoom; close views split the interval (cityFineContours) instead of losing the lines on flat ground. */
  paintContours(ctx: CanvasRenderingContext2D, viewport: { minX: number; minY: number; maxX: number; maxY: number }, mpp: number, light = false): boolean {
    const look = this.contourLook();
    if (!look) return false;
    const pal = terrainStyle(this.map.resolved!.ground.style, this.map.resolved!.palette.colors).palette,
      sc = 1 / mpp;
    const farLight = light && sc < 1;
    const topographic = !!GROUND_STYLES[this.map.resolved!.composition.recipe.ground.variant].surveyContours,
      mode = contourDrawOf(this.map.resolved!.composition.recipe),
      recording = ctx instanceof RecordingContext,
      size = this.map.native!.width;
    const fixed = mode.detail === 'fixed' || topographic;
    let sets: ContourSet[] | undefined;
    if (fixed) {
      const paths = cityContourPaths(this.map.native!, look.landform, 0, topographic, undefined, 'fixed', mode.sparse);
      if (cityContourPathsPending(this.map.native!, look.landform, 0, topographic, 'fixed', mode.sparse)) {
        this.afterContours(this.contoursReady);
        return false;
      }
      if (!paths.step) return false;
      if (recording || ctx.getTransform().a <= contourRasterSide(size) / size) {
        const plate = contourRaster(this.map.native!, paths, pal, topographic),
          x = Math.max(0, viewport.minX),
          y = Math.max(0, viewport.minY),
          w = Math.min(plate.worldSize, viewport.maxX) - x,
          h = Math.min(plate.worldSize, viewport.maxY) - y;
        if (!(w > 0 && h > 0)) return false;
        paintContourRaster(ctx, plate, this.tint(pal, mode.opacity), x, y, w, h);
        return true;
      }
      sets = [paths];
    }
    // At magnification, fixed looks stroke the same paths at the canvas resolution.
    if (!sets) {
      const fine = farLight ? undefined : cityFineContours(this.map.native!, look.landform, sc, viewport);
      sets = fine?.blocks ?? [cityContourPaths(this.map.native!, look.landform, sc, topographic, undefined, mode.detail, mode.sparse)].filter(paths => paths.step);
    }
    if (cityContoursPending(this.map.native)) this.afterContours(this.contoursReady);
    if (!sets.length) return false;
    ctx.save();
    ctx.strokeStyle = pal.contour;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = pal.contourOpacity * 0.7 * mode.opacity;
    const { thin, index } = contourWidths(pal, sc, topographic);
    ctx.lineWidth = thin;
    const reach = Math.max(thin, index);
    countWork(recording ? 'contour.record' : 'contour.canvas');
    let strokes = 0;
    const stroke = (kind: 'thin' | 'index'): void => {
      for (const set of sets)
        if (set[kind])
          for (const chunk of contourChunks(set, kind, size))
            if (chunk.maxX + reach >= viewport.minX && chunk.minX - reach <= viewport.maxX && chunk.maxY + reach >= viewport.minY && chunk.minY - reach <= viewport.maxY) {
              ctx.stroke(chunkPath(chunk, recording));
              strokes++;
            }
    };
    if (fixed || !farLight) stroke('thin');
    ctx.globalAlpha = pal.contourOpacity * mode.opacity;
    ctx.lineWidth = index;
    stroke('index');
    countWork('contour.chunksStroked', strokes);
    ctx.restore();
    return true;
  }
}

function contourWidths(palette: Pick<Parameters<typeof contourRaster>[2], 'contourThinW' | 'contourIndexW'>, scale: number, topographic: boolean): { thin: number; index: number } {
  const weight = topographic ? 1 / 1.4 : 1;
  return { thin: mapStrokeWidth(CANVAS_MAP_STROKES.contour, scale, (palette.contourThinW ?? 1) * weight), index: mapStrokeWidth(CANVAS_MAP_STROKES.contourIndex, scale, (palette.contourIndexW / 1.6) * weight) };
}
