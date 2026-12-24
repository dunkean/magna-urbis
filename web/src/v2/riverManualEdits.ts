/**
 * Manual river edits that live beside the native replay source (`VectorWater.editSource`).
 *
 * Native reroutes and source creations replay the whole physical network from the pristine source. Edits made in
 * TypeScript (drawn channels and deletions) are not part of that replay, so they are recorded here and reapplied to
 * every network the native engine returns. A deleted river therefore never comes back after a later reroute, a drawn
 * channel survives every recalculation, and the replay source stays available for unrelated rivers.
 */
import type { Vec2, World } from '../gen/types';
import type { RiverLine, RiverNetwork } from '../ui/riverVectors';
import type { VectorWater } from '../ui/vectorWater';
import type { V2TerrainLayer } from './terrainProjection';

/** Drawn channels use ids far above native stream ids so a native replay never reuses one. */
export const DRAWN_RIVER_ID_BASE = 1_000_000;

export interface DrawnRiver {
  id: number;
  /** The points the author placed, kept so the course can be reopened for editing. */
  controls: Vec2[];
  width: number;
  line: RiverLine;
}
export interface ManualRiverEdits {
  /** Physical source cells (`reachCells[0]`) of native courses the author deleted with their upstream network. */
  deletedSources: number[];
  drawn: DrawnRiver[];
}
export type ManualWater = VectorWater & { manualRiverEdits?: ManualRiverEdits };

export const manualEditsOf = (water: VectorWater | undefined): ManualRiverEdits => {
  const edits = (water as ManualWater | undefined)?.manualRiverEdits;
  return { deletedSources: edits?.deletedSources.slice() ?? [], drawn: edits?.drawn.slice() ?? [] };
};
export const hasManualEdits = (edits: ManualRiverEdits): boolean => edits.deletedSources.length > 0 || edits.drawn.length > 0;
export function withManualEdits(water: VectorWater, edits: ManualRiverEdits): ManualWater {
  const { manualRiverEdits: _old, ...rest } = water as ManualWater;
  return hasManualEdits(edits) ? { ...rest, manualRiverEdits: { deletedSources: [...new Set(edits.deletedSources)].sort((a, b) => a - b), drawn: edits.drawn } } : rest;
}

export function drawnRiverOf(world: World | undefined, index: number): DrawnRiver | undefined {
  const river = world?.terrain.rivers[index];
  if (!river || river.id === undefined || river.reachCells?.length) return undefined;
  return manualEditsOf((world!.terrain as V2TerrainLayer).v2NativeTerrain?.water).drawn.find(d => d.id === river.id);
}
/** The course of a drawn river on ground whose water changed: one that now ends under a sea or a lake stops at its shore. */
export function courseToShore(points: readonly Vec2[], standing: (p: Vec2) => boolean): Vec2[] {
  if (!standing(points.at(-1)!)) return points.slice();
  let shore = points.at(-1)!;
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1],
      b = points[i],
      steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5));
    for (let k = steps - 1; k >= 0; k--) {
      const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
      if (!standing(p)) return [...points.slice(0, i), ...(k ? [p] : []), shore];
      shore = p;
    }
  }
  return [];
}
export function nextDrawnRiverId(world: World): number {
  const water = (world.terrain as V2TerrainLayer).v2NativeTerrain?.water;
  let id = DRAWN_RIVER_ID_BASE;
  for (const river of world.terrain.rivers) if ((river.id ?? 0) >= id) id = river.id! + 1;
  for (const line of water?.rivers?.rivers ?? []) if ((line.id ?? 0) >= id) id = line.id! + 1;
  return id;
}

