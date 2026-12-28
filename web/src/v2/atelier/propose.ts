/** The atelier asks the same worker as MU's building window. The editable design owns
 * the number of storeys and their footprints, including empty ones. */
import { add, bbox, polygonCentroid, scale } from '../../gen/core/geom';
import { inscribed, obb } from '../../gen/geo/poly';
import type { FittingKind, InteriorCard, RoomUse } from '../interiors/contract';
import { familyOf, isSite, mainUse } from '../interiors/families';
import { interiorPlan } from '../interiors/plans';
import { area, combine } from './geometry';
import { clip, contained, fits, footprint, footprintOf, shape, type Footprint } from './planFootprint';
import { openings } from './planOpenings';
import { link, reserve } from './planStairs';
import { extension, joinExtension, losses } from './preserve';
import type { Design, InteriorPlan, PlanStorey, Point, Proposal } from './types';

const empty = (): PlanStorey => ({ rooms: [], windows: [], doors: [], hearths: [], stairs: [] });
type Request = { card: InteriorCard; index: number };
type Choice = { storey: PlanStorey; recipe: InteriorPlan['recipe']; fallback: number; faults: unknown[]; simplified?: string };

/** A single request for all floors expressible by MU's per-body height. An
 * upper wing with a new outline needs its own request. Give it a virtual ground
 * floor so the first real level gets the programme of an upper storey. */
function requests(d: Design, maps: Footprint[], site: boolean): Request[] {
  const keys = maps.map(m =>
    m.bodies.map(ring => {
      // A user may redraw the same wing from a different corner.
      const start = ring.reduce((j, p, k) => (p.x < ring[j].x || (p.x === ring[j].x && p.y < ring[j].y) ? k : j), 0);
      return JSON.stringify([...ring.slice(start), ...ring.slice(0, start)].map(p => [p.x, p.y]));
    }),
  );
  const out: Request[] = [];
  for (let start = 0; start < maps.length;) {
    let end = start + 1;
    while (!site && end < maps.length && keys[end].length && keys[end].every(key => keys[end - 1].includes(key))) end++;
    const pad = start && !site ? 1 : 0;
    const bodies = maps[start].bodies.map((outline, j) => {
      let floors = pad,
        eave = pad * d.levels[start].height;
      for (let k = start; k < end && keys[k].includes(keys[start][j]); k++) {
        floors++;
        eave += d.levels[k].height;
      }
      return { outline, floors, eave };
    });
    const card: InteriorCard = { id: `atelier/${d.culture}/${d.seed}/${start}`, role: d.role, culture: d.culture, bodies, entrance: d.entrance ?? maps[start].entrance ?? { x: 0, y: 0 }, neighbours: [] };
    for (let k = start; k < end; k++) out.push({ card, index: k - start + pad });
    start = end;
  }
  return out;
}

/** MU caps houses at three floors and great halls at four. Repeat the last
 * compatible upper floor beyond that, never a surplus attic. For a setback
 * whose shared plan is incompatible, request its own upper floor instead. */
function select(plan: InteriorPlan, index: number, map: Footprint, i: number): Choice | undefined {
  if (plan.fallback === 2) return;
  const last = Math.max(0, plan.storeys.length - (plan.attic ? 2 : 1));
  const source = Math.min(index, last);
  if (!plan.storeys[source]) return;
  // Worker results are cached and often reused for several storeys. Nothing in
  // a proposal or a later editor operation may mutate a cached plan.
  const storey = structuredClone(plan.storeys[source]);
  const inBounds = ({ outline }: { outline: Point[] }) => contained(outline, map.land);
  if (storey.grounds) storey.grounds = storey.grounds.filter(inBounds);
  if (!fits(storey, map.land)) return;
  if (storey.furniture) storey.furniture = storey.furniture.filter(inBounds);
  storey.hearths = storey.hearths.filter(inBounds);
  const faults = plan.faults.flatMap(fault => {
    if (fault && typeof fault === 'object' && 'storey' in fault) return fault.storey === source ? [{ ...fault, storey: i }] : [];
    return i ? [] : [fault];
  });
  // halls.rs and plain.rs normally return fallback=1 even on a complete,
  // furnished plan. Only the bare sites.rs shell lacks real room planning.
  const bare =
    plan.fallback === 1 && !!storey.wall && storey.wall <= 0.3 && !storey.furniture?.length && !storey.windows.length && !storey.stairs.length && !storey.hearths.length && storey.rooms.every(r => r.kind === mainUse(plan.recipe)) && storey.doors.every(d => d.rooms[1] === null);
  return { storey, recipe: plan.recipe, fallback: plan.fallback, faults, simplified: bare ? 'aménagement simplifié pour cette emprise.' : undefined };
}

