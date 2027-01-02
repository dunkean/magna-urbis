/** What is wrong in the finished geometry of a building: storeys that nothing carries, loose pieces, doors over the void, hidden openings, open roofs and sheet walls. */
import { doorLeaves } from '../../src/render/shapes/solid';
import { camera, each, seen, type Camera, type Seen } from './raster';
import { beyond, crosses, cut, GROUND, touch, type Solid, type V3 } from './solidity';

export const KINDS = ['overhang', 'floating', 'door', 'hidden', 'open'] as const;
export interface Defect {
  kind: (typeof KINDS)[number];
  /** Metres for an overhang, a loose piece and a door, a share for a hidden opening, square metres for an open skin. */
  size: number;
  at: V3;
  note: string;
}
const ROOFING = /^city3d:cover:/,
  GLAZED = /^city3d:wall:(opening|lit)|^city3d:detail:(glass|glazing|room|door)\b/,
  // Sheets by nature: cloth, leaves, ropes, skins and water have one face.
  SHEET = /felt|hide|cloth|leaves|leaf|tree|rope|water|palm|awning|canvas|hedge|plant|willow|wicker|ruin|liquor|e4ddca|wood@393126/,
  LEAVES = doorLeaves();
const name = (material: string): string => material.replace('city3d:', '').replace(/@.*/, '');
const round = (v: number): number => Math.round(v * 100) / 100;
/** A storey may hang this far over the one below it without a post or a bracket. */
const JETTY = 0.9;

export function defects(s: Solid): Defect[] {
  const look = (): View[] =>
      VIEWS.map(([turn, rise]) => {
        const c = camera(s, turn, rise, PIXEL);
        return { turn, rise, c, front: seen(s, c, true), back: seen(s, c, false) };
      }),
    count = (views: readonly View[]): { shown: Uint32Array; outside: Uint32Array } => {
      const shown = new Uint32Array(s.n),
        outside = new Uint32Array(s.n);
      for (const { front, back } of views)
        for (let k = 0; k < front.face.length; k++) {
          const turned = back.depth[k] > front.depth[k],
            i = turned ? back.face[k] : front.face[k];
          if (i < 0) continue;
          shown[i]++;
          if (!turned) outside[i]++;
        }
      return { shown, outside };
    };
  let views = look(),
    { shown, outside } = count(views);
  // A face drawn the other way round looks the same on the map: what is seen of it from around is its outside.
  // A sheet drawn on both sides has its two faces already.
  const twin = new Map<string, number>(),
    spot = (i: number): string =>
      [0, 1, 2]
        .map(k => [0, 1, 2].map(a => Math.round(s.p[i * 9 + k * 3 + a] * 100)).join())
        .sort()
        .join(' ');
  for (let i = 0; i < s.n; i++) twin.set(spot(i), (twin.get(spot(i)) ?? 0) + 1);
  let turned = false;
  for (let i = 0; i < s.n; i++)
    if (twin.get(spot(i)) === 1 && shown[i] && outside[i] < 0.25 * shown[i]) {
      turned = true;
      for (let k = 0; k < 3; k++) s.normal[i * 3 + k] *= -1;
    }
  if (turned) {
    views = look();
    ({ shown, outside } = count(views));
  }
  return [...overhangs(s), ...floating(s), ...openings(s, shown), ...skins(s, views, outside)];
}
/** From above all round, from a man's height on the four sides, and straight down. */
const PIXEL = 0.12,
  VIEWS: [number, number][] = [...Array.from({ length: 8 }, (_, k): [number, number] => [(k * Math.PI) / 4 + 0.2, 0.55]), ...Array.from({ length: 4 }, (_, k): [number, number] => [(k * Math.PI) / 2 + 0.3, 0.08]), [0, 1.45]];
interface View {
  turn: number;
  rise: number;
  c: Camera;
  front: Seen;
  back: Seen;
}

