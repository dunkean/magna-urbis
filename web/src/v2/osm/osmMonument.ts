/** Masses of the large imported buildings, as the volumes of one massing piece (render/cityMassing.ts `MassingPiece.volumes`):
 * the `building:part` areas of OpenStreetMap when they describe the outline, else, for a church, the nave, transept,
 * choir and towers read from the shape of its footprint. The building keeps one id, one footprint and one piece. */
import { differenceS, intersectionS, mpArea, unionS, type MultiPoly, type PolyH } from '../../gen/geo/bool';
import { loftRidges, type MassingPiece, type MassingRoof } from '../../render/cityMassing';
import { lookup, num, ROOF } from './osmTags';

type P = { x: number; y: number };
type Tags = Record<string, string>;
export type MonumentVolume = NonNullable<MassingPiece['volumes']>[number];
export interface OsmPart {
  area: PolyH;
  tags: Tags;
}
/** Roof cover of a volume from its roof kind (culture and use of the building). */
type Cover = (roof: MassingRoof) => string;

const LEVEL_M = 3.1;
/** Tallest storey of a volume: its windows keep the size of a church's, not of a giant's house. */
const STOREY_M = 4.5;
const round2 = (v: number): number => Math.round(v * 100) / 100;
const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(high, v));
const floorsOf = (wall: number): number => Math.max(1, Math.ceil(wall / STOREY_M));
const largest = (shapes: MultiPoly): PolyH | undefined => shapes.reduce<PolyH | undefined>((best, shape) => (!best || mpArea([shape]) > mpArea([best]) ? shape : best), undefined);

// ---------- frames and width profiles ----------
/** Axes turned by `angle`: x along it, y across it, same handedness as the map. */
interface Frame {
  angle: number;
  local(p: P): P;
  world(p: P): P;
}
function turned(angle: number): Frame {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return { angle, local: p => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s }), world: p => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }) };
}
interface Box {
  x0: number;
  x1: number;
  lo: number;
  hi: number;
}
function boxOf(ring: readonly P[]): Box {
  const box = { x0: Infinity, x1: -Infinity, lo: Infinity, hi: -Infinity };
  for (const { x, y } of ring) {
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.lo = Math.min(box.lo, y);
    box.hi = Math.max(box.hi, y);
  }
  return box;
}
const boxRing = ({ x0, x1, lo, hi }: Box): P[] => [
  { x: x0, y: lo },
  { x: x1, y: lo },
  { x: x1, y: hi },
  { x: x0, y: hi },
];
/** Frame of a ring: the direction shared by its walls (modulo a quarter turn, weighted by length), x along the longer extent. */
function frameOf(ring: readonly P[]): Frame {
  let c = 0,
    s = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length],
      length = Math.hypot(q.x - p.x, q.y - p.y),
      angle = 4 * Math.atan2(q.y - p.y, q.x - p.x);
    c += length * Math.cos(angle);
    s += length * Math.sin(angle);
  });
  const frame = turned(Math.atan2(s, c) / 4),
    box = boxOf(ring.map(frame.local));
  return box.x1 - box.x0 >= box.hi - box.lo ? frame : turned(frame.angle + Math.PI / 2);
}
/** Spans of the line x = `x` inside a ring, low to high. */
function spansAt(ring: readonly P[], x: number): [number, number][] {
  const ys: number[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (a.x > x !== b.x > x) ys.push(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
  });
  ys.sort((a, b) => a - b);
  return Array.from({ length: ys.length >> 1 }, (_, i) => [ys[2 * i], ys[2 * i + 1]]);
}
/** Value below which a share `q` of the weight lies. */
function quantile(items: readonly { value: number; weight: number }[], q: number): number {
  const sorted = [...items].sort((a, b) => a.value - b.value);
  let rest = q * sorted.reduce((sum, item) => sum + item.weight, 0);
  for (const { value, weight } of sorted) if ((rest -= weight) <= 0) return value;
  return sorted.at(-1)?.value ?? NaN;
}
/** The ring cut across x at each of its vertices. Its walls are straight inside a slice, so `lo`..`hi`, the narrower of its
 * two ends, lies wholly inside the ring. Only the span holding the middle line is kept: no slice where it leaves the ring. */
