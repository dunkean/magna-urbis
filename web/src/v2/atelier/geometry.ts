import { readCity } from './citySource';
import { ROOM_LOOK } from '../interiors/rooms';
import { FITTINGS as ROOM_FITTINGS } from '../interiors/furniture';
import { FLOOR_LOOKS } from '../interiors/floors';
import { WALLS, COVERS } from '../../render/city3d/materials';
import { BOOL_GRID, fromGeom, toGeom } from '../../gen/geo/bool';
import { disk } from '../../gen/geo/offset';
import { pointInRing } from '../../gen/geo/poly';
import polygonClipping from '../../vendor/polygonClipping';
import type { FittingKind, PlanFitting, RoomUse } from '../interiors/contract';
import type { Design, IsolatedSite, Level, Operation, Part, PlanStorey, Point, Roof, Shape } from './types';

const COORDINATE_LIMIT = 10_000;
export const LEVEL_LIMIT = 32;
const PART_LIMIT = 64;
const HOLE_LIMIT = 32;
const RING_LIMIT = 512;
const PART_VERTEX_LIMIT = 2_048;
const DESIGN_VERTEX_LIMIT = 24_576;
const FIXED_VERTEX_LIMIT = 65_536;
const UINT32_MAX = 0xffff_ffff;
const EDGE_EPSILON = 1e-9;

const snap = (value: number): number => Math.round(value * BOOL_GRID) / BOOL_GRID || 0;
const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
const snapPoint = ({ x, y }: Point): Point => ({ x: snap(x), y: snap(y) });
const inBounds = (p: Point): boolean => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= COORDINATE_LIMIT && Math.abs(p.y) <= COORDINATE_LIMIT;

// Measure around a nearby origin to keep sub-metre edges accurate at large offsets.
function measure(ring: Point[], origin: Point): { twiceArea: number; mx: number; my: number } {
  let twiceArea = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const ax = a.x - origin.x;
    const ay = a.y - origin.y;
    const bx = b.x - origin.x;
    const by = b.y - origin.y;
    const cross = ax * by - ay * bx;
    twiceArea += cross;
    mx += (ax + bx) * cross;
    my += (ay + by) * cross;
  }
  return { twiceArea, mx, my };
}

function turn(a: Point, b: Point, c: Point): number {
  const x = b.x - a.x;
  const y = b.y - a.y;
  const cross = x * (c.y - a.y) - y * (c.x - a.x);
  return Math.abs(cross) <= EDGE_EPSILON * Math.hypot(x, y) ? 0 : Math.sign(cross);
}

function withinSegmentBox(p: Point, a: Point, b: Point): boolean {
  return p.x >= Math.min(a.x, b.x) - EDGE_EPSILON && p.x <= Math.max(a.x, b.x) + EDGE_EPSILON && p.y >= Math.min(a.y, b.y) - EDGE_EPSILON && p.y <= Math.max(a.y, b.y) + EDGE_EPSILON;
}

function segmentsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  if (Math.min(a.x, b.x) > Math.max(c.x, d.x) + EDGE_EPSILON || Math.min(c.x, d.x) > Math.max(a.x, b.x) + EDGE_EPSILON || Math.min(a.y, b.y) > Math.max(c.y, d.y) + EDGE_EPSILON || Math.min(c.y, d.y) > Math.max(a.y, b.y) + EDGE_EPSILON) return false;
  const ac = turn(a, b, c);
  const ad = turn(a, b, d);
  const ca = turn(c, d, a);
  const cb = turn(c, d, b);
  return (ac * ad < 0 && ca * cb < 0) || (ac === 0 && withinSegmentBox(c, a, b)) || (ad === 0 && withinSegmentBox(d, a, b)) || (ca === 0 && withinSegmentBox(a, c, d)) || (cb === 0 && withinSegmentBox(b, c, d));
}

