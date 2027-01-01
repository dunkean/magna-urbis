/**
 * The model of the wall shape tool (wallShapeEditor.ts): one circuit's curtain ring and land gates as the layout output
 * gives them, the draft the user edits, and the `WallOverride` written on validation. Pure functions, no DOM.
 * Coordinates are the town-plane metres of the layout output, the frame of `WallOverride.path` and `.gates`.
 */
import type { World } from '../gen/types';
import { area, distToSeg, pointInRing, segSegT } from '../gen/geo/poly';
import type { Enclosure } from '../../../rust/bridge/urban';
import type { WallOverride } from '../../../rust/bridge/urbanConfig';
import type { V2Settings } from './contracts';
import { nativeCityRecords } from './nativeProducts';

export interface XY {
  x: number;
  y: number;
}
export type WallGateKind = 'gate' | 'postern';
export interface WallGateDraft {
  /** The engine's gate id (`GateRecord.id`); absent on a gate the user added. */
  id?: number;
  at: XY;
  kind: WallGateKind;
  /** Placed or changed by hand. The others follow the curtain. */
  chosen?: true;
}
export interface WallShape {
  ring: XY[];
  gates: WallGateDraft[];
}
export interface WallShapeTarget {
  town: string;
  key: string;
  /** The circuit as generated: what Validate compares the draft with. */
  source: WallShape;
}

export const enclosureOf = (world: World | undefined, town: string, key: string): Enclosure | undefined => nativeCityRecords(world)?.[town]?.layouts[0]?.enclosures?.find(wall => wall.edit_key === key);

/** These circuit keys are the entries consumed by the Rust town curtain planner. */
export const canDrawCurtain = (key: string): boolean => key === 'castle' || /^(outer|inner)-\d+$/.test(key);

/** A corner tower can be influenced through the curtain vertex it is anchored to. Its placement stays derived. */
export function towerVertex(wall: Enclosure, towerIndex: number): number | undefined {
  const tower = wall.towers_detail?.[towerIndex];
  if (tower?.kind !== 'corner') return undefined;
  const index = curtainRing(wall.path).findIndex(p => Math.hypot(p.x - tower.anchor.x, p.y - tower.anchor.y) <= 1);
  return index < 0 ? undefined : index;
}

/** A closed ring without its repeated first point. */
export function curtainRing(path: readonly XY[]): XY[] {
  const ring = path.map(p => ({ x: p.x, y: p.y }));
  if (ring.length > 3 && Math.hypot(ring[0].x - ring[ring.length - 1].x, ring[0].y - ring[ring.length - 1].y) < 1e-6) ring.pop();
  return ring;
}

/** The land gates of a circuit: the open land and postern records, water gates and passage ends left out. */
export function landGates(wall: Enclosure): WallGateDraft[] {
  return (wall.gate_records ?? []).filter(gate => gate.state === 'open' && (gate.kind === 'land' || gate.kind === 'postern')).map(gate => ({ id: gate.id, at: { x: gate.at.x, y: gate.at.y }, kind: gate.kind === 'postern' ? 'postern' : 'gate' }));
}

/** The circuits of the world that the tool can edit: an edit key and a closed curtain. */
export function editableWalls(world: World | undefined): (WallShapeTarget & { index: number })[] {
  const out: (WallShapeTarget & { index: number })[] = [];
  for (const [town, record] of Object.entries(nativeCityRecords(world) ?? {}))
    (record.layouts[0]?.enclosures ?? []).forEach((wall, index) => {
      const ring = curtainRing(wall.path);
      if (wall.edit_key && ring.length >= 3) out.push({ town, key: wall.edit_key, index, source: { ring, gates: landGates(wall) } });
    });
  return out;
}

export function wallShapeTarget(world: World | undefined, town: string, key: string): WallShapeTarget | undefined {
  const wall = enclosureOf(world, town, key);
  if (!wall) return undefined;
  const ring = curtainRing(wall.path);
  return ring.length >= 3 ? { town, key, source: { ring, gates: landGates(wall) } } : undefined;
}