/** Last resort for an unavailable worker or an incompatible cut. The rooms
 * keep the exact ranges. A spacious dwelling still gets a service room. */
function simple(map: Footprint, recipe: InteriorPlan['recipe'], i: number, seed: number, entrance: Point): Choice {
  const storey = empty();
  const site = isSite(recipe);
  const domestic = ['house', 'farm', 'mansion', 'inn', 'tavern', 'shop', 'lodging'].includes(recipe);
  if (site) storey.wall = 0;
  map.bodies.forEach((outer, body) => {
    const s = shape(outer);
    const { minX, minY, maxX, maxY } = bbox(outer);
    let rooms = [s];
    if (domestic && area(s) > 40 && outer.length <= 8 && Math.min(maxX - minX, maxY - minY) > 3) {
      const t = 0.55 + ((seed * 37 + body * 19) % 17) / 100;
      const wide = maxX - minX >= maxY - minY;
      const x = wide ? minX + t * (maxX - minX) : maxX;
      const y = wide ? maxY : minY + t * (maxY - minY);
      const slice = [
        shape([
          { x: minX, y: minY },
          { x, y: minY },
          { x, y },
          { x: minX, y },
        ]),
      ];
      const cut = [...clip([s], slice, 'intersection'), ...clip([s], slice, 'difference')];
      const distance = (p: Point) => Math.hypot(p.x - entrance.x, p.y - entrance.y);
      if (cut.length === 2 && cut.every(r => area(r) > 8)) rooms = cut.sort((a, b) => distance(polygonCentroid(a.outer)) - distance(polygonCentroid(b.outer)));
    }
    rooms.forEach((room, j) => {
      const outline = room.outer;
      const kind: RoomUse = domestic && i ? (j ? 'chamber' : 'landing') : j ? 'kitchen' : mainUse(recipe);
      storey.rooms.push({ kind, body, outline, area: area(room), ...(site && { zone: 1 }) });
      const { c, r } = inscribed(outline, [], 0.1, 2);
      if (r < 1.5 || kind === 'landing') return;
      const { u, v } = obb(outline);
      const item: FittingKind = site ? 'stone' : kind === 'chamber' || kind === 'dormitory' ? 'bed' : kind === 'shop' ? 'counter' : kind === 'store' ? 'crates' : kind === 'workshop' ? 'workbench' : kind === 'stable' ? 'hay' : 'table';
      const at = (a: number, b: number) => add(c, add(scale(u, a), scale(v, b)));
      (storey.furniture ??= []).push({ kind: item, outline: [at(-0.9, -0.45), at(0.9, -0.45), at(0.9, 0.45), at(-0.9, 0.45)] });
    });
  });
  return { storey, recipe, fallback: 1, faults: [], simplified: 'plan simplifié pour respecter le contour dessiné.' };
}