function simpleRing(ring: Point[]): boolean {
  const size = ring.length;
  if (size < 3) return false;
  for (const point of ring) if (!inBounds(point)) return false;
  if (measure(ring, ring[0]).twiceArea === 0) return false;
  for (let i = 0; i < size; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % size];
    const c = ring[(i + 2) % size];
    if (samePoint(a, b)) return false;
    // Consecutive edges may be collinear when they continue in the same direction.
    if (turn(a, b, c) === 0 && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0) return false;
    for (let j = i + 2; j < size; j++) {
      if (i === 0 && j === size - 1) continue;
      if (segmentsMeet(a, b, ring[j], ring[(j + 1) % size])) return false;
    }
  }
  return true;
}

function ringsMeet(a: Point[], b: Point[]): boolean {
  return a.some((p, i) => b.some((q, j) => segmentsMeet(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length])));
}

/** Open, simple rings with holes strictly inside the outer ring and disjoint from one another. */
export function valid(s: Shape): boolean {
  if (!s || !Array.isArray(s.outer) || !Array.isArray(s.holes) || !simpleRing(s.outer)) return false;
  for (const [i, hole] of s.holes.entries()) {
    if (!Array.isArray(hole) || !simpleRing(hole) || !pointInRing(s.outer, hole[0]) || ringsMeet(s.outer, hole)) return false;
    for (let j = 0; j < i; j++) {
      const other = s.holes[j];
      if (ringsMeet(other, hole) || pointInRing(other, hole[0]) || pointInRing(hole, other[0])) return false;
    }
  }
  return true;
}

/** Net footprint area in square metres. */
export function area(s: Shape): number {
  const ringArea = (ring: Point[]): number => (ring.length ? Math.abs(measure(ring, ring[0]).twiceArea) / 2 : 0);
  return ringArea(s.outer) - s.holes.reduce((total, hole) => total + ringArea(hole), 0);
}

/** Strict interior membership. Outer and courtyard edges are excluded. */
export function has(s: Shape, p: Point): boolean {
  const onEdge = (ring: Point[]): boolean =>
    ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return withinSegmentBox(p, a, b) && turn(a, b, p) === 0;
    });
  return inBounds(p) && pointInRing(s.outer, p) && !onEdge(s.outer) && !s.holes.some(hole => pointInRing(hole, p) || onEdge(hole));
}

function openRing(points: Point[]): Point[] {
  return points.length > 1 && samePoint(points[0], points[points.length - 1]) ? points.slice(0, -1) : points;
}

export function snapRing(points: Point[], dropCollapsedEdges = false): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const p = snapPoint(point);
    if (!dropCollapsedEdges || !result.length || !samePoint(result[result.length - 1], p)) result.push(p);
  }
  return dropCollapsedEdges ? openRing(result) : result;
}

function positiveRing(ring: Point[]): Point[] {
  return measure(ring, ring[0]).twiceArea < 0 ? ring.slice().reverse() : ring;
}

function normalise(shape: Shape, path = 'Footprint'): Shape {
  if (!valid(shape)) throw new Error(`${path}: invalid footprint geometry`);
  const result = { outer: snapRing(shape.outer), holes: shape.holes.map(ring => snapRing(ring)) };
  if (!valid(result)) throw new Error(`${path}: invalid footprint on the millimetre grid`);
  return { outer: positiveRing(result.outer), holes: result.holes.map(positiveRing) };
}

export function polygon(points: Point[]): Shape {
  if (!Array.isArray(points)) throw new Error('Invalid polygon vertices');
  for (const point of points) if (!inBounds(point)) throw new Error('Invalid polygon vertex');
  return normalise({ outer: openRing(points), holes: [] });
}

export function rectangle(a: Point, b: Point): Shape {
  if (!inBounds(a) || !inBounds(b)) throw new Error('Invalid rectangle corners');
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  return polygon([
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ]);
}

export function circle(center: Point, radius: number, sides = 48): Shape {
  if (!inBounds(center) || !Number.isFinite(radius) || radius <= 0 || !Number.isInteger(sides) || sides < 3 || sides > RING_LIMIT) {
    throw new Error('Invalid circle');
  }
  return polygon(disk(center, radius, sides));
}

