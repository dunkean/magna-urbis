import type { V2Settings } from '../contracts';
import type { Vec2 } from '../../gen/types';
import { Rng } from '../../gen/core/rng';
import { chaikin } from '../../gen/core/geom';
import { rasterizeCoastTrace } from '../coastTrace';
import { sampleFmgCurve } from './fmgPath';

type Point = [number, number];
/** A river near the burg at its real position: kilometres east and south of the burg, upstream to downstream. */
export interface FmgRiver {
  /** FMG river id. */
  id: number;
  name?: string;
  /** FMG river type (River, Creek, Fork…). */
  type?: string;
  widthKm: number;
  discharge?: number;
  points: Point[];
  /** Town-scale direction and bends in the local FMG sample units, including a course clipped out of the kilometre crop. */
  local?: Point[];
  /** Its FMG source lies within the sample. */
  source?: boolean;
  /** FMG id of the river it flows into, at its last point. */
  joins?: number;
  /** The river of the burg's own cell. */
  town?: boolean;
}
export interface FmgNetwork {
  river?: { points: Point[]; widthKm: number; headwater?: boolean };
  /** Every river within the largest import map, in kilometres (newer FMG exports). */
  rivers?: FmgRiver[];
  /** Kilometres of one local sample unit, about an FMG cell. */
  unitKm?: number;
  /** FMG land routes in kilometres east and south of the burg. Disjoint parts keep the same route id. */
  landRoutes?: { id: number; trail?: boolean; points: Point[]; local?: Point[] }[];
  /** Empty, without trails, when FMG says that no way leaves the burg. */
  roads?: Point[][];
  trails?: Point[][];
}
export interface ImportedRiver {
  points: Point[];
  width: number;
  headwater?: boolean;
  /** Further rivers; `host` is the index of the river each one joins (0: the main river, k: branch k − 1). */
  branches?: { points: Point[]; width: number; headwater?: boolean; host?: number }[];
}

function path(value: unknown, limit: number, min: number, max: number): value is Point[] {
  return Array.isArray(value) && value.length >= 2 && value.length <= limit && value.every(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max));
}

export function validateImportedRiver(value: unknown): asserts value is ImportedRiver {
  const river = value as Partial<ImportedRiver> | null;
  const course = (r: Partial<ImportedRiver> | null | undefined) => !!r && path(r.points, 160, 0, 1) && typeof r.width === 'number' && Number.isFinite(r.width) && r.width >= 3 && r.width <= 100 && (r.headwater === undefined || typeof r.headwater === 'boolean');
  const branches = river?.branches;
  const valid = course(river) && (branches === undefined || (Array.isArray(branches) && branches.length <= 5 && branches.every((b, i) => course(b) && (b.host === undefined || (Number.isInteger(b.host) && b.host >= 0 && b.host <= i)))));
  if (!valid) throw new Error('Invalid imported river.');
}

function parseFmgRivers(value: unknown): FmgRiver[] | undefined {
  if (!Array.isArray(value) || value.length > 6) return;
  const text = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
  const id = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
  const rivers = value.flatMap((r): FmgRiver[] => {
    if (!r || typeof r !== 'object') return [];
    const { id: i, name, type, widthKm, discharge, points, local, source, joins, town } = r as Record<string, unknown>;
    const sample = path(local, 9, -2, 2) ? local : undefined;
    const measured = path(points, 64, -100, 100) ? points : undefined;
    // Rounding a cropped confluence can leave only its mouth. Its local sample still supplies the approach direction.
    const mouth = Array.isArray(points) && points.length === 1 && Array.isArray(points[0]) && points[0].length === 2 && points[0].every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 100) ? (points as Point[]) : [];
    if (!id(i) || typeof widthKm !== 'number' || !Number.isFinite(widthKm) || widthKm < 0 || widthKm > 20 || (!measured && !sample)) return [];
    return [
      {
        id: i,
        ...(text(name, 80) ? { name: text(name, 80) } : {}),
        ...(text(type, 40) ? { type: text(type, 40) } : {}),
        widthKm,
        ...(typeof discharge === 'number' && Number.isFinite(discharge) && discharge >= 0 ? { discharge } : {}),
        points: measured ?? mouth,
        ...(sample ? { local: sample } : {}),
        ...(source === true ? { source: true } : {}),
        ...(id(joins) && joins !== i ? { joins } : {}),
        ...(town === true ? { town: true } : {}),
      },
    ];
  });
  return rivers;
}

