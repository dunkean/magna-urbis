import { t } from './catalogue';
import { levelNote } from './levelNotes';
import { funeraryPlan } from '../interiors/funerary';
import { courtRole, plantPlots } from './sitePlots';
import { highRiseFloors } from './highRise';
import { ruralFloors } from './ruralEstates';
import { serviceFloors } from './serviceEstates';
import { nativeCourt } from './openEstates';
import { treeStoreys } from './treeHabitat';
import { isSpire } from './arcane';
/** The atelier asks the same worker as MU's building window. The editable design owns
 * the number of storeys and their footprints, including empty ones. */
import { bbox, polygonCentroid, polygonContains } from '../../gen/core/geom';
import type { InteriorCard } from '../interiors/contract';
import { familyOf, isSite, mainUse } from '../interiors/families';
import { interiorPlan } from '../interiors/plans';
import { area, combine, valid } from './geometry';
import { clip, size, contained, fits, floorLand, lacksSupport, footprint, footprintOf, shape, type Footprint } from './planFootprint';
import { annexKind, detached } from './annex';
import { academicLayout } from './academicLayout';
import { reserveJunctions } from './planCirculation';
import { accessGraph, accessIssues, circulationRoom } from './accessGraph';
import { sleeping } from './roomRoles';
import { connect, openings, incoming, finishWindows, lightRooms, limitNewWindows } from './planOpenings';
import { compactWorkshop, dedicated, programme, siteDetails } from './planProgramme';
import { habitat, indoorSanitation, reuseUpperServices, upperSanitation } from './habitat';
import { settleHome } from './homeUses';
import { assignProgramme } from './programmeEngine';
import { furnishRooms } from './roomFurnish';
import { link, reserve, sameFlight } from './planStairs';
import { extension, joinExtension, losses } from './preserve';
import type { AnnexUse, Design, InteriorPlan, PlanStorey, Point, Proposal } from './types';

const empty = (): PlanStorey => ({ rooms: [], windows: [], doors: [], hearths: [], stairs: [] });
type Request = { card: InteriorCard; index: number; bodyIds?: number[] };
type Choice = { storey: PlanStorey; recipe: InteriorPlan['recipe']; fallback: number; faults: unknown[]; simplified?: string; galleries?: boolean };

/** A single request for all floors expressible by MU's per-body height. An
 * upper wing with a new outline needs its own request. Give it a virtual ground
 * floor so the first real level gets the programme of an upper storey. */
function requests(d: Design, maps: Footprint[], site: boolean): Request[] {
  const recipe = familyOf(d.role);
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
    const bodies = maps[start].bodies
      .map((outline, j) => {
        let floors = pad,
          eave = pad * d.levels[start].height;
        for (let k = start; k < end && keys[k].includes(keys[start][j]); k++) {
          floors++;
          eave += d.levels[k].height + maps[k].heights[keys[k].indexOf(keys[start][j])];
        }
        return { outline, floors, eave };
      })
      .filter((_, j) => !dedicated(maps[start], j, recipe, start));
    const card: InteriorCard = { id: `atelier/${d.culture}/${d.seed}/${start}`, role: d.role, culture: d.culture, bodies, entrance: d.entrance ?? maps[start].entrance ?? { x: 0, y: 0 }, neighbours: [] };
    const planned = keys[start].filter((_, j) => !dedicated(maps[start], j, recipe, start));
    for (let k = start; k < end; k++) out.push({ card, index: k - start + pad, bodyIds: planned.map(key => keys[k].indexOf(key)) });
    start = end;
  }
  return out;
}

/** Storage below street level has its own area budget and never consumes
 * a house or institution's above-ground rooms. Fit the actual MU furniture
 * after openings and stairwells are known, respecting any existing wing. */
function furnishCellar(d: Design, s: PlanStorey, i: number, keep: number, warnings: string[], bare: boolean) {
  const floor = i - (d.basements ?? 0);
  const family = familyOf(d.role);
  const rooms: number[] = [];
  for (const [j, room] of s.rooms.entries()) {
    if (j < keep || circulationRoom(room)) continue;
    const landing = s.stairs.some(f => polygonContains(room.outline, f.foot) || polygonContains(room.outline, f.head));
    if (landing && (bare || s.rooms.some(r => r !== room && r.body === room.body))) {
      room.kind = 'landing';
      continue;
    }
    room.kind = 'store';
    if (['church', 'monastery', 'tomb'].includes(family)) room.purpose = 'burial';
    else if (['fort', 'barracks', 'watch', 'gate'].includes(family) && !rooms.length) room.purpose = 'armoury';
    else if (['library', 'office', 'school', 'public'].includes(family) && !rooms.length) room.purpose = 'archive';
    else if (['tavern', 'inn', 'kitchen', 'farm', 'house'].includes(family) && rooms.length % 2 === 0) room.kind = 'buttery';
    rooms.push(j);
  }
  if (!bare) for (const note of furnishRooms(s, rooms, d.seed + d.levels[i].seed - floor, d.role, family)) warnings.push(levelNote(floor, note));
}

/** MU caps houses at three floors and great halls at four. Repeat the last
 * compatible upper floor beyond that, never a surplus attic. For a setback
 * whose shared plan is incompatible, request its own upper floor instead. */
