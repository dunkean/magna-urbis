import type { Point } from '../../../rust/bridge/urban';
import type { World } from '../gen/types';
import { viewRect, worldToScreen } from '../render/view';
import { exportPixelSize, type ExportRect } from '../ui/exportCropGeometry';
import type { ExportFrame } from '../render/live/readback';
import type { DistanceUnit } from './units';
import { battleObjects, eavesWalls, inFrame, pathsInFrame, townWalls, type BattleLine, type BattleObjects } from './vttScene';

interface Portal {
  position: Point;
  bounds: [Point, Point];
  rotation: number;
  closed: boolean;
  freestanding: boolean;
}

export interface UvttFrame extends ExportFrame {
  pixelsPerGrid: number;
  metresPerGrid: number;
}

export const UVTT_TOKEN_CELL_METRES = 1.5;
const FOOT = 0.3048;
/** The square of a figure: 5 ft where the page counts in feet or yards, 1.5 m elsewhere. */
export const tokenCell = (unit: DistanceUnit): number => (unit === 'm' ? UVTT_TOKEN_CELL_METRES : 5 * FOOT);
/** What a square measures, as the table says it. 1.5 m is said 5 ft, as the games do. */
export function gridMeasure(metres: number, unit: DistanceUnit): { distance: number; units: 'm' | 'ft' } {
  if (unit === 'm') return { distance: Number(metres.toPrecision(8)), units: 'm' };
  const feet = metres / FOOT,
    round = Math.round(feet);
  return { distance: round && Math.abs(feet - round) < 0.02 * round ? round : Number(feet.toPrecision(4)), units: 'ft' };
}
// MapTool clamps imported square grids outside this range.
export const UVTT_MIN_GRID_PIXELS = 9;
export const UVTT_MAX_GRID_PIXELS = 350;

export function orthographicExportFrame(rect: ExportRect, longestEdge: number): ExportFrame {
  const { width, height } = exportPixelSize(rect, longestEdge);
  const scale = longestEdge / Math.max(rect.width, rect.height);
  return { view: { cx: rect.x + rect.width / 2, cy: rect.y + rect.height / 2, scale }, width, height };
}

/** One orthographic scale for the picture, the grid and every obstruction. */
export function uvttFrame(rect: ExportRect, longestEdge: number, requestedMetres?: number, unit: DistanceUnit = 'm'): UvttFrame {
  const frame = orthographicExportFrame(rect, longestEdge);
  const { scale } = frame.view;
  const measure = unit === 'm' ? 1 : FOOT,
    target = 100 / scale / measure;
  const decade = 10 ** Math.floor(Math.log10(target));
  const metres = requestedMetres ?? [1, 1.5, 2, 2.5, 3, 5, 7.5, 10].map(n => n * decade).reduce((a, b) => (Math.abs(a - target) <= Math.abs(b - target) ? a : b)) * measure;
  // The picture is sized for whole pixels in a square, so that its squares are exactly those asked for.
  const pixelsPerGrid = Math.max(1, Math.round(metres * scale));
  return { ...orthographicExportFrame(rect, (pixelsPerGrid / metres) * Math.max(rect.width, rect.height)), pixelsPerGrid, metresPerGrid: metres };
}

/** What stops a figure in a scene, in map metres. */
export interface TableScene {
  rect: ExportRect;
  objects: BattleObjects;
  town: ReturnType<typeof townWalls>;
}
export type SceneLight = 'day' | 'dusk' | 'night';

export function tableScene(world: World, rect: ExportRect, buildings: boolean, city = true): TableScene {
  const objects = battleObjects(world, rect);
  if (!buildings || !city) Object.assign(objects, { doors: [], outlines: [], low: [], high: [] });
  if (!city) objects.lights = [];
  return { rect, objects, town: city ? townWalls(world) : { walls: [], gates: [] } };
}

/** Under the eaves by this much of a square: the edge of a roof stays in sight where walls have no sides. */
const EAVES = 0.4;
/** Light over the whole scene, and of a lantern: alpha, red, green, blue without a hash, as Dungeondraft writes them. */
const AMBIENT: Record<SceneLight, string> = { day: 'ffffffff', dusk: 'ff9a8fae', night: 'ff39425f' };
const LANTERN = 'ffffb45e';

/** `fences`: the application reads `objects_line_of_sight` as what stops a step and not a look (Roll20 does, others hide what is behind). */
export function uvttDocument(scene: TableScene, frame: UvttFrame, image: string, { light = 'day', fences = false }: { light?: SceneLight; fences?: boolean } = {}) {
  const { view, width, height, pixelsPerGrid, metresPerGrid } = frame,
    { objects, town } = scene,
    bounds = viewRect(view, width, height);
  const toGrid = (p: Point): Point => {
    const [x, y] = worldToScreen(view, width, height, p.x, p.y);
    return { x: Math.max(0, Math.min(width, x)) / pixelsPerGrid, y: Math.max(0, Math.min(height, y)) / pixelsPerGrid };
  };
  const paths = (lines: readonly BattleLine[]): Point[][] => lines.flatMap(line => pathsInFrame(line, bounds)).map(path => path.map(toGrid));
  const eaves = eavesWalls(objects, Math.min(EAVES * metresPerGrid, 0.8));
  const portals = [...town.gates, ...eaves.gaps]
    .filter(([a, b]) => inFrame(a, bounds) && inFrame(b, bounds))
    .map(([a, b]): Portal => ({ position: toGrid({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), bounds: [toGrid(a), toGrid(b)], rotation: Math.atan2(b.y - a.y, b.x - a.x), closed: true, freestanding: false }));
  return {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: width / pixelsPerGrid, y: height / pixelsPerGrid }, pixels_per_grid: pixelsPerGrid },
    line_of_sight: paths([...town.walls, ...objects.high, ...eaves.walls]),
    objects_line_of_sight: fences ? paths(objects.low) : [],
    portals,
    // The picture stays bright: the application darkens it.
    environment: { baked_lighting: light === 'day', ambient_light: AMBIENT[light] },
    lights: light === 'day' ? [] : objects.lights.map(lamp => ({ position: toGrid(lamp), range: lamp.radius / metresPerGrid, intensity: 1, color: LANTERN, shadows: true })),
    image,
  };
}

export function uvttImageData(png: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.readAsDataURL(png);
  });
}
