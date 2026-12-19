/**
 * E34 map crop and extension (outpainting) on the retained height raster.
 *
 * The edit is a terrain recipe change, never a geometry patch: the kept interior's heights are copied cell for cell at
 * the native spacing into an imported surface heightmap, the extension ring is outpainted from the border heights with
 * a separate seed, and the extent follows the new pixel count. Water, roads, towns and land use are then regenerated
 * from that heightmap, so they stay consistent with the relief everywhere. Recipe objects with world coordinates (pins,
 * label anchors, placed settlements, the FMG anchor) are translated into the new frame; objects outside a crop are
 * listed in the preview and removed. Data that cannot be translated safely (building, town, road and river edits,
 * standalone buildings, painted relief, traced coasts, caves) blocks the edit in the preflight instead of being lost
 * silently. The undo is bound to the revision the edit produced (`extentUndoState`).
 */
import type { V2Settings } from './contracts';
import type { World } from '../gen/types';
import type { V2TerrainLayer } from './terrainProjection';
import { terrainCapability } from '../../../rust/bridge/terrainDefinition';
import { parseTerrainSketch } from '../../../rust/bridge/terrainSketch';
import { hasManualEdits, manualEditsOf } from './riverManualEdits';

export type ExtentMode = 'crop' | 'extend';
export type ExtentAnchor = 'center' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const EXTENT_ANCHORS: readonly ExtentAnchor[] = ['center', 'n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
/** Safe region formats: side ratios of the square map. Crops keep a square interior; extensions grow the square. */
export const CROP_RATIOS = [0.25, 0.5, 0.75] as const;
export const EXTEND_RATIOS = [1.25, 1.5, 2] as const;
/** Imported surfaces stay within the engine's native source limit. */
export const MAX_EXTENT_PIXELS = 8192;
const MIN_EXTENT_PIXELS = 16;

export interface ExtentEditRequest {
  mode: ExtentMode;
  ratio: number;
  anchor: ExtentAnchor;
  /** Seed of the outpainted ring; ignored by crops. */
  seed?: number;
}

export interface ExtentHeights {
  n: number;
  /** Metres per cell. */
  cell: number;
  data: ArrayLike<number>;
}

export interface ExtentPlan {
  request: ExtentEditRequest;
  sourceCells: number;
  targetCells: number;
  cell: number;
  /** New map side in metres. */
  width: number;
  /** Source cells copied into the result: origin and side, in source cells. */
  kept: { x: number; y: number; size: number };
  /** Where the kept block lands in the result, in target cells. */
  placed: { x: number; y: number };
  /** World translation: new = old + offset (metres). */
  offset: { x: number; y: number };
  /** Kept rectangle in old world metres. */
  keptRect: { x0: number; y0: number; x1: number; y1: number };
}

/** Square sub-blocks only: a crop keeps whole cells, an extension adds whole cells, both at the native spacing. */
export function planExtentEdit(source: { n: number; cell: number }, request: ExtentEditRequest): ExtentPlan {
  const { n, cell } = source;
  if (!Number.isInteger(n) || n < MIN_EXTENT_PIXELS || !(cell > 0) || !Number.isFinite(cell)) throw new Error('A finite square height raster is required.');
  const ratios: readonly number[] = request.mode === 'crop' ? CROP_RATIOS : EXTEND_RATIOS;
  if (!ratios.includes(request.ratio)) throw new Error(`Unsupported ${request.mode} ratio: ${request.ratio}.`);
  if (!EXTENT_ANCHORS.includes(request.anchor)) throw new Error(`Unsupported anchor: ${request.anchor}.`);
  const target = Math.round(n * request.ratio);
  if (target < MIN_EXTENT_PIXELS) throw new Error('The cropped map would be too small.');
  if (target > MAX_EXTENT_PIXELS) throw new Error(`The extended map would exceed ${MAX_EXTENT_PIXELS} pixels.`);
  const small = Math.min(n, target),
    spare = Math.max(n, target) - small;
  // Position of the smaller square inside the larger one, by anchor (n = top, w = left).
  const horizontal = request.anchor.endsWith('w') ? 0 : request.anchor.endsWith('e') ? spare : Math.floor(spare / 2);
  const vertical = request.anchor.startsWith('n') ? 0 : request.anchor.startsWith('s') ? spare : Math.floor(spare / 2);
  const crop = request.mode === 'crop';
  // A crop anchored "n" keeps the northern part; an extension anchored "n" keeps the old map north and grows south.
  const kept = crop ? { x: horizontal, y: vertical, size: small } : { x: 0, y: 0, size: n };
  const placed = crop ? { x: 0, y: 0 } : { x: horizontal, y: vertical };
  return {
    request: { ...request },
    sourceCells: n,
    targetCells: target,
    cell,
    width: target * cell,
    kept,
    placed,
    offset: { x: (placed.x - kept.x) * cell, y: (placed.y - kept.y) * cell },
    keptRect: { x0: kept.x * cell, y0: kept.y * cell, x1: (kept.x + kept.size) * cell, y1: (kept.y + kept.size) * cell },
  };
}

/** Engine capability for the planned surface, judged on the exact sketch the recipe will carry and the selected engine. */
export function extentCapabilityIssue(plan: ExtentPlan, settings?: V2Settings): string | undefined {
  if (settings?.runtime?.backend === 'typescript') return 'The classic engine cannot load an imported surface: choose the Rust engine before cropping or extending.';
  const { minWidth, maxWidth } = terrainCapability({ sketch: { version: 1, resolution: plan.targetCells, heights: [], processing: 'surface' }, backend: settings?.runtime?.backend });
  if (plan.width < minWidth || plan.width > maxWidth) return 'The new map side is outside the engine range for this number of pixels.';
  return undefined;
}

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x),
    y0 = Math.floor(y),
    fx = x - x0,
    fy = y - y0,
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed),
    b = hash(x0 + 1, y0, seed),
    c = hash(x0, y0 + 1, seed),
    d = hash(x0 + 1, y0 + 1, seed);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}