function slicesOf(ring: readonly P[]): Box[] {
  const xs: number[] = [];
  for (const x of ring.map(p => p.x).sort((a, b) => a - b)) if (!xs.length || x - xs.at(-1)! > 0.02) xs.push(x);
  const middle = quantile(
    xs.slice(1).flatMap((x, i) => {
      const widest = spansAt(ring, (x + xs[i]) / 2).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
      return widest ? [{ value: (widest[0] + widest[1]) / 2, weight: x - xs[i] }] : [];
    }),
    0.5,
  );
  return xs.slice(1).flatMap((x1, i) => {
    const x0 = xs[i],
      [a, b] = [x0 + 0.005, x1 - 0.005].map(x => spansAt(ring, x).find(([lo, hi]) => lo <= middle && hi >= middle));
    return a && b ? [{ x0, x1, lo: Math.max(a[0], b[0]), hi: Math.min(a[1], b[1]) }] : [];
  });
}
/** Neighbouring slices passing a test, joined over gaps under 1 m, each with the box that fits in all of them. */
function runsOf(slices: readonly Box[], test: (slice: Box) => boolean): Box[] {
  const runs: Box[] = [];
  for (const s of slices) {
    if (!test(s)) continue;
    const run = runs.at(-1);
    if (run && s.x0 - run.x1 < 1) Object.assign(run, { x1: s.x1, lo: Math.max(run.lo, s.lo), hi: Math.min(run.hi, s.hi) });
    else runs.push({ ...s });
  }
  return runs;
}

// ---------- building:part ----------
/** Share of an outline that its measured parts must cover to replace it. */
const PART_COVERAGE = 0.6;
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** Map direction of a `roof:direction` (degrees clockwise from north, or a compass point): the way the slope faces. */
function facingOf(value: string | undefined): P | undefined {
  const point = COMPASS.indexOf((value ?? '').toUpperCase()),
    degrees = point >= 0 ? point * 22.5 : num(value);
  return degrees === undefined ? undefined : { x: Math.sin((degrees * Math.PI) / 180), y: -Math.cos((degrees * Math.PI) / 180) };
}
/** Height of the bottom of a part above the ground, m. */
const baseOf = (tags: Tags): number => Math.max(0, num(tags.min_height) ?? (num(tags['building:min_level']) ?? 0) * LEVEL_M);
const measured = (tags: Tags): boolean => num(tags.height) !== undefined || num(tags['building:levels']) !== undefined;

/** Parts of each building (by index): the outline that holds at least half of the part, the smallest one when several do. */
export function attachParts(outlines: readonly PolyH[], parts: readonly OsmPart[]): Map<number, OsmPart[]> {
  const CELL = 64,
    cells = new Map<string, number[]>(),
    attached = new Map<number, OsmPart[]>();
  const keysOf = (box: Box): string[] => {
    const keys: string[] = [];
    for (let y = Math.floor(box.lo / CELL); y <= Math.floor(box.hi / CELL); y++) for (let x = Math.floor(box.x0 / CELL); x <= Math.floor(box.x1 / CELL); x++) keys.push(`${x},${y}`);
    return keys;
  };
  if (!parts.length) return attached;
  outlines.forEach(({ outer }, i) => {
    for (const key of keysOf(boxOf(outer))) {
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
    }
  });
  for (const part of parts) {
    const box = boxOf(part.area.outer),
      size = mpArea([part.area]);
    let host: number | undefined;
    for (const i of new Set(keysOf(box).flatMap(key => cells.get(key) ?? []))) {
      const other = boxOf(outlines[i].outer);
      if (other.x0 > box.x1 || other.x1 < box.x0 || other.lo > box.hi || other.hi < box.lo) continue;
      if (mpArea(intersectionS(part.area, outlines[i])) >= size / 2 && (host === undefined || mpArea([outlines[i]]) < mpArea([outlines[host]]))) host = i;
    }
    if (host === undefined) continue;
    const list = attached.get(host);
    if (list) list.push(part);
    else attached.set(host, [part]);
  }
  return attached;
}