/** Treat each operand as the union of its parts, including its holes. */
export function combine(a: Shape[], b: Shape[], op: Operation): Shape[] {
  // Use MU's clipping engine and ring conversion, without its map-specific short edge cleanup
  // or minimum area. Integer millimetres keep the existing grid exact through input conversion.
  const toGrid = (list: Shape[]): ReturnType<typeof toGeom> => toGeom(list.map(shape => normalise(shape))).map(rings => rings.map(ring => ring.map(([x, y]) => [Math.round(x * BOOL_GRID), Math.round(y * BOOL_GRID)])));
  const left = toGrid(a);
  const right = toGrid(b);
  if (!left.length && (op !== 'union' || !right.length)) return [];
  if (op === 'intersection' && !right.length) return [];

  const clip = polygonClipping[op] as (subject: typeof left, other?: typeof left) => typeof left;
  const clipped = op === 'union' ? clip([...left, ...right]) : right.length ? clip(left, right) : clip(left);
  const onGrid = (ring: Point[]): Point[] =>
    snapRing(
      ring.map(({ x, y }) => ({ x: x / BOOL_GRID, y: y / BOOL_GRID })),
      true,
    );
  const survivesGrid = (ring: Point[]): boolean => ring.length >= 3 && measure(ring, ring[0]).twiceArea !== 0;
  return fromGeom(clipped, Number.MIN_VALUE, false, true).flatMap(({ outer, holes }) => {
    const snappedOuter = onGrid(outer);
    if (!survivesGrid(snappedOuter)) return [];
    const snappedHoles = holes.map(onGrid).filter(survivesGrid);
    const result = { outer: snappedOuter, holes: snappedHoles };
    if (!valid(result)) throw new Error('Boolean result is invalid on the millimetre grid');
    return [{ outer: positiveRing(snappedOuter), holes: snappedHoles.map(positiveRing) }];
  });
}

/** Cut the footprint of the next level from each roof. Keep the metadata of the source part. */
export function exposed(level: Level, next?: Level): Part[] {
  const usedIds = new Set(level.parts.map(part => part.id));
  return level.parts.flatMap(part => {
    const pieces = next?.parts.length ? combine([part], next.parts, 'difference') : [normalise(part)];
    let suffix = 2;
    return pieces.map((shape, i) => {
      if (i === 0) return { ...part, ...shape };
      let id = `${part.id}:${suffix++}`;
      while (usedIds.has(id)) id = `${part.id}:${suffix++}`;
      usedIds.add(id);
      return { ...part, ...shape, id };
    });
  });
}

