/**
 * Product identity across generations. Structured clone copies the worker's retained products. Reuse unchanged
 * inputs so the display keeps its GPU terrain, regional roads and native town plans between stages.
 */
import type { World } from '../gen/types';
import type { V2TerrainLayer } from './terrainProjection';
import type { RustRegionSnapshot } from './region';
import type { RustTownSnapshot } from './rustUrban';

type View = ArrayBufferView & { length?: number };
const BUDGET = 64e6;

function sameBytes(a: View, b: View): boolean {
  if (a.constructor !== b.constructor || a.byteLength !== b.byteLength) return false;
  const aligned = a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0 && a.byteLength % 4 === 0;
  const x = aligned ? new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4) : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const y = aligned ? new Uint32Array(b.buffer, b.byteOffset, b.byteLength / 4) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Deep content equality. Derived caches on `previous` are ignored unless both objects must be exact products. */
function same(previous: unknown, next: unknown, budget: { left: number }, seen: WeakMap<object, unknown>, exact: boolean): boolean {
  if (previous === next) return true;
  if (typeof previous !== typeof next || previous === null || next === null || typeof next !== 'object') return Number.isNaN(previous) && Number.isNaN(next);
  if (--budget.left < 0) return false;
  const a = previous as object,
    b = next as object;
  if (seen.get(b) === a) return true;
  seen.set(b, a);
  if (ArrayBuffer.isView(b)) {
    budget.left -= b.byteLength / 16;
    return ArrayBuffer.isView(a) && sameBytes(a as View, b as View);
  }
  if (b instanceof ArrayBuffer) return a instanceof ArrayBuffer && sameBytes(new Uint8Array(a), new Uint8Array(b));
  if (Array.isArray(b)) {
    if (!Array.isArray(a) || a.length !== b.length) return false;
    for (let i = 0; i < b.length; i++) if (!same(a[i], b[i], budget, seen, exact)) return false;
    return true;
  }
  if (b instanceof Map || b instanceof Set || a instanceof Map || a instanceof Set) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const keys = Object.keys(b);
  if (exact && (Object.keys(a).length !== keys.length || keys.some(key => !Object.hasOwn(a, key)))) return false;
  for (const key of keys) {
    const value = (b as Record<string, unknown>)[key];
    if (typeof value === 'function') return false;
    if (!same((a as Record<string, unknown>)[key], value, budget, seen, exact)) return false;
  }
  return true;
}

/** Deep content equality within a budget of visited objects (a spent budget answers false); keys present only on
 * `previous` are ignored. */
export function sameContent(previous: unknown, next: unknown, budget: { left: number } = { left: BUDGET }): boolean {
  return same(previous, next, budget, new WeakMap(), false);
}

export function internGenerationProducts(previous: World | null | undefined, next: World): World {
  if (!previous || previous.mapSize !== next.mapSize) return next;
  const started = performance.now(),
    budget = { left: BUDGET };
  const keep = <T>(a: T, b: T): T => (a && b && same(a, b, budget, new WeakMap(), true) ? a : b);
  const before = previous.terrain as V2TerrainLayer,
    terrain = next.terrain as V2TerrainLayer;
  const key = (w: World): string => JSON.stringify([w.stats['v2.terrainKey'], w.stats['v2.waterEditRevision'] ?? 0, w.stats.decor]);
  const oldNative = before.v2NativeTerrain,
    newNative = terrain.v2NativeTerrain;
  if (oldNative && newNative && oldNative !== newNative) {
    // Placement adds projection metadata and river names. A sea-distance field can also arrive from the preparation worker.
    const { waterSurface: oldSea, ...oldPhysical } = oldNative,
      { waterSurface: newSea, ...newPhysical } = newNative;
    if (keep(oldPhysical, newPhysical) === oldPhysical && (!oldSea || !newSea || keep(oldSea, newSea) === oldSea)) {
      if (!oldSea && newSea) oldNative.waterSurface = newSea;
      terrain.v2NativeTerrain = oldNative;
    }
  }
  if (previous.stats['v2.terrainKey'] !== undefined && key(previous) === key(next)) {
    if (terrain.v2ForestField) terrain.v2ForestField = keep(before.v2ForestField, terrain.v2ForestField);
    next.terrain = keep(before, terrain);
  }
  next.roads = keep(previous.roads, next.roads);
  next.bridges = keep(previous.bridges, next.bridges);
  next.landuse = keep(previous.landuse, next.landuse);
  if (previous.landuse && next.landuse && next.landuse !== previous.landuse) next.landuse.farmsteads = keep(previous.landuse.farmsteads, next.landuse.farmsteads);
  const debug = next.debug;
  if (debug?.v2RustRegion) debug.v2RustRegion = keep(previous.debug?.v2RustRegion as RustRegionSnapshot | undefined, debug.v2RustRegion as RustRegionSnapshot);
  const cities = debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined,
    oldCities = previous.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  if (cities && oldCities) for (const key of Object.keys(cities)) cities[key] = keep(oldCities[key], cities[key]);
  performance.measure('v2:terrain-intern', { start: started });
  return next;
}
