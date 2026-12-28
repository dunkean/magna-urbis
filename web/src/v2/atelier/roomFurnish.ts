/** Room-local counterpart of interiors/src/furnish.rs for edited Atelier plans.
 * Keep MU's metric sizes, wall setbacks, front clearances and order of needs.
 * A seeded, bounded sample replaces the exhaustive wall scan on each redraw. */
import { add, bbox, dist, dot, norm, perp, polygonArea, polygonCentroid, polygonContains, scale, sub } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { isSimple, obb, segSegT } from '../../gen/geo/poly';
import { ARCH, OUTER_WALL, PARTITION, type FittingKind, type PlanFitting, type PlanStorey, type Point, type RoomUse } from '../interiors/contract';
import { FITTINGS } from '../interiors/furniture';
import { alongWall, wallsOf } from '../interiors/walls';

const sizes = {
  bed: [1.95, 0.95, 'lit'],
  bench: [1.5, 0.44, 'banc'],
  table: [1.65, 0.8, 'table'],
  desk: [1.35, 0.65, 'bureau'],
  stool: [0.4, 0.4, 'tabouret'],
  chest: [0.9, 0.5, 'coffre'],
  shelf: [1.35, 0.45, 'étagère'],
  crates: [1.1, 0.8, 'caisses'],
  barrel: [0.65, 0.65, 'tonneau'],
  rack: [1.5, 0.5, 'râtelier'],
  counter: [2, 0.65, 'comptoir'],
  workbench: [1.8, 0.75, 'établi'],
  stall: [1.65, 2.3, 'stalle'],
  hay: [1.2, 0.8, 'foin'],
  trough: [1.3, 0.6, 'auge'],
  fire: [1.3, 0.8, 'foyer'],
  furnace: [1.4, 1, 'four'],
  grave: [2.1, 1, 'tombe'],
  altar: [1.6, 0.8, 'autel'],
  pulpit: [0.9, 0.8, 'chaire'],
  niche: [0.8, 0.4, 'niche'],
  font: [0.85, 0.85, 'bénitier'],
  statue: [0.8, 0.8, 'statue'],
  throne: [1, 0.95, 'trône'],
  stage: [3, 1.65, 'estrade'],
  rug: [2, 1.4, 'tapis'],
  pool: [2.4, 1.6, 'bassin'],
  tree: [1.8, 1.8, 'arbre'],
} as const satisfies Partial<Record<FittingKind, readonly [number, number, string]>>;
type Kind = keyof typeof sizes;
interface Recipe {
  needs: Kind[];
  weights: Partial<Record<Kind, number>>;
  per: number;
}
const use = (needs: Kind[], weights: Recipe['weights'], per = 6): Recipe => ({ needs, weights, per });
const recipes: Record<RoomUse, Recipe> = {
  hall: use(['table', 'bench'], { table: 2, bench: 3, shelf: 2, chest: 2, stool: 1 }, 9),
  parlour: use(['table', 'stool'], { bench: 3, stool: 2, shelf: 2, chest: 1, rug: 1 }, 8),
  passage: use([], { chest: 2, bench: 1 }, 20),
  kitchen: use(['fire', 'table'], { shelf: 4, barrel: 3, workbench: 2, stool: 1 }),
  buttery: use(['barrel'], { barrel: 5, shelf: 3, table: 1 }, 3),
  store: use(['crates'], { crates: 4, shelf: 3, barrel: 3 }, 3.5),
  shop: use(['counter', 'shelf'], { shelf: 5, crates: 3, chest: 1, barrel: 1 }),
  workshop: use(['workbench'], { workbench: 3, shelf: 3, crates: 2, barrel: 1, stool: 1 }),
  host: use(['bed', 'chest'], { desk: 2, shelf: 3, stool: 2, rug: 1 }, 8),
  stable: use(['stall', 'trough'], { stall: 6, hay: 3, barrel: 1 }, 9),
  tack: use(['rack'], { shelf: 3, rack: 2, bench: 1, chest: 1 }),
  gateway: use([], { rack: 3, barrel: 1 }, 25),
  brewhouse: use(['fire', 'barrel'], { barrel: 5, table: 2, crates: 1 }, 4),
  privy: use(['bench'], {}, 10),
  landing: use([], { chest: 1 }, 18),
  gallery: use([], { bench: 3, statue: 2, chest: 1 }, 12),
  chamber: use(['bed'], { chest: 5, shelf: 2, desk: 2, stool: 1 }, 7),
  dormitory: use(['bed'], { bed: 8, chest: 2, stool: 1 }, 4.6),
  closet: use(['shelf'], { chest: 2, shelf: 3 }, 3),
  servants: use(['bed'], { bed: 4, chest: 3, stool: 1 }, 5),
  lumber: use(['crates'], { crates: 4, chest: 2, barrel: 1 }),
  loft: use(['crates'], { crates: 4, barrel: 1 }, 9),
  choir: use(['altar'], { pulpit: 2, bench: 3, statue: 1 }, 10),
  porch: use([], { bench: 2, statue: 1 }, 17),
  tower: use(['rack'], { chest: 3, barrel: 2, bench: 1 }, 8),
  stage: use(['stage'], { bench: 2, stool: 1 }, 14),
  cell: use(['bed'], { stool: 1 }, 12),
  court: use([], { tree: 2, bench: 3, trough: 1 }, 22),
  ground: use([], { tree: 3, bench: 1 }, 35),
};
const special = new Map<string, Recipe>([
  ['classroom', use(['desk', 'bench'], { desk: 5, bench: 4, shelf: 1 }, 4)],
  ['library', use(['shelf', 'desk'], { shelf: 6, desk: 2, stool: 2 }, 4)],
  ['burial', use(['grave'], { statue: 3, niche: 2, bench: 1 }, 18)],
  ['refectory', use(['table', 'bench'], { table: 4, bench: 5, barrel: 1 }, 5)],
  ['sanctuary', recipes.choir],
  ['nave', use(['bench'], { bench: 8, font: 1, statue: 1 }, 5)],
  ['sacristy', use(['chest', 'shelf'], { shelf: 3, table: 1, chest: 1 })],
  ['armoury', use(['rack'], { rack: 5, chest: 2, workbench: 1 }, 4)],
  ['guardroom', use(['rack', 'table'], { bench: 4, chest: 2, rack: 2, stool: 1 })],
  ['throne', use(['throne'], { statue: 3, bench: 3, rug: 1 }, 14)],
  ['office', use(['desk', 'stool'], { shelf: 3, chest: 1, desk: 2 })],
  ['infirmary', use(['bed', 'table'], { bed: 6, stool: 2, shelf: 1 }, 6)],
  ['archive', use(['shelf'], { shelf: 6, chest: 3, desk: 1 }, 3.5)],
  ['laboratory', use(['workbench', 'shelf'], { furnace: 1, desk: 1, shelf: 3, stool: 2 })],
  ['bath', use(['pool'], { bench: 4, barrel: 2, chest: 1 }, 8)],
  ['prayer', use(['rug'], { rug: 5, niche: 1 }, 6)],
  ['reception', use(['counter'], { bench: 4, desk: 2, chest: 1 }, 8)],
]);

