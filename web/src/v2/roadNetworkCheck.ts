/**
 * Road and street network checks for the editor (backlog E05, E24): junctions, dead ends, unconnected ends, pieces cut
 * off from every place, endpoint moves with their refusal reasons, class/width limits and the "keep buildings or rebuild
 * the affected blocks" choice after a road edit. Pure functions over the editable graph; the editor shows the results.
 * Refusal and issue texts are English keys of `roadEditorMessages` (translated by the V2 i18n), with `{n}`-style values.
 */
import type { Polyline, Vec2, World } from '../gen/types';
import type { RoadClass } from '../../../rust/bridge/settlements';
import type { RustTownSnapshot } from './rustUrban';
import { nearestOnPolyline, ROAD_CLASS_ORDER } from './networkEdits';
import { fixedRoadEndpoint, roadExitReports, roadOutput } from './roadEditing';
import { insideRoadMap, roadBorderPoint, sameRoadPoint } from './roadControlModel';
import { roadBlockScope } from './urbanRoadBlocks';
import { roadEditChanges, urbanRoadChangedKeys } from './urbanRoadEditing';

type Road = NonNullable<World['roads']>[number];
export type RoadEnd = { road: number; end: 0 | 1 };
/** What holds a road end: a place (town, farm gate, isolated activity), a regional entry, the map border, a junction
 * with other roads, the interior of another road (T junction not yet split), or nothing. */
export type RoadEndAnchor = 'place' | 'entry' | 'border' | 'junction' | 'on-road' | 'free';
export type RoadIssueKind = 'dead-end' | 'gap' | 'detached';
export interface RoadIssue {
  kind: RoadIssueKind;
  road: number;
  end?: 0 | 1;
  point: Vec2;
  /** Nearest other road, for a gap. */
  peer?: number;
  distance?: number;
  /** Owning town of an urban street (a cul-de-sac in a town is a choice, not necessarily an error). */
  town?: string;
  message: string;
  values?: Record<string, string | number>;
}
export interface RoadJunctionInfo {
  point: Vec2;
  ends: RoadEnd[];
  degree: number;
}
export interface RoadNetworkReport {
  junctions: RoadJunctionInfo[];
  issues: RoadIssue[];
}

/** Metres: an end this close to the border is a map exit. */
const BORDER = 0.5;
/** Metres: an end this close to another road's line lies on it. */
const ON_ROAD = 0.05;
/** Metres: below this, a free end next to another road is a missed connection rather than a dead end. */
const GAP = 8;
const pointKey = (p: Vec2) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
const endPoint = (r: Road, end: 0 | 1) => (end ? r.path.at(-1)! : r.path[0]);
const round = (v: number) => Math.round(v * 10) / 10;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const boxOf = (path: Polyline): Box => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of path) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
};
const nearBox = (b: Box, p: Vec2, r: number) => p.x >= b.x0 - r && p.x <= b.x1 + r && p.y >= b.y0 - r && p.y <= b.y1 + r;

/** Nearest road other than `road` within `radius` of `p`. */
function nearestRoad(roads: readonly Road[], boxes: readonly Box[], p: Vec2, radius: number, skip: number, moving?: Vec2): { road: number; distance: number; point: Vec2 } | undefined {
  let best: { road: number; distance: number; point: Vec2 } | undefined;
  for (let i = 0; i < roads.length; i++) {
    if (i === skip || roads[i].path.length < 2 || !nearBox(boxes[i], p, radius)) continue;
    if (moving && (sameRoadPoint(roads[i].path[0], moving) || sameRoadPoint(roads[i].path.at(-1)!, moving))) continue;
    const hit = nearestOnPolyline(roads[i].path, p);
    if (hit.distance <= radius && (!best || hit.distance < best.distance)) best = { road: i, distance: hit.distance, point: hit.point };
  }
  return best;
}

/** Road ends meeting at the same point: native junction ids when the graph is aligned, else coincident ends. */
export function roadJunctions(world: World): RoadJunctionInfo[] {
  const roads = world.roads ?? [],
    native = roadOutput(world),
    output = native?.segments.length === roads.length ? native : undefined,
    groups = new Map<string, RoadJunctionInfo>();
  roads.forEach((r, road) => {
    if (r.path.length < 2) return;
    for (const end of [0, 1] as const) {
      const s = output?.segments[road],
        p = endPoint(r, end),
        k = s ? `j${end ? s.b : s.a}` : pointKey(p);
      const group = groups.get(k) ?? { point: { ...p }, ends: [], degree: 0 };
      group.ends.push({ road, end });
      group.degree++;
      groups.set(k, group);
    }
  });
  return [...groups.values()];
}