/** The nearest point of the closed ring: segment `i` runs from ring[i] to ring[i + 1], `t` along it. */
export function nearestOnRing(ring: readonly XY[], p: XY): { segment: number; t: number; point: XY; distance: number } {
  let best = { segment: 0, t: 0, point: ring[0], distance: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b.x - a.x,
      dy = b.y - a.y,
      length = dx * dx + dy * dy,
      t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0,
      point = { x: a.x + t * dx, y: a.y + t * dy },
      distance = Math.hypot(p.x - point.x, p.y - point.y);
    if (distance < best.distance) best = { segment: i, t, point, distance };
  }
  return best;
}

const along = (ring: readonly XY[], segment: number, t: number): XY => {
  const a = ring[segment % ring.length],
    b = ring[(segment + 1) % ring.length];
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
};

/** Moves a curtain vertex; each gate keeps its place along its segment. */
export function moveVertex(shape: WallShape, index: number, p: XY): WallShape {
  const placed = shape.gates.map(gate => nearestOnRing(shape.ring, gate.at)),
    ring = shape.ring.map((q, i) => (i === index ? { x: p.x, y: p.y } : q));
  return { ring, gates: shape.gates.map((gate, i) => ({ ...gate, at: along(ring, placed[i].segment, placed[i].t) })) };
}

/** Adds a curtain vertex on the segment nearest to `p` (at its foot on the curtain). */
export function insertVertex(shape: WallShape, p: XY): { shape: WallShape; index: number } {
  const hit = nearestOnRing(shape.ring, p),
    index = hit.segment + 1,
    ring = [...shape.ring.slice(0, index), hit.point, ...shape.ring.slice(index)];
  return { shape: { ring, gates: shape.gates }, index };
}

/** Removes a curtain vertex; a circuit keeps at least three. The gates go to the nearest point of the new curtain. */
export function removeVertex(shape: WallShape, index: number): WallShape | undefined {
  if (shape.ring.length <= 3) return undefined;
  const ring = shape.ring.filter((_, i) => i !== index);
  return { ring, gates: shape.gates.map(gate => ({ ...gate, at: nearestOnRing(ring, gate.at).point })) };
}

/** Moves a gate to the curtain point nearest to `p`. */
export function moveGate(shape: WallShape, index: number, p: XY): WallShape {
  return { ...shape, gates: shape.gates.map((gate, i) => (i === index ? { ...gate, at: nearestOnRing(shape.ring, p).point, chosen: true } : gate)) };
}

export function addGate(shape: WallShape, p: XY, kind: WallGateKind = 'gate'): { shape: WallShape; index: number } {
  return { shape: { ...shape, gates: [...shape.gates, { at: nearestOnRing(shape.ring, p).point, kind, chosen: true }] }, index: shape.gates.length };
}

export function removeGate(shape: WallShape, index: number): WallShape {
  return { ...shape, gates: shape.gates.filter((_, i) => i !== index) };
}

export function toggleGateKind(shape: WallShape, index: number): WallShape {
  return { ...shape, gates: shape.gates.map((gate, i) => (i === index ? { ...gate, kind: gate.kind === 'postern' ? 'gate' : 'postern', chosen: true } : gate)) };
}

const EPSILON = 1e-6;
const samePoint = (a: XY, b: XY) => Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) <= EPSILON;

export function ringChanged(before: readonly XY[], after: readonly XY[]): boolean {
  return before.length !== after.length || before.some((p, i) => !samePoint(p, after[i]));
}

/** The gate sets differ: positions and kinds, whatever their order. */
export function gatesChanged(before: readonly WallGateDraft[], after: readonly WallGateDraft[]): boolean {
  if (before.length !== after.length) return true;
  const left = [...after];
  return before.some(gate => {
    const match = left.findIndex(other => other.kind === gate.kind && samePoint(other.at, gate.at));
    if (match < 0) return true;
    left.splice(match, 1);
    return false;
  });
}

/** Saved coordinates sit on the half-metre grid of the share code, so a project and its code give the same town. */
const grid = (v: number) => Math.round(v * 2) / 2;
const saved = (p: XY): [number, number] => [grid(p.x), grid(p.y)];
const gridPoint = (p: XY): XY => ({ x: grid(p.x), y: grid(p.y) });

/** Where the engine will project the saved gate coordinates on the saved curtain before site constraints. */
export function wallShapePreview(source: WallShape, draft: WallShape): WallShape {
  const ring = ringChanged(source.ring, draft.ring) ? draft.ring.map(gridPoint) : draft.ring;
  const gates = gatesChanged(source.gates, draft.gates) ? draft.gates.map(gate => ({ ...gate, at: nearestOnRing(ring, gridPoint(gate.at)).point })) : draft.gates;
  return { ring, gates };
}