function select(plan: InteriorPlan, index: number, map: Footprint, i: number, toward: Point, seed: number, bodyIds?: number[]): Choice | undefined {
  if (plan.fallback === 2) return;
  const last = Math.max(0, plan.storeys.length - (plan.attic ? 2 : 1));
  const source = Math.min(index, last);
  if (!plan.storeys[source] || (index && !source && plan.fallback === 1)) return;
  // Worker results are cached and often reused for several storeys. Nothing in
  // a proposal or a later editor operation may mutate a cached plan.
  const storey = structuredClone(plan.storeys[source]);
  if (bodyIds)
    for (const room of storey.rooms) {
      const current = bodyIds[room.body];
      if (current !== undefined && current >= 0) room.body = current;
    }
  // A separate gate block already owns the carriageway. The two flanking
  // lodges from MU's gate recipe are guard rooms, including on upper floors.
  if (map.programs.includes('gate'))
    for (const room of storey.rooms) {
      if (room.kind === 'gateway') room.kind = 'hall';
    }
  const inBounds = ({ outline }: { outline: Point[] }) => valid(shape(outline)) && contained(outline, map.land);
  if (storey.grounds) storey.grounds = storey.grounds.filter(inBounds);
  if (!storey.rooms.length || storey.rooms.some(r => !valid(shape(r.outline)))) return;
  // Match the editor's saved-layout limits. A very large hall can otherwise
  // be shown once and become impossible to reopen or edit on the next gesture.
  if (storey.rooms.length > 256 || storey.rooms.reduce((n, r) => n + r.outline.length, 0) > 4096 || (storey.furniture?.length ?? 0) > 1024 || storey.windows.length > 1024 || storey.doors.length > 512) return;
  storey.stairs = storey.stairs.filter(inBounds);
  // halls.rs and plain.rs normally return fallback=1 even on a complete,
  // furnished plan. Only the bare sites.rs shell lacks real room planning.
  const bare =
    plan.fallback === 1 && !!storey.wall && storey.wall <= 0.3 && !storey.furniture?.length && !storey.windows.length && !storey.stairs.length && !storey.hearths.length && storey.rooms.every(r => r.kind === mainUse(plan.recipe)) && storey.doors.every(d => d.rooms[1] === null);
  if (bare) return;
  // Halls can omit a narrow wing or a tower whose stairs did not fit. Retain
  // the complete furnished ranges, adding only wholly unplanned bodies. An
  // overrun, overlap, partial room or bridge across a courtyard still fails.
  let partial = false;
  if (!fits(storey, map.land)) {
    const covered = [...storey.rooms, ...(storey.grounds ?? [])].map(r => shape(r.outline));
    const missing = map.bodies.flatMap((ring, j) => (size(clip([shape(ring)], covered, 'intersection')) < 1e-7 ? [j] : []));
    if (!missing.length) return;
    partial = missing.some(j => !dedicated(map, j, plan.recipe, i));
    joinExtension(storey, programme(map, plan.recipe, i, seed, toward, missing));
    if (!fits(storey, map.land)) return;
  }
  if (storey.furniture) storey.furniture = storey.furniture.filter(inBounds);
  storey.hearths = storey.hearths.filter(inBounds);
  const faults = plan.faults.flatMap(fault => {
    if (fault && typeof fault === 'object' && 'storey' in fault) return fault.storey === source ? [{ ...fault, storey: i }] : [];
    return i ? [] : [fault];
  });
  return { storey, recipe: plan.recipe, fallback: plan.fallback, faults, simplified: partial ? t('aménagement simplifié des seules ailes absentes du plan MU.', 'simplified rooms in the wings missing from the MU plan.') : undefined };
}

/** Recheck access after loading and manual edits as well as generation.
 * A connected overhang is legitimate. Flag an entire isolated mass only
 * when there is no bearing surface anywhere beneath it. */
function checkAccess(d: Design, plan: InteriorPlan, warnings: string[], maps?: Footprint[]) {
  const ground = d.basements ?? 0;
  const floors = accessGraph(plan.storeys, ground);
  const land = maps?.map(m => m.land) ?? d.levels.map(l => (l.parts.length > 1 ? floorLand(l.parts) : l.parts));
  for (const [i, nodes] of floors.entries()) {
    if (plan.storeys[i].wall === 0) continue;
    const floor = i - ground;
    const blocked = nodes.filter(n => !n.reachable);
    if (blocked.length) warnings.push(levelNote(floor, t(`${blocked.length} pièce${blocked.length === 1 ? '' : 's'} sans accès depuis la rue.`, `${blocked.length} room${blocked.length === 1 ? '' : 's'} without access from the street.`)));
    if (floor > 0) {
      // A shared stair already proves overlap. Some wings can be reached
      // via a bridge one floor higher, so connectivity alone isn't enough.
      const lower = land[i - 1];
      const heads = plan.storeys[i].stairs.filter(f => plan.storeys[i - 1].stairs.some(t => sameFlight(f, t))).map(f => f.head);
      if (lacksSupport(land[i], lower, heads)) {
        warnings.push(levelNote(floor, t('volume sans appui sur le niveau inférieur.', 'a volume has no support on the floor below.')));
      }
    }
    if (plan.storeys[i].checkedAccess) {
      const issues = accessIssues(nodes);
      const via = [...issues.disconnected, ...issues.indirect].filter(n => n.reachable);
      if (via.length) warnings.push(levelNote(floor, t(`${via.length} accès à reprendre. Reliez la pièce à une circulation ou à la cour.`, `${via.length} access route${via.length === 1 ? '' : 's'} to correct. Connect the room to a passage or the courtyard.`)));
      continue;
    }
    if (plan.recipe !== 'school') continue;
    const issues = accessIssues(nodes);
    if (issues.disconnected.length) warnings.push(levelNote(floor, t(`${issues.disconnected.length} circulation(s) sans trajet public depuis l’entrée.`, `${issues.disconnected.length} passage(s) without a public route from the entrance.`)));
    if (issues.privateStairs.length) warnings.push(levelNote(floor, t('escalier accessible par une pièce.', 'a stair is reached through a room.')));
    if (issues.indirect.length && nodes.some(n => n.room.kind === 'passage')) warnings.push(levelNote(floor, t(`${issues.indirect.length} pièce(s) en enfilade.`, `${issues.indirect.length} room(s) reached through another room.`)));
  }
  return floors;
}