export async function propose(d: Design): Promise<Proposal> {
  const warnings: string[] = [];
  const recipe = familyOf(d.role),
    site = isSite(recipe);
  const saved = d.levels.map(l => l.fixed ?? l.layout);
  if (d.levels.every((l, i) => !l.extend && (saved[i] || !l.parts.length))) {
    const storeys = saved.map(s => (s ? structuredClone(s) : empty()));
    return { plan: { recipe, culture: d.culture, storeys, attic: false, fallback: 0, faults: [] }, warnings };
  }
  const maps = d.levels.map(footprint);
  const jobs = requests(d, maps, site);
  const cache = new Map<string, Promise<InteriorPlan>>();
  const solve = async ({ card, index }: Request, i: number, seed: number, map: Footprint): Promise<Choice | undefined> => {
    const key = `${card.id}/${seed}`;
    try {
      if (!cache.has(key)) cache.set(key, interiorPlan(card, seed));
      return select(await cache.get(key)!, index, map, i);
    } catch {
      return undefined;
    }
  };
  const generate = async (i: number, seed: number, map = maps[i], job = jobs[i]): Promise<Choice> => {
    const level = d.levels[i];
    // Imported coordinates can span kilometres. MU sizes rooms by metres and
    // tests their walls pairwise. Avoid unbounded subdivision on such cards.
    const buildingScale = (card: InteriorCard) =>
      site ||
      (card.bodies.reduce((sum, b) => sum + area(shape(b.outline)), 0) <= 8000 &&
        card.bodies.every(({ outline }) => {
          const { minX, maxX, minY, maxY } = bbox(outline);
          return Math.max(maxX - minX, maxY - minY) <= 300;
        }));
    if (buildingScale(job.card)) {
      const chosen = await solve(job, i, seed, map);
      if (chosen && !chosen.simplified) return chosen;
      if (chosen?.simplified) {
        const adjusted = simple(map, recipe, i, d.seed + seed, job.card.entrance);
        adjusted.storey.wall = chosen.storey.wall;
        adjusted.simplified = chosen.simplified;
        return adjusted;
      }
    }
    const card = { ...job.card, id: `${job.card.id}/upper/${i}`, bodies: map.bodies.map(outline => ({ outline, floors: 2, eave: 2 * level.height })) };
    if (job.index > 0 && buildingScale(card)) {
      const own = await solve({ card, index: 1 }, i, seed, map);
      if (own && !own.simplified) return own;
    }
    const choice = simple(map, recipe, i, d.seed + seed, job.card.entrance);
    if (!buildingScale(card)) choice.simplified = 'très grande emprise, aménagement simplifié.';
    return choice;
  };

  // The unvaried draw owns vertical circulation. Changing one seed can never
  // move a staircase, a partition or a piece of furniture on another level.
  const relink = new Set<number>();
  const needsBaseline = (i: number) => [i - 1, i + 1].some(j => !saved[j] && maps[j]?.land.length);
  const choices = await Promise.all(
    d.levels.map(async (level, i): Promise<Choice> => {
      const source = saved[i];
      if (!source && maps[i].land.length) return generate(i, needsBaseline(i) ? 0 : level.seed);
      const storey = source ? structuredClone(source) : empty();
      const kept = { storey, recipe, fallback: 0, faults: [] };
      if (!level.extend || !source) return kept;
      relink.add(i);
      relink.add(i + 1);
      // Generate the unoccupied wing as a separate card. Its virtual ground
      // floor gives it the correct programme even on a high setback.
      const wing = footprintOf(extension(storey, combine(level.extend, maps[i].land, 'intersection')));
      if (!wing.land.length) {
        joinExtension(storey);
        return kept;
      }
      const index = i && !site ? 1 : 0;
      const floors = index + 1;
      const card = { ...jobs[i].card, id: `${jobs[i].card.id}/wing/${i}`, bodies: wing.bodies.map(outline => ({ outline, floors, eave: floors * level.height })), entrance: wing.entrance! };
      const addition = await generate(i, level.seed, wing, { card, index });
      joinExtension(storey, addition.storey);
      return { ...addition, storey };
    }),
  );
  const storeys = choices.map(c => c.storey);
  link(storeys, d.levels, maps, warnings, relink);
  for (const [i, level] of d.levels.entries()) {
    const original = saved[i];
    if ((original && !level.extend) || !maps[i].land.length) {
      if (original) losses(original, storeys[i], i, warnings);
      continue;
    }
    if (level.seed && !original && needsBaseline(i)) {
      const changed = await generate(i, level.seed);
      changed.storey.stairs = [];
      for (const flight of storeys[i].stairs) reserve(changed.storey, flight);
      choices[i] = changed;
      storeys[i] = changed.storey;
    }
    if (choices[i].simplified) warnings.push(`Niveau ${i} — ${choices[i].simplified}`);
    openings(storeys[i], level, i, jobs[i].card.entrance, !!d.entrance, !!choices[i].simplified && !['vault', 'tomb'].includes(recipe), warnings);
    if (original) losses(original, storeys[i], i, warnings);
  }
  const plan: InteriorPlan = { recipe: choices.find(c => c.storey.rooms.length)?.recipe ?? recipe, culture: d.culture, storeys, attic: false, fallback: Math.max(0, ...choices.map(c => c.fallback)), faults: choices.flatMap(c => c.faults) };
  return { plan, warnings: [...new Set(warnings)] };
}