/** Classify every road end; `on-road` ends name the road they lie on. */
export function roadEndAnchors(world: World): { anchor: RoadEndAnchor; on?: number }[][] {
  const roads = world.roads ?? [],
    boxes = roads.map(r => boxOf(r.path)),
    exits = new Set(roadExitReports(world).flatMap(e => (e.class && e.point ? [pointKey(e.point)] : []))),
    shared = new Set<string>();
  for (const j of roadJunctions(world)) if (j.degree > 1) for (const e of j.ends) shared.add(`${e.road}/${e.end}`);
  return roads.map((r, road) =>
    ([0, 1] as const).map(end => {
      if (r.path.length < 2) return { anchor: 'free' as const };
      const p = endPoint(r, end);
      if (fixedRoadEndpoint(world, road, end)) return { anchor: 'place' as const };
      if (exits.has(pointKey(p))) return { anchor: 'entry' as const };
      if (shared.has(`${road}/${end}`)) return { anchor: 'junction' as const };
      if (!insideRoadMap(p, world, BORDER + 1e-8)) return { anchor: 'border' as const };
      const on = nearestRoad(roads, boxes, p, ON_ROAD, road);
      return on ? { anchor: 'on-road' as const, on: on.road } : { anchor: 'free' as const };
    }),
  );
}

/** Junctions, dead ends, missed connections and pieces reaching no place, entry or border. */
export function roadNetworkReport(world: World, options: { gap?: number } = {}): RoadNetworkReport {
  const roads = world.roads ?? [],
    boxes = roads.map(r => boxOf(r.path)),
    anchors = roadEndAnchors(world),
    junctions = roadJunctions(world),
    issues: RoadIssue[] = [];
  for (const [road, r] of roads.entries()) {
    if (r.path.length < 2) continue;
    for (const end of [0, 1] as const) {
      if (anchors[road][end].anchor !== 'free') continue;
      const p = endPoint(r, end),
        radius = Math.max(options.gap ?? GAP, r.width * 2),
        near = nearestRoad(roads, boxes, p, radius, road),
        town = r.urban?.key;
      if (near)
        issues.push({ kind: 'gap', road, end, point: { ...p }, peer: near.road, distance: near.distance, ...(town ? { town } : {}), message: 'Not connected: this end stops {n} m from another road. Drag it onto the road to join them.', values: { n: round(near.distance) } });
      else issues.push({ kind: 'dead-end', road, end, point: { ...p }, ...(town ? { town } : {}), message: 'Dead end: this road stops without reaching a place, a junction or the map edge.' });
    }
  }
  // Components over shared ends and T junctions. A component is held by a place, an entry, the border, or (town streets)
  // by being its town's main street network.
  const parent = roads.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  for (const j of junctions) for (const e of j.ends.slice(1)) union(j.ends[0].road, e.road);
  anchors.forEach((ends, road) => ends.forEach(a => a.on !== undefined && union(road, a.on)));
  const held = new Set<number>(),
    townCounts = new Map<string, Map<number, number>>();
  roads.forEach((r, road) => {
    if (anchors[road].some(a => a.anchor === 'place' || a.anchor === 'entry' || a.anchor === 'border')) held.add(find(road));
    if (r.urban) {
      const counts = townCounts.get(r.urban.key) ?? new Map<number, number>();
      counts.set(find(road), (counts.get(find(road)) ?? 0) + 1);
      townCounts.set(r.urban.key, counts);
    }
  });
  for (const counts of townCounts.values()) held.add([...counts].sort((a, b) => b[1] - a[1])[0][0]);
  const reported = new Set<number>();
  roads.forEach((r, road) => {
    const root = find(road);
    if (r.path.length < 2 || held.has(root) || reported.has(root)) return;
    reported.add(root);
    const mid = r.path[Math.floor(r.path.length / 2)];
    issues.push({ kind: 'detached', road, point: { ...mid }, ...(r.urban ? { town: r.urban.key } : {}), message: 'This road is not connected to any place, regional entry or map edge.' });
  });
  return { junctions, issues };
}

const issueKey = (i: RoadIssue) => `${i.kind}:${Math.round(i.point.x * 2)},${Math.round(i.point.y * 2)}`;
/** Issues an edit introduced: present after, absent before (same kind at the same place, half-metre grid). */
export function newRoadIssues(before: World, next: World): RoadIssue[] {
  const old = new Set(roadNetworkReport(before).issues.map(issueKey));
  return roadNetworkReport(next).issues.filter(i => !old.has(issueKey(i)));
}

export type RoadEndpointCheck = { ok: true; point: Vec2; joined?: 'junction' | 'road' | 'entry' } | { ok: false; reason: string };
/** Where a dragged road end lands, or why it cannot move: place attachments stay fixed, entries slide on the border,
 * ends snap to a nearby junction or onto a nearby road (`snap` metres). */