function overhangs(s: Solid): Defect[] {
  const found = new Map<number, { size: number; length: number; at: V3; material: string }>(),
    cuts = new Map<number, number[]>(),
    bears = (i: number): boolean => !(ROOFING.test(s.material[i]) && Math.abs(s.normal[i * 3 + 2]) > 0.5) && !GLAZED.test(s.material[i]);
  for (let i = 0; i < s.n; i++) {
    const low = s.box[i * 6 + 2];
    if (low < 1 || s.box[i * 6 + 5] - low < 1.2 || Math.abs(s.normal[i * 3 + 2]) > 0.35 || SHEET.test(s.material[i])) continue;
    const foot = [0, 1, 2].filter(k => s.p[i * 9 + k * 3 + 2] < low + 0.03);
    if (foot.length !== 2) continue;
    const [a, b] = foot.map(k => [s.p[i * 9 + k * 3], s.p[i * 9 + k * 3 + 1]]),
      long = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (long < 0.12) continue;
    const level = Math.round((low - 0.35) * 20) / 20,
      lines = cuts.get(level) ?? cut(s, level, bears);
    cuts.set(level, lines);
    // Within the walls below: the floors of a wide building span from one to the other.
    const past = ([x, y]: number[]): number => (within(x, y, lines) ? 0 : beyond(x, y, lines, 5)),
      size = Math.max(past(a), past(b));
    const mx = (a[0] + b[0]) / 2,
      my = (a[1] + b[1]) / 2;
    if (size <= JETTY || inRoof(s, mx, my, low, s.box[i * 6 + 5])) continue;
    // A tower on its podium, a lantern on its roof: what carries the wall goes on beyond it.
    if (floorAt(s, [mx + s.normal[i * 3] * 0.15, my + s.normal[i * 3 + 1] * 0.15, low], low, 0.3)) continue;
    const group = Math.round(low * 2),
      known = found.get(group);
    if (!known) found.set(group, { size: Math.min(size, 9), length: long, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, low], material: s.material[i] });
    else {
      known.length += long;
      if (size > known.size) Object.assign(known, { size: Math.min(size, 9), at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, low], material: s.material[i] });
    }
  }
  return [...found.values()].filter(f => f.length >= 1).map(f => ({ kind: 'overhang', size: round(f.size), at: f.at, note: `${name(f.material)}, ${round(f.length)} m of wall foot at ${round(f.at[2])} m` }));
}

/** Whether walls stand on all four sides of a point. */
function within(x: number, y: number, lines: readonly number[]): boolean {
  let sides = 0;
  for (let i = 0; i < lines.length && sides < 15; i += 4) {
    const [ax, ay, bx, by] = [lines[i], lines[i + 1], lines[i + 2], lines[i + 3]];
    if (ay > y !== by > y) sides |= ax + ((bx - ax) * (y - ay)) / (by - ay) > x ? 1 : 2;
    if (ax > x !== bx > x) sides |= ay + ((by - ay) * (x - ax)) / (bx - ax) > y ? 4 : 8;
  }
  return sides === 15;
}
/** A chimney, a dormer or a turret that comes out of a roof. */
function inRoof(s: Solid, x: number, y: number, low: number, high: number): boolean {
  for (let i = 0; i < s.n; i++) {
    if (!ROOFING.test(s.material[i]) || s.box[i * 6] > x || s.box[i * 6 + 3] < x || s.box[i * 6 + 1] > y || s.box[i * 6 + 4] < y) continue;
    const t = crosses([x, y, low - 0.4], [0, 0, 1], s.p, i);
    if (t !== undefined && t >= 0 && t < 0.4 + (high - low) * 0.7) return true;
  }
  return false;
}

/** How far a loose piece is from the nearest other one. */
function gap(s: Solid, id: number, box: readonly number[]): number {
  for (const reach of [0.1, 0.2, 0.4, 0.8, 1.6]) {
    const own: number[] = [],
      others: number[] = [];
    for (let i = 0; i < s.n; i++) {
      if (s.piece[i] === id) own.push(i);
      else if ([0, 1, 2].every(k => s.box[i * 6 + k] < box[k + 3] + reach && s.box[i * 6 + 3 + k] > box[k] - reach)) others.push(i);
    }
    for (const i of own) for (const j of others) if (touch(s, i, j, reach)) return reach;
  }
  return 9;
}