export function parseFmgNetwork(value: unknown, townConfluence?: boolean): FmgNetwork | undefined {
  if (!value || typeof value !== 'object') return;
  const { river, roads, trails, landRoutes } = value as Partial<FmgNetwork>;
  const water = river && path(river.points, 9, -2, 2) && Number.isFinite(river.widthKm) && river.widthKm >= 0 && river.widthKm <= 20 ? { points: river.points, widthKm: river.widthKm, ...(river.headwater === true ? { headwater: true } : {}) } : undefined;
  const parsedRivers = parseFmgRivers((value as Record<string, unknown>).rivers);
  // FMG may supply the next river's orientation even when its drawn course is outside the crop.
  // Only a declared town confluence (or an older payload without the flag) can use that guide alone.
  const rivers = townConfluence === false && parsedRivers?.some(river => river.town) ? parsedRivers.filter(river => river.town || river.points.length > 0) : parsedRivers;
  const unitKm = (value as Record<string, unknown>).unitKm;
  const cell = typeof unitKm === 'number' && Number.isFinite(unitKm) && unitKm > 0 && unitKm <= 1e4 ? { unitKm } : {};
  const land = Array.isArray(roads) && roads.length <= 8 ? roads.filter(r => path(r, 9, -2, 2)) : [];
  const local = Array.isArray(trails) && trails.length <= 4 ? trails.filter(r => path(r, 9, -2, 2)) : [];
  const measured =
    Array.isArray(landRoutes) && landRoutes.length <= 40
      ? landRoutes.flatMap(route => {
          if (!route || !Number.isInteger(route.id) || route.id < 0) return [];
          const local = path(route.local, 9, -2, 2) ? route.local : undefined;
          const points = path(route.points, 128, -100, 100) ? route.points : [];
          return points.length || local ? [{ id: route.id, ...(route.trail === true && { trail: true }), points, ...(local && { local }) }] : [];
        })
      : undefined;
  const isolated = Array.isArray(roads) && Array.isArray(trails) && !roads.length && !trails.length && !measured?.length;
  return water || rivers || measured || land.length || local.length || isolated
    ? { river: water, ...(rivers ? { rivers, ...cell } : {}), ...(measured ? { landRoutes: measured } : {}), roads: land.length || isolated ? land : undefined, ...(local.length ? { trails: local } : {}) }
    : undefined;
}

/** A polyline clipped to the unit square: its pieces, whether each starts at the line's start and ends at its end. */
function clipUnit(line: Vec2[]): { points: Vec2[]; first: boolean; last: boolean }[] {
  const out: { points: Vec2[]; first: boolean; last: boolean }[] = [];
  let current: Vec2[] | undefined,
    first = false;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b.x - a.x,
      dy = b.y - a.y;
    let t0 = 0,
      t1 = 1,
      inside = true;
    for (const [p, q] of [
      [-dx, a.x],
      [dx, 1 - a.x],
      [-dy, a.y],
      [dy, 1 - a.y],
    ]) {
      if (!p) {
        if (q < 0) inside = false;
        continue;
      }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
    if (!inside || t0 > t1) {
      if (current) out.push({ points: current, first, last: false });
      current = undefined;
      continue;
    }
    const edge = (v: number) => (v < 1e-9 ? 0 : v > 1 - 1e-9 ? 1 : v);
    const at = (t: number) => ({ x: edge(bound(a.x + dx * t)), y: edge(bound(a.y + dy * t)) });
    if (!current) {
      current = [at(t0)];
      first = i === 1 && t0 === 0;
    }
    current.push(at(t1));
    if (t1 < 1) {
      out.push({ points: current, first, last: false });
      current = undefined;
    }
  }
  if (current) out.push({ points: current, first, last: true });
  return out.filter(piece => piece.points.length >= 2 && polylineSpan(piece.points) > 1e-4);
}

