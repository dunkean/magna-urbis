/** Compact programmes for ranges MU cannot plan. Keep the actual body outline,
 * ordering the rooms along its own axis from the approach to the far end. */
import { add, dist, dot, norm, perp, polygonCentroid, polygonContains, scale, sub } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { distToSeg, inscribed, obb } from '../../gen/geo/poly';
import type { FittingKind, RoomUse } from '../interiors/contract';
import { isSite, mainUse } from '../interiors/families';
import { recalculate, splitOutline, withoutOpenings } from './editGeometry';
import { area, valid } from './geometry';
import { clip, fits, shape, type Footprint } from './planFootprint';
import type { InteriorPlan, PlanStorey, Point } from './types';

type Recipe = InteriorPlan['recipe'];
type Programme = [RoomUse[], RoomUse[]];
const programmes: Partial<Record<Recipe, Programme>> = {
  house: [
    ['hall', 'kitchen', 'buttery'],
    ['chamber', 'chamber', 'closet'],
  ],
  farm: [
    ['hall', 'kitchen', 'stable'],
    ['chamber', 'loft'],
  ],
  mansion: [
    ['hall', 'parlour', 'kitchen', 'buttery'],
    ['host', 'chamber', 'servants'],
  ],
  shop: [
    ['shop', 'store', 'workshop'],
    ['chamber', 'servants'],
  ],
  inn: [
    ['hall', 'kitchen', 'buttery', 'host'],
    ['chamber', 'chamber', 'dormitory', 'closet'],
  ],
  lodging: [
    ['hall', 'kitchen', 'stable', 'store'],
    ['chamber', 'chamber', 'dormitory'],
  ],
  tavern: [
    ['hall', 'brewhouse', 'kitchen'],
    ['host', 'chamber'],
  ],
  craft: [
    ['workshop', 'store', 'shop'],
    ['chamber', 'servants'],
  ],
  works: [
    ['workshop', 'store'],
    ['store', 'workshop'],
  ],
  mill: [
    ['workshop', 'store'],
    ['store', 'chamber'],
  ],
  store: [['store', 'closet'], ['loft']],
  stable: [['stable', 'tack', 'store'], ['loft']],
  watch: [['hall'], ['tower']],
  fort: [
    ['hall', 'store', 'kitchen', 'dormitory'],
    ['dormitory', 'chamber', 'host'],
  ],
  barracks: [
    ['hall', 'dormitory', 'store', 'kitchen'],
    ['dormitory', 'chamber'],
  ],
  palace: [
    ['hall', 'parlour', 'kitchen', 'servants'],
    ['host', 'chamber', 'closet'],
  ],
  public: [
    ['hall', 'parlour', 'store'],
    ['parlour', 'chamber'],
  ],
  library: [
    ['hall', 'store', 'closet'],
    ['parlour', 'store'],
  ],
  hospital: [
    ['dormitory', 'parlour', 'kitchen', 'store'],
    ['dormitory', 'chamber'],
  ],
  school: [
    ['hall', 'parlour', 'cell'],
    ['cell', 'cell'],
  ],
  prison: [
    ['hall', 'cell', 'cell', 'cell'],
    ['cell', 'cell', 'cell'],
  ],
  theatre: [['hall', 'stage'], ['gallery']],
  church: [['hall', 'choir'], ['gallery']],
  monastery: [
    ['hall', 'choir'],
    ['dormitory', 'cell', 'cell'],
  ],
  mosque: [['hall', 'closet'], ['gallery']],
  temple: [['hall', 'closet'], ['gallery']],
  baths: [['hall', 'buttery', 'kitchen', 'workshop'], ['parlour']],
  market: [
    ['shop', 'shop', 'store'],
    ['store', 'closet'],
  ],
  office: [
    ['hall', 'parlour', 'closet'],
    ['hall', 'parlour'],
  ],
  habitat: [
    ['hall', 'chamber', 'kitchen'],
    ['chamber', 'chamber'],
  ],
  station: [['hall', 'store'], ['parlour']],
  kitchen: [['kitchen', 'buttery'], ['store']],
  power: [['workshop', 'store'], ['workshop']],
  growing: [['workshop', 'store'], ['workshop']],
  wash: [['workshop', 'store'], ['store']],
  gate: [['gateway'], ['hall']],
};

