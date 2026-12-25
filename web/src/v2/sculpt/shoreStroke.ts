/**
 * Painting sea, dry land and lakes. A stroke is stored as height offsets of the project's relief (`terrain.modification`),
 * with everything the brushes have sculpted so far; the engine then computes the water of that relief again, and the
 * towns, roads and fields of the map stay where they are.
 */
import type { TerrainModification } from '../../../../rust/bridge/terrainModification';
import type { Vec2, World } from '../../gen/types';
import type { V2TerrainLayer } from '../terrainProjection';
import type { V2Settings } from '../contracts';
import type { RustTownSnapshot } from '../rustUrban';
import { applyTerrainModification } from '../../../../rust/bridge/terrainModification';
import { polygonArea } from '../../gen/core/geom';
import { distToRing } from '../../gen/geo/poly';
import { townUrban } from '../edits';
import { acceptPlacementEdit } from '../settlementAdd';
import { bbox, pointInRing } from '../zoneLayers';
import { brushWeight } from './locks';
import { contourShapes, cutArea, strokeDepth } from './landStroke';

export type ShorePaint = 'sea' | 'land' | 'lake';
/** Side of the stored offsets, at most. */
const MAX_OFFSETS = 1024;
/** Metres: deepest sea and lake bed, highest new land, and their slopes away from the shore. */
const SEA_DEPTH = 14;
const LAKE_DEPTH = 9;
const LAND_HEIGHT = 7;
const BED_SLOPE = 0.07;
const BANK_SLOPE = 0.3;
/** Metres beside a stroke that its banks take. */
export const bankOf = (radius: number, cell: number): number => Math.max(3 * cell, radius * 0.6);
/** The altitude a stroke of land or sea gives a ground `inside` metres from its edge (negative: outside), above or under the water of level `level`. */
export const shoreHeight = (kind: 'land' | 'sea', inside: number, ground: number, level: number): number =>
  kind === 'land' ? Math.max(ground, level + (inside > 0 ? 1.5 + Math.min(LAND_HEIGHT, inside * BED_SLOPE) : 1.5 + inside * BANK_SLOPE)) : Math.min(ground, level - 1.5 - (inside > 0 ? Math.min(SEA_DEPTH, inside * BED_SLOPE) : inside * BANK_SLOPE));
/** Metres around the quarters of a town that hold its quays and banks. */
const TOWN_BANK = 40;
/** Points stored along a painted lake. */
const LAKE_POINTS = 6;

/** Mean or interpolated value of a square grid at the centre of the cells of another. */
function resample(values: Float32Array, side: number, n: number): Float32Array {
  if (side === n) return values;
  const out = new Float32Array(n * n),
    ratio = side / n,
    taps = Math.max(1, Math.round(ratio));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let j = 0; j < taps; j++)
        for (let i = 0; i < taps; i++) {
          const gx = Math.max(0, Math.min(side - 1, (x + (i + 0.5) / taps) * ratio - 0.5)),
            gy = Math.max(0, Math.min(side - 1, (y + (j + 0.5) / taps) * ratio - 0.5)),
            ix = Math.floor(gx),
            iy = Math.floor(gy),
            jx = Math.min(side - 1, ix + 1),
            jy = Math.min(side - 1, iy + 1),
            u = gx - ix,
            v = gy - iy;
          sum += (values[iy * side + ix] * (1 - u) + values[iy * side + jx] * u) * (1 - v) + (values[jy * side + ix] * (1 - u) + values[jy * side + jx] * u) * v;
        }
      out[y * n + x] = sum / (taps * taps);
    }
  return out;
}

