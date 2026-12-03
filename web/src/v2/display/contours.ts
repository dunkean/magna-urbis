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
import { RecordingContext } from '../../render/gpu/recorder';
import { ColorSlot, CONTOUR_THIN_OPACITY, type ContourTint, type RecordedPath, type StrokeOp, type DisplayList, type PathGeometry } from '../../render/gpu/contract';
import { createContourInk, type ContourInkSource, type OverlayInk } from '../../render/live/contourInk';
import { CHUNKS_PER_SIDE, prepareContourTiles, scanContourPath, splitContourLines, type ContourTile, type ContourTiles } from '../../render/cartography/contourTiles';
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

interface ContourChunk {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  d: string;
  path?: Path2D;
  recorded?: Path2D;
}
type ContourSet = { thin: string; index: string; tiles?: ContourTiles };
/** The chunks of each set, kept as long as its cached strings. */
const CONTOUR_CHUNKS = new WeakMap<ContourSet, Partial<Record<'thin' | 'index', ContourChunk[]>>>();
function recordedContourPath(d: string): Path2D {
  const path = new RecOnlyPath2D();
  scanContourPath(
    d,
    (move, x, y) => (move ? path.moveTo(x, y) : path.lineTo(x, y)),
    () => path.closePath(),
  );
  return path;
}
function contourChunks(set: ContourSet, kind: 'thin' | 'index', size: number): ContourChunk[] {
  let held = CONTOUR_CHUNKS.get(set);
  if (!held) CONTOUR_CHUNKS.set(set, (held = {}));
  if (held[kind]) return held[kind];
  countWork('contour.chunkSplit');
  return (held[kind] = splitContourLines(set[kind], size));
}
const chunkPath = (chunk: ContourChunk, recording: boolean): Path2D => {
  if (recording) return (chunk.recorded ??= recordedContourPath(chunk.d));
  return (chunk.path ??= new Path2D(chunk.d));
};

type ContourLevel = { paths: ContourSet; min: number; max: number; spacing?: number; stream?: boolean };

function contourRecording(levels: readonly ContourLevel[], size: number, topographic: boolean) {
  const pigment = new ColorSlot(),
    width = { contourThinW: 1, contourIndexW: 1 };
  let band: number | undefined, overheadBand: number | undefined;
  const fine = new Set<ContourTile>();
  const byGeometry = new WeakMap<PathGeometry, RecordedPath>();
  const recorded = (g: PathGeometry) => {
    let path = byGeometry.get(g);
    if (!path) byGeometry.set(g, (path = { version: 0, readable: true, bounds: () => g.bbox, geometry: () => g }));
    return path;
  };
  // Workerless exports may construct the same products locally. Live worker results already contain every level.
  const tileSets = new Map<ContourSet, ContourTiles>();
  for (const { paths } of levels) if (!tileSets.has(paths)) tileSets.set(paths, paths.tiles ?? prepareContourTiles(paths, size, Math.max(...levels.filter(l => l.paths === paths).map(l => l.spacing ?? 0))));
  const record = (): DisplayList => {
    const started = performance.now(),
      ops: StrokeOp[] = [];
    let paths = 0;
    for (const level of levels) {
      const tiles = tileSets.get(level.paths)!;
      for (const kind of ['thin', 'index'] as const) {
        if (!tiles[kind].length) continue;
        const lines = tiles[kind].map(tile => recorded(level.stream && fine.has(tile) ? tile.full : level.spacing === 8 ? (tile.far ?? tile.full) : level.spacing === 2 ? (tile.mid ?? tile.full) : tile.full));
        const widthAt = (scale: number): number => ((band ?? scale) >= level.min && (band ?? scale) < level.max ? contourWidths(width, scale, topographic)[kind] * scale : 0);
        ops.push({
          type: 'stroke',
          paths: lines,
          widthAt,
          paint: pigment,
          contourLine: true,
          width: 1,
          cap: 'butt',
          join: 'round',
          miterLimit: 2,
          dash: [],
          dashOffset: 0,
          clip: null,
          composite: 'source-over',
          alpha: kind === 'thin' ? CONTOUR_THIN_OPACITY : 1,
          transform: [1, 0, 0, 1, 0, 0],
        });
        paths += lines.length;
      }
    }
    countWork('contour.record');
    return { width: size, height: size, ops, stats: { calls: ops.length, ops: ops.length, paths, sprites: 0, recordMs: performance.now() - started } };
  };
  const base = record();
  const candidates = levels
    .filter(l => l.stream)
    .flatMap(l => {
      const tiles = tileSets.get(l.paths)!;
      return [...tiles.thin, ...tiles.index];
    });
  let latest = base,
    previous = base,
    areas: readonly ContourTile[] = [],
    covered: Rect | undefined;
  return {
    list: base,
    pigment,
    width,
    select(scale?: number, overhead = true) {
      if (scale === undefined || !overhead) {
        band = scale;
        return;
      }
      const old = levels.find(level => level.min === overheadBand);
      if (!old || scale < old.min * 0.9 || scale >= old.max * 1.1) overheadBand = levels.find(level => scale >= level.min && scale < level.max)?.min;
      band = overheadBand;
    },
    refine(rect: Rect, current: ContourInkSource['list']) {
      if (current !== latest) return { list: latest, areas: current === previous ? areas : undefined };
      if (!rect || (covered && rect.minX >= covered.minX && rect.minY >= covered.minY && rect.maxX <= covered.maxX && rect.maxY <= covered.maxY)) return;
      const pad = size / (CHUNKS_PER_SIDE * 2);
      const region = { minX: rect.minX - pad, minY: rect.minY - pad, maxX: rect.maxX + pad, maxY: rect.maxY + pad };
      const needed = candidates.filter(c => !fine.has(c) && c.minX <= region.maxX && c.maxX >= region.minX && c.minY <= region.maxY && c.maxY >= region.minY);
      if (!needed.length) {
        covered = region;
        return;
      }
      // Whole contour lines retain their joins, including lines whose centres fall outside this tile.
      // Bound each upload request by vertex count as well as by tile count.
      let vertices = 0,
        count = 0;
      do {
        const chunk = needed[count++];
        fine.add(chunk);
        vertices += chunk.full.points.length / 2;
      } while (count < needed.length && count < 12 && vertices < 8192);
      areas = needed.slice(0, count);
      previous = latest;
      latest = record();
      covered = count === needed.length ? region : undefined;
      return { list: latest, areas };
    },
  };
}