/** Rings covering an area without its courts (a massing volume has none): the area is cut through each court. */
function openedRings(area: PolyH): P[][] {
  if (!area.holes.length) return [area.outer];
  const box = boxOf(area.outer),
    court = boxOf(area.holes[0]),
    cut = (court.x0 + court.x1) / 2;
  return [
    { ...box, x1: cut },
    { ...box, x0: cut },
  ].flatMap(half => intersectionS(area, boxRing(half)).flatMap(openedRings));
}
const volume = (ring: readonly P[], roof: MassingRoof, base: number, eave: number, rise: number, ridges: readonly [P, P][], cover: Cover): MonumentVolume => ({
  ring: ring.map(p => [round2(p.x), round2(p.y)]),
  floors: floorsOf(eave - base),
  ...(base > 0 ? { base_m: round2(base) } : {}),
  eave_m: round2(eave),
  rise_m: round2(rise),
  roof,
  ridges: ridges.map(([a, b]) => [round2(a.x), round2(a.y), round2(b.x), round2(b.y)]),
  cover: cover(roof),
});

/** Volumes of one part: its tagged heights and roof. `fallback`: wall height of a part without any. */
function volumesOfPart(area: PolyH, tags: Tags, fallback: number, cover: Cover): MonumentVolume[] {
  const shape = tags['roof:shape'],
    base = baseOf(tags),
    top = num(tags.height),
    levels = num(tags['building:levels']);
  let roof = shape === 'skillion' ? 'shed' : ((lookup(ROOF, shape) ?? 'flat') as MassingRoof);
  const facing = facingOf(tags['roof:direction']);
  if (area.holes.length || (roof === 'shed' && !facing)) roof = 'flat';
  const ring = area.outer.map(p => ({ x: round2(p.x), y: round2(p.y) }));
  // The ridge follows the longer extent, unless tagged across it or facing another way.
  let frame = frameOf(ring);
  const axis = frame.world({ x: 1, y: 0 });
  if (facing ? Math.abs(axis.x * facing.x + axis.y * facing.y) > Math.SQRT1_2 : tags['roof:orientation'] === 'across') frame = turned(frame.angle + Math.PI / 2);
  const local = ring.map(frame.local),
    box = boxOf(local),
    half = roof === 'gable' || roof === 'hip' || roof === 'barrel' ? (box.hi - box.lo) / 2 : Math.min(box.hi - box.lo, box.x1 - box.x0) / 2;
  const slope: Partial<Record<MassingRoof, number>> = { gable: 0.78, hip: 0.78, barrel: 1, dome: 1, pyramid: 1.6, cone: 1.6, shed: 0.7 };
  const usual = (slope[roof] ?? 0) * half,
    tagged = num(tags['roof:height']),
    room = top === undefined ? Infinity : top - base;
  // A spire tagged as one part is all roof; an untagged roof keeps at least 40 % of the height for the walls.
  const rise = roof === 'flat' ? 0 : clamp(tagged ?? Math.min(usual, room * 0.6), 0, Math.max(0, room - 0.3)),
    eave = Math.max(base + 0.3, top !== undefined ? top - rise : levels !== undefined ? levels * LEVEL_M : fallback);
  if (roof === 'flat' || rise < 0.05) return openedRings(area).map(outer => volume(outer, 'flat', base, eave, 0, [], cover));
  if (roof === 'shed') {
    // The high wall: the line across the slope through the vertex farthest up it.
    const back = ring.reduce((a, b) => (b.x * facing!.x + b.y * facing!.y < a.x * facing!.x + a.y * facing!.y ? b : a)),
      reach = Math.max(box.x1 - box.x0, box.hi - box.lo) / 2;
    return [
      volume(
        ring,
        roof,
        base,
        eave,
        rise,
        [
          [
            { x: back.x - facing!.y * reach, y: back.y + facing!.x * reach },
            { x: back.x + facing!.y * reach, y: back.y - facing!.x * reach },
          ],
        ],
        cover,
      ),
    ];
  }
  if (roof !== 'gable' && roof !== 'hip' && roof !== 'barrel') return [volume(ring, roof, base, eave, rise, [], cover)];
  const ridgeIn = (b: Box): [P, P] => {
    const inset = roof === 'hip' ? Math.min((b.hi - b.lo) / 2, (b.x1 - b.x0) / 2 - 0.05) : 0,
      y = (b.lo + b.hi) / 2;
    return [frame.world({ x: b.x0 + inset, y }), frame.world({ x: b.x1 - inset, y })];
  };
  if (roof === 'barrel' || loftRidges(ring, [ridgeIn(box)], eave, eave + rise)) return [volume(ring, roof, base, eave, rise, [ridgeIn(box)], cover)];
  // Buttresses, turrets and niches break a pitched roof: the walls keep them, the roof covers the body between them.
  const slices = slicesOf(local),
    side = (key: 'lo' | 'hi', q: number): number =>
      quantile(
        slices.map(s => ({ value: s[key], weight: s.x1 - s.x0 })),
        q,
      );
  const body = { ...box, lo: side('lo', 0.8), hi: side('hi', 0.2) },
    cap = boxRing(body),
    size = (body.x1 - body.x0) * (body.hi - body.lo);
  const walls = volume(ring, 'flat', base, eave, 0, [], cover);
  if (!(body.hi - body.lo > 1) || size < 0.6 * mpArea([area]) || mpArea(intersectionS(cap, local)) < 0.92 * size) return [walls];
  return [walls, { ...volume(cap.map(frame.world), roof, eave - 0.25, eave + 0.05, rise, [ridgeIn(body)], cover), openings: 'none' }];
}