/** The project's offsets with what the relief brushes changed on the map since it was generated. */
function sculptedOffsets(world: World, settings: V2Settings): { n: number; offsets: Float32Array; ground: Float32Array } | undefined {
  const layer = world.terrain as V2TerrainLayer,
    native = layer.v2NativeTerrain,
    base = native?.modificationBase ?? layer.v2ModificationBase ?? native?.physical;
  if (!native || !base) return undefined;
  const n = Math.min(MAX_OFFSETS, base.n),
    offsets = settings.terrain?.modification ? applyTerrainModification(new Float32Array(n * n), n, settings.terrain.modification) : new Float32Array(n * n);
  if (layer.v2SculptBase) {
    const now = native.field && native.field.n === layer.v2SculptBase.n ? native.field.data : native.height,
      before = layer.v2SculptBase.height;
    if (now.length === before.length) {
      const moved = resample(
        now.map((height, at) => height - before[at]),
        layer.v2SculptBase.n,
        n,
      );
      for (let at = 0; at < offsets.length; at++) offsets[at] += moved[at];
    }
  }
  const ground = resample(base.height, base.n, n).slice();
  for (let at = 0; at < ground.length; at++) ground[at] += offsets[at];
  return { n, offsets, ground };
}

/** What a stroke makes: away from the sea and the edge of the map, a "sea" stroke makes a lake of its own size (dug down
 * to the sea level it would be a pit that drains the land around it). */
export function shoreKind(world: World, path: readonly Vec2[], radius: number, kind: ShorePaint): ShorePaint {
  if (kind !== 'sea' || path.some(({ x, y }) => Math.min(x, y) <= radius || Math.max(x, y) >= world.mapSize - radius)) return kind;
  const { water, height } = world.terrain,
    { w, h, cell } = height,
    reach = Math.max(2 * cell, radius * 0.6),
    depth = strokeDepth(path, radius, { x: cell / 2, y: cell / 2, cell, w, h }, reach);
  return depth.some((inside, at) => inside > -reach && water[at] === 1) ? 'sea' : 'lake';
}

/** The relief offsets of the project once the stroke is painted, or undefined when it changes nothing. */
export function paintShore(world: World, settings: V2Settings, path: readonly Vec2[], radius: number, kind: ShorePaint): TerrainModification | undefined {
  const sculpted = sculptedOffsets(world, settings);
  if (!sculpted) return undefined;
  const { n, offsets, ground } = sculpted,
    cell = world.mapSize / n,
    sea = world.terrain.seaLevel || 0,
    bank = bankOf(radius, cell),
    depth = strokeDepth(path, radius, { x: cell / 2, y: cell / 2, cell, w: n, h: n }, bank),
    weight = brushWeight(world, n, radius, false);
  // A lake fills to the lowest ground around it: its bed goes below that.
  let rim = Infinity;
  if (kind === 'lake') for (let at = 0; at < depth.length; at++) if (depth[at] <= 0 && depth[at] > -Math.max(2 * cell, bank / 2)) rim = Math.min(rim, ground[at]);
  // New land stands above the water it covers: a lake's own level, else the sea's.
  const { water, filled, height } = world.terrain,
    surface = (at: number): number => {
      const x = Math.min(height.w - 1, Math.floor((((at % n) + 0.5) * cell) / height.cell)),
        y = Math.min(height.h - 1, Math.floor(((Math.floor(at / n) + 0.5) * cell) / height.cell)),
        i = y * height.w + x;
      return water[i] === 2 && Number.isFinite(filled?.[i]) ? Math.max(sea, filled[i]) : sea;
    };
  let changed = false;
  for (let at = 0; at < depth.length; at++) {
    const inside = depth[at];
    if (inside < -bank) continue;
    let next = ground[at];
    if (kind !== 'lake') next = shoreHeight(kind, inside, next, kind === 'land' ? surface(at) : sea);
    else if (inside > 0) next = Math.min(next, rim - 1.5 - Math.min(LAKE_DEPTH, inside * BED_SLOPE));
    const moved = (next - ground[at]) * weight(at);
    if (Math.abs(moved) < 0.01) continue;
    offsets[at] += moved;
    changed = true;
  }
  // The engine keeps the hollow under these points as a lake; a later stroke of sea or land covers them.
  const lakes: number[] = [],
    old = settings.terrain?.modification?.lakes ?? [];
  for (let k = 0; k < old.length; k += 2) if (kind === 'lake' || !(depth[Math.min(n - 1, Math.floor(old[k + 1] * n)) * n + Math.min(n - 1, Math.floor(old[k] * n))] > 0)) lakes.push(old[k], old[k + 1]);
  if (!changed && lakes.length === old.length) return undefined;
  if (kind === 'lake')
    for (let k = 0; k < LAKE_POINTS; k++) {
      const p = path[Math.round((k * (path.length - 1)) / (LAKE_POINTS - 1))];
      if (p.x >= 0 && p.y >= 0 && p.x <= world.mapSize && p.y <= world.mapSize) lakes.push(p.x / world.mapSize, p.y / world.mapSize);
    }
  return { version: 1, resolution: n, width: world.mapSize, delta: Array.from(offsets, value => Math.round(value * 100) / 100), ...(lakes.length ? { lakes } : {}) };
}

