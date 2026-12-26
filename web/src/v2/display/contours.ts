/** The compositor reads elevation directly. Canvas paths serve software and vector captures. */
import type { TerrainData } from '../../../../rust/bridge/terrain';
import { GROUND_STYLES } from '../../render/style';
import { RecOnlyPath2D } from '../../render/gpu/path';
import { RecordingContext } from '../../render/gpu/recorder';
import { contourBand, createContourInk, type ContourInkSource, type OverlayInk } from '../../render/live/contourInk';
import { scanContourPath, splitContourLines } from '../../render/cartography/contourTiles';
import { terrainStyle } from '../../render/terrainStyle';
import { effectiveTerrainSettings } from '../terrainSettings';
import { isFantasyStyle } from '../../../../rust/bridge/fantasyPainting';
import { contourDrawOf } from '../../render/composition';
import { CONTOUR_INTERVAL } from '../../render/contours';
import { cityContourPaths, cityFineContours, cityContoursPending, cityContourPathsPending, cityContourInterval, type Survey } from '../../render/cityContours';
import { CANVAS_MAP_STROKES, mapStrokeWidth } from '../../render/strokes';
import { countWork } from '../../render/workCount';
import { contourTint } from '../../render/contourRaster';
import { contourSteps, type DistanceUnit } from '../../gen/units';
import { getDistanceUnit } from '../units';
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
type ContourSet = { thin: string; index: string };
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

const slopes = new WeakMap<TerrainData, number>();
/** Mean slope of the land, radians: read once per terrain. */
function meanSlope(terrain: TerrainData): number {
  let mean = slopes.get(terrain);
  if (mean === undefined) {
    let sum = 0,
      count = 0;
    for (let i = 0; i < terrain.height.length; i++)
      if (terrain.height[i] > 0) {
        sum += Math.acos(Math.min(1, terrain.normalZ[i]));
        count++;
      }
    slopes.set(terrain, (mean = sum / Math.max(1, count)));
  }
  return mean;
}
export class ContourInk implements Contours {
  revision = 0;
  private liveInks = new Map<WebGL2RenderingContext, OverlayInk>();
  private landform?: { revision: number; settings: MapState['settings']; size: number; look: { landform: string } | undefined };
  private liveAppearance?: Pick<MapState, 'townContent' | 'native' | 'settings' | 'resolved' | 'exportLayers' | 'world'> & { source?: ContourInkSource; data?: Float32Array; unit: DistanceUnit };

  createLiveInk(gl: WebGL2RenderingContext): OverlayInk | undefined {
    let ink = this.liveInks.get(gl);
    if (!ink) {
      ink = createContourInk(gl, () => this.liveSource());
      if (ink) this.liveInks.set(gl, ink);
    }
    return ink;
  }
  releaseLiveInk(gl: WebGL2RenderingContext): void {
    this.liveInks.get(gl)?.dispose();
    this.liveInks.delete(gl);
  }
  surveySource(): ContourInkSource | undefined {
    const source = this.liveSource();
    return source?.survey ? source : undefined;
  }
  private liveSource(): ContourInkSource | undefined {
    const { native, townContent, settings, resolved, exportLayers, world } = this.map;
    const data = native?.field?.data ?? native?.height;
    const previous = this.liveAppearance,
      unit = getDistanceUnit();
    if (previous && previous.unit === unit && previous.data === data && previous.townContent === townContent && previous.native === native && previous.resolved === resolved && previous.settings === settings && previous.exportLayers === exportLayers && previous.world === world)
      return previous.source;
    const appearance = { native, townContent, settings, resolved, exportLayers, world, data, unit };
    const look = this.contourLook();
    if (!look || !native || !resolved || !data) {
      this.liveAppearance = appearance;
      return;
    }
    const relief = look.landform === 'flat' || look.landform === 'hills' || look.landform === 'valley' ? look.landform : 'mountains';
    const mode = contourDrawOf(resolved.composition.recipe),
      survey = !!GROUND_STYLES[resolved.composition.recipe.ground.variant].surveyContours;
    const step = survey ? 1 : CONTOUR_INTERVAL[relief] * (mode.sparse ? 2 : 1);
    const interval = (scale: number) => (survey || mode.detail === 'fixed' ? step : cityContourInterval(relief, scale, Math.tan(meanSlope(native)), true));
    const pal = terrainStyle(resolved.ground.style, resolved.palette.colors).palette;
    const weight = survey ? 1 / 1.4 : 1;
    const steps = survey ? this.surveySteps() : undefined;
    const source: ContourInkSource = {
      data,
      side: native.field?.n ?? native.resolution,
      size: native.width,
      intervals: steps ?? [interval(0.0625), interval(0.25), interval(1)],
      survey,
      painted: resolved.composition.recipe.ground.variant === 'parchment',
      rgba: contourTint(pal, mode.opacity).rgba,
      thin: (pal.contourThinW ?? 1) * weight,
      index: (pal.contourIndexW * weight) / 1.6,
    };
    const old = previous?.source;
    const same =
      old &&
      old.data === data &&
      old.size === source.size &&
      old.side === source.side &&
      old.survey === source.survey &&
      old.painted === source.painted &&
      old.thin === source.thin &&
      old.index === source.index &&
      old.intervals.every((step, i) => step === source.intervals[i]) &&
      old.rgba.every((c, i) => c === source.rgba[i]);
    this.liveAppearance = { ...appearance, source: same ? old : source };
    return this.liveAppearance.source;
  }
  dispose(): void {
    for (const ink of this.liveInks.values()) ink.dispose();
    this.liveInks.clear();
    this.liveAppearance = undefined;
  }

