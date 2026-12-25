/**
 * Solar house shadows of the Satellite looks: every wall swept along the scene sun (the ground lighting's azimuth and
 * elevation, terrainLighting.ts) by its own height, drawn on the ground under the houses (live/houseShadows.ts).
 * Recovered from the satellite house shadow work of 2026-11-27 (73dadcd5), which never reached this line.
 */
import type { Enclosure, Shape } from '../../../../rust/bridge/urban';
import type { CompactBuildingVisual } from '../urbanBuildingLod';
import { pieceVolumes, readMassing } from '../cityMassing';
import { wallDetail } from '../cityWalls';
import { terrainLights } from '../terrainLighting';
import type { ResolvedAppearance } from '../appearanceRecipe';
import { castShadowTint } from './buildingLook';
import { STYLE_SPECS } from '../style';
import type { Box } from './model/contract';

/** A low sun could otherwise send the shadow of a landmark across several unrelated blocks (metres). */
export const HOUSE_SHADOW_REACH = 80;

export interface HouseShadowLight {
  /** Unit direction of the shadow on the map and metres of displacement per metre of height. */
  direction: readonly [number, number];
  lengthPerMetre: number;
  /** Straight RGBA. */
  tint: readonly [number, number, number, number];
}

/** How a look shades the ground beside its houses. `fixed`: the plan styles' massing shadows, swept from a fixed
 * north-west sun into the town meshes (cityMassing.ts). `cast`: the style's own house shadows (PresetSpec.houseShadows),
 * any style by day: the flat town lays its bodies, shifted south-east, once per sample in black at `opacity`, the
 * volumes theirs (world/buildingsLayer.ts). `solar`: the Satellite looks by day, every wall swept along the scene sun on
 * the GPU (live/houseShadows.ts). `none`: a Satellite look without a sun to cast them (night, lighting or cast shadows
 * switched off, a sun overhead) or without drawn houses; the fixed shadows must not come back there. */
export type HouseShadowMode = { kind: 'fixed' } | { kind: 'cast'; opacity: number; lengthScale: number } | { kind: 'solar'; light: HouseShadowLight } | { kind: 'none' };
const FIXED: HouseShadowMode = { kind: 'fixed' },
  NONE: HouseShadowMode = { kind: 'none' };

export function houseShadowMode(r: ResolvedAppearance): HouseShadowMode {
  const style = STYLE_SPECS[r.composition.recipe.ground.look];
  if (!style.solarHouseShadows) {
    const cast = style.houseShadows;
    if (!cast) return FIXED;
    return r.composition.ambience === 'day' && !r.underdark && r.city.visible && r.composition.buildings.visible && r.city.diagnostic === 'none' ? { kind: 'cast', ...cast } : NONE;
  }
  const lighting = r.ground.lighting;
  if (
    !lighting.enabled ||
    lighting.strength <= 0 ||
    r.underdark ||
    r.composition.ambience !== 'day' ||
    !r.city.visible ||
    !r.composition.buildings.visible ||
    r.city.diagnostic !== 'none' ||
    r.city.buildingStyle === 'silhouette' ||
    r.composition.buildings.roof === 'minimal' ||
    !r.city.painted ||
    (r.target !== 'view3d' && r.city.view !== 'buildings')
  )
    return NONE;
  const [x, y, z] = terrainLights(lighting).primary;
  const horizontal = Math.hypot(x, y);
  if (horizontal < 1e-6 || z <= 0) return NONE;
  const [red, green, blue, alpha] = castShadowTint(r.city.palette, undefined, undefined, true);
  return { kind: 'solar', light: { direction: [-x / horizontal, -y / horizontal], lengthPerMetre: horizontal / z, tint: [red, green, blue, Math.min(0.6, alpha * lighting.strength)] } };
}

/** Beyond this many metres per pixel a house shadow is subpixel: the solar pass is skipped (the far roofscape raster
 * has it baked in when it stands for the houses). */