function floating(s: Solid): Defect[] {
  const box = new Map<number, number[]>(),
    faces = new Map<number, number>(),
    material = new Map<number, string>();
  for (let i = 0; i < s.n; i++) {
    const id = s.piece[i],
      b = s.box.subarray(i * 6, i * 6 + 6),
      known = box.get(id);
    faces.set(id, (faces.get(id) ?? 0) + 1);
    if (!known) {
      box.set(id, [...b]);
      material.set(id, s.material[i]);
    } else
      for (let k = 0; k < 3; k++) {
        known[k] = Math.min(known[k], b[k]);
        known[k + 3] = Math.max(known[k + 3], b[k + 3]);
      }
  }
  const out: Defect[] = [];
  for (const [id, b] of box) {
    const size = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
    if (b[2] <= GROUND || size < 0.15) continue;
    const away = gap(s, id, b);
    // The tiles of a ridge lie on battens: a shadow under them is right.
    if (away <= 0.1 && /ridge/.test(material.get(id)!)) continue;
    out.push({ kind: 'floating', size: round(size), at: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2], note: `${name(material.get(id)!)}, ${faces.get(id)} faces, ${away > 1.6 ? 'over 1.6' : `under ${away}`} m away` });
  }
  return out;
}

interface Opening {
  door: boolean;
  faces: number[];
  out: V3;
  /** Across the wall, then up: low and high. */
  box: [number, number, number, number];
  plane: number;
}
function opened(s: Solid): Opening[] {
  const list: Opening[] = [];
  for (let i = 0; i < s.n; i++) {
    const leaf = LEAVES.has(s.material[i]);
    if (Math.abs(s.normal[i * 3 + 2]) > 0.25 || !(GLAZED.test(s.material[i]) || leaf || s.entrance[i])) continue;
    const flat = Math.hypot(s.normal[i * 3], s.normal[i * 3 + 1]),
      out: V3 = [s.normal[i * 3] / flat, s.normal[i * 3 + 1] / flat, 0];
    let low = Infinity,
      high = -Infinity,
      plane = 0;
    for (let k = 0; k < 3; k++) {
      const x = s.p[i * 9 + k * 3],
        y = s.p[i * 9 + k * 3 + 1],
        u = -x * out[1] + y * out[0];
      low = Math.min(low, u);
      high = Math.max(high, u);
      plane += (x * out[0] + y * out[1]) / 3;
    }
    const box: Opening['box'] = [low, high, s.box[i * 6 + 2], s.box[i * 6 + 5]],
      same = list.find(o => o.door === (leaf || s.entrance[i]) && o.out[0] * out[0] + o.out[1] * out[1] > 0.995 && Math.abs(o.plane - plane) < 0.06 && box[0] < o.box[1] + 0.06 && box[1] > o.box[0] - 0.06 && box[2] < o.box[3] + 0.06 && box[3] > o.box[2] - 0.06);
    if (!same) list.push({ door: leaf || s.entrance[i], faces: [i], out, box, plane });
    else {
      same.faces.push(i);
      same.box = [Math.min(same.box[0], low), Math.max(same.box[1], high), Math.min(same.box[2], box[2]), Math.max(same.box[3], box[3])];
    }
  }
  return list.filter(o => o.box[1] - o.box[0] > 0.3 && o.box[3] - o.box[2] > 0.4);
}
function openings(s: Solid, shown: Uint32Array): Defect[] {
  const out: Defect[] = [];
  for (const o of opened(s)) {
    const [left, right, low, high] = o.box,
      wide = right - left,
      tall = high - low,
      place = (u: number, away: number, z: number): V3 => [o.out[0] * (o.plane + away) - o.out[1] * u, o.out[1] * (o.plane + away) + o.out[0] * u, z];
    // An opening nobody sees harms nobody: a wall of another part of the house is before it.
    if (high < 0.3 || o.faces.reduce((n, i) => n + shown[i], 0) * PIXEL * PIXEL < 0.5 * wide * tall) continue;
    const inside = new Map<string, number>(),
      covered = new Map<string, number>();
    let rays = 0;
    for (const a of [0.13, 0.38, 0.62, 0.87])
      for (const b of [0.2, 0.4, 0.8]) {
        rays++;
        const from = place(left + wide * a, 0, low + tall * b),
          way: V3 = [o.out[0] * 6, o.out[1] * 6, 0];
        const hits: [number, number][] = [];
        for (let i = 0; i < s.n; i++) {
          if (s.box[i * 6 + 2] > from[2] || s.box[i * 6 + 5] < from[2]) continue;
          const facing = s.normal[i * 3] * o.out[0] + s.normal[i * 3 + 1] * o.out[1];
          if (Math.abs(facing) < 0.15) continue;
          const t = crosses(from, way, s.p, i);
          if (t === undefined || t * 6 < 0.012 || t > 1) continue;
          // The joinery of the opening itself.
          if (facing < 0 ? t * 6 < 0.15 : t * 6 < 1 && /detail|wood|opening|lit|timber/.test(s.material[i])) continue;
          hits.push([t * 6, i]);
        }
        hits.sort((a, b) => a[0] - b[0]);
        // Bars, slats and mouldings against the wall: in and out again within a hand.
        while (hits.length > 1 && hits[0][0] < 0.35 && hits[1][0] - hits[0][0] < 0.2) hits.splice(0, 2);
        const [near, hit] = hits[0] ?? [Infinity, -1];
        if (hit < 0) continue;
        // A flue has its own dark mouth on each side.
        if (GLAZED.test(s.material[hit])) continue;
        const m = name(s.material[hit]);
        if (s.normal[hit * 3] * o.out[0] + s.normal[hit * 3 + 1] * o.out[1] > 0) inside.set(m, (inside.get(m) ?? 0) + 1);
        else if (near < 0.9) covered.set(m, (covered.get(m) ?? 0) + 1);
      }
    const what = o.door ? 'door' : 'window',
      middle = place((left + right) / 2, 0, (low + high) / 2),
      most = (m: Map<string, number>): [string, number] => [[...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '', [...m.values()].reduce((a, b) => a + b, 0) / rays],
      [inWhat, within] = most(inside),
      [byWhat, behind] = most(covered);
    if (within > 0.6) out.push({ kind: 'hidden', size: round(within), at: middle, note: `${what} ${round(wide)}x${round(tall)} inside a volume (${inWhat})` });
    else if (behind > 0.6) out.push({ kind: 'hidden', size: round(behind), at: middle, note: `${what} ${round(wide)}x${round(tall)} behind ${byWhat}` });
    else if ((o.door || low < 0.3) && tall > 1.4 && low > 0.5) {
      const middleU = (left + right) / 2;
      let stood = false;
      for (const away of [0.3, 0.6, 0.9]) for (const side of [-0.3, 0, 0.3]) stood ||= floorAt(s, place(middleU + side * wide, away, low), low);
      // A ladder or a stair seen from the side.
      for (let i = 0; i < s.n && !stood; i++) {
        if (s.box[i * 6 + 2] > low - 0.5 || s.box[i * 6 + 5] < low - 0.4) continue;
        const front = (x: number, y: number): boolean => {
          const d = x * o.out[0] + y * o.out[1] - o.plane,
            u = -x * o.out[1] + y * o.out[0];
          return d > 0.12 && d < 1.3 && u > left - 0.5 && u < right + 0.5;
        };
        stood = [0, 1, 2].some(k => s.p[i * 9 + k * 3 + 2] > low - 0.6 && s.p[i * 9 + k * 3 + 2] < low + 1.4 && front(s.p[i * 9 + k * 3], s.p[i * 9 + k * 3 + 1]));
      }
      if (!stood) out.push({ kind: 'door', size: round(low), at: middle, note: `door ${round(wide)}x${round(tall)}, sill at ${round(low)} m over the void` });
    }
  }
  return out;
}
/** A floor, a step or a terrace near a height under a point. */
function floorAt(s: Solid, [x, y]: V3, z: number, level = 0.7): boolean {
  for (let i = 0; i < s.n; i++) {
    if (Math.abs(s.normal[i * 3 + 2]) < level || s.box[i * 6] > x || s.box[i * 6 + 3] < x || s.box[i * 6 + 1] > y || s.box[i * 6 + 4] < y || s.box[i * 6 + 5] < z - 0.5 || s.box[i * 6 + 2] > z + 0.3) continue;
    const t = crosses([x, y, z + 0.3], [0, 0, -1], s.p, i);
    if (t !== undefined && t >= 0 && t <= 0.8) return true;
  }
  return false;
}

/** Where the back of a wall or of a roof is the first thing seen, and nothing stands just behind it, a skin is open or a wall has no thickness. */
function skins(s: Solid, views: readonly View[], outside: Uint32Array): Defect[] {
  const worst = new Map<string, Defect>(),
    // The underside of an eave or of a verge, past the walls that carry the roof.
    pastWalls = ([x, y, z]: V3): boolean =>
      !within(
        x,
        y,
        cut(s, z - 0.6, i => !ROOFING.test(s.material[i])),
      );
  for (const { turn, rise, c, front, back } of views) {
    const loose = new Uint8Array(back.face.length);
    let any = false;
    for (let k = 0; k < back.face.length; k++) {
      const i = back.face[k];
      if (i < 0 || back.depth[k] < front.depth[k] + 0.06 || SHEET.test(s.material[i]) || GLAZED.test(s.material[i]) || /detail/.test(s.material[i])) continue;
      // A board, a fence or a sill shows one side from here and the other from there, a roof or a wall shows its outside first.
      if (outside[i] * PIXEL * PIXEL < 0.15 * areaOf(s, i)) continue;
      // Of a wall or a parapet, the other side is there, a little farther on.
      const facing = Math.abs(c.toward[0] * s.normal[i * 3] + c.toward[1] * s.normal[i * 3 + 1] + c.toward[2] * s.normal[i * 3 + 2]),
        j = front.face[k];
      if (facing < 0.1 || (j >= 0 && (back.depth[k] - front.depth[k]) * facing < 0.02)) continue;
      loose[k] = 1;
      any = true;
    }
    if (!any) continue;
    const next = behind(s, c, back, loose);
    for (let k = 0; k < loose.length; k++) if (loose[k] && next[k]) loose[k] = 0;
    for (let k = 0; k < loose.length; k++) {
      if (!loose[k]) continue;
      const heap = [k],
        sum = [0, 0, 0],
        wide = [Infinity, Infinity, -Infinity, -Infinity],
        materials = new Map<string, number>();
      let pixels = 0;
      loose[k] = 0;
      while (heap.length) {
        const q = heap.pop()!,
          u = c.x0 + ((q % c.w) + 0.5) * PIXEL,
          v = c.y0 + (Math.floor(q / c.w) + 0.5) * PIXEL,
          m = name(s.material[back.face[q]]);
        pixels++;
        wide[0] = Math.min(wide[0], u);
        wide[1] = Math.min(wide[1], v);
        wide[2] = Math.max(wide[2], u);
        wide[3] = Math.max(wide[3], v);
        for (let a = 0; a < 3; a++) sum[a] += c.right[a] * u + c.up[a] * v + c.toward[a] * back.depth[q];
        materials.set(m, (materials.get(m) ?? 0) + 1);
        for (const near of [q - 1, q + 1, q - c.w, q + c.w])
          if (loose[near]) {
            loose[near] = 0;
            heap.push(near);
          }
      }
      const square = pixels * PIXEL * PIXEL,
        place = sum.map(v => v / pixels) as V3,
        m = [...materials].sort((a, b) => b[1] - a[1])[0][0],
        key = `${m}|${Math.round(place[2] / 2)}`;
      // Under an eave or along a board a narrow strip is seen: that is no hole.
      if (square > 0.9 && square > 0.3 * Math.hypot(wide[2] - wide[0], wide[3] - wide[1]) && place[2] > 0.1 && square > (worst.get(key)?.size ?? 0) && !(m.startsWith('cover:') && pastWalls(place)))
        worst.set(key, { kind: 'open', size: round(square), at: place, note: `inside of ${m} seen from turn ${round(turn)} rise ${round(rise)}` });
    }
  }
  return [...worst.values()];
}
const areaOf = (s: Solid, i: number): number => {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = s.p.subarray(i * 9, i * 9 + 9),
    [u, v, w, x, y, z] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
  return Math.hypot(v * z - w * y, w * x - u * z, u * y - v * x) / 2;
};
/** Whether a face of the same slope stands less than 0.9 m behind each pixel. */
function behind(s: Solid, c: Camera, back: Seen, wanted: Uint8Array): Uint8Array {
  const out = new Uint8Array(wanted.length),
    eye = (i: number): number => c.toward[0] * s.normal[i * 3] + c.toward[1] * s.normal[i * 3 + 1] + c.toward[2] * s.normal[i * 3 + 2];
  each(s, c, (i, cell, depth) => {
    if (!wanted[cell] || out[cell]) return;
    const j = back.face[cell],
      away = (back.depth[cell] - depth) * Math.abs(eye(j));
    if (i !== j && away > 0.015 && away < 0.9 && Math.abs(s.normal[i * 3] * s.normal[j * 3] + s.normal[i * 3 + 1] * s.normal[j * 3 + 1] + s.normal[i * 3 + 2] * s.normal[j * 3 + 2]) > 0.85) out[cell] = 1;
  });
  return out;
}