  constructor(private readonly map: MapState) {}

  pending(): number {
    return cityContoursPending(this.map.native);
  }
  private contoursReady = (): void => {
    if (this.map.disposed) return;
    this.revision++;
    this.map.invalidate();
  };
  pendingAt(mpp: number): boolean {
    const look = this.contourLook();
    if (!look) return false;
    const topographic = this.survey(1 / mpp),
      mode = contourDrawOf(this.map.resolved!.composition.recipe);
    return cityContourPathsPending(this.map.native!, look.landform, topographic || mode.detail === 'fixed' ? 0 : 1 / mpp, topographic, topographic ? 'fixed' : mode.detail, mode.sparse);
  }
  /** The steps of a survey style in the map's distance unit, else none. */
  private surveySteps(): readonly [number, number, number] | undefined {
    const steps = GROUND_STYLES[this.map.resolved!.composition.recipe.ground.variant].surveySteps;
    return steps && contourSteps(steps, getDistanceUnit());
  }
  /** What the traced contours (software, captures) follow at a scale: the step the live ink shows there. */
  private survey(scale: number): Survey {
    return !!GROUND_STYLES[this.map.resolved!.composition.recipe.ground.variant].surveyContours && (this.surveySteps()?.[contourBand(scale)] ?? true);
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
    const topographic = this.survey(sc),
      mode = contourDrawOf(this.map.resolved!.composition.recipe),
      recording = ctx instanceof RecordingContext,
      size = this.map.native!.width;
    const fixed = mode.detail === 'fixed' || topographic;
    let sets: ContourSet[] | undefined;
    if (fixed) {
      const paths = cityContourPaths(this.map.native!, look.landform, 0, topographic, this.contoursReady, 'fixed', mode.sparse);
      if (!paths.thin && !paths.index) return false;
      sets = [paths];
    }
    // At magnification, fixed looks stroke the same paths at the canvas resolution.
    if (!sets) {
      const fine = farLight ? undefined : cityFineContours(this.map.native!, look.landform, sc, viewport, this.contoursReady);
      sets = fine?.blocks ?? [cityContourPaths(this.map.native!, look.landform, sc, topographic, this.contoursReady, mode.detail, mode.sparse)].filter(paths => paths.step);
    }
    if (!sets.length) return false;
    ctx.save();
    ctx.strokeStyle = pal.contour;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = pal.contourOpacity * 0.7 * mode.opacity;
    const { thin, index } = contourWidths(pal, sc, !!topographic);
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

function contourWidths(palette: Pick<ReturnType<typeof terrainStyle>['palette'], 'contourThinW' | 'contourIndexW'>, scale: number, topographic: boolean): { thin: number; index: number } {
  const weight = topographic ? 1 / 1.4 : 1;
  return { thin: mapStrokeWidth(CANVAS_MAP_STROKES.contour, scale, (palette.contourThinW ?? 1) * weight), index: mapStrokeWidth(CANVAS_MAP_STROKES.contourIndex, scale, (palette.contourIndexW / 1.6) * weight) };
}
