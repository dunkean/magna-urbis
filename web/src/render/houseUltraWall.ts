/** What gathers at the foot of an old street wall and hangs on it, for Ultra: the hatch of a cellar, a butt under the eaves, grass where
 * nobody walks, and the iron ends of the beams in a brick wall. All of it stands clear of what opens. */
import type { HouseFront } from './houseFrontKit';
import { builtByTrades, type HouseLayout } from './houseTypes';
import type { BuildingVector } from './urbanBuildingGeometry';

type Kit = Pick<HouseFront, 'box' | 'face' | 'beam' | 'wall' | 'seed'>;
const oak = 'city3d:wall:wood@5b4634',
  grey = 'city3d:wall:wood@7c7264',
  iron = 'city3d:detail:iron@3b3a39',
  stone = 'city3d:wall:stone@98917f',
  GRASS = ['6f7448', '7d7c50', '5f6a42'].map(c => 'city3d:detail:plant@' + c);

const draw = (seed: number, salt: number): number => (Math.imul(seed ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b) >>> 8) / 2 ** 24;

/** The stretches of the street wall with no shop and nothing open under `high`, `clear` metres away from what opens. */
function plain(h: HouseLayout, high: number, clear: number): [number, number][] {
  const out: [number, number][] = [];
  let x = -h.width / 2 + 0.15;
  for (const o of [...h.openings.filter(o => o.floor === 0 && (o.kind === 'shop' || o.bottom < high)).sort((a, b) => a.x - b.x), undefined]) {
    const end = o ? o.x - o.width / 2 - clear : h.width / 2 - 0.15;
    if (end > x) out.push([x, end]);
    if (o) x = Math.max(x, o.x + o.width / 2 + clear);
  }
  return out;
}

/** Two board leaves on sloping cheeks of stone over the steps of a cellar. */
function hatch(g: Kit, x: number, y: number, z: number): void {
  const [wide, out, low, high] = [1.5, 1.05, 0.16, 0.62],
    at = (s: number, d: number, up = 0): BuildingVector => [x + s, y + d, z + high + ((low - high) * d) / out + up];
  for (const s of [0, wide - 0.16]) {
    const [a, b, c, d] = [at(s, 0), at(s + 0.16, 0), at(s + 0.16, out), at(s, out)],
      foot = (p: BuildingVector): BuildingVector => [p[0], p[1], z - 0.05];
    g.face([a, b, c, d].reverse(), stone);
    g.face([a, d, foot(d), foot(a)].reverse(), stone);
    g.face([b, c, foot(c), foot(b)], stone);
  }
  g.box(x, x + wide, y + out - 0.14, y + out, z - 0.05, z + low + 0.05, stone);
  for (const [s0, s1] of [
    [0.16, wide / 2 - 0.01],
    [wide / 2 + 0.01, wide - 0.16],
  ]) {
    g.face([at(s0, 0.02, 0.05), at(s1, 0.02, 0.05), at(s1, out - 0.04, 0.05), at(s0, out - 0.04, 0.05)].reverse(), oak);
    for (const d of [0.25, 0.75]) g.beam(at(s0 + 0.04, d, 0.06), at(s1 - 0.04, d, 0.06), 0.05, iron);
  }
}

/** A cask on two stones under the corner of the eaves; a front built out over the street lets no roof drip on it. */
function butt(g: Kit, x: number, y: number, z: number): void {
  for (const s of [-0.2, 0.12]) g.box(x + s, x + s + 0.12, y + 0.12, y + 0.52, z - 0.05, z + 0.16, stone);
  const ring = (r: number, up: number): BuildingVector[] => Array.from({ length: 10 }, (_, i) => [x + r * Math.cos((Math.PI * i) / 5), y + 0.34 + r * Math.sin((Math.PI * i) / 5), z + up]);
  const rings = [ring(0.26, 0.16), ring(0.31, 0.55), ring(0.27, 1)];
  for (let k = 1; k < 3; k++) for (let i = 0; i < 10; i++) g.face([rings[k - 1][i], rings[k - 1][(i + 1) % 10], rings[k][(i + 1) % 10], rings[k][i]], grey);
  g.face(ring(0.27, 0.93), 'city3d:detail:glazing@4d5a5c');
}

export function atTheWall(g: Kit, h: HouseLayout): void {
  const { style, record, levels, insets, width } = h,
    falls = record.falls ?? [0, 0],
    fall = (s: number): number => falls[0] + (falls[1] - falls[0]) * Math.max(0, Math.min(1, s / width + 0.5)),
    y = -(insets[0] ?? 0) + 0.02,
    means = record.means ?? 0.5,
    old = !builtByTrades(style),
    north = old && !style.filling;
  if (record.walk) return;
  // Grass and dock in the joint of the wall and the street, where no foot falls.
  plain(h, 0.3, 0.5).forEach(([from, to], i) => {
    for (let n = Math.round((to - from) * (1.5 - 0.8 * means)), k = 0; k < n; k++) {
      const [a, b] = [draw(g.seed, 31 * i + k), draw(g.seed, 31 * i + k + 400)];
      if (b < 0.3) continue;
      const x = from + (to - from) * a,
        high = 0.1 + 0.2 * b,
        z = -fall(x) - 0.02;
      for (let j = 0; j < 5; j++) {
        const s = x + 0.05 * (j - 2),
          lean = 0.06 * (j - 2),
          out = y + 0.03 + 0.05 * (j % 2);
        const blade: BuildingVector[] = [
          [s - 0.02, out, z],
          [s + 0.02, out, z],
          [s + lean, out + 0.07 + 0.04 * (j % 3), z + high * (1 - 0.12 * Math.abs(j - 2))],
        ];
        g.face(blade, GRASS[(k + j) % 3]);
        g.face([...blade].reverse(), GRASS[(k + j) % 3]);
      }
    }
  });
  if (north) {
    if (draw(g.seed, 901) < 0.4) {
      const room = plain(h, 0.75, 0.3).find(([from, to]) => to - from > 1.7);
      if (room) hatch(g, room[0] + 0.1, y, -Math.max(fall(room[0]), fall(room[0] + 1.6)));
    } else if (!record.rise && !record.jetty && !record.insets && !record.passage && !h.side && draw(g.seed, 902) < 0.4) {
      const end = plain(h, 1.1, 0.1).find(([from, to]) => to - from > 0.8 && (from < -width / 2 + 0.3 || to > width / 2 - 0.3));
      if (end) butt(g, end[0] < -width / 2 + 0.3 ? end[0] + 0.3 : end[1] - 0.3, y, -fall(end[0]));
    }
  }
  // The beams of each floor are held to a brick wall by iron bars on its face.
  if (old && /:(brick|stone|rubble)/.test(g.wall) && !style.surround && !style.course && draw(g.seed, 903) < 0.65)
    for (let k = 1; k < record.floors; k++)
      for (let i = 0; i <= h.bays; i++) {
        const x = (i / h.bays - 0.5) * (width - 0.9),
          z = levels[k] - 0.05,
          out = -(insets[k] ?? 0) + 0.01;
        if (h.openings.some(o => Math.abs(o.x - x) < o.width / 2 + 0.12 && o.bottom < z + 0.35 && o.top > z - 0.35)) continue;
        g.box(x - 0.025, x + 0.025, out, out + 0.05, z - 0.3, z + 0.3, iron);
        g.box(x - 0.06, x + 0.06, out, out + 0.07, z - 0.05, z + 0.05, iron);
      }
}