const articles: Partial<Record<Recipe, FittingKind>> = {
  mill: 'millstone',
  library: 'shelf',
  school: 'desk',
  temple: 'altar',
  mosque: 'rug',
  palace: 'throne',
  office: 'desk',
  theatre: 'bench',
  market: 'stall',
  baths: 'pool',
  growing: 'crop',
  power: 'furnace',
  waterTower: 'pool',
  wash: 'pool',
  vault: 'chest',
  tomb: 'grave',
  watch: 'rack',
  grove: 'tree',
  garden: 'tree',
  moot: 'tree',
  cemetery: 'grave',
  ruin: 'rubble',
  shrine: 'altar',
  monument: 'statue',
  arena: 'tier',
  basin: 'pool',
  well: 'pump',
  kiln: 'furnace',
  hay: 'hay',
  rack: 'rack',
  forum: 'stall',
  landing: 'pier',
  crossing: 'rail',
  fence: 'rail',
  ropewalk: 'rack',
  common: 'tree',
  arch: 'pier',
  trap: 'rack',
  charcoal: 'furnace',
  channel: 'pump',
  barrow: 'stone',
  apiary: 'barrel',
  steps: 'upperstep',
  terrace: 'pillar',
  pit: 'tier',
  cache: 'crates',
  stack: 'stone',
  salt: 'pool',
  platform: 'dais',
  tunnel: 'stone',
  plaza: 'font',
  stupa: 'pillar',
  ghat: 'upperstep',
  quarry: 'stone',
  stepwell: 'upperstep',
  pyre: 'logs',
  shipyard: 'logs',
  pen: 'trough',
};
const fittings: Partial<Record<RoomUse, FittingKind>> = {
  hall: 'table',
  parlour: 'table',
  kitchen: 'workbench',
  buttery: 'barrel',
  store: 'crates',
  shop: 'counter',
  workshop: 'workbench',
  host: 'bed',
  stable: 'hay',
  tack: 'rack',
  brewhouse: 'barrel',
  chamber: 'bed',
  dormitory: 'bed',
  cell: 'bed',
  servants: 'bed',
  loft: 'crates',
  closet: 'shelf',
  choir: 'altar',
  stage: 'stage',
  tower: 'rack',
};

/** A street workshop sells at its own counter. Keep the entrance, work
 * floor and stair together, with a single stockroom across the rear.
 * The outer roof ranges can step in or out without forcing corridors. */
export function compactWorkshop(map: Footprint, toward: Point, seed: number, yardStore: boolean): PlanStorey | undefined {
  if (map.land.length !== 1 || map.land[0].holes.length || map.bodies.length > 2 || map.programs.some(Boolean)) return;
  const land = map.land[0],
    gross = area(land);
  if (gross < 24 || gross > 160) return;
  const front = land.outer
    .map((a, i) => {
      const b = land.outer[(i + 1) % land.outer.length];
      return { a, b, distance: distToSeg(toward, a, b) };
    })
    .filter(w => dist(w.a, w.b) >= 1.5)
    .sort((a, b) => a.distance - b.distance)[0];
  if (!front) return;
  const axis = norm(sub(front.b, front.a)),
    normal = perp(axis);
  const depth = (p: Point) => dot(sub(p, front.a), normal);
  const back = land.outer.map(depth).reduce((a, b) => (Math.abs(a) > Math.abs(b) ? a : b));
  const plan: PlanStorey = { rooms: [], windows: [], doors: [], stairs: [], hearths: [] };
  const room = (outline: Point[], kind: 'hall' | 'store') => {
    const pole = inscribed(outline, [], 0.1, 1.6).c;
    const body = Math.max(
      0,
      map.bodies.findIndex(ring => polygonContains(ring, pole)),
    );
    plan.rooms.push({ body, outline, kind, area: 0, ...(kind === 'hall' && { purpose: 'openWorkshop' }) });
  };
  if (yardStore || gross < 38) room(land.outer, 'hall');
  else {
    const rng = new Rng('workshop/' + seed);
    const deepest = Math.max(0.65, Math.min(0.79, 1 - 2.4 / Math.abs(back)));
    for (const fraction of [rng.range(0.65, deepest), 0.72, 0.68, 0.8, 0.62]) {
      const at = add(front.a, scale(normal, back * fraction));
      const cut = splitOutline(land.outer, at, axis, toward);
      if (!cut || cut.some(r => !valid(shape(r)) || inscribed(r, [], 0.1, 1.3).r < 1.1)) continue;
      const [work, stock] = cut.sort((a, b) => area(shape(b)) - area(shape(a)));
      if (area(shape(stock)) < 8 || area(shape(stock)) > gross * 0.36 || !work.some(p => dist(p, front.a) < 1e-6) || !work.some(p => dist(p, front.b) < 1e-6)) continue;
      // In a broad rectangular shop a rear corner can hold all the
      // stock. The other side gives the work floor a second facade.
      const span = dist(front.a, front.b);
      if (span >= 7 && land.outer.length === 4 && Math.abs(gross - span * Math.abs(back)) < 1e-6 && rng.chance(0.55)) {
        const corner = splitOutline(stock, add(at, scale(axis, span * rng.range(0.44, 0.56))), normal, at);
        if (corner) {
          const bay = shape(corner[rng.int(0, 1)]);
          const rest = clip([land], [bay], 'difference');
          if (area(bay) >= 8 && valid(bay) && rest.length === 1 && !rest[0].holes.length && valid(rest[0]) && inscribed(bay.outer, [], 0.1, 1.3).r >= 1.1) {
            room(rest[0].outer, 'hall');
            room(bay.outer, 'store');
            break;
          }
        }
      }
      room(work, 'hall');
      room(stock, 'store');
      break;
    }
  }
  if (!fits(plan, map.land)) return;
  plan.rooms = recalculate(plan, withoutOpenings(plan));
  return plan;
}

