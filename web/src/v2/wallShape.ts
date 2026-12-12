/**
 * The model of the wall shape tool (wallShapeEditor.ts): one circuit's curtain ring and land gates as the layout output
 * gives them, the draft the user edits, and the `WallOverride` written on validation. Pure functions, no DOM.
 * Coordinates are the town-plane metres of the layout output, the frame of `WallOverride.path` and `.gates`.
 */
import type { World } from '../gen/types';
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
  return editableWalls(world).find(wall => wall.town === town && wall.key === key);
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
  return { ...shape, gates: shape.gates.map((gate, i) => (i === index ? { ...gate, at: nearestOnRing(shape.ring, p).point } : gate)) };
}

export function addGate(shape: WallShape, p: XY, kind: WallGateKind = 'gate'): { shape: WallShape; index: number } {
  return { shape: { ...shape, gates: [...shape.gates, { at: nearestOnRing(shape.ring, p).point, kind }] }, index: shape.gates.length };
}

export function removeGate(shape: WallShape, index: number): WallShape {
  return { ...shape, gates: shape.gates.filter((_, i) => i !== index) };
}

export function toggleGateKind(shape: WallShape, index: number): WallShape {
  return { ...shape, gates: shape.gates.map((gate, i) => (i === index ? { ...gate, kind: gate.kind === 'postern' ? 'gate' : 'postern' } : gate)) };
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