/** Reflect the local x coordinate, scale, and rotate in screen coordinates around the net area centroid. */
export function transform(s: Shape, delta: Point, angle = 0, scale = 1, mirror = false): Shape {
  if (!valid(s) || !inBounds(delta) || !Number.isFinite(angle) || !Number.isFinite(scale) || scale <= 0) {
    throw new Error('Invalid footprint transform');
  }
  const origin = s.outer[0];
  const outer = measure(s.outer, origin);
  const orientation = Math.sign(outer.twiceArea);
  let weight = Math.abs(outer.twiceArea);
  let mx = outer.mx * orientation;
  let my = outer.my * orientation;
  for (const hole of s.holes) {
    const { twiceArea, mx: hx, my: hy } = measure(hole, origin);
    weight -= Math.abs(twiceArea);
    mx -= hx * Math.sign(twiceArea);
    my -= hy * Math.sign(twiceArea);
  }
  const center = { x: origin.x + mx / (3 * weight), y: origin.y + my / (3 * weight) };
  const theta = ((angle % 360) * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const mapPoint = (p: Point): Point => {
    const x = (p.x - center.x) * scale * (mirror ? -1 : 1);
    const y = (p.y - center.y) * scale;
    return { x: center.x + delta.x + x * cos - y * sin, y: center.y + delta.y + x * sin + y * cos };
  };
  return normalise({ outer: s.outer.map(mapPoint), holes: s.holes.map(hole => hole.map(mapPoint)) });
}

const ROOFS: readonly Roof[] = ['auto', 'flat', 'gable', 'hip', 'cone', 'none', 'pyramid', 'dome', 'tent', 'ring', 'barrel', 'shed'];
const WINDOWS: readonly Level['windows'][] = ['auto', 'none', 'more'];
const ROOM_USES = Object.keys(ROOM_LOOK) as RoomUse[];
const FITTINGS = Object.keys(ROOM_FITTINGS) as FittingKind[];

function invalid(path: string, reason: string): never {
  throw new Error(`${path}: ${reason}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'expected an object');
  return value as Record<string, unknown>;
}

function list<T>(value: unknown, path: string, limit: number, read: (entry: unknown, path: string) => T): T[] {
  if (!Array.isArray(value) || value.length > limit) invalid(path, `expected a list with up to ${limit} entries`);
  return Array.from(value, (entry, i) => read(entry, `${path}[${i}]`));
}

function text(value: unknown, path: string, limit: number): string {
  if (typeof value !== 'string' || value.length > limit) invalid(path, `expected text with at most ${limit} characters`);
  return value;
}

function number(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid(path, `expected a number between ${min} and ${max}`);
  return value;
}

function index(value: unknown, path: string, max = UINT32_MAX): number {
  const result = number(value, path, 0, max);
  if (!Number.isInteger(result)) invalid(path, 'expected an integer');
  return result;
}

function choice<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  const result = allowed.find(entry => entry === value);
  if (result === undefined) invalid(path, 'unknown value');
  return result;
}

function authoredFlag(value: unknown, path: string): true {
  if (value !== true) invalid(path, 'expected true');
  return true;
}

function point(value: unknown, path: string, limit = COORDINATE_LIMIT): Point {
  const p = record(value, path);
  return { x: number(p.x, `${path}.x`, -limit, limit), y: number(p.y, `${path}.y`, -limit, limit) };
}

function uniqueId(value: unknown, path: string, ids: Set<string>): string {
  const id = text(value, path, 128);
  if (!id.trim() || ids.has(id)) invalid(path, 'expected a nonempty, unique ID');
  ids.add(id);
  return id;
}

function readFixed(value: unknown, path: string, reserve: (count: number, path: string) => void): PlanStorey {
  const storey = record(value, path);
  const readOutline = (value: unknown, at: string): Point[] => {
    const points = openRing(list(value, at, RING_LIMIT, point));
    reserve(points.length, at);
    // MU room and fitting outlines may have adjoining vertices that round to the same point.
    const outline = simpleRing(points) ? points : snapRing(points, true);
    if (!simpleRing(outline)) invalid(at, 'invalid fixed plan outline');
    return outline;
  };
  const readOpening = (opening: Record<string, unknown>, at: string) => {
    const along = point(opening.along, `${at}.along`, 2);
    if (along.x === 0 && along.y === 0) invalid(`${at}.along`, 'expected a nonzero direction');
    const width = number(opening.width, `${at}.width`, 0, COORDINATE_LIMIT);
    if (width === 0) invalid(`${at}.width`, 'expected a positive width');
    return { at: point(opening.at, `${at}.at`), along, width };
  };
  let roomVertices = 0;
  const rooms = list(storey.rooms, `${path}.rooms`, 256, (entry, at) => {
    const room = record(entry, at);
    const outline = readOutline(room.outline, `${at}.outline`);
    roomVertices += outline.length;
    if (roomVertices > 4096) invalid(at, 'too many room outline vertices');
    return {
      ...(room.purpose === undefined ? {} : { purpose: text(room.purpose, at + '.purpose', 64) }),
      ...(room.furnishingSeed === undefined ? {} : { furnishingSeed: index(room.furnishingSeed, at + '.furnishingSeed', 0xffffffff) }),
      ...(room.floor === undefined ? {} : { floor: choice(room.floor, at + '.floor', FLOOR_LOOKS) }),
      kind: choice(room.kind, `${at}.kind`, ROOM_USES),
      body: index(room.body, `${at}.body`),
      outline,
      area: number(room.area, `${at}.area`, 0, 4 * COORDINATE_LIMIT ** 2),
      ...(room.zone === undefined ? {} : { zone: index(room.zone, `${at}.zone`) }),
    };
  });
  const doors = list<PlanStorey['doors'][number]>(storey.doors, `${path}.doors`, 512, (entry, at) => {
    const door = record(entry, at);
    if (!Array.isArray(door.rooms) || door.rooms.length !== 2) invalid(`${at}.rooms`, 'expected a pair of room references');
    const first = index(door.rooms[0], `${at}.rooms[0]`, rooms.length - 1);
    const second = door.rooms[1] === null ? null : index(door.rooms[1], `${at}.rooms[1]`, rooms.length - 1);
    if (first === second) invalid(`${at}.rooms`, 'a door must connect distinct rooms');
    if (typeof door.front !== 'boolean') invalid(`${at}.front`, 'expected a boolean');
    return { ...readOpening(door, at), rooms: [first, second], front: door.front, ...(import.meta.env.VITE_ATELIER_PILOT === '1' && door.pilotCourt === true && second === null ? { pilotCourt: true as const } : {}) };
  });
  const windows = list(storey.windows, `${path}.windows`, 1024, (entry, at) => {
    const window = record(entry, at);
    return { ...readOpening(window, at), room: index(window.room, `${at}.room`, rooms.length - 1) };
  });
  const stairs = list(storey.stairs, `${path}.stairs`, 128, (entry, at) => {
    const stair = record(entry, at);
    return { outline: readOutline(stair.outline, `${at}.outline`), foot: point(stair.foot, `${at}.foot`), head: point(stair.head, `${at}.head`) };
  });
  const hearths = list(storey.hearths, `${path}.hearths`, 128, (entry, at) => ({ outline: readOutline(record(entry, at).outline, `${at}.outline`) }));
  const fitting = (entry: unknown, at: string): PlanFitting => {
    const item = record(entry, at);
    if (item.pinned !== undefined && typeof item.pinned !== 'boolean') invalid(at + '.pinned', 'expected a boolean');
    return { ...(item.pinned ? { pinned: true } : {}), kind: choice(item.kind, `${at}.kind`, FITTINGS), outline: readOutline(item.outline, `${at}.outline`) };
  };
  return {
    rooms,
    doors,
    windows,
    stairs,
    hearths,
    ...(import.meta.env.VITE_ATELIER_PILOT === '1' && storey.pilotAccess === true ? { pilotAccess: true as const } : {}),
    ...(storey.furniture === undefined ? {} : { furniture: list(storey.furniture, `${path}.furniture`, 1024, fitting) }),
    ...(storey.grounds === undefined ? {} : { grounds: list(storey.grounds, `${path}.grounds`, 1024, fitting) }),
    ...(storey.wall === undefined ? {} : { wall: number(storey.wall, `${path}.wall`, 0, 15) }),
  };
}

/** Read a version 1 design from untrusted JSON and copy its known fields onto the Atelier grid. */
export function validateDesign(value: unknown): Design {
  const design = record(value, 'Design');
  if (design.version !== 1) invalid('Design.version', 'unsupported design version');
  const site = design.isolated === undefined ? undefined : record(design.isolated, 'Design.isolated');
  const isolated: IsolatedSite | undefined = site && {
    id: text(site.id, 'Site.id', 200),
    template: text(site.template, 'Site.template', 128),
    function: choice(site.function, 'Site.function', ['domestic', 'mixed', 'workshop', 'warehouse', 'collective', 'open_space']),
    ...(site.landmark === undefined ? {} : { landmark: authoredFlag(site.landmark, 'Site.landmark') }),
    ...(site.activity === undefined ? {} : { activity: authoredFlag(site.activity, 'Site.activity') }),
    ...(site.archetype === undefined ? {} : { archetype: text(site.archetype, 'Site.archetype', 128) }),
    ...(site.outbuildings === undefined ? {} : { outbuildings: list(site.outbuildings, 'Site.outbuildings', PART_LIMIT, (value, at) => text(value, at, 128)) }),
    bodies: list(site.bodies, 'Site.bodies', PART_LIMIT, (value, at) => {
      const body = record(value, at);
      return { archetype: text(body.archetype, at + '.archetype', 128), form: text(body.form, at + '.form', 128), role: text(body.role, at + '.role', 128), ...(body.installation === undefined ? {} : { installation: authoredFlag(body.installation, at + '.installation') }) };
    }),
  };
  let vertices = 0;
  let fixedVertices = 0;
  const reserveFixed = (count: number, at: string): void => {
    fixedVertices += count;
    if (fixedVertices > FIXED_VERTEX_LIMIT) invalid(at, 'too many fixed plan vertices');
  };
  const levelIds = new Set<string>();
  const levels = list<Level>(design.levels, 'Design.levels', LEVEL_LIMIT, (entry, path) => {
    const level = record(entry, path);
    const id = uniqueId(level.id, `${path}.id`, levelIds);
    const partIds = new Set<string>();
    const readShape = (entry: unknown, at: string): Shape => {
      const part = record(entry, at);
      const readRing = (value: unknown, at: string): Point[] => openRing(list(value, at, RING_LIMIT, point));
      const outer = readRing(part.outer, `${at}.outer`);
      const holes = list(part.holes, `${at}.holes`, HOLE_LIMIT, readRing);
      const count = outer.length + holes.reduce((total, hole) => total + hole.length, 0);
      if (count > PART_VERTEX_LIMIT) invalid(at, 'too many footprint vertices in one part');
      vertices += count;
      if (vertices > DESIGN_VERTEX_LIMIT) invalid(at, 'too many footprint vertices');
      return normalise({ outer, holes }, at);
    };
    const parts = list<Part>(level.parts, `${path}.parts`, PART_LIMIT, (entry, at) => {
      const part = record(entry, at);
      const siteBody = part.siteBody === undefined ? undefined : index(part.siteBody, at + '.siteBody', (isolated?.bodies.length ?? 0) - 1);
      if (siteBody !== undefined && isolated?.bodies[siteBody].installation) invalid(at + '.siteBody', 'an installation has no editable floor');
      return {
        ...readShape(part, at),
        id: uniqueId(part.id, `${at}.id`, partIds),
        ...(siteBody === undefined ? {} : { siteBody }),
        ...(part.windows === undefined ? {} : { windows: choice(part.windows, at + '.windows', WINDOWS) }),
        ...(part.coverMaterial === undefined ? {} : { coverMaterial: choice(part.coverMaterial, at + '.coverMaterial', Object.keys(COVERS)) }),
        ...(part.roofGroup === undefined ? {} : { roofGroup: text(part.roofGroup, at + '.roofGroup', 128) }),
        ...(part.annexUse === undefined ? {} : { annexUse: choice(part.annexUse, at + '.annexUse', ['privy', 'workshop', 'store', 'stable', 'kitchen', 'chamber'] as const) }),
        ...(part.program === undefined ? {} : { program: choice(part.program, at + '.program', ['rampart', 'tower', 'keep', 'gate', 'nave', 'choir', 'porch'] as const) }),
        roof: choice(part.roof, `${at}.roof`, ROOFS),
        pitch: number(part.pitch, `${at}.pitch`, 0, 80),
        turn: number(part.turn, `${at}.turn`, -3600, 3600),
        ...(part.extra === undefined ? {} : { extra: number(part.extra, at + '.extra', 0, 60) }),
      };
    });
    return {
      id,
      parts,
      height: snap(number(level.height, `${path}.height`, 2.2, 15)),
      seed: index(level.seed, `${path}.seed`),
      ...(level.authored === undefined ? {} : { authored: authoredFlag(level.authored, path + '.authored') }),
      windows: choice(level.windows, `${path}.windows`, WINDOWS),
      ...(level.extend === undefined ? {} : { extend: list(level.extend, path + '.extend', PART_LIMIT, readShape) }),
      ...(level.layout === undefined || level.fixed !== undefined ? {} : { layout: readFixed(level.layout, path + '.layout', reserveFixed) }),
      ...(level.wallThickness === undefined ? {} : { wallThickness: number(level.wallThickness, path + '.wallThickness', 0.08, 1.5) }),
      ...(level.partitionThickness === undefined ? {} : { partitionThickness: number(level.partitionThickness, path + '.partitionThickness', 0.04, 0.8) }),
      ...(level.wallMaterial === undefined ? {} : { wallMaterial: choice(level.wallMaterial, path + '.wallMaterial', Object.keys(WALLS)) }),
      ...(level.innerMaterial === undefined ? {} : { innerMaterial: choice(level.innerMaterial, path + '.innerMaterial', Object.keys(WALLS)) }),
      ...(level.coverMaterial === undefined ? {} : { coverMaterial: choice(level.coverMaterial, path + '.coverMaterial', Object.keys(COVERS)) }),
      ...(level.looseWalls === undefined
        ? {}
        : {
            looseWalls: list(level.looseWalls, path + '.looseWalls', 512, (value, at) => {
              const wall = record(value, at);
              return { a: point(wall.a, at + '.a'), b: point(wall.b, at + '.b') };
            }),
          }),
      ...(level.fixed === undefined ? {} : { fixed: readFixed(level.fixed, `${path}.fixed`, reserveFixed) }),
    };
  });
  const lot = design.lot === undefined ? undefined : record(design.lot, 'Design.lot');
  const authored = design.authored === undefined ? undefined : record(design.authored, 'Design.authored');
  if (!levels.length) invalid('Design.levels', 'expected at least one level');
  return readCity(
    {
      version: 1,
      name: text(design.name, 'Design.name', 256),
      ...(lot ? { lot: { width: number(lot.width, 'Design.lot.width', 4, 200), depth: number(lot.depth, 'Design.lot.depth', 4, 200), wealth: number(lot.wealth, 'Design.lot.wealth', 0, 1), ...(lot.manual === true && { manual: true as const }) } } : {}),
      ...(design.variant === undefined ? {} : { variant: text(design.variant, 'Design.variant', 320) }),
      ...(design.generationNote === undefined ? {} : { generationNote: text(design.generationNote, 'Design.generationNote', 2048) }),
      role: text(design.role, 'Design.role', 128),
      culture: text(design.culture, 'Design.culture', 128),
      ...(design.massingSeed === undefined ? {} : { massingSeed: index(design.massingSeed, 'Design.massingSeed') }),
      ...(design.programmeSeed === undefined ? {} : { programmeSeed: index(design.programmeSeed, 'Design.programmeSeed') }),
      ...(design.condition === undefined ? {} : { condition: choice(design.condition, 'Design.condition', ['new', 'maintained', 'weathered', 'neglected', 'ruin'] as const) }),
      ...(design.setting === undefined ? {} : { setting: choice(design.setting, 'Design.setting', ['realistic', 'fantasy'] as const) }),
      ...(design.basements === undefined ? {} : { basements: index(design.basements, 'Design.basements', levels.length - 1) }),
      seed: index(design.seed, 'Design.seed'),
      levels,
      ...(isolated ? { isolated } : {}),
      ...(authored
        ? {
            authored: {
              ...(authored.name === undefined ? {} : { name: authoredFlag(authored.name, 'Design.authored.name') }),
              ...(authored.entrance === undefined ? {} : { entrance: authoredFlag(authored.entrance, 'Design.authored.entrance') }),
              ...(authored.levels === undefined ? {} : { levels: authoredFlag(authored.levels, 'Design.authored.levels') }),
            },
          }
        : {}),
      ...(design.entrance === undefined ? {} : { entrance: snapPoint(point(design.entrance, 'Design.entrance')) }),
    },
    design.city,
  );
}