/** Masses of a building from its `building:part` areas, or undefined when the parts with a height or a number of levels
 * cover too little of the outline. What no part covers stays low, at the height of the lowest part. */
export function partVolumes(outline: PolyH, parts: readonly OsmPart[], cover: Cover): MonumentVolume[] | undefined {
  const total = mpArea([outline]);
  const pieces = parts.flatMap(({ area, tags }) => {
    const base = baseOf(tags),
      top = num(tags.height),
      inside = intersectionS(area, outline);
    if ((top !== undefined && top <= base) || !inside.length) return [];
    // A raised part may overhang the outline (a spire's eaves, a passage); one standing on the ground stays inside it.
    const whole = base > 0 || mpArea(inside) >= 0.98 * mpArea([area]);
    return [{ tags, inside, areas: whole ? [area] : inside }];
  });
  const known = pieces.filter(piece => measured(piece.tags)).flatMap(piece => piece.inside);
  if (!known.length || mpArea(unionS(known[0], ...known.slice(1))) < PART_COVERAGE * total) return undefined;
  const volumes = pieces.filter(piece => measured(piece.tags)).flatMap(piece => piece.areas.flatMap(area => volumesOfPart(area, piece.tags, 0, cover)));
  if (!volumes.length) return undefined;
  const grounded = volumes.filter(v => !v.base_m);
  const low = Math.max(3, Math.min(...(grounded.length ? grounded : volumes).map(v => v.eave_m)));
  volumes.push(...pieces.filter(piece => !measured(piece.tags)).flatMap(piece => piece.areas.flatMap(area => volumesOfPart(area, piece.tags, low, cover))));
  // Slivers between hand-drawn parts are not annexes: at least 6 m² and 1.5 m wide.
  const rest = differenceS(outline, ...pieces.flatMap(piece => piece.inside));
  if (mpArea(rest) <= (1.05 - PART_COVERAGE) * total)
    for (const shape of rest) {
      const perimeter = shape.outer.reduce((sum, p, i) => sum + Math.hypot(shape.outer[(i + 1) % shape.outer.length].x - p.x, shape.outer[(i + 1) % shape.outer.length].y - p.y), 0);
      if (mpArea([shape]) >= 6 && (2 * mpArea([shape])) / perimeter >= 0.75) volumes.push(...openedRings(shape).map(ring => volume(ring, 'flat', 0, low, 0, [], cover)));
    }
  // The plan view paints the volumes in order: low ones first.
  return volumes.sort((a, b) => a.eave_m - b.eave_m);
}