export interface Reshored {
  world: World;
  /** Towns whose ground or shore the new water changed: `world` holds them without what lets a local edit keep a plan. */
  towns: string[];
  /** A road now runs into water. */
  roads: boolean;
}

/** `before` standing on the terrain of `after`, the same map generated again with its new relief. */
export function keepTowns(before: World, after: World, settings: V2Settings): Reshored {
  const old = before.terrain.water,
    { water, height } = after.terrain,
    { w, h, cell } = height,
    // One dry sample all round closes every contour.
    flooded = new Float32Array((w + 2) * (h + 2)).fill(-1);
  let any = false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (water[y * w + x] && !old[y * w + x]) {
        flooded[(y + 1) * (w + 2) + x + 1] = 1;
        any = true;
      }
  const isFlooded = (p: Vec2): boolean => (flooded[(Math.floor(p.y / cell) + 1) * (w + 2) + Math.floor(p.x / cell) + 1] ?? -1) > 0;
  const shapes = any ? contourShapes(flooded, w + 2, h + 2, cell, -cell / 2, -cell / 2).map(shape => ({ shape, box: bbox(shape.outer) })) : [];
  const landuse = before.landuse && { ...before.landuse, areas: shapes.length ? before.landuse.areas.flatMap(area => cutArea(area, shapes)) : before.landuse.areas, farmsteads: before.landuse.farmsteads.filter(farm => !(farm.lot ?? farm.yard)?.some(isFlooded)) };
  /** A bank a cell away is the same bank: the water computed again moves a river by a few metres. */
  const beside = (wet: ArrayLike<number>, x: number, y: number): boolean => {
    for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) if (wet[j * w + i]) return true;
    return false;
  };
  const towns = (before.settlements ?? [])
    .filter(town => {
      // A built town holds its quarters and the banks beside them; its extent is a wide circle around them.
      const built = townUrban(before, town.key)?.footprintH?.map(shape => shape.outer) ?? [],
        rings = built.length ? built : [town.extent],
        reach = built.length ? TOWN_BANK : 0,
        [x0, y0, x1, y1] = bbox(rings.flat());
      let changed = 0;
      for (let y = Math.max(0, Math.floor((y0 - reach) / cell)); y <= Math.min(h - 1, Math.floor((y1 + reach) / cell)); y++)
        for (let x = Math.max(0, Math.floor((x0 - reach) / cell)); x <= Math.min(w - 1, Math.floor((x1 + reach) / cell)); x++) {
          if (!!water[y * w + x] === !!old[y * w + x] || beside(water[y * w + x] ? old : water, x, y)) continue;
          const at = { x: (x + 0.5) * cell, y: (y + 0.5) * cell };
          if (rings.some(ring => pointInRing(at, ring) || (reach > 0 && distToRing(ring, at) < reach))) changed++;
        }
      return changed > Math.max(4, (rings.reduce((sum, ring) => sum + Math.abs(polygonArea(ring)), 0) / cell ** 2) * 0.005);
    })
    .map(town => town.key);
  const cities = before.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined,
    debug = cities && towns.length ? { ...before.debug, v2RustCities: { ...cities, ...Object.fromEntries(towns.filter(key => cities[key]).map(key => [key, { ...cities[key], compositionKey: undefined, editState: undefined }])) } } : before.debug;
  const stats = { ...before.stats };
  for (const [name, value] of Object.entries(after.stats)) if (!/^(v2\.stage|v2\.cache|v2\.persisted|ms\.)/.test(name)) stats[name] = value;
  return { world: acceptPlacementEdit({ ...before, ...(debug && { debug }), terrain: after.terrain, landuse, stats }, settings, true), towns, roads: (before.roads ?? []).some(road => road.path.some(isFlooded)) };
}
