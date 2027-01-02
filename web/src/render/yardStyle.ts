import type { Point } from '../../../rust/bridge/urban';
import { buildingTint, cultureIdentity, type PaletteRgb } from './buildingPalette';
import { yardWall, type YardWall } from './boundaryWalls';
import type { CityPalette } from './city/model/contract';
import type { YardBoundary } from './cityLotEnclosures';
import { makeOf } from './fences/fences';

/** One look for yard boundaries, read by the plan stroke and by the 3D mesh. */
export type YardMaterial = YardBoundary['material'];
export interface YardStyle {
  /** Final sRGB of the boundary as seen: plan stroke, mesh body once lit. */ color: string;
  /** Its companion: wall coping, hedge crown, second tone of a wooden sheet. */ accent: string;
  /** Gate jambs and posts: dark enough to mark a gap of a few pixels; wood, except in a wall. */ jamb: string;
  /** Real width on the plan (m). */ width: number;
  /** Smallest apparent width of the plan stroke (px). */ minPx: number;
  /** Plan stroke opacity: high enough to keep a clean line over any ground. */ alpha: number;
}
const rgb = (hex: string): PaletteRgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as PaletteRgb;
export const hexOf = (c: readonly number[]): string =>
  '#' +
  c
    .map(v =>
      Math.max(0, Math.min(255, Math.round(v * 255)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mix = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);
const shade = (c: readonly number[], k: number): number[] => c.map(v => v * k);
/** Hedge foliage by climate, shared by the plan and the raised boundary. */
const HEDGES: Record<string, string> = { temperate: '#526b36', dry: '#757344', lush: '#3e663b', cold: '#4d6244' };
const CLIMATE: Record<string, string> = {
  whitewash: 'dry',
  aegean: 'dry',
  sand: 'dry',
  ochre: 'dry',
  felt: 'dry',
  highland: 'cold',
  norse: 'cold',
  dwarven: 'cold',
  duergar: 'cold',
  drow: 'cold',
  necropolis: 'cold',
  giant: 'cold',
  tropical: 'lush',
  mesoamerican: 'lush',
  elven: 'lush',
  swamp: 'lush',
  tidal: 'lush',
  myconid: 'lush',
};
const WOOD = rgb('#77634c'),
  WATTLE = rgb('#8a7857'),
  SEPIA = rgb('#6b5236');
/** The ink of the drawn sheets, and how far it takes over the materials' own colours. */
const INKS: Partial<Record<CityPalette, readonly [readonly number[], number]>> = { parchment: [SEPIA, 0.2], ink: [SEPIA, 0.2], copperplate: [SEPIA, 0.2], blueprint: [rgb('#7fa2d8'), 0.85] };
const STYLES = new Map<string, YardStyle>();

/** Hedges follow the climate of the culture's family, wood leans towards its wall colour, walls take the material of their culture (boundaryWalls.ts).
 * The drawn sheets pull everything towards their ink. */
export type YardLook = Pick<YardBoundary, 'material' | 'culture' | 'fenceStyle' | 'make' | 'house'>;
/** Boundaries with the same key look the same. */
export const lookKey = (e: YardLook): string => `${e.material}/${e.culture ?? ''}/${e.fenceStyle ?? ''}/${e.make ?? ''}/${e.house ? `${e.house.wall}${e.house.tint}${e.house.cover}${e.house.roof}` : ''}`;
const OWN_WALLS = new Map<string, YardWall>();
/** The yard wall of a boundary: its culture's courses and coping, in the matter of its house. */
export function wallOf(e: YardLook): YardWall {
  const own = yardWall(e.culture ?? ''),
    wall = e.house?.wall;
  if (!wall || wall === own.material) return own;
  const key = `${e.culture}/${wall}`;
  let made = OWN_WALLS.get(key);
  if (!made) OWN_WALLS.set(key, (made = { ...own, material: wall, course: wall === 'brick' ? 0.08 : wall === 'stone' ? 0.2 : undefined }));
  return made;
}
export function yardStyle(e: YardLook, palette: CityPalette = 'terrain'): YardStyle {
  const { material, culture = '', fenceStyle } = e,
    make = makeOf(e.make),
    key = `${lookKey(e)}/${INKS[palette]?.join() ?? ''}`;
  let style = STYLES.get(key);
  if (style) return style;
  const c = cultureIdentity(culture),
    sheet = INKS[palette],
    ink = (v: readonly number[]): string => hexOf(sheet ? mix(v, ...sheet) : v);
  const post = ink(shade(mix(WOOD, c.wall, 0.22), 0.7));
  if (material === 'hedge') {
    const climate = rgb(HEDGES[CLIMATE[c.family] ?? 'temperate']),
      tone = make?.tone ? mix(rgb(make.tone), climate, 0.15) : climate;
    style = { color: ink(tone), accent: ink(mix(tone, [0.72, 0.66, 0.5], 0.22)), jamb: post, width: make?.form === 'thorn' ? 0.9 : make?.form === 'columns' ? 0.4 : 0.6, minPx: 1.2, alpha: 0.92 };
  } else if (make?.form === 'slabs') {
    const stone = mix(rgb(make.tone!), c.wall, 0.15);
    style = { color: ink(stone), accent: ink(shade(stone, 1.06)), jamb: ink(shade(stone, 0.7)), width: make.broad ? 0.6 : 0.25, minPx: 1.2, alpha: 0.95 };
  } else if (material === 'wall') {
    // The paint of its houses' walls of the same make, held below the pale tones that read as a selected lot.
    const own = wallOf(e),
      // Raw earth keeps the full colour of its ground.
      tint = buildingTint(culture, own.material, 'tile', own.material === 'earth' ? 1 : 0.5),
      wall = e.house?.tint ? mix(tint.wall, rgb(e.house.tint), 0.7) : tint.wall,
      luma = 0.3 * wall[0] + 0.59 * wall[1] + 0.11 * wall[2];
    const body = shade(wall, Math.min(1, 0.7 / luma));
    const coping = own.coping === 'tile' ? (e.house ? rgb(e.house.roof) : tint.roof) : shade(body, 0.94);
    style = { color: ink(body), accent: ink(coping), jamb: ink(shade(coping, 0.75)), width: 0.45, minPx: 1.2, alpha: 0.95 };
  } else {
    const wood = make?.tone ? mix(rgb(make.tone), c.wall, make.form === 'railing' ? 0 : 0.14) : mix(fenceStyle === 'plank' ? WOOD : WATTLE, c.wall, 0.22);
    style = { color: ink(wood), accent: ink(shade(wood, 0.84)), jamb: post, width: 0.16, minPx: 1, alpha: 0.92 };
  }
  STYLES.set(key, style);
  return style;
}
/** Do not over-expose narrow walls to compensate for their shaded side: the lit
 * side otherwise clips to white and reads as a parcel selection outline. */
const SIDE_LIGHT = 1;
export const TOP_LIGHT = 1;
/** Matte yard albedo (six hex digits); its directional shade belongs to the mesh. */
export const yardMeshTint = (color: string, light = SIDE_LIGHT): string => hexOf(shade(rgb(color), 1 / light)).slice(1);

export interface YardRun {
  path: Point[];
  closed: boolean;
  source: YardBoundary;
}
export interface YardGate {
  a: Point;
  b: Point;
  source: YardBoundary;
}
const RUNS = new WeakMap<readonly YardBoundary[], { runs: YardRun[]; gates: YardGate[] }>();
const MIN_STEP = 0.05,
  GATE_MIN = 0.8,
  GATE_MAX = 4.4;
const lookOf = (e: YardBoundary): string => `${lookKey(e)}/${e.height ?? ''}`;

/** The path of a boundary without its repeated points (its own array when none repeats), or undefined for bad input. */
function yardPath({ path: source }: YardBoundary): readonly Point[] | undefined {
  let path: readonly Point[] = source,
    kept: Point[] | undefined,
    q: Point | undefined;
  for (let i = 0; i < source.length; i++) {
    const p = source[i];
    if (Number.isFinite(p.x) && Number.isFinite(p.y) && (!q || Math.hypot(p.x - q.x, p.y - q.y) >= MIN_STEP)) {
      kept?.push(p);
      q = p;
    } else path = kept ??= source.slice(0, i);
  }
  if (path.length < 2) return undefined;
  for (let i = 1; i < path.length; i++) if (!(Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) <= 2000)) return undefined;
  return path;
}
/** Two signed cell or node indices in one map key. */
const key2 = (x: number, y: number): number => (x + 33554432) * 67108864 + (y + 33554432);
function pushTo<K>(map: Map<K, number[]>, key: K, value: number): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
/** `traceYardRuns`, kept for a list drawn by several consumers. */
export function yardRuns(enclosures: readonly YardBoundary[]): { runs: YardRun[]; gates: YardGate[] } {
  let result = RUNS.get(enclosures);
  if (!result) RUNS.set(enclosures, (result = traceYardRuns(enclosures)));
  return result;
}
/** The boundaries as drawn: pieces of the same look meeting end to end become one polyline, so a corner is a true joint, and at
 * a junction the straightest pair goes through while the others butt into it. Ends left free and facing each other across a
 * short gap are the jambs of a gate. Bad input (non-finite or km-long sides) is left out. */
export function traceYardRuns(enclosures: readonly YardBoundary[]): { runs: YardRun[]; gates: YardGate[] } {
  const pieces: { path: readonly Point[]; source: YardBoundary; look: number }[] = [],
    looks = new Map<string, number>();
  for (const e of enclosures) {
    const path = yardPath(e);
    if (!path) continue;
    const name = lookOf(e);
    let look = looks.get(name);
    if (look === undefined) looks.set(name, (look = looks.size));
    pieces.push({ path, source: e, look });
  }
  // end 2i: the head of piece i; end 2i + 1: its tail. `outward` is the direction of the piece as it reaches that end.
  const pointOf = (end: number): Point => {
    const p = pieces[end >> 1].path;
    return end & 1 ? p[p.length - 1] : p[0];
  };
  const outward = (end: number): Point => {
    const p = pieces[end >> 1].path,
      a = end & 1 ? p[p.length - 1] : p[0],
      b = end & 1 ? p[p.length - 2] : p[1],
      l = Math.hypot(a.x - b.x, a.y - b.y);
    return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
  };
  const nodes = Array.from(looks, () => new Map<number, number[]>());
  for (let end = 0; end < 2 * pieces.length; end++) {
    const p = pointOf(end);
    pushTo(nodes[pieces[end >> 1].look], key2(Math.round(p.x * 20), Math.round(p.y * 20)), end);
  }
  const link = new Int32Array(2 * pieces.length).fill(-1),
    lone = new Uint8Array(2 * pieces.length);
  for (const byPlace of nodes)
    for (const ends of byPlace.values()) {
      if (ends.length === 1) {
        lone[ends[0]] = 1;
        continue;
      }
      if (ends.length === 2) {
        link[ends[0]] = ends[1];
        link[ends[1]] = ends[0];
        continue;
      }
      const pairs: [number, number, number][] = [];
      for (let i = 0; i < ends.length; i++)
        for (let j = i + 1; j < ends.length; j++) {
          const u = outward(ends[i]),
            v = outward(ends[j]);
          pairs.push([u.x * v.x + u.y * v.y, ends[i], ends[j]]);
        }
      pairs.sort((a, b) => a[0] - b[0]); // two pieces reaching a node head-on continue each other: most opposed first
      for (const [, a, b] of pairs)
        if (link[a] < 0 && link[b] < 0) {
          link[a] = b;
          link[b] = a;
        }
    }
  const seen = new Uint8Array(pieces.length),
    runs: YardRun[] = [];
  const walk = (start: number): void => {
    const path: Point[] = [];
    let end = start,
      closed = false;
    for (;;) {
      const i = end >> 1,
        part = pieces[i].path,
        n = part.length;
      seen[i] = 1;
      // The first point of a following piece is the joint already written.
      for (let k = path.length ? 1 : 0; k < n; k++) path.push(part[end & 1 ? n - 1 - k : k]);
      const next = link[end ^ 1];
      if (next < 0) break;
      if (seen[next >> 1]) {
        closed = next === start;
        break;
      }
      end = next;
    }
    runs.push({ path, closed, source: pieces[start >> 1].source });
  };
  for (let end = 0; end < link.length; end++) if (link[end] < 0 && !seen[end >> 1]) walk(end);
  for (let i = 0; i < pieces.length; i++) if (!seen[i]) walk(2 * i);
  // gates: two free ends of one look, aimed at each other across a short gap
  const cells = Array.from(looks, () => new Map<number, number[]>()),
    C = GATE_MAX,
    cell = (x: number, y: number): number => key2(Math.floor(x / C), Math.floor(y / C));
  for (let end = 0; end < link.length; end++)
    if (lone[end]) {
      const p = pointOf(end);
      pushTo(cells[pieces[end >> 1].look], cell(p.x, p.y), end);
    }
  const taken = new Uint8Array(link.length),
    gates: YardGate[] = [];
  for (let end = 0; end < link.length; end++) {
    if (!lone[end] || taken[end]) continue;
    const a = pointOf(end),
      u = outward(end),
      near9 = cells[pieces[end >> 1].look];
    let best = -1,
      near = Infinity;
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++) {
        const others = near9.get(cell(a.x + x * C, a.y + y * C));
        if (!others) continue;
        for (const other of others) {
          if (other === end || taken[other]) continue;
          const b = pointOf(other),
            dx = b.x - a.x,
            dy = b.y - a.y,
            d = Math.hypot(dx, dy);
          if (d < GATE_MIN || d > GATE_MAX || d >= near) continue;
          const v = outward(other);
          if ((u.x * dx + u.y * dy) / d > 0.9 && -(v.x * dx + v.y * dy) / d > 0.9) {
            near = d;
            best = other;
          }
        }
      }
    if (best >= 0) {
      taken[end] = taken[best] = 1;
      gates.push({ a, b: pointOf(best), source: pieces[end >> 1].source });
    }
  }
  return { runs, gates };
}