function partition(outline: Point[], kinds: RoomUse[], toward: Point, seed: number) {
  const pieces = [outline];
  const rng = new Rng('partition/' + seed);
  const distance = (ring: Point[]) => dist(polygonCentroid(ring), toward);
  for (let j = 1; j < kinds.length; j++) {
    const ring = pieces.at(-1)!;
    const { c, u, hu, hv } = obb(ring);
    if (hu < 3 || hv < 1.4) break;
    const sign = dot(sub(toward, c), u) < 0 ? 1 : -1;
    const shift = Math.min(0.1, Math.max(0, (hu - 2.8) / (2 * hu)));
    const fraction = kinds[j] === 'choir' ? 0.72 : 0.5 + rng.range(-shift, shift);
    const at = add(c, scale(u, sign * hu * (2 * fraction - 1)));
    const cut = splitOutline(ring, at, perp(u), at);
    if (!cut || Math.abs(area(shape(cut[0])) + area(shape(cut[1])) - area(shape(ring))) > 1e-7 || cut.some(p => !valid(shape(p)) || area(shape(p)) < 7 || inscribed(p, [], 0.1, 1.2).r < 1.1)) break;
    pieces.splice(-1, 1, ...cut.sort((a, b) => distance(a) - distance(b)));
  }
  return pieces;
}

function furnish(s: PlanStorey, ring: Point[], kind: FittingKind, rows: boolean) {
  if ((s.furniture?.length ?? 0) >= 1024) return;
  const { c, r } = inscribed(ring, [], 0.15, 3);
  // obb's swapped axes may be collinear on a north-south range.
  const { u } = obb(ring);
  const v = perp(u);
  const space = r - (s.wall ?? 0.3) - 0.15;
  if (space < (kind === 'altar' ? 0.4 : 0.7)) return;
  const long = Math.min(kind === 'bed' ? 1 : 0.9, space * 0.8);
  const wide = Math.min(0.45, space * 0.45);
  const put = (x: number, y: number) => add(c, add(scale(u, x), scale(v, y)));
  const piece = (x: number, y: number, a: number, b: number) => {
    (s.furniture ??= []).push({ kind, outline: [put(x - a, y - b), put(x + a, y - b), put(x + a, y + b), put(x - a, y + b)] });
  };
  // Leave the central aisle clear. The corners of both banks must fit
  // inside the inscribed circle, including on an oblique or re-entrant wing.
  if (rows && space >= 2.5 && (s.furniture?.length ?? 0) <= 1012) {
    const half = kind === 'bed' ? 0.43 : 0.23;
    const reach = Math.min(kind === 'bed' ? 1 : 1.4, (space - 1.1) / 2);
    const extent = Math.sqrt(space ** 2 - (0.65 + 2 * reach) ** 2) - half;
    const count = Math.min(6, Math.floor((2 * extent) / (kind === 'bed' ? 1.7 : 1.25)) + 1);
    for (let j = 0; j < count; j++) {
      const x = count === 1 ? 0 : extent * ((2 * j) / (count - 1) - 1);
      for (const sign of [-1, 1]) piece(x, sign * (0.65 + reach), half, reach);
    }
  } else piece(0, 0, long, wide);
}

/** A site has no walls. Keep its equipment even for a bare layout, and
 * reuse the compact MU fittings on a rejected or empty native recipe. */