const polylineSpan = (line: Vec2[]) => line.slice(1).reduce((sum, p, i) => sum + distance(p, line[i]), 0);

function nearestOn(line: Vec2[], p: Vec2): { point: Vec2; gap: number; normal: Vec2 } {
  let best = { point: line[0], gap: Infinity, normal: { x: 0, y: 0 } };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy);
    if (!length) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length)));
    const q = { x: a.x + t * dx, y: a.y + t * dy },
      gap = distance(p, q);
    if (gap >= best.gap) continue;
    const side = (p.x - a.x) * dy - (p.y - a.y) * dx < 0 ? 1 : -1;
    best = { point: q, gap, normal: { x: (side * dy) / length, y: (-side * dx) / length } };
  }
  return best;
}

/** The vector water product carries only the imported FMG rivers: no generated river, stream or lake of the engine's own. */
export const FMG_RIVERS_ONLY = { enabled: true, riverMode: 'vector', main: 'none', density: 0, coastalStreams: 0, lakes: 'none' } as const;

const riverWidth = (widthKm: number) => Math.min(85, 8 + 1.8 * Math.sqrt(widthKm * 1000));

const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
function arcLengths(line: Vec2[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + distance(line[i], line[i - 1]));
  return out;
}
function pointAt(line: Vec2[], lengths: number[], s: number): Vec2 {
  const i = Math.max(
    1,
    lengths.findIndex(l => l >= s),
  );
  const t = (s - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
  return { x: line[i - 1].x + (line[i].x - line[i - 1].x) * t, y: line[i - 1].y + (line[i].y - line[i - 1].y) * t };
}
/** The point of `line` nearest `p`, its arc length and the unit direction of the line there. */
function project(line: Vec2[], p: Vec2) {
  const lengths = arcLengths(line);
  let best = { point: line[0], s: 0, tangent: { x: 1, y: 0 }, segment: 0, t: 0 },
    gap = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      d = sub(line[i], a),
      length = Math.hypot(d.x, d.y);
    if (!length) continue;
    const t = clamp(((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (length * length), 0, 1);
    const q = { x: a.x + d.x * t, y: a.y + d.y * t };
    if (distance(p, q) >= gap) continue;
    gap = distance(p, q);
    best = { point: q, s: lengths[i - 1] + t * length, tangent: { x: d.x / length, y: d.y / length }, segment: i - 1, t };
  }
  return best;
}
/** Physical channel width (m) from the mean discharge (m³/s): hydraulic geometry w ≈ 2.5 √Q. */
const dischargeWidth = (discharge: number) => clamp(2.5 * Math.sqrt(discharge), 4, 85);

/**
 * The town's FMG rivers. FMG positions are only as precise as its map pixel, often kilometres, so they set the topology
 * and orientation, not the absolute position: the town's river follows FMG's course near the burg, moved so that it runs
 * along the town's bank on FMG's side; a river joining it (or the river it joins) keeps FMG's angle and meets it within
 * a short distance of the town. Other rivers are cropped at their measured positions. Widths are physical, from FMG's
 * discharge (else the town river's usual imported width), in FMG's ratios; FMG's drawn width is cartographic.
 */
type PlacedRiver = { river: FmgRiver; line: Vec2[]; offset: Vec2; host?: number; measured?: true };
function riverPathKm(river: FmgRiver, localScale = 1): Vec2[] {
  if (river.points.length >= 2 || !river.local) return distinct(river.points.map(([x, y]) => ({ x, y })));
  const line = river.local.map(([x, y]) => ({ x: x * localScale, y: y * localScale }));
  const mouth = river.points[0];
  if (!mouth) return distinct(line);
  const end = line[line.length - 1];
  return distinct(line.map(p => ({ x: p.x + mouth[0] - end.x, y: p.y + mouth[1] - end.y })));
}
/** A dry strip about one preview terrain cell wide, so the first blocks can front the bank. */
const villageBankSetback = (extent: number) => Math.min(0.045 * extent, Math.max(12, extent / 64));

function townBankShift(near: ReturnType<typeof project>, bank: number): Vec2 {
  // The side of the river the burg lies on in FMG; the town keeps a bank of its own on that side.
  const toTown = { x: -near.point.x, y: -near.point.y },
    along = toTown.x * near.tangent.x + toTown.y * near.tangent.y,
    across = { x: toTown.x - along * near.tangent.x, y: toTown.y - along * near.tangent.y },
    acrossLength = Math.hypot(across.x, across.y);
  const normal = acrossLength > 1e-9 ? { x: across.x / acrossLength, y: across.y / acrossLength } : { x: -near.tangent.y, y: near.tangent.x };
  return sub({ x: -normal.x * bank, y: -normal.y * bank }, near.point);
}

function placeTownRivers(rivers: FmgRiver[], home: FmgRiver, homeWidth: number, extent: number, riverfront: boolean, cellKm?: number): PlacedRiver[] {
  const localScale = (0.4 * extent) / 1000;
  const homePath = riverPathKm(home, localScale),
    lengths = arcLengths(homePath);
  if (homePath.length < 2) return [];
  const near = project(homePath, { x: 0, y: 0 });
  const setback = riverfront ? villageBankSetback(extent) : 0.045 * extent;
  const shift = townBankShift(near, (setback + homeWidth / 2) / 1000);
  // Distances along the town's river within an FMG cell shrink to the town's surroundings, in FMG's order.
  const reach = (0.15 * extent) / 1000,
    scale = cellKm && cellKm > 0 ? cellKm : reach,
    nearby = (ds: number) => (Math.abs(ds) <= reach / 2 ? ds : Math.sign(ds) * (reach / 2 + (reach / 2) * Math.tanh((Math.abs(ds) - reach / 2) / Math.max(scale, reach / 2)))),
    attached = (ds: number) => !cellKm || Math.abs(ds) <= 1.5 * cellKm;
  const placed: PlacedRiver[] = [{ river: home, line: homePath, offset: shift }];
  const known = new Set([home.id]);
  // Follow the outlet first. A tributary must attach to a retained part of its host.
  const downstream = rivers.find(river => river.id === home.joins);
  const downstreamPath = downstream && riverPathKm(downstream, localScale);
  const homeEnd = lengths[lengths.length - 1];
  let retainedEnd = homeEnd;
  if (downstream && downstreamPath && downstreamPath.length >= 2 && attached(homeEnd - near.s)) {
    retainedEnd = Math.min(homeEnd, near.s + nearby(homeEnd - near.s));
    const junction = pointAt(homePath, lengths, retainedEnd);
    placed[0].line = [...homePath.filter((_, i) => lengths[i] < retainedEnd), junction];
    placed[0].host = 1;
    const meets = project(downstreamPath, homePath[homePath.length - 1]).point;
    placed.push({ river: downstream, line: downstreamPath, offset: sub(add(junction, shift), meets) });
    known.add(downstream.id);
  }
  for (let host = 0; host < placed.length; host++) {
    const parent = placed[host];
    for (const river of rivers) {
      if (river.joins !== parent.river.id || known.has(river.id)) continue;
      const line = riverPathKm(river, localScale);
      if (line.length < 2) continue;
      const mouth = line[line.length - 1];
      const junction = project(host === 0 ? homePath : parent.line, mouth);
      if (host === 0 && !attached(junction.s - near.s)) continue;
      const target = host === 0 ? pointAt(homePath, lengths, clamp(near.s + nearby(junction.s - near.s), 0, retainedEnd)) : junction.point;
      placed.push({ river, line, offset: sub(add(target, parent.offset), mouth), host });
      known.add(river.id);
    }
  }
  return placed;
}

function townRivers(rivers: FmgRiver[], extent: number, riverfront: boolean, legacyTown: boolean, legacyWidthKm?: number, cellKm?: number): { trace: ImportedRiver; names: (string | undefined)[] } | undefined {
  const origin = { x: 0, y: 0 };
  const nearest = riverfront ? rivers.map(river => ({ river, gap: nearestOn(riverPathKm(river, (0.4 * extent) / 1000), origin).gap })).sort((a, b) => a.gap - b.gap)[0]?.river : undefined;
  const home = rivers.find(r => r.town) ?? nearest ?? (legacyTown ? rivers[0] : undefined);
  const homeWidth = home?.discharge !== undefined ? dischargeWidth(home.discharge) : riverWidth(legacyWidthKm ?? (riverfront ? home?.widthKm : undefined) ?? 0.05);
  const widthOf = (river: FmgRiver) => {
    if (river === home) return homeWidth;
    if (river.discharge !== undefined) return dischargeWidth(river.discharge);
    return home && home.widthKm > 0 ? clamp((homeWidth * river.widthKm) / home.widthKm, 3, 85) : riverWidth(river.widthKm);
  };
  const placed = home ? placeTownRivers(rivers, home, homeWidth, extent, riverfront, cellKm) : [];
  const known = new Set(placed.map(p => p.river.id));
  for (const river of rivers) {
    if (!known.has(river.id)) placed.push({ river, line: riverPathKm(river, (0.4 * extent) / 1000), offset: { x: 0, y: 0 }, measured: true });
  }
  const index = new Map(placed.map((p, i) => [p.river.id, i]));
  for (const p of placed) if (p.measured) p.host = index.get(p.river.joins ?? 0);
  // Open ends run on to the map edge along FMG's direction there; then every course is cut to the map.
  const far = (2 * extent) / 1000;
  const lines = placed.map(({ river, line, offset, host, measured }) => {
    const out = distinct(line.map(p => add(p, offset)));
    if (out.length < 2) return;
    const extend = (p: Vec2, q: Vec2) => {
      const d = sub(p, q),
        l = Math.hypot(d.x, d.y) || 1;
      return { x: p.x + (d.x / l) * far, y: p.y + (d.y / l) * far };
    };
    if (!measured && !river.source) out.unshift(extend(out[0], out[1]));
    if (!measured && host === undefined) out.push(extend(out[out.length - 1], out[out.length - 2]));
    const pieces = clipUnit(out.map(p => ({ x: 0.5 + (p.x * 1000) / extent, y: 0.5 + (p.y * 1000) / extent })));
    if (!pieces.length) return undefined;
    const center = { x: 0.5, y: 0.5 };
    return (host !== undefined && pieces.find(p => p.last)) || pieces.reduce((best, piece) => (nearestOn(piece.points, center).gap < nearestOn(best.points, center).gap ? piece : best));
  });
  const hosts = placed.map(({ host, measured }, i) => {
    const piece = lines[i];
    if (host === undefined || !piece?.last || !lines[host]) return;
    // A translated town river may have moved away from an unshifted surrounding course.
    if (measured && nearestOn(lines[host]!.points, piece.points[piece.points.length - 1]).gap > 0.02) return;
    return host;
  });
  // Each host precedes its tributaries: the first river joins no other one.
  const order: number[] = [];
  while (order.length < placed.length) {
    const next = placed.findIndex((_, i) => !order.includes(i) && lines[i] && (hosts[i] === undefined || order.includes(hosts[i]!)));
    if (next < 0) break;
    order.push(next);
  }
  if (!order.length) return;
  const finals = lines.map(piece => piece && distinct(piece.points));
  for (const i of order) {
    if (hosts[i] === undefined) continue;
    const line = finals[i]!,
      host = finals[hosts[i]!]!;
    const junction = project(host, line[line.length - 1]);
    // At an existing knot, arithmetic interpolation can differ by one ULP from the host vertex. Reuse that vertex
    // exactly: the curve sampler preserves its knots, so the mouth remains identical on both sampled courses.
    line[line.length - 1] = junction.t <= 1e-7 ? host[junction.segment] : junction.t >= 1 - 1e-7 ? host[junction.segment + 1] : junction.point;
    if (junction.t > 1e-7 && junction.t < 1 - 1e-7) host.splice(junction.segment + 1, 0, junction.point);
  }
  const course = (i: number) => ({ points: sampleFmgCurve(finals[i]!, Math.min(0.13, 110 / extent), 160).map(({ x, y }) => [bound(x), bound(y)] as Point), width: widthOf(placed[i].river), ...(placed[i].river.source && lines[i]!.first ? { headwater: true } : {}) });
  const branches = order.slice(1).map(i => ({ ...course(i), ...(hosts[i] !== undefined ? { host: order.indexOf(hosts[i]!) } : {}) }));
  const names = order.map(i => [placed[i].river.name, placed[i].river.type].filter(Boolean).join(' ') || undefined);
  return { trace: { ...course(order[0]), ...(branches.length ? { branches } : {}) }, names };
}

function towardEdge(p: Vec2, neighbour: Vec2): Vec2 {
  const dx = p.x - neighbour.x,
    dy = p.y - neighbour.y;
  const t = Math.min(dx > 0 ? (1 - p.x) / dx : dx < 0 ? -p.x / dx : Infinity, dy > 0 ? (1 - p.y) / dy : dy < 0 ? -p.y / dy : Infinity);
  return Number.isFinite(t) ? { x: bound(p.x + dx * t), y: bound(p.y + dy * t) } : p;
}

const bound = (v: number) => Math.max(0, Math.min(1, v));
const scalePath = (points: Point[], dx = 0, dy = 0): Vec2[] => points.map(([x, y]) => ({ x: bound(0.5 + x * 0.4 + dx), y: bound(0.5 + y * 0.4 + dy) }));
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const distinct = (line: Vec2[]) => line.filter((p, i) => !i || distance(p, line[i - 1]) > 1e-5);

/** Only the invented approach outside the FMG sample gets a small bend. Its heading at the sample is unchanged. */
function roadApproach(from: Vec2, to: Vec2, side: number): Vec2[] {
  const length = distance(from, to);
  if (length < 0.02) return [to];
  const amplitude = Math.min(0.014, length * 0.075) * side;
  return [0.25, 0.5, 0.75, 1].map(t => {
    const bend = (amplitude * Math.sin(t * Math.PI) ** 2) / length;
    return { x: bound(from.x + (to.x - from.x) * t - (to.y - from.y) * bend), y: bound(from.y + (to.y - from.y) * t + (to.x - from.x) * bend) };
  });
}

/** Preserve the bank the marker occupies. FMG's port marker may be almost on the centreline. */
function riverBankOffset(points: Point[], width: number, extent: number, riverfront: boolean): [number, number] {
  if (riverfront) {
    const near = project(
      points.map(([x, y]) => ({ x, y })),
      { x: 0, y: 0 },
    );
    const shift = townBankShift(near, (villageBankSetback(extent) + width / 2) / (0.4 * extent));
    return [0.4 * shift.x, 0.4 * shift.y];
  }
  let nearest = Infinity,
    normal: Point = [0, 0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = Math.hypot(dx, dy);
    if (!length) continue;
    const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (length * length)));
    const x = a[0] + t * dx,
      y = a[1] + t * dy,
      d = Math.hypot(x, y);
    if (d >= nearest) continue;
    nearest = d;
    const side = x * dy - y * dx < 0 ? -1 : 1;
    normal = [(side * dy) / length, (-side * dx) / length];
  }
  const extra = Math.max(0, 0.045 + width / (2 * extent) - nearest * 0.4);
  return [normal[0] * extra, normal[1] * extra];
}