/** Fractal noise in metres-space so the texture does not depend on the pixel count. */
function fractal(xm: number, ym: number, seed: number, wavelength: number): number {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = 1 / wavelength;
  for (let o = 0; o < 5; o++) {
    sum += amp * valueNoise(xm * f, ym * f, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/**
 * Build the new height raster. The kept block is copied exactly. Outpainted cells start from the nearest kept border
 * height (continuous relief, coasts and sea floors carry on) and drift with distance towards the kept area's mean,
 * plus seeded fractal relief whose amplitude follows the border's own variability.
 */
export function extentHeights(source: ExtentHeights, plan: ExtentPlan): Float32Array {
  const { n, data } = source;
  if (n !== plan.sourceCells || data.length !== n * n) throw new Error('The height raster does not match the plan.');
  const m = plan.targetCells,
    out = new Float32Array(m * m),
    { kept, placed, cell } = plan,
    seed = plan.request.seed ?? 1;
  let sum = 0,
    sq = 0;
  for (let y = 0; y < kept.size; y++)
    for (let x = 0; x < kept.size; x++) {
      const h = data[(kept.y + y) * n + kept.x + x];
      if (!Number.isFinite(h)) throw new Error('The height raster contains non-finite values.');
      out[(placed.y + y) * m + placed.x + x] = h;
      sum += h;
      sq += h * h;
    }
  if (plan.request.mode === 'crop') return out;
  const count = kept.size * kept.size,
    mean = sum / count,
    spread = Math.min(1500, Math.max(5, Math.sqrt(Math.max(0, sq / count - mean * mean)))),
    falloff = Math.max(cell * 4, kept.size * cell * 0.5),
    wavelength = Math.max(cell * 8, kept.size * cell * 0.25);
  for (let y = 0; y < m; y++)
    for (let x = 0; x < m; x++) {
      const kx = x - placed.x,
        ky = y - placed.y;
      if (kx >= 0 && ky >= 0 && kx < kept.size && ky < kept.size) continue;
      const cx = Math.max(0, Math.min(kept.size - 1, kx)),
        cy = Math.max(0, Math.min(kept.size - 1, ky)),
        edge = data[(kept.y + cy) * n + kept.x + cx],
        distance = Math.hypot(kx - cx, ky - cy) * cell,
        t = 1 - Math.exp(-distance / falloff),
        // Noise ramps in from zero so the seam has no step.
        relief = fractal(x * cell, y * cell, seed, wavelength) * spread * Math.min(1, distance / (cell * 6));
      out[y * m + x] = Math.max(-12000, Math.min(12000, edge + (mean - edge) * t * 0.6 + relief));
    }
  return out;
}

/** Finest retained, finite, square height raster of a world. */
export function worldHeights(world: World): ExtentHeights | undefined {
  const physical = (world.terrain as V2TerrainLayer).v2NativeTerrain?.physical;
  const width = world.terrain.height.w * world.terrain.height.cell;
  if (physical && Number.isInteger(physical.n) && physical.height.length === physical.n ** 2) return { n: physical.n, cell: width / physical.n, data: physical.height };
  const h = world.terrain.height;
  if (h.w !== h.h || h.data.length !== h.w * h.h) return undefined;
  return { n: h.w, cell: h.cell, data: h.data };
}

type Point = { x: number; y: number };
const inside = (p: Point, r: ExtentPlan['keptRect']) => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1;
const pathCut = (path: readonly Point[], r: ExtentPlan['keptRect']) => {
  let a = false,
    b = false;
  for (const p of path) inside(p, r) ? (a = true) : (b = true);
  return a && b;
};

export interface ExtentPreview {
  /** Objects that will disappear (outside a crop) or be cut at the new edge. */
  settlementsLost: string[];
  roadsCut: number;
  riversCut: number;
  pinsLost: number;
  labelsLost: number;
  placesLost: string[];
}
/** What a crop removes or cuts, from the current world and recipe. Extensions cut nothing. */
export function previewExtentEdit(world: World, settings: V2Settings, plan: ExtentPlan): ExtentPreview {
  const r = plan.keptRect,
    crop = plan.request.mode === 'crop';
  const lost = <T>(items: readonly T[] | undefined, where: (item: T) => Point | undefined) =>
    crop
      ? (items ?? []).filter(item => {
          const p = where(item);
          return !!p && !inside(p, r);
        })
      : [];
  return {
    settlementsLost: lost(world.settlements, s => (s as { center?: Point }).center).map((s, i) => String((s as { name?: string }).name ?? (s as { key?: string }).key ?? i)),
    roadsCut: crop ? (world.roads ?? []).filter(road => pathCut(road.path, r)).length : 0,
    riversCut: crop ? world.terrain.rivers.filter(river => pathCut(river.path, r)).length : 0,
    pinsLost: lost(settings.pins, p => p).length + lost(settings.naming?.rpgPins, p => p).length,
    labelsLost: lost(Object.values(settings.naming?.labels ?? {}), label => label.anchor).length,
    placesLost: lost(settings.region?.customPlaces, place => place.position).map(place => place.name || place.key || '?'),
  };
}

/**
 * Reasons the edit would lose data. Building edits and road edits are tied to the generated geometry's identities,
 * which a regenerated map does not keep; caves cannot be expressed as a surface heightmap.
 */
export function preflightExtentEdit(world: World | undefined, settings: V2Settings, mods: readonly unknown[]): string[] {
  const blockers: string[] = [];
  if (!world) blockers.push('Create the topography first: the edit starts from the current relief.');
  else {
    if (!worldHeights(world)) blockers.push('The current relief has no square height raster.');
    const native = (world.terrain as V2TerrainLayer).v2NativeTerrain;
    if (world.terrain.caverns || native?.caveMask.length || settings.options.biome === 'underdark') blockers.push('Caves and the Underdark cannot be cropped or extended: a surface heightmap cannot keep them.');
  }
  if (world) {
    const water = (world.terrain as V2TerrainLayer).v2NativeTerrain?.water as ({ editedNetwork?: boolean } & Parameters<typeof manualEditsOf>[0]) | undefined;
    if ((water && hasManualEdits(manualEditsOf(water))) || water?.editedNetwork) blockers.push('Hand-edited rivers and the water structures linked to them follow the current drainage: reset them before cropping or extending.');
  }
  const urban = settings.urban;
  if (mods.length || Object.keys(urban?.buildings ?? {}).length) blockers.push('Building edits are tied to the current towns: undo or remove them before cropping or extending.');
  if (Object.keys(urban?.local ?? {}).length || Object.keys(settings.local ?? {}).some(key => key !== 'main')) blockers.push('Town settings and quarter, block or parcel edits are tied to the current towns: reset them before cropping or extending.');
  const standalone = (settings as { standaloneBuildings?: unknown }).standaloneBuildings;
  if (Array.isArray(standalone) && standalone.length) blockers.push('Standalone buildings are placed on the current ground: remove them before cropping or extending.');
  const terrain = settings.terrain;
  if (terrain?.zones || terrain?.modification || terrain?.coastTrace || terrain?.importedRiver) blockers.push('Painted relief zones, relief modifications, traced coasts and imported rivers cannot follow the new relief: reset them before cropping or extending.');
  const roads = settings.roadOverrides;
  if (roads && (Object.keys(roads.routes ?? {}).length || Object.keys(roads.towns ?? {}).length || Object.keys(roads.exits ?? {}).length)) blockers.push('Road edits are tied to the current road network: reset them before cropping or extending.');
  return blockers;
}

/** Content checksum of a height raster (order-sensitive), cheap enough for 8192² and stable across clones. */
function rasterChecksum(values: ArrayLike<number>): string {
  let a = 0,
    b = 0;
  for (let i = 0; i < values.length; i++) {
    const v = Math.round(values[i] * 100);
    a = (a + v) | 0;
    b = (Math.imul(b, 31) + v) | 0;
  }
  return `${values.length}:${a >>> 0}:${b >>> 0}`;
}

/**
 * Identity of a project revision for the undo guard. `map` names the map itself (extent and surface raster): another
 * map means another project. `revision` adds the whole recipe (minus the run-only runtime) and the building edits.
 */
export function extentRevision(settings: V2Settings, mods: readonly unknown[]): { map: string; revision: string } {
  const sketch = settings.terrain?.sketch,
    map = `${settings.extent}|${sketch ? rasterChecksum(sketch.heights) : 'none'}`;
  const { runtime: _runtime, ...recipe } = settings;
  const revision = JSON.stringify([recipe, mods], (key, value) => (value instanceof Uint8Array ? `bytes:${value.length}` : key === 'heights' && Array.isArray(value) ? map : value));
  return { map, revision };
}

/** Whether the undo still applies to the project on screen: 'same' revision, 'changed' after later edits, 'other' map. */
export function extentUndoState(undo: ExtentUndo, settings: V2Settings, mods: readonly unknown[]): 'same' | 'changed' | 'other' {
  if (!undo.after) return 'other';
  const now = extentRevision(settings, mods);
  if (now.map !== undo.after.map) return 'other';
  return now.revision === undo.after.revision ? 'same' : 'changed';
}

const shift = (p: Point, plan: ExtentPlan): Point => ({ x: p.x + plan.offset.x, y: p.y + plan.offset.y });
const keep = (p: Point | undefined, plan: ExtentPlan) => !p || plan.request.mode === 'extend' || inside(p, plan.keptRect);

/**
 * The recipe of the edited map: the surface heightmap, its extent, and every recipe coordinate translated into the
 * new frame. Objects outside a crop are removed. The input settings are not modified.
 */
export function extentEditedSettings(settings: V2Settings, plan: ExtentPlan, heights: Float32Array, name: string): V2Settings {
  const next = structuredClone(settings);
  next.terrain ??= {};
  // The exact input the engine accepts for an imported surface (square 8–8192², finite heights within ±12 000 m): a raster
  // it would refuse fails here, before the current project is replaced.
  next.terrain.sketch = parseTerrainSketch({ version: 1, resolution: plan.targetCells, heights: Array.from(heights), processing: 'surface' }, false);
  // prepareRivers stays on: water is rerouted over the whole new relief so rivers reach the new edges and coasts.
  next.terrain.heightmap = { name, width: Math.round(plan.width) };
  next.extent = Math.round(plan.width);
  delete next.options.mapDimensions;
  for (const key of ['zones', 'modification', 'coastTrace', 'importedRiver', 'sampleSpacing', 'harbourApron'] as const) delete next.terrain[key];
  delete next.options.importedHeight;
  delete next.options.heightScale;
  delete next.options.importSea;
  delete next.decor;
  delete next.roadOverrides;
  if (next.pins) next.pins = next.pins.filter(p => keep(p, plan)).map(p => ({ ...p, ...rounded(shift(p, plan)) }));
  const naming = next.naming;
  if (naming?.rpgPins) naming.rpgPins = naming.rpgPins.filter(p => keep(p, plan)).map(p => ({ ...p, ...shift(p, plan) }));
  if (naming?.labels)
    for (const [id, label] of Object.entries(naming.labels)) {
      // River ids are renumbered by the new drainage: their edits cannot follow.
      if (/^river:\d+$/.test(id) || !keep(label.anchor, plan)) delete naming.labels[id];
      else if (label.anchor) label.anchor = shift(label.anchor, plan);
    }
  const region = next.region;
  if (region?.fmgAnchor) {
    if (keep(region.fmgAnchor, plan)) region.fmgAnchor = shift(region.fmgAnchor, plan);
    else delete region.fmgAnchor;
  }
  if (region?.customPlaces) region.customPlaces = region.customPlaces.filter(place => keep(place.position, plan)).map(place => (place.position ? { ...place, position: shift(place.position, plan) } : place));
  const list = (region?.placement as { list?: { position?: Point }[] } | undefined)?.list;
  if (list) (region!.placement as { list?: { position?: Point }[] }).list = list.filter(item => keep(item.position, plan)).map(item => (item.position ? { ...item, position: shift(item.position, plan) } : item));
  return next;
}
const rounded = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });

/**
 * One undo level per page session: the exact project before the last edit, bound to the revision the edit produced.
 * `after` is absent while the rebuild runs; an undo on any other project is refused, one on later edits asks first.
 */
export interface ExtentUndo {
  settings: V2Settings;
  mods: unknown[];
  world?: World;
  label: string;
  after?: { map: string; revision: string };
}