const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
const segments = (ring: readonly XY[]) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const);
const touches = (a: XY, b: XY, c: XY, d: XY) => !!segSegT(a, b, c, d) || Math.min(distToSeg(a, c, d), distToSeg(b, c, d), distToSeg(c, a, b), distToSeg(d, a, b)) <= EPSILON;

const neighbourRelation = (ring: XY[], neighbour: XY[]): string => {
  if (segments(ring).some(([a, b]) => segments(neighbour).some(([c, d]) => touches(a, b, c, d)))) return 'touching';
  if (pointInRing(ring, neighbour[0])) return 'contains';
  return pointInRing(neighbour, ring[0]) ? 'inside' : 'separate';
};

export type WallShapeRefusal = 'unsupported' | 'invalid-ring' | 'invalid-gates' | 'coincident-gates' | 'neighbouring-circuit';

const validPoint = (p: XY) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= 1e6 && Math.abs(p.y) <= 1e6;

export function simpleWallRing(ring: XY[]): boolean {
  if (ring.length < 3 || ring.length > 513 || !ring.every(validPoint) || new Set(ring.map(p => `${p.x},${p.y}`)).size !== ring.length || area(ring) <= EPSILON) return false;
  const edges = segments(ring);
  if (edges.some(([a, b], i) => edges.slice(i + 2, i === 0 ? -1 : undefined).some(([c, d]) => touches(a, b, c, d)))) return false;
  return true;
}

/** Validate the same half-metre coordinates that will be written, without changing the map. */
export function wallShapeRefusal(source: WallShape, draft: WallShape, key: string, neighbours: readonly XY[][]): WallShapeRefusal | undefined {
  if (ringChanged(source.ring, draft.ring)) {
    if (!canDrawCurtain(key)) return 'unsupported';
    const ring = draft.ring.map(gridPoint);
    if (!simpleWallRing(ring)) return 'invalid-ring';
    if (neighbours.some(other => other.length > 2 && neighbourRelation(source.ring, other) !== neighbourRelation(ring, other))) return 'neighbouring-circuit';
  }
  if (gatesChanged(source.gates, draft.gates)) {
    if (draft.gates.length > 64 || !draft.gates.every(gate => validPoint(gate.at))) return 'invalid-gates';
    const { gates } = wallShapePreview(source, draft);
    if (gates.some((gate, index) => gates.slice(index + 1).some(other => distance(gate.at, other.at) <= EPSILON))) return 'coincident-gates';
  }
}

/** The override after a shape session: `path` only when the curtain changed, `gates` only when the gate set changed.
 * Undefined when the draft changes nothing. */
export function wallShapeOverride(current: WallOverride, source: WallShape, draft: WallShape): WallOverride | undefined {
  const path = ringChanged(source.ring, draft.ring),
    gates = gatesChanged(source.gates, draft.gates);
  if (!path && !gates) return undefined;
  const next = { ...current };
  if (path) next.path = draft.ring.map(saved);
  if (gates) next.gates = draft.gates.map(gate => ({ at: saved(gate.at), ...(gate.kind === 'postern' ? { kind: 'postern' as const } : {}) }));
  return next;
}

/** The override without its shape and gate set ("Reset shape and gates"). */
export function withoutWallShape(current: WallOverride): WallOverride {
  const { path: _path, gates: _gates, ...rest } = current;
  return rest;
}

export function wallOverride(settings: V2Settings, town: string, key: string): WallOverride {
  return settings.urban?.local?.[town]?.layout?.overrides?.walls?.[key] ?? {};
}

/** The settings with one circuit's override replaced; an empty override is removed. */
export function settingsWithWallOverride(settings: V2Settings, town: string, key: string, edit: WallOverride): V2Settings {
  const urban = settings.urban,
    scope = urban?.local?.[town],
    walls = { ...scope?.layout?.overrides?.walls };
  if (Object.keys(edit).length) walls[key] = edit;
  else delete walls[key];
  return { ...settings, urban: { ...urban, backend: urban?.backend ?? settings.runtime?.backend ?? 'rust', local: { ...urban?.local, [town]: { ...scope, layout: { ...scope?.layout, overrides: { ...scope?.layout?.overrides, walls } } } } } } as V2Settings;
}