export class ContourInk implements Contours {
  revision = 0;
  private contourWaiters = new Map<TerrainData, Set<() => void>>();
  private liveInks = new Map<WebGL2RenderingContext, OverlayInk>();
  private landform?: { revision: number; settings: MapState['settings']; size: number; look: { landform: string } | undefined };
  private liveAppearance?: Pick<MapState, 'townContent' | 'native' | 'settings' | 'resolved' | 'exportLayers' | 'world'> & { contours: number; source?: ContourInkSource; tint?: ContourTint; thin?: number; index?: number };
  private liveLists = new WeakMap<ContourSet, { sets: readonly ContourSet[]; ink: ReturnType<typeof contourRecording> }>();
  private platePaint?: { resolved: MapState['resolved']; tint: ContourTint };

  createLiveInk(gl: WebGL2RenderingContext): OverlayInk | undefined {
    let ink = this.liveInks.get(gl);
    if (!ink) {
      ink = createContourInk(
        gl,
        () => this.liveSource(),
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
  private liveSource(): ContourInkSource | null | undefined {
    const previous = this.liveAppearance;
    if (
      previous &&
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
    const ready = scales.map(scale => !cityContourPathsPending(terrain, look.landform, scale, topographic, mode.detail, mode.sparse));
    const first = ready.indexOf(true);
    if (first < 0) return null;
    // Publish the first available band while the worker is tracing the rest. Missing bands use the nearest ready one.
    for (let i = 0; i < sets.length; i++) if (!ready[i]) sets[i] = i <= first ? sets[first] : sets[i - 1];
    const pal = terrainStyle(r.ground.style, r.palette.colors).palette;
    const paths = sets[0];
    const cached = this.liveLists.get(paths);
    let ink = cached && cached.sets.length === sets.length && sets.every((s, i) => s === cached.sets[i]) ? cached.ink : undefined;
    if (!ink) {
      const levels: ContourLevel[] = !fixed
        ? [
            { paths, min: 0, max: 0.125 },
            { paths: sets[1], min: 0.125, max: 0.5 },
            { paths: sets[2], min: 0.5, max: Infinity, spacing: 2, stream: true },
          ]
        : topographic
          ? [
              { paths, min: 0, max: 0.075, spacing: 8 },
              { paths, min: 0.075, max: 0.3, spacing: 2 },
              { paths, min: 0.3, max: Infinity, spacing: 2, stream: true },
            ]
          : [{ paths, min: 0, max: Infinity, spacing: 2, stream: true }];
      ink = contourRecording(levels, terrain.width, topographic);
      this.liveLists.set(paths, { sets, ink });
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
            refine: binding.refine,
            applyLook(scale, overhead) {
              binding.select(scale, overhead);
              binding.pigment.rgba.set(tint.rgba);
              binding.width.contourThinW = thin;
              binding.width.contourIndexW = index;
            },
          };
    this.liveAppearance = { ...appearance, source, tint, thin, index };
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