// ---------- churches without parts ----------
export interface Church {
  /** `building` value. */
  type: string;
  /** Tagged total height, m. */
  height?: number;
}
const MIN_AREA = 300,
  MIN_LENGTH = 25,
  MIN_HEIGHT = 10;
/** Width from which a church has aisles: a central vessel half as wide as the body, over lower sides. */
const AISLED_WIDTH = 16;

interface Survey {
  slices: Box[];
  /** First and last station on the middle line, and the usual side walls (nave and aisles). */
  body: Box;
  width: number;
  length: number;
  transept?: Box;
}
/** How far a slice passes the side walls on both sides. */
const spread = (s: Box, body: Box): number => Math.min(body.lo - s.lo, s.hi - body.hi);

function survey(ring: readonly P[]): Survey | undefined {
  const slices = slicesOf(ring);
  if (!slices.length) return undefined;
  const side = (key: 'lo' | 'hi'): number =>
    quantile(
      slices.map(s => ({ value: s[key], weight: s.x1 - s.x0 })),
      0.5,
    );
  const body = { x0: slices[0].x0, x1: slices.at(-1)!.x1, lo: side('lo'), hi: side('hi') },
    width = body.hi - body.lo,
    length = body.x1 - body.x0;
  if (length < MIN_LENGTH || width < 7 || length / width < 1.6) return undefined;
  // Arms: the depth reached on both sides over at least the width of a crossing, then the stations near that depth.
  const least = Math.max(4, 0.25 * width);
  let depth = 0,
    reached = 0;
  for (const s of [...slices].sort((a, b) => spread(b, body) - spread(a, body))) {
    depth = spread(s, body);
    if ((reached += s.x1 - s.x0) >= least) break;
  }
  const arms = depth >= Math.max(1.5, 0.1 * width) ? runsOf(slices, s => spread(s, body) >= 0.6 * depth) : [];
  const transept = arms
    .filter(run => {
      const size = run.x1 - run.x0,
        // Slightly wider than the nave at the very end: a west front, not a transept.
        atEnd = run.x0 - body.x0 < 0.05 * length || body.x1 - run.x1 < 0.05 * length;
      return size >= least && size <= Math.min(1.6 * width, 0.4 * length) && (!atEnd || depth >= 0.35 * width);
    })
    .sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0))[0];
  return { slices, body, width, length, transept };
}
/** West front wider than the body, touching the start of the axis. */
const frontBlock = ({ slices, body, width, length }: Survey): Box | undefined => runsOf(slices, s => spread(s, body) >= Math.max(1, 0.06 * width)).find(run => run.x0 - body.x0 < 1 && run.x1 - run.x0 >= 4 && run.x1 - run.x0 <= 0.3 * length);
const flipped = (ring: readonly P[]): P[] => ring.map(p => ({ x: -p.x, y: -p.y }));
/** Mean narrowing of the last 6 % of the axis, 0..1. */
function taper({ slices, body, width, length }: Survey): number {
  const from = body.x1 - 0.06 * length;
  let open = 0;
  for (const s of slices) open += Math.max(0, s.x1 - Math.max(s.x0, from)) * Math.min(width, s.hi - s.lo);
  return clamp(1 - open / (0.06 * length * width), 0, 1);
}