const offset = (p: Point, u: Point, d: number) => add(p, scale(u, d));
function box(c: Point, u: Point, length: number, depth: number): Point[] {
  const x = scale(u, length / 2),
    y = scale(perp(u), depth / 2);
  return [sub(sub(c, x), y), sub(add(c, x), y), add(add(c, x), y), add(sub(c, x), y)];
}

type Bounds = ReturnType<typeof bbox>;
const intersects = (a: Bounds, b: Bounds) => a.maxX >= b.minX && b.maxX >= a.minX && a.maxY >= b.minY && b.maxY >= a.minY;
const obstacle = (ring: Point[]) => ({ ring, bounds: bbox(ring) });
type Obstacle = ReturnType<typeof obstacle>;
function crosses(a: Point[], b: Point[]): boolean {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segSegT(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  return false;
}
function hits(ring: Point[], list: Obstacle[]): boolean {
  const bounds = bbox(ring);
  return list.some(o => intersects(bounds, o.bounds) && (polygonContains(o.ring, ring[0]) || polygonContains(ring, o.ring[0]) || crosses(ring, o.ring)));
}

export function inRoom(s: PlanStorey, index: number, item: PlanFitting): boolean {
  return !!s.rooms[index] && polygonContains(s.rooms[index].outline, polygonCentroid(item.outline));
}

const thin = (kind: FittingKind) => kind === 'rug' || kind === 'sand' || kind === 'path';
function floorOf(s: PlanStorey, index: number, ignore?: PlanFitting) {
  const ring = s.rooms[index].outline,
    bounds = bbox(ring),
    wall = s.wall ?? OUTER_WALL,
    half = (s.partition ?? PARTITION) / 2;
  const fixed: Obstacle[] = [],
    access: Obstacle[] = [],
    windows: Obstacle[] = [],
    solids: Obstacle[] = [],
    mats: Obstacle[] = [],
    before: Obstacle[] = [],
    sides: { a: Point; u: Point; length: number; inset: number }[] = [];
  const keep = (list: Obstacle[], outline: Point[]) => {
    const o = obstacle(outline);
    if (intersects(o.bounds, bounds)) list.push(o);
  };
  // Avoid rebuilding distant wings. Keep touching neighbours so that shared
  // edges get exactly the partition or open zone shown by the renderer.
  const rooms = s.rooms.filter(r => intersects(bounds, bbox(r.outline)));
  for (const w of wallsOf({ ...s, rooms, doors: [], windows: [] })) {
    const c = alongWall(w, w.length / 2, w.outer ? w.thick / 2 : 0);
    keep(fixed, box(c, w.along, w.length, w.thick));
    for (const sign of w.outer ? [1] : [1, -1]) {
      if (!polygonContains(ring, alongWall(w, w.length / 2, sign * 0.03))) continue;
      const forward = dot(perp(w.along), w.inward) > 0;
      const reverse = forward !== sign > 0;
      sides.push({ a: reverse ? w.b : w.a, u: reverse ? scale(w.along, -1) : w.along, length: w.length, inset: w.outer ? w.thick : w.thick / 2 });
    }
  }
  const anchors: Point[] = [];
  for (const d of s.doors) {
    const leaf = d.width > ARCH ? 0.75 : Math.max(0.75, Math.min(0.95, d.width));
    const deep = leaf + (d.rooms[1] === null ? wall : half);
    keep(access, box(d.at, norm(d.along), d.width + 0.1, 2 * deep));
    if (d.rooms.includes(index)) anchors.push(d.at);
  }
  for (const w of s.windows) if (w.room === index) keep(windows, box(w.at, norm(w.along), w.width + 0.1, 2 * (wall + 0.5)));
  const axis = { x: 1, y: 0 };
  for (const stair of s.stairs) {
    keep(fixed, stair.outline);
    for (const p of [stair.foot, stair.head]) {
      keep(access, box(p, axis, 1, 1));
      if (polygonContains(ring, p)) anchors.push(p);
    }
  }
  for (const h of s.hearths) {
    keep(fixed, h.outline);
    keep(access, box(polygonCentroid(h.outline), axis, 1.8, 1.8));
  }
  for (const item of s.grounds ?? []) if (!thin(item.kind) && item.kind !== 'dais') keep(fixed, item.outline);
  const mark = (item: PlanFitting) => keep(thin(item.kind) ? mats : solids, item.outline);
  for (const item of s.furniture ?? []) if (item !== ignore) mark(item);

  // The full edges must fit, including across narrow re-entrant notches.
  const holds = (outline: Point[]) => polygonContains(ring, outline[0]) && !crosses(outline, ring) && !hits(outline, fixed);
  function clear({ kind, outline }: PlanFitting) {
    if (!holds(outline)) return false;
    if (thin(kind)) return !hits(outline, mats);
    if ((FITTINGS[kind].height > 1 || kind === 'fire') && hits(outline, windows)) return false;
    return !hits(outline, solids) && !hits(outline, access) && !hits(outline, before);
  }
  return { clear, mark, sides, before, anchors, standing: (outline: Point[]) => holds(outline) && !hits(outline, solids) };
}

export function canPlace(s: PlanStorey, index: number, item: PlanFitting, ignore?: PlanFitting): boolean {
  const { outline } = item;
  return !!s.rooms[index] && Math.abs(polygonArea(outline)) > 1e-5 && isSimple(outline) && floorOf(s, index, ignore).clear(item);
}

/** Leave direct routes between nearby entrances and stair landings in the
 * automatic draw. The editor can still choose a different route manually. */
function reserveRoutes({ anchors, before }: ReturnType<typeof floorOf>) {
  for (let i = 1; i < Math.min(anchors.length, 16); i++) {
    const a = anchors[i];
    let b = anchors[0];
    for (let j = 1; j < i; j++) if (dist(a, anchors[j]) < dist(a, b)) b = anchors[j];
    if (dist(a, b) > 0.1) before.push(obstacle(box(scale(add(a, b), 0.5), norm(sub(b, a)), dist(a, b), 0.8)));
  }
}

function weighted(rng: Rng, choices: [Kind, number][]): Kind {
  let draw = rng.float() * choices.reduce((sum, [, w]) => sum + w, 0);
  for (const [kind, weight] of choices) if ((draw -= weight) <= 0) return kind;
  return choices[0][0];
}

/** Remove one random non-essential fitting, leaving the last item of each
 * required type and all manually pinned items in place. */
export function lightenRoom(s: PlanStorey, index: number, seed: number): boolean {
  const room = s.rooms[index];
  const recipe = special.get(room.purpose ?? '') ?? recipes[room.kind];
  const local = (s.furniture ?? []).filter(f => inRoom(s, index, f));
  const required = new Set<PlanFitting>();
  for (const kind of recipe.needs) {
    const first = local.find(f => f.kind === kind && f.pinned) ?? local.find(f => f.kind === kind);
    if (first) required.add(first);
  }
  const candidates = local.filter(f => !f.pinned && !required.has(f) && Object.hasOwn(sizes, f.kind));
  if (!candidates.length) return false;
  const rng = new Rng('lighten/' + seed + '/' + index + '/' + local.length);
  const item = candidates[rng.int(0, candidates.length - 1)];
  s.furniture = s.furniture!.filter(f => f !== item);
  return true;
}

export function furnishRoom(s: PlanStorey, index: number, seed: number): string[] {
  const room = s.rooms[index];
  if (!room || room.outline.length < 3) return ['Pièce introuvable.'];
  const recipe = special.get(room.purpose ?? '') ?? recipes[room.kind];
  const rng = new Rng(['furnish', seed, room.purpose ?? room.kind].join('/'));
  const furniture = (s.furniture ?? []).filter(item => item.pinned || !inRoom(s, index, item));
  const local = furniture.filter(item => inRoom(s, index, item));
  const has = (kind: Kind) => local.some(item => item.kind === kind);
  const area = Math.min(room.area, Math.abs(polygonArea(room.outline)));
  let filled = local.reduce((total, item) => total + (thin(item.kind) ? 0 : Math.abs(polygonArea(item.outline))), 0);
  const floor = floorOf({ ...s, furniture }, index);
  reserveRoutes(floor);
  const frame = obb(room.outline),
    windows = s.windows.filter(w => w.room === index).map(w => w.at),
    fires = s.hearths.map(h => polygonCentroid(h.outline)).filter(c => polygonContains(room.outline, c)),
    nearest = (c: Point, points: Point[], cap: number) => points.reduce((d, p) => Math.min(d, dist(c, p)), cap);
  const warnings: string[] = [];
  const single = new Set<Kind>(['fire', 'furnace', 'pulpit', 'font', 'throne', 'stage', 'altar', 'pool', 'counter']);
  function place(kind: Kind, required: boolean): boolean {
    if (furniture.length >= 1024) return false;
    const [long, deep] = sizes[kind];
    const central = kind === 'table' || kind === 'pool' || kind === 'rug' || kind === 'tree';
    const light = kind === 'desk' || kind === 'workbench';
    const companion = kind === 'chest' ? 'bed' : kind === 'bench' || kind === 'stool' ? (has('table') ? 'table' : 'desk') : undefined;
    const nearby = local.filter(x => x.kind === companion).map(x => polygonCentroid(x.outline));
    // Try the usual size first, then a smaller version of a missing essential.
    for (const factor of required ? [1, kind === 'bed' ? 0.93 : 0.78] : [1]) {
      const length = long * factor,
        depth = deep * factor;
      if (!thin(kind) && filled + length * depth > area * (required ? 0.55 : 0.4)) continue;
      let best: { item: PlanFitting; space?: Point[]; score: number } | undefined;
      const tryAt = (c: Point, u: Point, width: number, d: number, score: number) => {
        score += rng.float() + 0.25 * nearest(c, floor.anchors, 4);
        if (light) score -= nearest(c, windows, 4);
        if (nearby.length) score -= 1.4 * nearest(c, nearby, 5);
        if (kind === 'bench' && !nearby.length) score -= Math.abs(nearest(c, fires, 4) - 1.5);
        if (best && score <= best.score) return;
        const item = { kind, outline: box(c, u, width, d) };
        if (!floor.clear(item)) return;
        const gap = kind === 'bed' || kind === 'stall' ? 0.45 : 0.55;
        const space = thin(kind) ? undefined : box(offset(c, perp(u), (d + gap) / 2), u, width - 0.1, gap);
        if (space && !floor.standing(space)) return;
        best = { item, score, space };
      };
      // Place seats beside the actual table or desk, including a pinned one.
      if (companion === 'desk' || companion === 'table') {
        for (const table of local.filter(x => x.kind === companion).slice(-3)) {
          const c = polygonCentroid(table.outline),
            axis = norm(sub(table.outline[1], table.outline[0])),
            radius = Math.max(...table.outline.map(p => Math.abs(dot(sub(p, c), perp(axis)))));
          for (const side of [-1, 1]) {
            const u = scale(axis, side);
            tryAt(offset(c, perp(u), radius + depth / 2 + 0.12), u, length, depth, 4);
          }
        }
      }
      const sides = floor.sides.filter(w => w.length >= Math.min(length, depth) + 0.2);
      const start = rng.int(0, Math.max(0, sides.length - 1));
      for (let k = 0; sides.length && k < (required ? 20 : 12); k++) {
        const { a, u, inset, length: span } = sides[(start + k) % sides.length],
          swap = kind === 'bed' && (k >= 10 || (room.kind === 'dormitory' && k < 5)),
          width = swap ? depth : length,
          d = swap ? length : depth,
          margin = width / 2 + Math.min((s.wall ?? OUTER_WALL) + 0.05, (span - width) / 2);
        if (width >= span) continue;
        const t = k < sides.length ? (rng.chance(0.5) ? margin : span - margin) : rng.range(margin, span - margin);
        const c = offset(offset(a, u, t), perp(u), inset + d / 2 + 0.04);
        const centralWall = kind === 'altar' || kind === 'throne' || kind === 'stage';
        const preference = centralWall ? -Math.abs(t - span / 2) : -0.3 * Math.min(t, span - t, 3);
        tryAt(c, u, width, d, central ? -2 : preference);
      }
      // A room made of short chords may have no usable straight wall.
      if (central || !best || room.purpose === 'nave' || room.purpose === 'classroom') {
        const v = perp(frame.u);
        for (let k = 0; k < (required ? 18 : 8); k++) {
          const x = k < 2 ? 0 : rng.range(-frame.hu, frame.hu) * 0.83;
          const y = k < 2 ? 0 : rng.range(-frame.hv, frame.hv) * 0.83;
          const c = offset(offset(frame.c, frame.u, x), v, y);
          tryAt(c, k % 2 ? v : frame.u, length, depth, central ? 1 - dist(c, frame.c) / frame.hu : 0);
        }
      }
      if (!best) continue;
      furniture.push(best.item);
      local.push(best.item);
      floor.mark(best.item);
      // A seat can occupy the working side of a desk or table.
      if (best.space && kind !== 'table' && kind !== 'desk') floor.before.push(obstacle(best.space));
      if (!thin(kind)) filled += length * depth;
      return true;
    }
    return false;
  }
  for (const kind of recipe.needs) {
    if (has(kind) || (kind === 'fire' && fires.length)) continue;
    if (!place(kind, true)) warnings.push('Pièce ' + (index + 1) + ' — place insuffisante pour le mobilier requis (' + sizes[kind][2] + ').');
  }
  let choices = Object.entries(recipe.weights) as [Kind, number][];
  const communal = room.purpose === 'refectory' || room.purpose === 'classroom' || room.purpose === 'library' || room.kind === 'dormitory';
  const count = Math.min(communal ? 36 : 16, Math.floor(area / recipe.per + rng.float())) - local.length;
  for (let n = 0; n < count && choices.length && furniture.length < 1024; n++) {
    const kind = weighted(rng, choices);
    const placed = !(single.has(kind) && has(kind)) && place(kind, false);
    if (!placed || single.has(kind)) choices = choices.filter(([k]) => k !== kind);
  }
  if (s.furniture || furniture.length) s.furniture = furniture;
  return warnings;
}