/** The river of a town whose source says it has one, but not where: a bent course drawn from the seed, in the units of
 * `FmgNetwork.river`. It ends in the sea when the town has a shore (`sea`: 0 = east, 0.5 = north, 1 = west, 1.5 = south). */
export function fmgTownRiver(seed: string, major: boolean, sea?: number): NonNullable<FmgNetwork['river']> {
  const rng = new Rng(`${seed}:town-river`),
    mouth = sea === undefined ? rng.range(0, 2) : sea + rng.range(-0.12, 0.12),
    source = mouth + 1 + rng.range(-0.3, 0.3),
    at = (bearing: number, reach: number): Point => [Math.cos(Math.PI * bearing) * reach, -Math.sin(Math.PI * bearing) * reach];
  return { points: [at(source, 1), at(source, 0.45), [0, 0], at(mouth, 0.45), at(mouth, 1)], widthKm: major ? 0.35 : rng.range(0.05, 0.14) };
}

/** Both the studio's import and the iframe convert the same local network at their selected extent. */
export function applyFmgNetwork(settings: V2Settings, network: FmgNetwork, extent: number, riverfront = false): void {
  const town = settings.region?.placement?.list?.[0];
  if (town) town.position = { x: extent / 2, y: extent / 2 };
  const real = network.rivers && townRivers(network.rivers, extent, riverfront, !network.landRoutes && !!network.river, network.river?.widthKm, network.unitKm);
  if (network.rivers) {
    // Measured rivers replace the local sample. None within this map means no imported river.
    if (settings.terrain) delete settings.terrain.importedRiver;
    if (settings.naming?.labels) for (const id of Object.keys(settings.naming.labels)) if (/^river:\d+$/.test(id)) delete settings.naming.labels[id];
    // FMG's rivers are the only ones: the terrain engine draws none of its own, even when none crosses this map.
    settings.terrain = { ...settings.terrain, hydrology: { ...settings.terrain?.hydrology, ...FMG_RIVERS_ONLY } };
  }
  if (real) {
    settings.terrain = { ...settings.terrain, importedRiver: real.trace, hydrology: { ...settings.terrain?.hydrology, ...FMG_RIVERS_ONLY } };
    // The imported network numbers its rivers from 1 in this order; their name labels follow FMG.
    const labels = Object.fromEntries(real.names.flatMap((text, i) => (text ? [[`river:${i + 1}`, { text, mode: 'label' as const }]] : [])));
    if (Object.keys(labels).length) settings.naming = { ...settings.naming, labels: { ...settings.naming?.labels, ...labels } };
  } else if (network.river && (!network.rivers || !network.rivers.length)) {
    const { points, widthKm, headwater } = network.river,
      width = Math.min(85, 8 + 1.8 * Math.sqrt(widthKm * 1000));
    const line = scalePath(points, ...riverBankOffset(points, width, extent, riverfront));
    const first = line[0],
      last = line[line.length - 1];
    const upstream = headwater ? [] : [towardEdge(first, line[1])];
    const river = chaikin(distinct([...upstream, ...line, towardEdge(last, line[line.length - 2])]), 2);
    if (river.length >= 2) settings.terrain = { ...settings.terrain, importedRiver: { points: river.map(({ x, y }) => [x, y]), width, ...(headwater ? { headwater } : {}) }, hydrology: { ...settings.terrain?.hydrology, ...FMG_RIVERS_ONLY } };
  }
  if (settings.region && (network.landRoutes || network.roads?.length || network.trails?.length)) {
    const routes: NonNullable<NonNullable<V2Settings['roadOverrides']>['routes']> = {};
    const sea = settings.terrain?.coastTrace && rasterizeCoastTrace(settings.terrain.coastTrace, 96);
    const atSea = ({ x, y }: Vec2) => !!sea?.[Math.min(95, Math.floor(y * 96)) * 96 + Math.min(95, Math.floor(x * 96))];
    const center = { x: 0.5, y: 0.5 };
    /** On to the edge of the map; a way along the coast turns as little as keeps it on land. */
    const approachBy = (from: Vec2, before: Vec2, side: number): Vec2[] => {
      for (let i = 0; i < 12; i++) {
        const turn = 0.12 * Math.ceil(i / 2) * (i % 2 ? 1 : -1),
          back = sub(before, from),
          neighbour = { x: from.x + back.x * Math.cos(turn) - back.y * Math.sin(turn), y: from.y + back.x * Math.sin(turn) + back.y * Math.cos(turn) };
        const approach = roadApproach(from, towardEdge(from, neighbour), side);
        if (approach.every(p => !atSea(p))) return approach;
      }
      return [];
    };
    const fitLocal = (points: Point[], side: number) => {
      const line = scalePath(points),
        first = line[0],
        last = line[line.length - 1];
      if (distance(first, center) > 0.15) line.unshift(...approachBy(first, line[1], side).reverse());
      if (distance(last, center) > 0.15) line.push(...approachBy(last, line[line.length - 2], side));
      return sampleFmgCurve(distinct(line), Math.min(0.13, 110 / extent), 160).map(p => ({ x: bound(p.x) * extent, y: bound(p.y) * extent }));
    };
    const imported = network.landRoutes ?? [];
    for (const route of imported) {
      const key = `draw:fmg-route-${route.id}${route.local ? ':burg' : ''}`;
      const line = distinct(route.points.map(([x, y]) => ({ x: 0.5 + (x * 1000) / extent, y: 0.5 + (y * 1000) / extent })));
      const pieces = clipUnit(sampleFmgCurve(line, Math.min(0.13, 110 / extent), 768));
      for (const piece of pieces) {
        const path = distinct(piece.points).map(p => ({ x: p.x * extent, y: p.y * extent }));
        (routes[key] ??= []).push({ path, width: route.trail ? 4 : 6, cls: route.trail ? 'local' : 'main' });
      }
      if (!pieces.length && route.local && !routes[key]) {
        const path = fitLocal(route.local, route.id % 2 ? -1 : 1);
        if (path.length > 1) routes[key] = [{ path, width: route.trail ? 4 : 6, cls: route.trail ? 'local' : 'main' }];
      }
    }
    const land = [...(network.roads ?? []).map(points => ({ points, width: 6, cls: 'main' as const })), ...(network.trails ?? []).map(points => ({ points, width: 4, cls: 'local' as const }))];
    const measured = Object.entries(routes);
    if (!measured.length) {
      for (const [i, { points, width, cls }] of land.entries()) {
        const path = fitLocal(points, i % 2 === 0 ? 1 : -1);
        if (path.length > 1) routes[`draw:fmg-${i}`] = [{ path, width, cls }];
      }
    } else if (land.length && !imported.some(route => route.local)) {
      // Older links identify access through their local samples, but do not include the matching route IDs.
      const town = { x: extent / 2, y: extent / 2 };
      const nearest = measured.map(([key, pieces]) => ({ key, pieces, gap: Math.min(...pieces.map(piece => nearestOn(piece.path, town).gap)) })).sort((a, b) => a.gap - b.gap)[0];
      delete routes[nearest.key];
      routes[`${nearest.key}:burg`] = nearest.pieces;
    }
    // FMG's ways are the only ones: a track to a farm or a quarry would look like one more.
    settings.region.roads = { ...settings.region.roads, exits: { highway: 0, main: 0, local: 0, track: 0 }, activityAccess: false };
    if (Object.keys(routes).length) settings.roadOverrides = { ...settings.roadOverrides, routes };
  } else if (settings.region && network.roads) {
    // No way leaves the burg on the FMG map: a lane to its fields is all it has.
    settings.region.roads = { ...settings.region.roads, exits: { highway: 0, main: 0, local: 0, track: 1 }, activityAccess: false };
  }
}