export function checkRoadEndpoint(world: World, road: number, end: 0 | 1, target: Vec2, snap = 6): RoadEndpointCheck {
  const roads = world.roads ?? [],
    r = roads[road];
  if (!r || r.path.length < 2) return { ok: false, reason: 'The map changed. Select the road again.' };
  const current = endPoint(r, end),
    other = endPoint(r, end ? 0 : 1);
  if (sameRoadPoint(current, target)) return { ok: true, point: { ...current } };
  if (fixedRoadEndpoint(world, road, end)) return { ok: false, reason: 'Road connections to places stay fixed.' };
  const entry = roadExitReports(world).some(e => e.class && e.point && sameRoadPoint(e.point, current));
  if (entry) {
    const point = roadBorderPoint(target, world);
    return Math.hypot(point.x - other.x, point.y - other.y) < 1 ? { ok: false, reason: 'Both ends of a road cannot be at the same place.' } : { ok: true, point, joined: 'entry' };
  }
  if (!insideRoadMap(target, world)) return { ok: false, reason: 'A road end must stay inside the map, unless it becomes a regional entry.' };
  let point: Vec2 = { ...target },
    joined: 'junction' | 'road' | undefined;
  // A junction's incident streets move with the handle. Snapping back
  // to the old junction or one of its own arms prevents short drags.
  const moving = r.urban ? current : undefined;
  if (moving) snap = Math.min(snap, 1);
  let best = snap;
  for (const j of roadJunctions(world)) {
    if (moving && sameRoadPoint(j.point, moving)) continue;
    if (j.ends.every(e => e.road === road)) continue;
    const d = Math.hypot(j.point.x - target.x, j.point.y - target.y);
    if (d > best) continue;
    best = d;
    point = { ...j.point };
    joined = 'junction';
  }
  if (!joined) {
    const near = nearestRoad(
      roads,
      roads.map(x => boxOf(x.path)),
      target,
      snap,
      road,
      moving,
    );
    if (near) {
      point = { ...near.point };
      joined = 'road';
    }
  }
  if (Math.hypot(point.x - other.x, point.y - other.y) < 1) return { ok: false, reason: 'Both ends of a road cannot be at the same place.' };
  return { ok: true, point, ...(joined ? { joined } : {}) };
}

/** Width limits shared with the editor's width field (metres). */
export const ROAD_WIDTH_RANGE = { min: 0.5, max: 60 } as const;
/** Refusal reason for a class/width edit, or undefined when it is valid. */
export function roadClassWidthReason(cls: RoadClass, width?: number): string | undefined {
  if (!ROAD_CLASS_ORDER.includes(cls)) return 'Unknown road class.';
  if (width !== undefined && !(Number.isFinite(width) && width >= ROAD_WIDTH_RANGE.min && width <= ROAD_WIDTH_RANGE.max)) return 'Width must be between 0.5 and 60 m.';
  return undefined;
}

export interface RoadRebuildTown {
  key: string;
  name?: string;
  /** Blocks the road corridors cross, rebuilt by "Rebuild affected blocks". */
  blocks: number;
  /** Streets inside the town changed (not only its accesses). */
  internal: boolean;
  /** "Keep buildings" is offered: only accesses change, so the lots and houses can stay. */
  keepBuildings: boolean;
  reason?: string;
  values?: Record<string, string | number>;
}
/** Towns a validated road edit touches, with what each choice would do. Keeping buildings is refused, with a reason,
 * when streets inside the town moved: houses would remain on the new street. */
export function roadRebuildPlan(before: World, next: World): RoadRebuildTown[] {
  const internal = new Set(urbanRoadChangedKeys(before, next)),
    changes = roadEditChanges(before, next),
    moved = [...changes.old, ...changes.next],
    snapshots = (next.debug?.v2RustCities ?? {}) as Record<string, RustTownSnapshot>,
    out: RoadRebuildTown[] = [];
  if (!moved.length && !internal.size) return out;
  for (const town of next.settlements ?? []) {
    const reach = town.radius + 30,
      near = moved.some(path => path.some(p => Math.hypot(p.x - town.center.x, p.y - town.center.y) <= reach));
    if (!near && !internal.has(town.key)) continue;
    const layouts = snapshots[town.key]?.layouts ?? [],
      blocks = near ? layouts.reduce((n, layout) => n + roadBlockScope(layout, changes).affected.size, 0) : 0,
      // A class change alone (same lines, same widths) moves nothing: the buildings can stay.
      inside = internal.has(town.key) && near;
    out.push({
      key: town.key,
      ...(town.name ? { name: town.name } : {}),
      blocks,
      internal: inside,
      keepBuildings: !inside,
      ...(inside ? { reason: 'Streets inside {town} moved: keeping its buildings would leave houses on the street. Rebuild the affected blocks.', values: { town: town.name ?? town.key } } : {}),
    });
  }
  return out;
}