export function siteDetails(s: PlanStorey, recipe: Recipe) {
  if (!isSite(recipe) || !s.rooms.length || s.furniture?.length) return;
  const room = s.rooms.reduce((a, b) => (a.area > b.area ? a : b));
  const piece = articles[recipe] ?? 'stone';
  furnish(s, room.outline, piece, false);
  if (!s.furniture?.length) {
    const { c, r } = inscribed(room.outline, [], 0.02, 1);
    if (r > 0) {
      const a = r * 0.55;
      const outline = [
        [-a, -a],
        [a, -a],
        [a, a],
        [-a, a],
      ].map(([x, y]) => ({ x: c.x + x, y: c.y + y }));
      s.furniture = [{ kind: piece, outline }];
    }
  }
}

/** A wall walk or gate has a fixed purpose. An unmarked wing beside an
 * explicit nave needs partitions, not the continuation of an open church. */
export const dedicated = (map: Footprint, body: number, recipe: Recipe, level: number) => ['rampart', 'gate'].includes(map.programs[body] ?? '') || ((recipe === 'church' || recipe === 'monastery') && !map.programs[body] && (level > 0 || map.programs.includes('nave')));

export function programme(map: Footprint, recipe: Recipe, level: number, seed: number, toward: Point, include = map.bodies.map((_, i) => i), annex = false): PlanStorey {
  const s: PlanStorey = { rooms: [], windows: [], doors: [], hearths: [], stairs: [] };
  const open = isSite(recipe);
  const church = recipe === 'church' || recipe === 'monastery';
  if (open) s.wall = 0;
  else if (['fort', 'watch', 'gate', 'church', 'monastery', 'temple', 'prison'].includes(recipe)) s.wall = 0.5;
  const main = map.bodies.reduce((a, b, j) => (area(shape(b)) > area(shape(map.bodies[a])) ? j : a), 0);
  const hasChoir = map.programs.includes('choir');
  for (const body of include) {
    const ring = map.bodies[body];
    const hint = map.programs[body];
    const kinds = (): RoomUse[] => {
      if (open) return [mainUse(recipe)];
      if (hint === 'rampart') return ['passage'];
      // A fortified court relies on these junctions to distribute its
      // parapets. Keep the stair bay continuous through the upper donjon.
      if (recipe === 'fort' && map.programs.includes('keep') && (map.programs.includes('gate') || map.programs.includes('tower'))) {
        if (hint === 'keep') return ['hall'];
        if (!hint && level === 0) return ['hall'];
      }
      if (hint === 'gate') return [level ? 'hall' : 'gateway'];
      if (recipe === 'gate' && map.programs.includes('gate')) return [level ? 'tower' : 'hall'];
      if (hint === 'tower') return ['tower'];
      if (hint === 'porch') return ['porch'];
      if (hint === 'choir') return ['choir'];
      if (hint === 'nave' && (hasChoir || body !== main)) return ['hall'];
      if (church && !hint && (annex || body !== main || dedicated(map, body, recipe, level))) {
        if (level) return recipe === 'monastery' ? ['dormitory', 'cell', 'cell'] : ['chamber', 'chamber', 'closet'];
        return recipe === 'monastery' ? ['parlour', 'kitchen', 'cell'] : ['kitchen', 'chamber', 'closet'];
      }
      if (body !== main && !hint && recipe === 'fort') return level ? ['dormitory', 'chamber'] : ['store', 'kitchen'];
      return programmes[recipe]?.[level ? 1 : 0] ?? [mainUse(recipe)];
    };
    const uses = kinds();
    const cut = s.rooms.length + map.bodies.length + uses.length <= 256 ? partition(ring, uses, toward, seed + body) : [ring];
    cut.forEach((outline, j) => {
      const kind = uses[j];
      const shared = open || (church && (kind === 'hall' || kind === 'choir')) || recipe === 'theatre';
      s.rooms.push({ body, kind, outline, area: area(shape(outline)), ...(shared && { zone: 1 }) });
      let item = fittings[kind];
      if (church && kind === 'hall') item = hasChoir || body !== main || (uses[1] === 'choir' && cut.length > 1) ? 'bench' : 'altar';
      else if (church && kind === 'tower') item = level ? 'bell' : undefined;
      else if (recipe === 'fort' && kind === 'store') item = 'rack';
      else if (kind === mainUse(recipe) && articles[recipe]) item = articles[recipe];
      if (item) furnish(s, outline, item, kind === 'dormitory' || (church && item === 'bench'));
    });
  }
  s.rooms = recalculate(s, withoutOpenings(s));
  return s;
}
