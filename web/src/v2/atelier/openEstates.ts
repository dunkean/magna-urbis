import { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { combine, polygon, rectangle } from './geometry';
import { habitat } from './habitat';
import { shape, type Footprint } from './planFootprint';
import type { Level, Part, Point, Shape } from './types';

const courts = new Set(['civic.stadium', 'civic.ballcourt', 'civic.stepwell', 'commerce.maidan']);
const sites = new Set([
  ...courts,
  'civic.arch',
  'civic.monument',
  'civic.moot-tree',
  'civic.war-pit',
  'craft.kiln',
  'craft.ropewalk',
  'lore.necropolis',
  'paddock',
  'worship.grove',
  'worship.huaca',
  'worship.precinct',
  'worship.pyramid-precinct',
  'worship.stupa',
  'worship.ushnu',
  'worship.wayside',
  'worship.ziggurat',
]);

/** sites.rs supplies sand, paving or water when the axial space between
 * opposite ranges is empty. Exclude the last rectangle from the worker
 * card only when it exactly fills the one courtyard. Keep it in the editor
 * and in the full coverage check. Never fill a user-drawn void. */
export function nativeCourt(role: string, map: Footprint): boolean {
  if (!courts.has(role) || map.bodies.length < 5 || map.land.length !== 1 || map.land[0].holes.length) return false;
  const centre = map.bodies.at(-1)!;
  if (centre.length !== 4 || !centre.every((p, i) => p.x === centre[(i + 1) % 4].x || p.y === centre[(i + 1) % 4].y)) return false;
  const rim = combine(map.bodies.slice(0, -1).map(shape), [], 'union');
  if (rim.length !== 1 || rim[0].holes.length !== 1) return false;
  const voids = [shape(rim[0].holes[0])],
    filled = [shape(centre)];
  return !combine(voids, filled, 'difference').length && !combine(filled, voids, 'difference').length;
}

/** All pieces are normal editable ground bodies on one plane. The native
 * site recipe equips each one in its own local frame, so the subdivisions
 * control the actual ranks of seats, workstations, trees and stairs. */
export function openEstate(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  if (!sites.has(role) || !(width >= 8 && depth >= 10)) return;
  const h = habitat(culture, wealth);
  const canopy = culture === 'elven';
  const rng = new Rng('estate/' + role + '/' + culture + '/' + seed);
  const ticket = (Math.imul(seed ^ (seed >>> 8), 0x9e3779b1) >>> 0) / 4294967296;
  const form = (Math.floor(ticket * 8) + new Rng(role + '/' + culture).int(0, 3)) % 4;
  const scale = 0.79 + h.wealth * 0.12 + rng.range(0, 0.085);
  const w = Math.round(width * scale * 2) / 2;
  const d = Math.round(depth * scale * 2) / 2;
  const mirror = rng.chance(0.5) ? -1 : 1;
  const at = (x: number, y: number): Point => ({ x: (x * w * mirror) / 100, y: (y * d) / 100 });
  const parts: Part[] = [];
  const add = (s: Shape) => parts.push({ ...part(s), roof: 'none' });
  const box = (l: number, t: number, r: number, b: number) => rectangle(at(l, t), at(r, b));
  const pad = (l: number, t: number, r: number, b: number) => add(box(l, t, r, b));
  const oval = (cx: number, cy: number, rx: number, ry: number) => {
    const n = canopy ? 12 : h.dry ? 8 : 10;
    add(
      polygon(
        Array.from({ length: n }, (_, i) => {
          const angle = ((i + 0.5) * 2 * Math.PI) / n;
          return at(cx + rx * Math.sin(angle), cy + ry * Math.cos(angle));
        }),
      ),
    );
  };
  const court = courts.has(role);
  if (court) {
    // All divisions are paired across the centre and no seam runs through
    // either axis. Rust finds the four nearest inner faces from the mean
    // of the range centres. Curved ends leave a straight inner boundary.
    const ball = role === 'civic.ballcourt',
      well = role === 'civic.stepwell',
      stadium = role === 'civic.stadium';
    const x = rng.int(ball ? 18 : well ? 16 : 24, ball ? 22 : well ? 21 : 31);
    const y = rng.int(well ? 20 : 28, well ? 25 : 35);
    // Keep each inner face uninterrupted. Splitting a stand halfway
    // through the court would make Rust stop the playing field at that seam.
    for (const sign of [-1, 1]) {
      pad(-x, sign * y, x, sign * 50);
      pad(sign * x, form ? -y : -50, sign * 50, form ? y : 50);
      if (!form) continue;
      for (const end of [-1, 1]) {
        const inner = form === 3 ? (x + 50) / 2 : x;
        if (form === 3) pad(sign * x, end * y, sign * inner, end * 50);
        if (form >= 2) {
          const corner = stadium || canopy ? 0.63 : 0.32;
          add(polygon([at(sign * inner, end * y), at(sign * 50, end * y), at(sign * 50, end * (50 - (50 - y) * corner)), at(sign * (50 - (50 - inner) * corner), end * 50), at(sign * inner, end * 50)]));
        } else pad(sign * x, end * y, sign * 50, end * 50);
      }
    }
    pad(-x, -y, x, y);
  } else if (role === 'craft.ropewalk') {
    // Parallel laying grounds need straight full-length runs for twisting.
    const count = 1 + form,
      slot = 96 / count;
    for (let i = 0; i < count; i++) {
      const x = -48 + i * slot;
      pad(x, -49 + (i % 2) * 9, x + slot - 4, 49 - (i % 2) * 3);
    }
  } else if (role === 'craft.kiln') {
    // The largest elongated work yard gets the log pile and workbench.
    // Separate firing pads keep the firemouth clear of the drying floor.
    pad(-48, 14, 48, 48);
    const count = form + 1;
    const positions =
      count === 1
        ? [[0, -17]]
        : count === 2
          ? [
              [-24, -18],
              [24, -18],
            ]
          : count === 3
            ? [
                [-31, -7],
                [0, -33],
                [31, -7],
              ]
            : [
                [-25, -33],
                [25, -33],
                [-25, -2],
                [25, -2],
              ];
    const rx = count === 1 ? 27 : 19;
    const ry = Math.min(count >= 3 ? 13 : 24, (rx * w) / d);
    for (const [x, y] of positions) oval(x, y, rx, ry);
  } else if (role === 'civic.arch') {
    // Piers flank the processional lane. A second transverse row deepens
    // the gateway without putting another pier across its threshold.
    const ranks = form === 0 ? [0] : form === 3 ? [-30, 0, 30] : [-20, 20];
    for (const y of ranks)
      for (const sign of [-1, 1]) {
        pad(sign * 17, y - 11, sign * 38, y + 11);
        if (form === 2) pad(sign * 40, y - 8, sign * 49, y + 8);
      }
  } else if (role === 'worship.grove') {
    // An actual altar clearing keeps the central native fitting on land.
    oval(0, 0, 14, 14);
    const count = 4 + form * 2;
    for (let i = 0; i < count; i++) {
      const angle = ((i + 0.5) * 2 * Math.PI) / count;
      const r = canopy ? rng.range(35, 40) : 38;
      oval(Math.sin(angle) * r, Math.cos(angle) * r, 9, 9);
    }
  } else if (role === 'worship.stupa') {
    // The principal drum alone carries the relic. Smaller bodies are the
    // gateway paths and paired pillars in MU's stupa recipe.
    oval(0, 0, 30, 30);
    pad(-15, 30, 15, 50);
    if (form >= 1) pad(-15, -50, 15, -30);
    if (form >= 2) pad(-50, -12, -30, 12);
    if (form === 3) pad(30, -12, 50, 12);
  } else if (['worship.ushnu', 'worship.ziggurat', 'worship.huaca', 'worship.pyramid-precinct'].includes(role)) {
    // Nested terrace footprints are disjoint rings, not overlapping slabs.
    // The atelier splits each ring into four real flights for sites.rs.
    const base = role === 'worship.pyramid-precinct' ? 3 : role === 'worship.ziggurat' ? 2 : 1;
    const count = base + form;
    let rim = box(-48, -48, 48, 48);
    const drift = role === 'worship.huaca' ? 9 : h.court ? 0 : rng.int(-4, 4);
    for (let i = 1; i <= count; i++) {
      const t = i / count,
        radius = 48 - 34 * t;
      const inset = box(-radius + t * drift, -radius - 6 * t, radius + t * drift, radius - 6 * t);
      add({ outer: rim.outer, holes: [inset.outer] });
      rim = inset;
    }
    add(rim);
  } else if (role === 'paddock' || role === 'lore.necropolis') {
    // Independent enclosures or burial fields, separated by access aisles.
    const cols = form === 0 ? 1 : form === 3 ? 3 : 2;
    const rows = form < 2 ? 1 : 2;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = (i * 100) / cols,
          y = (j * 100) / rows;
        pad(x - 47, y - 47, x - 53 + 100 / cols, y - 53 + 100 / rows);
      }
  } else {
    // A principal sanctuary, memorial, assembly tree or fighting ground,
    // with subsidiary courts placed off the central approach.
    const round = role === 'civic.moot-tree' || role === 'civic.war-pit' || canopy;
    const place = (x: number, y: number, a: number, b: number) => (round ? oval(x, y, a, b) : pad(x - a, y - b, x + a, y + b));
    if (!form) place(0, 0, 43, 47);
    else if (form === 1) {
      place(-16, 0, 30, 43);
      place(33, -19, 13, 23);
    } else {
      place(0, -19, 37, 27);
      for (const sign of [-1, 1]) place(sign * 31, 29, 15, 16);
      if (form === 3) place(0, 30, 10, 11);
    }
  }

  const ground = level(parts, 3);
  ground.windows = 'none';
  // Choose an actual edge on the approach, even between independent plots.
  const entrance = parts
    .flatMap(p =>
      p.outer.map((a, i) => {
        const b = p.outer[(i + 1) % p.outer.length];
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }),
    )
    .sort((a, b) => b.y - a.y + 0.2 * (Math.abs(a.x) - Math.abs(b.x)))[0];
  return { levels: [ground], entrance };
}