/** Nave, aisles, transept, choir and towers of a church from its footprint, or undefined when the footprint is too small,
 * too compact or too irregular to read them. All of them stand on the footprint itself, raised to the height of the aisles. */
export function churchVolumes(outline: PolyH, church: Church, cover: Cover): MonumentVolume[] | undefined {
  const area = mpArea([outline]);
  if (outline.holes.length || area < MIN_AREA || (church.height !== undefined && church.height < MIN_HEIGHT)) return undefined;
  let frame = frameOf(outline.outer),
    ring = outline.outer.map(frame.local),
    plan = survey(ring);
  const back = survey(flipped(ring));
  if (!plan || !back) return undefined;
  // The choir lies beyond the transept, at the end that narrows, away from a wide front and, failing all that, in the east.
  const crossing = plan.transept ? ((plan.transept.x0 + plan.transept.x1) / 2 - plan.body.x0) / plan.length - 0.5 : 0;
  if (4 * crossing + taper(plan) - taper(back) + 0.5 * (Number(!!frontBlock(plan)) - Number(!!frontBlock(back))) + 0.3 * Math.cos(frame.angle) < 0) {
    frame = turned(frame.angle + Math.PI);
    ring = flipped(ring);
    plan = back;
  }
  const { slices, body, width, length, transept } = plan,
    front = frontBlock(plan);
  // Walls in line along most of the axis, and little of the plan outside the parts read here.
  const inLine = (s: Box): boolean => Math.abs(s.lo - body.lo) <= 0.12 * width + 0.5 && Math.abs(s.hi - body.hi) <= 0.12 * width + 0.5;
  const within = (s: Box, run?: Box): boolean => !!run && s.x0 >= run.x0 - 0.01 && s.x1 <= run.x1 + 0.01;
  let steady = 0,
    read = 0;
  for (const s of slices) {
    const dx = s.x1 - s.x0,
      wide = within(s, transept) || within(s, front);
    if (wide || inLine(s)) steady += dx;
    read += dx * (wide ? s.hi - s.lo : Math.max(0, Math.min(s.hi, body.hi) - Math.max(s.lo, body.lo)));
  }
  if (steady < 0.55 * length || read < 0.75 * area) return undefined;

  /** Largest box between two side lines that lies inside the footprint; its ends give way where the plan narrows. */
  const fit = (x0: number, x1: number, lo: number, hi: number): Box | undefined => {
    const list = slices.filter(s => s.x1 > x0 + 0.01 && s.x0 < x1 - 0.01).map(s => ({ x0: Math.max(s.x0, x0), x1: Math.min(s.x1, x1), lo: Math.max(s.lo, lo), hi: Math.min(s.hi, hi) }));
    const open = (s: Box): boolean => s.hi - s.lo >= 0.8 * (hi - lo);
    while (list.length && !open(list[0])) list.shift();
    while (list.length && !open(list.at(-1)!)) list.pop();
    const [box, ...others] = runsOf(list, () => true);
    return box && !others.length && box.x1 - box.x0 >= 3 && box.hi - box.lo >= 0.6 * (hi - lo) ? box : undefined;
  };

  // ---------- towers ----------
  const middle = (body.lo + body.hi) / 2,
    vessel = width >= AISLED_WIDTH ? clamp(width / 2, 8, 16) : width,
    parish = church.type === 'church' || church.type === 'cathedral';
  const twins = (box: Box, side: number): Box[] => [
    { x0: box.x0, x1: box.x0 + side, lo: box.lo, hi: box.lo + side },
    { x0: box.x0, x1: box.x0 + side, lo: box.hi - side, hi: box.hi },
  ];
  const squarish = (box: Box, low: number, high: number): boolean => {
    const x = box.x1 - box.x0,
      y = box.hi - box.lo;
    return Math.min(x, y) >= low && Math.max(x, y) <= high && Math.max(x, y) <= 1.8 * Math.min(x, y);
  };
  let towers: Box[] = [],
    start = body.x0;
  // A narrow square body on the axis before the nave.
  const axial = runsOf(slices, s => s.hi - s.lo < 0.7 * width).find(run => run.x0 - body.x0 < 1 && squarish(run, 4, 14));
  // A square body against one side of the front half: 5 m at least, a porch is smaller.
  const beside = [1, -1].flatMap(way =>
    runsOf(slices, s => (way > 0 ? s.hi - body.hi : body.lo - s.lo) >= 5 && (way > 0 ? body.lo - s.lo : s.hi - body.hi) < 1.5)
      .map(run => (way > 0 ? { ...run, lo: body.hi } : { ...run, hi: body.lo }))
      .filter(run => squarish(run, 5, 14) && (run.x0 + run.x1) / 2 < body.x0 + 0.4 * length),
  )[0];
  const pair = front ? Math.min(front.x1 - front.x0, 12, 0.36 * (front.hi - front.lo)) : 0;
  if (front && pair >= 4) towers = twins(front, pair);
  else if (axial) {
    towers = [axial];
    start = axial.x1;
  } else if (beside) towers = [beside];
  else if (parish && church.type === 'cathedral' && width >= 20) {
    const side = clamp((width - vessel) / 2, 5, 12),
      west = fit(body.x0, body.x0 + side, body.lo, body.hi);
    if (west) towers = twins(west, Math.min(side, west.x1 - west.x0));
  } else if (parish) {
    const side = clamp(vessel / 2, 4, 9),
      west = fit(body.x0, body.x0 + side, middle - side / 2, middle + side / 2);
    if (west) {
      towers = [west];
      start = west.x1;
    }
  }
  if (!transept && !towers.length) return undefined;
  // Twin towers stand beside the end of the nave: its gable is set back from their front.
  if (towers.length === 2) start += 0.4;

  // ---------- heights ----------
  // Usual ridge of a church of this width; a tagged height is the top of the tower, so the nave stays under two thirds of it.
  const usual = clamp(8 + 0.9 * width, 12, 44),
    top = towers.length ? (church.height ?? 1.5 * usual) : (church.height ?? usual),
    ridge = towers.length ? Math.min(usual, 0.68 * top) : top,
    rise = Math.min(vessel / 2, 0.35 * ridge),
    eave = ridge - rise,
    aisle = 0.55 * eave;
  const out: MonumentVolume[] = [];
  const world = (points: readonly P[]): P[] => points.map(frame.world);
  const add = (points: readonly P[], roof: MassingRoof, wallTop: number, height: number, ridges: [P, P][] = []): MonumentVolume => {
    const v = volume(
      world(points),
      roof,
      aisle,
      wallTop,
      height,
      ridges.map(([a, b]) => [frame.world(a), frame.world(b)]),
      cover,
    );
    out.push(v);
    return v;
  };
  /** Gabled vessel on the axis; with `apse`, its far end follows the footprint. */
  const vault = (box: Box, wallTop: number, apse: boolean): void => {
    const y = (box.lo + box.hi) / 2,
      far = body.x1;
    if (apse && far - box.x1 >= 1.5) {
      const end = largest(intersectionS([{ outer: ring, holes: [] }], boxRing({ ...box, x1: far }))),
        line: [P, P] = [
          { x: box.x0, y },
          { x: Math.max(box.x0 + 1, Math.min(box.x1, far - (box.hi - box.lo) / 2)), y },
        ];
      if (end && !end.holes.length && loftRidges(end.outer, [line], wallTop, wallTop + rise)) {
        add(end.outer, 'hip', wallTop, rise, [line]);
        return;
      }
    }
    add(boxRing(box), 'gable', wallTop, rise, [
      [
        { x: box.x0, y },
        { x: box.x1, y },
      ],
    ]);
  };

  // ---------- nave and choir ----------
  const lo = middle - vessel / 2,
    hi = middle + vessel / 2;
  // Without a transept, a choir is a narrower end of some length; a plain apse closes the nave itself.
  const narrow = runsOf(slices, s => s.hi - s.lo < 0.85 * width).find(run => body.x1 - run.x1 < 0.1 && run.x1 - run.x0 >= Math.max(4, 0.12 * length));
  const cross = transept?.x1 ?? narrow?.x0 ?? body.x1,
    hasChoir = body.x1 - cross >= 3;
  const nave = fit(start, cross, lo, hi);
  if (!nave || nave.x1 - nave.x0 < 0.35 * length || (transept && nave.x1 < transept.x1 - 0.5)) return undefined;
  out.push(volume(outline.outer, 'flat', 0, aisle, 0, [], cover));
  if (vessel < width) {
    // Lean-to roofs over the aisles, up to the transept and behind the towers.
    const from = towers.length === 2 ? Math.max(...towers.map(t => t.x1)) : nave.x0,
      to = transept?.x0 ?? nave.x1;
    for (const [side, wall] of [
      [fit(from, to, body.lo, nave.lo), nave.lo],
      [fit(from, to, nave.hi, body.hi), nave.hi],
    ] as const)
      if (side && side.hi - side.lo >= 2.5)
        add(boxRing(side), 'shed', aisle + 0.3, Math.max(0.3, Math.min(0.4 * (side.hi - side.lo), eave - aisle - 1.5)), [
          [
            { x: side.x0, y: wall },
            { x: side.x1, y: wall },
          ],
        ]).openings = 'none';
  }
  vault(nave, eave, !hasChoir);
  if (hasChoir) {
    const beyond = slices.filter(s => s.x0 >= cross - 0.01).map(s => ({ ...s, weight: s.x1 - s.x0 })),
      choirLo = Math.max(
        nave.lo,
        quantile(
          beyond.map(s => ({ value: s.lo, weight: s.weight })),
          0.25,
        ),
      ),
      choirHi = Math.min(
        nave.hi,
        quantile(
          beyond.map(s => ({ value: s.hi, weight: s.weight })),
          0.75,
        ),
      );
    const choir = fit(cross, body.x1, choirLo, choirHi);
    if (choir) vault(choir, choir.hi - choir.lo < 0.85 * (nave.hi - nave.lo) ? 0.85 * eave : eave, true);
  }

  // ---------- transept ----------
  if (transept) {
    // Both arms share the ridge height of the nave; their pans end on the valleys, which meet over the crossing.
    const across = Math.min(transept.x1 - transept.x0, 1.2 * Math.max(8, nave.hi - nave.lo)),
      x = (transept.x0 + transept.x1) / 2,
      [x0, x1] = [x - across / 2, x + across / 2],
      y = (nave.lo + nave.hi) / 2;
    for (const [inner, outer] of [
      [nave.lo, transept.lo],
      [nave.hi, transept.hi],
    ]) {
      const arm = add(boxRing({ x0, x1, lo: Math.min(inner, outer), hi: Math.max(inner, outer) }), 'gable', eave, rise, [
        [
          { x, y: inner },
          { x, y: outer },
        ],
      ]);
      const face = (points: readonly [number, number, number][]): number[] =>
        points.flatMap(([px, py, z]) => {
          const p = frame.world({ x: px, y: py });
          return [round2(p.x), round2(p.y), round2(z)];
        });
      arm.pans = [x0, x1].map(edge =>
        face([
          [edge, outer, eave],
          [edge, inner, eave],
          [x, y, ridge],
          [x, outer, ridge],
        ]),
      );
      arm.gables = [
        face([
          [x0, outer, eave],
          [x1, outer, eave],
          [x, outer, ridge],
        ]),
      ];
    }
  }
  for (const tower of towers) {
    const spire = Math.min(1.1 * Math.min(tower.x1 - tower.x0, tower.hi - tower.lo), 0.3 * top);
    add(boxRing(tower), 'pyramid', top - spire, spire);
  }
  return out;
}