export async function propose(d: Design, bare = false, catalogue = false, yard: AnnexUse[] = []): Promise<Proposal> {
  return (await proposeWithAccess(d, bare, catalogue, undefined, yard)).proposal;
}

/** Reuse the envelope and the final access check within a single draw.
 * The graph is cyclic and must stay outside the serializable proposal. */
export async function proposeWithAccess(d: Design, bare: boolean, catalogue: boolean, envelope?: Footprint[], yard: AnnexUse[] = []): Promise<{ proposal: Proposal; graph: ReturnType<typeof accessGraph> }> {
  const dead = d.culture === 'necropolis';
  const result = await generatePlan(d, bare || dead, catalogue, envelope, yard);
  if (dead) result.proposal.plan = funeraryPlan(result.proposal.plan);
  return result;
}

async function generatePlan(d: Design, bare: boolean, catalogue: boolean, envelope: Footprint[] | undefined, yard: AnnexUse[]) {
  const warnings: string[] = [];
  const reduced: string[] = [];
  const ground = d.basements ?? 0;
  const indoor = indoorSanitation(d.culture);
  const upstairs = upperSanitation(d.culture);
  const recipe = familyOf(d.role),
    site = isSite(recipe);
  // A home keeps the rooms, landings and stairs of its planner. Service
  // galleries are for schools, inns and other institutions.
  const home = recipe === 'house';
  const saved = d.levels.map(l => l.fixed ?? l.layout);
  if (d.levels.every((l, i) => !l.extend && (saved[i] || !l.parts.length))) {
    const storeys = saved.map(s => (s ? structuredClone(s) : empty()));
    const plan: InteriorPlan = { recipe, culture: d.culture, storeys, attic: false, fallback: 0, faults: [], ...(ground ? { ground } : {}) };
    const graph = checkAccess(d, plan, warnings, envelope);
    return { proposal: { plan, warnings, reduced }, graph };
  }
  // Replay authored outbuildings as extensions. Their use is explicit and
  // their threshold faces the yard, so they must not be partitioned as a
  // second copy of the principal building by a multi-body MU recipe.
  if (catalogue && !saved[ground] && d.levels[ground].parts.some(p => p.annexUse)) {
    const base = d.levels[ground];
    const land = (envelope?.[ground] ?? footprint(base)).land;
    const annexes = base.parts.filter(p => p.annexUse && detached(p, land) && ![ground - 1, ground + 1].some(j => d.levels[j] && size(clip([p], d.levels[j].parts, 'intersection')) > 0));
    if (annexes.length && annexes.length < base.parts.length) {
      const levels = [...d.levels];
      levels[ground] = { ...base, parts: base.parts.filter(p => !annexes.includes(p)) };
      const core = await propose(
        { ...d, levels },
        true,
        true,
        annexes.map(p => p.annexUse!),
      );
      const { openYard } = await import('./joinAccess');
      const target = bbox(annexes.flatMap(p => p.outer));
      openYard(core.plan.storeys[ground], { x: (target.minX + target.maxX) / 2, y: (target.minY + target.maxY) / 2 });
      const full = d.levels.map((l, i) => ({ ...l, layout: core.plan.storeys[i], extend: i === ground ? annexes : undefined }));
      const extended = await proposeWithAccess({ ...d, levels: full }, true, false, envelope);
      extended.proposal.warnings.push(...core.reduced);
      extended.proposal.reduced.push(...core.reduced);
      return extended;
    }
  }
  const maps = envelope ?? d.levels.map(footprint);
  const dedicatedPlan = catalogue && bare ? (highRiseFloors(d) ?? ruralFloors(d) ?? serviceFloors(d)) : undefined;
  const composed = dedicatedPlan ?? (catalogue && bare ? treeStoreys(d, isSpire(d.role)) : undefined);
  // Keep the worker's floor numbers, body heights and draw keys identical
  // above street level, regardless of partial or successive excavations.
  const jobs: Request[] = maps
    .slice(0, ground)
    .map((map, i) => ({
      index: 0,
      card: { id: `atelier/${d.culture}/${d.seed}/${i - ground}`, role: 'storage', culture: d.culture, bodies: map.bodies.map(outline => ({ outline, floors: 1, eave: d.levels[i].height })), entrance: map.entrance ?? { x: 0, y: 0 }, neighbours: [] },
    }));
  jobs.push(...requests({ ...d, levels: d.levels.slice(ground) }, maps.slice(ground), site));
  // A central yard is real ground in the editor. MU builds its sand,
  // paving or pool from the encircling bodies rather than a fifth stand.
  const surface = jobs[ground];
  if (site && catalogue && surface.card.bodies.length === maps[ground].bodies.length && nativeCourt(courtRole(d.role), maps[ground])) {
    surface.card = { ...surface.card, bodies: surface.card.bodies.slice(0, -1) };
  }
  const cache = new Map<string, Promise<InteriorPlan>>();
  const solve = async ({ card, index, bodyIds }: Request, i: number, seed: number, map: Footprint): Promise<Choice | undefined> => {
    if (!card.bodies.length) return;
    const key = `${card.id}/${seed}`;
    if (!cache.has(key)) cache.set(key, interiorPlan(card, seed));
    const plan = await cache.get(key)!;
    try {
      return select(plan, index, map, i - ground, card.entrance, d.seed + seed, bodyIds);
    } catch {
      // Polygon clipping can reject a self-touching wing. The caller then
      // divides the drawn outline itself. A failed planner is an error.
      return undefined;
    }
  };
  const generate = async (i: number, seed: number, map = maps[i], job = jobs[i]): Promise<Choice> => {
    const level = d.levels[i];
    const floor = i - ground;
    if (composed) return { storey: structuredClone(composed[i]), recipe, fallback: 0, faults: [], galleries: true };
    // Imported coordinates can span kilometres. MU sizes rooms by metres and
    // tests their walls pairwise. Avoid unbounded subdivision on such cards.
    const buildingScale = (card: InteriorCard) =>
      (site && floor >= 0) ||
      (card.bodies.reduce((sum, b) => sum + area(shape(b.outline)), 0) <= 8000 &&
        card.bodies.every(({ outline }) => {
          const { minX, maxX, minY, maxY } = bbox(outline);
          return Math.max(maxX - minX, maxY - minY) <= 300;
        }));
    const production = bare && catalogue && (recipe === 'craft' || recipe === 'works');
    const galleries = (): Choice | undefined => {
      // When a stack tapers to its last bay, retain the court-facing
      // landing axis of the galleries below, even for one room upstairs.
      const setback = bare && catalogue && floor > 0 && map === maps[i] && map.bodies.length === 1 && maps[i - 1].bodies.length > 1;
      if (!buildingScale(job.card) || (!setback && size(map.land) < (production || (bare && floor !== 0) ? 45 : 85))) return;
      try {
        const above = bare && catalogue && floor >= 0 && map === maps[i] ? maps[i + 1] : undefined;
        const storey = academicLayout(map, floor, job.card.entrance, d.seed + seed, maps[ground], undefined, above, production);
        if (storey) return { storey, recipe, fallback: 0, faults: [], galleries: true };
      } catch {
        // A self-touching cut can be rejected by polygon clipping. Let MU
        // solve the original footprint instead of discarding the level.
      }
    };
    if (floor < 0) {
      // Wide cellars have service galleries. Compact ones reuse MU's
      // warehouse partitions, without the loading door, daylight or attic.
      const chosen = galleries() ?? (buildingScale(job.card) ? await solve(job, i, seed, map) : undefined);
      const storey = chosen?.storey ?? programme(map, 'store', 0, d.seed + seed, job.card.entrance);
      storey.doors = storey.doors.filter(door => door.rooms[1] !== null);
      storey.windows = [];
      storey.stairs = [];
      storey.hearths = [];
      storey.furniture = [];
      for (const room of storey.rooms) if (!circulationRoom(room)) room.kind = 'store';
      return { storey, recipe, fallback: chosen?.fallback ?? 1, faults: [], galleries: chosen?.galleries };
    }
    if (catalogue && floor === 0 && recipe === 'fort' && map.programs.includes('keep') && map.programs.includes('gate')) {
      return { storey: programme(map, recipe, floor, d.seed + seed, job.card.entrance), recipe, fallback: 0, faults: [] };
    }
    // A tower has its own shaft. Use the existing keep and tower
    // partitions rather than inserting a school gallery across each shaft.
    if (catalogue && floor > 0 && map.programs.length && (map.programs.every(p => p === 'tower') || (recipe === 'fort' && (map.programs.includes('tower') || map.programs.includes('keep'))))) {
      return { storey: programme(map, recipe, floor, d.seed + seed, job.card.entrance), recipe, fallback: 0, faults: [] };
    }
    if (bare && floor > 0 && !home) {
      // Additional storeys use the atelier's service galleries, even in a
      // complex whose MU ground recipe would otherwise repeat the entrance.
      const layout = galleries();
      if (layout) return layout;
    }
    if (production && !floor && !/alchem/.test(d.role) && !d.levels[i].looseWalls?.length) {
      const storey = compactWorkshop(map, job.card.entrance, d.seed + seed, yard.includes('store'));
      if (storey) return { storey, recipe, fallback: 0, faults: [], galleries: true };
    }
    if ((production && !floor) || recipe === 'school' || (catalogue && !floor && size(map.land) >= 125 && ['lodging', 'inn', 'hospital', 'barracks', 'office', 'farm', 'store', 'baths'].includes(recipe))) {
      const layout = galleries();
      if (layout) return layout;
    }
    if (buildingScale(job.card)) {
      const chosen = await solve(job, i, seed, map);
      if (chosen) return chosen;
    }
    const card = { ...job.card, id: `${job.card.id}/upper/${floor}`, bodies: map.bodies.map((outline, j) => ({ outline, floors: 2, eave: 2 * (level.height + map.heights[j]) })).filter((_, j) => !dedicated(map, j, recipe, floor)) };
    if (job.index > 0 && buildingScale(card)) {
      const bodyIds = map.bodies.flatMap((_, j) => (dedicated(map, j, recipe, floor) ? [] : [j]));
      const own = await solve({ card, index: 1, bodyIds }, i, seed, map);
      if (own) return own;
    }
    // Other institutional buildings keep their successful native recipes.
    // Reuse the circulation layout for large ranges before the bare fallback.
    if (['hospital', 'barracks', 'office', 'library', 'lodging', 'public'].includes(recipe) && map.bodies.length > 1 && !map.programs.some(Boolean)) {
      const layout = galleries();
      if (layout) return layout;
    }
    const storey = programme(map, recipe, floor, d.seed + seed, job.card.entrance);
    const simplified = !buildingScale(card) ? t('très grande emprise, aménagement simplifié.', 'very large footprint, simplified layout.') : t('plan simplifié pour respecter le contour dessiné.', 'layout simplified to fit the drawn outline.');
    return { storey, recipe, fallback: 1, faults: [], simplified };
  };

  // The unvaried draw owns vertical circulation. Changing one seed can never
  // move a staircase, a partition or a piece of furniture on another level.
  const relink = new Set<number>();
  const needsBaseline = (i: number) => [i - 1, i + 1].some(j => !(i === ground && j < ground) && !saved[j] && maps[j]?.land.length);
  const choices = await Promise.all(
    d.levels.map(async (level, i): Promise<Choice> => {
      const source = saved[i];
      if (!source && maps[i].land.length) return generate(i, needsBaseline(i) ? 0 : level.seed);
      const storey = source ? structuredClone(source) : empty();
      const kept = { storey, recipe, fallback: 0, faults: [] };
      if (!level.extend || !source) return kept;
      // A detached yard service has no new vertical interface. Relinking
      // its host can discard secondary flights serving separate towers.
      if (!(bare && source.checkedAccess && i === ground && level.extend.every(p => detached(p, maps[i].land)))) {
        relink.add(i);
        relink.add(i + 1);
      }
      // Generate the unoccupied wing as a separate card. Its virtual ground
      // floor gives it the correct programme even on a high setback.
      const bareWing = bare && source.checkedAccess;
      const wing = footprintOf(extension(storey, bareWing ? clip(level.extend, maps[i].land, 'intersection') : combine(level.extend, maps[i].land, 'intersection')));
      if (!wing.land.length) {
        joinExtension(storey);
        return kept;
      }
      const floor = i - ground;
      const uses = bareWing && !floor ? wing.bodies.map(r => annexKind(level, maps[i].land, r, indoor)) : [];
      if (bareWing && wing.bodies.every((r, j) => uses[j] || area(shape(r)) <= 70)) {
        // A modest extension is one room, not a second independent inn.
        // Keep it bare until its connections and its final use are known.
        const addition = empty();
        addition.rooms = wing.bodies.map((outline, body) => ({ outline, body, area: area(shape(outline)), kind: uses[body] ?? (floor < 0 || area(shape(outline)) < 18 ? 'store' : floor > 0 ? 'chamber' : 'parlour') }));
        joinExtension(storey, addition);
        return kept;
      }
      if (bareWing && size(wing.land) < 8000) {
        // A large expansion needs its own distribution spine. Use the same
        // galleries as added upper floors instead of a second main entrance.
        const layout = academicLayout(wing, floor, wing.entrance!, d.seed + level.seed, maps[ground], storey);
        if (layout) {
          if (floor < 0) for (const r of layout.rooms) if (!circulationRoom(r)) r.kind = 'store';
          joinExtension(storey, layout);
          return kept;
        }
      }
      const index = floor > 0 && !site ? 1 : 0;
      const floors = index + 1;
      const card = { ...jobs[i].card, id: `${jobs[i].card.id}/wing/${floor}`, bodies: wing.bodies.map(outline => ({ outline, floors, eave: floors * level.height })), entrance: wing.entrance! };
      // Extend the presbytery without creating a second nave and altar.
      const addition: Choice = floor >= 0 && (recipe === 'church' || recipe === 'monastery') ? { ...kept, storey: programme(wing, recipe, floor, d.seed + level.seed, card.entrance, undefined, true) } : await generate(i, level.seed, wing, { card, index });
      if (bare) {
        delete addition.storey.furniture;
        addition.storey.hearths = [];
      }
      joinExtension(storey, addition.storey);
      return { ...addition, storey };
    }),
  );
  const storeys = choices.map(c => c.storey);
  if (site && catalogue && !saved[ground]) {
    siteDetails(storeys[ground], recipe);
    plantPlots(d, storeys[ground]);
  }
  if (bare)
    storeys.forEach((s, i) => {
      if (saved[i]) return;
      s.checkedAccess = true;
      // Let the accepted building define shafts, not the virtual MU floor
      // used as a template for an extension.
      if (!composed && !home) s.stairs = [];
      // MU encodes the built elements of open sites (piers, wells,
      // altars, stands...) as fixtures, including in an unfurnished plan.
      if (!site || i < ground) delete s.furniture;
      if (catalogue && !composed && !site && choices[i].galleries && storeys.length > 1) reserveJunctions(s);
    });
  if (!composed) link(storeys, d.levels, maps, warnings, relink, -ground);
  for (const [i, level] of d.levels.entries()) {
    const floor = i - ground;
    const original = saved[i];
    if ((original && !level.extend) || !maps[i].land.length) {
      if (original) losses(original, storeys[i], floor, warnings);
      continue;
    }
    if (!composed && level.seed && !original && needsBaseline(i)) {
      const changed = await generate(i, level.seed);
      changed.storey.stairs = [];
      for (const flight of storeys[i].stairs) reserve(changed.storey, flight);
      choices[i] = changed;
      storeys[i] = changed.storey;
    }
    if (bare && !original) {
      storeys[i].checkedAccess = true;
      if (!site || floor < 0) delete storeys[i].furniture;
    }
    if (choices[i].simplified) warnings.push(levelNote(floor, choices[i].simplified));
    const landings = incoming(storeys, i, ground);
    if (bare && original?.checkedAccess && level.extend) {
      const { repairInterfaces } = await import('./joinAccess');
      const missing = repairInterfaces(storeys[i], original, level, floor, floor ? landings : []);
      // First reserve the public corridor around any swallowed thresholds.
      // A new ground-floor guest lounge can distribute a later addition;
      // existing private parlours, studies and bedrooms remain private.
      if (recipe === 'lodging' && floor >= 0) {
        const s = storeys[i];
        let dining = original.rooms.some(r => r.purpose === 'refectory');
        const commonRoom = original.rooms.some(r => r.kind === 'hall');
        for (const [j, r] of s.rooms.entries()) {
          if (j < original.rooms.length || r.purpose) continue;
          if (!floor && r.kind === 'parlour') {
            r.kind = 'hall';
            r.purpose = 'guestLounge';
          } else if (r.kind === 'hall' && (floor || commonRoom)) {
            // Large bays are provisional halls. A communal bedroom can
            // occupy a leaf of the circulation graph, never a shortcut.
            const doors = s.doors.filter(d => d.rooms.includes(j));
            const leaf = doors.length === 1 && doors[0].rooms.some(n => n !== null && n !== j && circulationRoom(s.rooms[n]));
            if (leaf && !s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head))) {
              if (!floor && !dining && r.area >= 55) {
                r.purpose = 'refectory';
                dining = true;
              } else r.kind = 'dormitory';
            }
          }
        }
      }
      if (missing) warnings.push(levelNote(floor, t('accès incomplet. Vérifiez le tracé ou ouvrez une porte sur un passage.', 'incomplete access. Check the outline or open a door onto a passage.')));
      finishWindows(storeys[i], level, floor, true);
    } else if (composed) finishWindows(storeys[i], level, floor, true);
    else openings(storeys[i], level, floor, jobs[i].card.entrance, !!d.entrance, (!!choices[i].galleries || !!choices[i].simplified) && !['vault', 'tomb'].includes(recipe), warnings, landings);
    if (floor < 0) furnishCellar(d, storeys[i], i, original?.rooms.length ?? 0, warnings, bare);
    if (floor > 0 && !upstairs && !site) {
      const changed = reuseUpperServices(storeys[i], original?.rooms.length ?? 0);
      if (!bare && changed.length) {
        for (const note of furnishRooms(storeys[i], changed, d.seed + level.seed + floor, d.role, recipe)) warnings.push(levelNote(floor, note));
      }
    }
    if (bare && !original) {
      const s = storeys[i];
      if (!composed && s.rooms.length === 1 && floor !== 0 && s.rooms[0].kind !== 'tower') {
        // In a one-room attic or cellar the stair shares the destination.
        const only = s.rooms[0];
        only.kind = floor < 0 ? 'store' : i === storeys.length - 1 ? 'chamber' : 'hall';
        delete only.purpose;
      }
      if (floor !== 0 && !home)
        for (const [j, room] of s.rooms.entries()) {
          if (circulationRoom(room) || (catalogue && room.kind === 'tower')) continue;
          const landing = s.stairs.some(f => polygonContains(room.outline, f.foot) || polygonContains(room.outline, f.head));
          if (landing && s.rooms.length > 1) room.kind = 'landing';
          else if (s.doors.filter(d => d.rooms.includes(j)).length > 1 && room.kind !== 'hall') room.kind = 'passage';
          else if (floor > 0 && recipe === 'lodging' && room.kind === 'hall' && !landing) room.kind = 'dormitory';
        }
      // On a compact two-bay floor the incoming shaft can land in the
      // larger bay. The other bay is then a destination, not a dead corridor.
      if (floor !== 0 && s.rooms.length === 2 && s.rooms.every(circulationRoom)) {
        const free = s.rooms.find(r => !s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head)));
        if (free) {
          free.kind = floor < 0 ? 'store' : 'chamber';
          delete free.purpose;
        }
      }
    }
    if (catalogue && recipe === 'fort' && !original && floor > 0) {
      // A turret aligned with the rampart walk is the through-room at
      // its bend even when the staircase is in the neighbouring tower.
      // Keep the tower on the envelope, mark the through-room as a gallery.
      const s = storeys[i];
      for (const [j, r] of s.rooms.entries()) {
        if (r.kind !== 'tower' || s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head))) continue;
        if (s.doors.filter(d => d.rooms[1] !== null && d.rooms.includes(j)).length >= 2) r.kind = 'gallery';
      }
    }
    if (!original && d.role.startsWith('defence.')) for (const w of storeys[i].windows) w.width = Math.min(w.width, 0.4);
    if (original) losses(original, storeys[i], floor, warnings);
  }
  // A stair can take up the only possible threshold to an upper wing.
  // Reserve that door first and re-fit the flight, on fresh plans only.
  if (bare && catalogue && !site && !composed && !ground && storeys.length === 2 && !saved.some(Boolean)) {
    const landings = incoming(storeys, 1, ground);
    if (landings.length && accessGraph(storeys)[1].some(n => !n.reachable)) {
      const trial = structuredClone(storeys);
      trial.forEach(s => {
        s.stairs = [];
      });
      if (connect(trial[1], false, false, true, landings)) {
        link(trial, d.levels, maps, []);
        if (incoming(trial, 1, ground).length && accessGraph(trial).every(nodes => nodes.every(n => n.reachable))) {
          trial.forEach((s, i) => {
            finishWindows(s, d.levels[i], i, true);
            storeys[i] = s;
          });
        }
      }
    }
  }
  // The native stable may treat both service wings as open arcades.
  // Enclose a terminal bay as the tack room, keeping a second, independent
  // service entrance. Never close a through-route, an original, or a stair.
  if (catalogue && recipe === 'stable' && !saved[ground]) {
    const s = storeys[ground];
    const bays = s.rooms
      .flatMap((r, i) => {
        if (r.kind !== 'porch' || r.zone !== undefined || r.area < 5 || s.stairs.some(f => polygonContains(r.outline, f.head) || polygonContains(r.outline, f.foot))) return [];
        const doors = s.doors.filter(d => d.rooms.includes(i));
        const links = doors.filter(d => d.rooms[1] !== null);
        return links.length === 1 && !doors.some(d => d.front) && doors.length > 1 && links[0].rooms.some(j => j !== null && j !== i && s.rooms[j].kind === 'stable') ? [i] : [];
      })
      .sort((a, b) => s.rooms[a].area - s.rooms[b].area);
    if (bays.length >= 2 && !s.rooms.some(r => r.kind === 'tack')) {
      const [tack, lobby] = bays;
      s.rooms[tack].kind = 'tack';
      s.rooms[lobby].kind = 'passage';
      s.doors = s.doors.filter(d => d.rooms[1] !== null || d.rooms[0] !== tack);
      finishWindows(s, d.levels[ground], 0, true);
    }
  }
  if (catalogue && bare && !site && !dedicatedPlan && !saved[ground] && indoor && storeys[ground].rooms.some(r => r.kind === 'privy')) {
    const { indoorServiceDoor } = await import('./lodgingServices');
    indoorServiceDoor(storeys[ground]);
  }
  if (catalogue && bare && !dedicatedPlan && !saved[ground] && (recipe === 'inn' || recipe === 'lodging')) {
    const { reserveLodgingServices, sanitation } = await import('./lodgingServices');
    const animals = /caravanserai|funduq/.test(d.role) || !!d.city?.building.pieces?.some(p => p.label === 'stable-range');
    if (reserveLodgingServices(storeys[ground], yard, animals, recipe === 'lodging', indoor)) finishWindows(storeys[ground], d.levels[ground], 0, true);
    // A small group of round huts can have no interior corridor on the
    // ground floor. Use a landing above it before sacrificing a guest room.
    if (upstairs && !yard.includes('privy') && !storeys.some(s => s.rooms.some(r => r.kind === 'privy'))) {
      for (let i = ground + 1; i < storeys.length; i++) {
        const s = storeys[i];
        if (saved[i] || s.furniture?.length || !s.checkedAccess) continue;
        const split = sanitation(s, incoming(storeys, i, ground));
        if (!split) continue;
        storeys[i] = split;
        finishWindows(split, d.levels[i], i - ground, true);
        break;
      }
    }
  }
  if (catalogue && bare && !dedicatedPlan && !site && !yard.includes('privy') && ['inn', 'lodging', 'house', 'office', 'tavern', 'school', 'barracks', 'hospital'].includes(recipe) && !storeys.some(s => s.rooms.some(r => r.kind === 'privy'))) {
    const { indoorCubicle } = await import('./lodgingServices');
    for (let i = ground; i < storeys.length && (i === ground || upstairs); i++) {
      if (saved[i]) continue;
      const split = indoorCubicle(storeys[i], incoming(storeys, i, ground));
      if (!split) continue;
      storeys[i] = split;
      finishWindows(split, d.levels[i], i - ground, true);
      break;
    }
  }
  if (bare && catalogue && recipe === 'fort' && !dedicatedPlan && maps[ground].programs.includes('keep')) {
    const { reserveQuarters } = await import('./fortQuarters');
    reserveQuarters(storeys, ground, saved, d.seed, upstairs);
  }
  // A native plot can have independent doors onto the same yard (shops,
  // detached privies, castle ranges). Authorise only actual doors of wings
  // lacking a public route. The graph then checks pedestrian clearance
  // and separates enclosed courts from the street via outdoorAreas.
  const openYardDoors = () => {
    const side = storeys[ground].doors.filter(d => d.rooms[1] === null && !d.front);
    if (!side.length) return;
    const nodes = accessGraph(storeys, ground)[ground];
    for (const d of side) if (!Number.isFinite(nodes[d.rooms[0]].depth)) d.courtDoor = true;
  };
  const openMissingDoors = async () => {
    const issues = accessIssues(accessGraph(storeys, ground)[ground]);
    if (!issues.indirect.length && !issues.disconnected.length) return false;
    const { openCourts, repairPartitions } = await import('./joinAccess');
    if (home) openCourts(storeys[ground]);
    const repair = repairPartitions(storeys[ground], 0, []);
    if (repair.added) storeys[ground].doors = repair.storey.doors;
    return repair.added > 0;
  };
  const kept = saved.map(s => s?.rooms.length ?? 0);
  const context = habitat(d.culture, d.lot?.wealth ?? 0.55);
  if (!dedicatedPlan && !site && (!bare || catalogue)) {
    if (home) {
      // A missing door is better than another use for the room behind it.
      if (catalogue && !saved[ground]) {
        openYardDoors();
        await openMissingDoors();
      }
      const changed = settleHome(storeys.slice(ground), kept.slice(ground), { habitat: context, fantasy: d.setting === 'fantasy', yard });
      if (catalogue && !saved[ground]) {
        openYardDoors();
        await openMissingDoors();
      }
      if (!bare)
        for (const [floor, rooms] of changed.entries()) {
          const s = storeys[ground + floor];
          const empty = s.rooms.flatMap((r, j) => (j >= kept[ground + floor] && !circulationRoom(r) && r.kind !== 'privy' && !s.furniture?.some(f => polygonContains(r.outline, polygonCentroid(f.outline))) ? [j] : []));
          for (const note of furnishRooms(s, [...new Set([...rooms, ...empty])], d.seed + floor + d.levels[ground + floor].seed, d.role, recipe)) warnings.push(levelNote(floor, note));
        }
    } else {
      const notes = assignProgramme(
        catalogue && d.role === 'commerce.shop' ? 'dwelling.shop' : d.role,
        storeys.slice(ground),
        d.seed,
        kept.slice(ground),
        d.levels.slice(ground).map(l => l.seed),
        d.variant,
        d.setting,
        catalogue ? context : undefined,
        yard,
        upstairs,
      );
      reduced.push(...notes.reduced);
      warnings.push(...notes.fittings);
    }
  }
  // An optional bedroom is not known when the native service rooms are
  // reserved. Check the actual programme, including facilities in the yard.
  if (bare && catalogue && !site && recipe !== 'prison' && !yard.includes('privy') && (yard.includes('chamber') || storeys.slice(ground).some(s => s.rooms.some(sleeping))) && !storeys.slice(ground).some(s => s.rooms.some(r => r.kind === 'privy'))) {
    const { sleepingService } = await import('./lodgingServices');
    const floor = await sleepingService(storeys, ground, saved, upstairs);
    if (floor !== undefined) finishWindows(storeys[floor], d.levels[floor], floor - ground, true);
    else reduced.push(t('Programme réduit, place insuffisante pour des latrines accessibles.', 'Reduced programme, no space for accessible latrines.'));
  }
  // This porch is a public approach to the great hall. The tower
  // fallback for an unpartitioned auxiliary body must not block it.
  if (catalogue && d.role === 'civic.giant-hall' && !saved[ground]) {
    const s = storeys[ground];
    const front = s.doors.find(d => d.front);
    if (front && s.rooms[front.rooms[0]]?.kind === 'tower') s.rooms[front.rooms[0]].kind = 'porch';
  }
  if (catalogue && !saved[ground] && !site) {
    const s = storeys[ground];
    openYardDoors();
    if (d.variant === 'mu.city' || d.culture === 'myconid-colony' || d.culture === 'giant-hold') {
      const { moveBlockedEntries, serveCourtPavilions } = await import('./joinAccess');
      const moved = moveBlockedEntries(s);
      if (serveCourtPavilions(s) || moved) finishWindows(s, d.levels[ground], 0, true);
    }
  }
  // A defensive tower is not a public corridor. After assigning kitchens
  // and stores, open missing direct connections to a hall or passage.
  if (catalogue && recipe === 'fort' && !saved[ground] && (await openMissingDoors())) finishWindows(storeys[ground], d.levels[ground], 0, true);
  if (catalogue && recipe === 'stable' && !saved[ground]) {
    const { openStableLobby } = await import('./joinAccess');
    if (openStableLobby(storeys[ground])) finishWindows(storeys[ground], d.levels[ground], 0, true);
  }
  // Programme-generated fort floors have no native windows. Place them
  // once the rooms, courtyard doors, landings and service routes are final.
  if (catalogue && bare && recipe === 'fort') {
    for (let i = ground; i < storeys.length; i++) {
      if (saved[i]) continue;
      const s = storeys[i];
      s.windows = [];
      finishWindows(s, d.levels[i], i - ground, true);
      for (const win of s.windows) {
        const room = s.rooms[win.room];
        const part = d.levels[i].parts[room.body];
        if ((part?.windows ?? d.levels[i].windows) !== 'auto') continue;
        const slit = room.kind === 'tower' || room.kind === 'privy' || room.kind === 'landing' || room.purpose === 'guardroom';
        win.width = Math.min(win.width, slit ? 0.36 : i === ground ? 0.62 : 0.95);
      }
    }
  }
  // Windows were placed for provisional uses. Fit their number to the final
  // ones, then light the rooms left blind.
  const slits = d.role.startsWith('defence.');
  storeys.forEach((s, i) => {
    limitNewWindows(s, d.levels[i], kept[i]);
    if (i >= ground && !site && !composed) lightRooms(s, d.levels[i], kept[i], slits ? 0.4 : undefined);
  });
  const plan: InteriorPlan = {
    recipe: choices.slice(ground).find(c => c.storey.rooms.length)?.recipe ?? recipe,
    culture: d.culture,
    storeys,
    attic: false,
    fallback: Math.max(0, ...choices.map(c => c.fallback)),
    faults: choices.flatMap((c, i) => c.faults.map(f => (f && typeof f === 'object' && 'storey' in f ? { ...f, storey: i } : f))),
    ...(ground ? { ground } : {}),
  };
  const graph = checkAccess(d, plan, warnings, maps);
  return { proposal: { plan, warnings: [...new Set([...reduced, ...warnings])], reduced: [...new Set(reduced)] }, graph };
}