export const HOUSE_SHADOW_MAX_MPP = 8;

/** The walls of a house as (x0, y0, x1, y1, height) records: the ground sweep of a house is the union of its walls
 * translated from their foot to their projected top, courtyards included. */
const cachedEdges = new WeakMap<CompactBuildingVisual, readonly number[]>();
export function houseShadowEdges(building: CompactBuildingVisual): readonly number[] {
  let edges = cachedEdges.get(building);
  if (edges) return edges;
  const data: number[] = [];
  const add = (shape: Shape, height: number): void => {
    if (!(height > 0.05) || !Number.isFinite(height)) return;
    for (const ring of [shape.outer, ...shape.holes]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) data.push(ring[j].x, ring[j].y, ring[i].x, ring[i].y, height);
  };
  const programme = (building as CompactBuildingVisual & { programme?: unknown }).programme,
    massing = readMassing(programme, building.footprint, building.id);
  if (massing) {
    for (let i = 0; i < massing.length; i++) for (const v of pieceVolumes(building.footprint[i], massing[i])) if (!v.minor) add(v.shape, v.eave_m + Math.max(0, v.rise_m) + (v.detail?.stilts_m ?? 0));
  } else if (building.volumes?.some(v => v.footprint?.length)) {
    for (const v of building.volumes) for (const shape of v.footprint ?? []) add(shape, v.z_m + v.wall_height_m + v.roof_height_m - (building.ground_z_m ?? 0));
  } else {
    for (const shape of building.roof_footprint?.length ? building.roof_footprint : building.footprint) add(shape, building.cartographic?.height_m ?? building.height_m ?? 0);
  }
  cachedEdges.set(building, data);
  return data;
}

/** The curtains, towers and gatehouses of a town wall as the same records. */
const cachedWalls = new WeakMap<Enclosure, readonly number[]>();
export function wallShadowEdges(e: Enclosure): readonly number[] {
  let edges = cachedWalls.get(e);
  if (edges) return edges;
  const data: number[] = [],
    detail = wallDetail(e),
    height = e.height_m || (e.kind === 'wall' ? 9 : e.kind === 'hedge' ? 1.8 : 3.5);
  const line = (a: { x: number; y: number }, b: { x: number; y: number }, h: number, side = 0): void => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > 0.01)) return;
    const nx = (-(b.y - a.y) / length) * side,
      ny = ((b.x - a.x) / length) * side;
    data.push(a.x + nx, a.y + ny, b.x + nx, b.y + ny, h);
  };
  const ring = (shape: Shape | undefined, h: number): void => shape?.outer.forEach((p, i, all) => line(p, all[(i + 1) % all.length], h));
  for (const { points, closed, water } of detail?.pieces ?? []) {
    if (water) continue;
    for (let i = 1; i < points.length + (closed ? 1 : 0); i++) for (const side of [-0.5, 0.5]) line(points[i - 1], points[i % points.length], height, side * detail!.width);
  }
  if (detail) {
    for (const t of e.towers_detail ?? []) ring(t.footprint, t.height_m || height + 3);
    for (const b of e.bastions ?? []) ring(b.shape, b.height_m || 0.8 * height);
    for (const g of e.gatehouses ?? []) if (g.kind !== 'shore' && g.masses?.length) for (const shape of g.kind !== 'water' && g.shape?.outer?.length >= 3 ? [g.shape] : g.masses) ring(shape, g.height_m || height + 2);
  }
  cachedWalls.set(e, data);
  return data;
}

/** The world box whose houses can cast into `viewport`. */
export function houseShadowSourceBox(viewport: Box, light: HouseShadowLight): Box {
  const x = -light.direction[0] * HOUSE_SHADOW_REACH,
    y = -light.direction[1] * HOUSE_SHADOW_REACH;
  return { minX: viewport.minX + Math.min(0, x), minY: viewport.minY + Math.min(0, y), maxX: viewport.maxX + Math.max(0, x), maxY: viewport.maxY + Math.max(0, y) };
}