function lineLength(line: RiverLine): number {
  let km = 0;
  for (let k = 2; k < line.points.length; k += 2) km += Math.hypot(line.points[k] - line.points[k - 2], line.points[k + 1] - line.points[k - 1]) / 1000;
  return km;
}
function lineDistance(line: RiverLine, x: number, y: number): number {
  let best = Infinity;
  const q = line.points;
  for (let k = 2; k < q.length; k += 2) {
    const ax = q[k - 2],
      ay = q[k - 1],
      dx = q[k] - ax,
      dy = q[k + 1] - ay,
      l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

/** Stream ids removed by the recorded deletions: each deleted source with every course that joins it upstream. */
export function deletedStreams(network: RiverNetwork, deletedSources: readonly number[]): Set<number> {
  const sources = new Set(deletedSources),
    removed = new Set<number>(),
    donors = new Map<number, number[]>();
  for (const line of network.rivers) {
    if (line.id === undefined) continue;
    if (line.reachCells?.length && sources.has(line.reachCells[0])) removed.add(line.id);
    if (line.joins !== undefined && line.joins >= 0) donors.set(line.joins, [...(donors.get(line.joins) ?? []), line.id]);
  }
  const queue = [...removed];
  while (queue.length)
    for (const donor of donors.get(queue.pop()!) ?? [])
      if (!removed.has(donor)) {
        removed.add(donor);
        queue.push(donor);
      }
  return removed;
}

/**
 * Apply the recorded manual edits to a network returned by the native replay: remove deleted courses with their
 * upstream tributaries, braids, distributaries, lake links and oxbows, then add the drawn channels.
 * `previous` carries the edits when the returned water does not (native results never carry them).
 */
export function reapplyManualEdits(water: VectorWater, previous: VectorWater | undefined): ManualWater {
  const edits = manualEditsOf((water as ManualWater).manualRiverEdits ? water : previous);
  if (!hasManualEdits(edits) || !water.rivers) return withManualEdits(water, edits);
  const n = water.rivers,
    streams = deletedStreams(n, edits.deletedSources),
    removed = new Set<RiverLine>();
  const drop = (l: RiverLine): boolean => (l.id !== undefined && (streams.has(l.id) || l.id >= DRAWN_RIVER_ID_BASE)) || (l.reachCells?.length ? edits.deletedSources.includes(l.reachCells[0]) : false);
  for (const l of [...n.rivers, ...n.braids, ...n.distributaries]) if (drop(l)) removed.add(l);
  for (const link of n.lakeLinks ?? []) if (link.joins !== undefined && streams.has(link.joins)) removed.add(link);
  const mains = n.rivers.filter(l => l.points.length >= 4);
  for (const oxbow of n.oxbows) {
    if (oxbow.points.length < 4) continue;
    const k = (oxbow.points.length >> 2) << 1;
    let nearest: RiverLine | undefined,
      best = Infinity;
    for (const main of mains) {
      const d = lineDistance(main, oxbow.points[k], oxbow.points[k + 1]);
      if (d < best) {
        best = d;
        nearest = main;
      }
    }
    if (nearest && removed.has(nearest)) removed.add(oxbow);
  }
  const keep = (l: RiverLine): boolean => !removed.has(l);
  let km = 0;
  for (const line of removed) if (n.rivers.includes(line) || n.distributaries.includes(line)) km += lineLength(line);
  const drawn = edits.drawn.map(d => d.line);
  for (const line of drawn) km -= lineLength(line);
  const network: RiverNetwork = {
    ...n,
    rivers: [...n.rivers.filter(keep), ...drawn],
    braids: n.braids.filter(keep),
    distributaries: n.distributaries.filter(keep),
    oxbows: n.oxbows.filter(keep),
    ...(n.lakeLinks ? { lakeLinks: n.lakeLinks.filter(keep) } : {}),
    lengthKm: Math.max(0, n.lengthKm - km),
  };
  return withManualEdits({ ...water, rivers: network, editedNetwork: true }, edits);
}

/** Why a river edit gesture is or is not available on this map, before the first point. */
export type RiverCapability = { draw: 'vector' | 'empty' | 'convert' | 'unavailable'; create: boolean; reason?: string };
export const RIVER_REASON = {
  noTerrain: 'Create the terrain first.',
  packedHydrology: 'This map keeps packed legacy hydrology. Regenerate the terrain with vector hydrology to draw or move rivers.',
  noNative: 'This map has no retained terrain data. Regenerate the terrain to edit its rivers.',
  noSource: 'Rivers from a source need the vector hydrology replay data; regenerate the terrain with vector hydrology to enable them.',
  converted: 'Drawing here converts the grid drainage into an editable vector network; the original rivers are kept as lines.',
} as const;
export function riverCapability(world: World | undefined): RiverCapability {
  if (!world) return { draw: 'unavailable', create: false, reason: RIVER_REASON.noTerrain };
  const native = (world.terrain as V2TerrainLayer).v2NativeTerrain;
  if (!native) return { draw: 'unavailable', create: false, reason: RIVER_REASON.noNative };
  if (native.hydrology) return { draw: 'unavailable', create: false, reason: RIVER_REASON.packedHydrology };
  const water = native.water;
  const create = !!(water?.rivers && water.editSource?.height.length === water.hydro.n ** 2);
  if (!water) return { draw: 'empty', create: false, reason: RIVER_REASON.noSource };
  if (!water.rivers) return { draw: 'convert', create: false, reason: RIVER_REASON.converted };
  return { draw: 'vector', create, ...(create ? {} : { reason: RIVER_REASON.noSource }) };
}
