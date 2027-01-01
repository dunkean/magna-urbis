/** Draws the floor plans of a building. A rectangular street house goes
 * to the Rust planner, anything else to the full atelier solver. A draw whose rooms
 * cannot all be reached is refused, then retried on a bounded set of seeds. */
import { validateDesign } from './geometry';
import { footprint, fits } from './planFootprint';
import { proposeWithAccess } from './propose';
import { habitat } from './habitat';
import { assignProgramme } from './programmeEngine';
import { settleHome } from './homeUses';
import { lightRooms } from './planOpenings';
import { sameFlight } from './planStairs';
import { accessGraph, accessIssues } from './accessGraph';
import { connectCellar } from './catalogueCellar';
import { familyOf, isSite } from '../interiors/families';
import { t } from './catalogue';
import type { Design, InteriorPlan, Level, PlanStorey } from './types';
import { PARTITION } from '../interiors/contract';
import { ribbon } from '../../gen/geo/offset';
import { planner, type Planner } from './planner';

// The public graph checks who may cross a room. Independently, MU tests
// a 60 cm walker against the bare plan. An open zone is not a partition
// and cannot be fed to the native single-ring checker as separate rooms.
export function walkEdited(plan: InteriorPlan, solver: Partial<Pick<Planner, 'walk_plan_json'>>, levels?: Level[]): [number, number][] | undefined {
  if (!solver.walk_plan_json || plan.storeys.some(s => s.wall === 0 || !s.rooms.length || s.rooms.some(r => r.zone !== undefined))) return;
  const partitions = Float64Array.from(plan.storeys, (s, i) => levels?.[i]?.partitionThickness ?? s.partition ?? PARTITION);
  const floors = plan.storeys.map((s, i) => {
    const level = levels?.[i];
    const walls = (level?.looseWalls ?? s.looseWalls ?? []).map(({ a, b }) => ({ outline: ribbon([a, b], partitions[i]) }));
    return { rooms: s.rooms, doors: s.doors, stairs: s.stairs, wall: level?.wallThickness ?? s.wall, hearths: [...s.hearths, ...walls] };
  });
  try {
    return JSON.parse(solver.walk_plan_json(JSON.stringify(floors), plan.ground ?? 0, partitions));
  } catch (e) {
    if (/grid budget|too many rooms|too many levels/.test(String(e))) return;
    throw e;
  }
}

/** Plans only the floors and wings without a layout. Every plan already in the
 * journal is preserved. */
export async function planAdditions(d: Design) {
  const { proposal: result, graph } = await proposeWithAccess(d, true, true);
  if (result.plan.storeys.some(s => s.checkedAccess)) {
    result.walk = walkEdited(result.plan, planner, d.levels);
    if (result.walk?.length) {
      if (result.walk.some(([i, j]) => graph[i][j].reachable)) result.warnings.push(t('Le test de marche MU signale un passage trop étroit.', 'MU walk check found a narrow or blocked passage.'));
    }
  }
  return result;
}

// A rejected draw can be retried with a different seed. This is separate
// from a structural failure, e.g. no compatible envelope or all floors fixed.
export class UnsuitableDraw extends Error {
  override name = 'UnsuitableDraw';
}

// The street house planner already checks coverage, the stair and the walk
// in Rust. Avoid polygon Boolean operations and a second walk on its exact
// domain. Any unsupported drawing goes through the full atelier solver.
export function streetPlan(d: Design, solver: Pick<Planner, 'street_plan_json'>): InteriorPlan | undefined {
  return streetDraw(d, solver)?.plan;
}

function streetDraw(d: Design, solver: Pick<Planner, 'street_plan_json'>) {
  const { levels, role, entrance, culture, seed } = d;
  if (!entrance || d.basements || !levels.length || levels.length > 2 || !['dwelling', 'dwelling.house', 'dwelling.row', 'dwelling.townhouse', 'commerce.shop', 'dwelling.shop'].includes(role)) return;
  const outline = levels[0].parts[0]?.outer;
  if (
    outline?.length !== 4 ||
    levels.some(
      l =>
        l.fixed ||
        l.extend ||
        l.looseWalls?.length ||
        l.wallThickness !== undefined ||
        l.partitionThickness !== undefined ||
        l.parts.length !== 1 ||
        l.windows !== 'auto' ||
        l.parts[0].windows ||
        l.parts[0].holes.length ||
        l.parts[0].program ||
        l.parts[0].outer.length !== 4 ||
        l.parts[0].outer.some((p, i) => p.x !== outline[i].x || p.y !== outline[i].y),
    )
  )
    return;
  const card = {
    id: 'street/' + culture + '/' + role + '/' + Math.floor((d.lot?.wealth ?? 0.55) * 4),
    role: role.endsWith('shop') ? 'commerce.shop' : 'dwelling',
    entrance,
    neighbours: [],
    bodies: [{ outline, floors: levels.length, eave: levels.reduce((n, l) => n + l.height, 0) }],
  };
  let plan: InteriorPlan;
  try {
    plan = JSON.parse(solver.street_plan_json(JSON.stringify(card), String(seed)));
  } catch {
    return;
  }
  if (plan.storeys.length !== levels.length || plan.storeys.some(s => !s.rooms.length)) return;
  plan.culture = culture;
  for (const l of plan.storeys) l.checkedAccess = true;
  const context = habitat(culture, d.lot?.wealth ?? 0.55);
  let reduced: string[] = [];
  if (familyOf(role) === 'house') settleHome(plan.storeys, [], { habitat: context, fantasy: d.setting === 'fantasy', yard: [] });
  else
    ({ reduced } = assignProgramme(
      role === 'commerce.shop' ? 'dwelling.shop' : role,
      plan.storeys,
      seed,
      [],
      levels.map(l => l.seed),
      d.variant,
      d.setting,
      context,
    ));
  for (const nodes of accessGraph(plan.storeys)) {
    const issues = accessIssues(nodes);
    if (issues.indirect.length || issues.disconnected.length || issues.privateStairs.length || nodes.some(n => n.incompatible || !n.reachable)) return;
  }
  plan.storeys.forEach((s, i) => lightRooms(s, levels[i], 0));
  return { plan, reduced };
}

const generationNote = (reduced: string[]) => reduced.join(' ') || undefined;

type DrawSolver = Pick<Planner, 'street_plan_json'> & Partial<Pick<Planner, 'walk_plan_json'>>;

// Work on a detached copy so a rejected or superseded request cannot alter the journal.
export async function drawPlans(draw: number, current: Design, solver: DrawSolver = planner): Promise<Design> {
  // A public seed identifies an ordered, bounded set of candidates. A
  // rejected candidate never alters the source drawing or a protected floor.
  const estate = ['fort', 'palace', 'tomb'].includes(familyOf(current.role)) && current.levels.every(l => !l.fixed && !l.extend);
  const retries = current.levels.length <= (estate ? 6 : 5) && current.levels.reduce((sum, l) => sum + l.parts.length, 0) <= (estate ? 80 : 16);
  try {
    return await drawPlan(draw, current, solver);
  } catch (error) {
    if (!retries || !(error instanceof UnsuitableDraw)) throw error;
    for (const offset of [0x9e3779b9, 0x3c6ef372]) {
      try {
        const d = await drawPlan((draw + offset) >>> 0, current, solver);
        d.seed = draw;
        return d;
      } catch (other) {
        if (!(other instanceof UnsuitableDraw)) throw other;
      }
    }
    throw error;
  }
}

async function drawPlan(draw: number, current: Design, solver: DrawSolver): Promise<Design> {
  if (!Number.isSafeInteger(draw) || draw < 0 || draw > 0xffffffff) throw Error('Tirage inconnu');
  // Regenerate the same above-ground typology as the original catalogue
  // draw. The house, service and farm solvers require ground at index zero.
  // Scoped and locked draws still use the ordinary anchored-flight path.
  if (current.basements === 1 && current.levels[0].layout?.checkedAccess && current.massingSeed !== undefined && !current.authored?.levels && current.levels.every(l => !l.authored && !l.fixed && !l.extend)) {
    const above = { ...current, basements: undefined, levels: current.levels.slice(1) };
    const surface = await drawPlan(draw, above, solver);
    const result = await connectCellar(surface, current.levels[0], async (plan, levels) => walkEdited(plan, solver, levels));
    if (!result) throw new UnsuitableDraw(t('Aucun accès compatible avec la cave.', 'No compatible route to the cellar.'));
    return result;
  }
  const design = { ...structuredClone(current), seed: draw };
  const { levels } = design;
  if (levels.every(l => l.fixed || !l.parts.length)) throw Error(t('Tous les plans sont protégés. Déverrouillez un niveau pour le relancer.', 'Unlock a floor to reroll its layout.'));
  for (const l of levels) {
    if (l.extend) throw Error(t('Attendez la fin du calcul de l’extension.', 'Wait for the extension to finish.'));
    if (!l.fixed) delete l.layout;
  }
  const fast = streetDraw(design, solver);
  if (fast) {
    levels.forEach((l, i) => (l.layout = fast.plan.storeys[i]));
    design.generationNote = generationNote(fast.reduced);
    return validateDesign(design);
  }
  const maps = levels.map(footprint);
  const ground = design.basements ?? 0;
  const {
    proposal: { plan, reduced },
    graph,
  } = await proposeWithAccess(design, true, true, maps);
  design.generationNote = generationNote(reduced);
  if (!isSite(familyOf(design.role))) {
    for (const [i, nodes] of graph.entries()) {
      const floor = i - ground;
      // Even when a second stair still gives access, never silently
      // disconnect a flight serving a protected floor.
      for (const j of [i - 1, i + 1]) {
        const other = current.levels[j];
        const before = other?.fixed ?? other?.layout;
        if (before && levels[i].fixed?.stairs.some(f => before.stairs.some(s => sameFlight(f, s)) && !plan.storeys[j].stairs.some(s => sameFlight(f, s))))
          throw new UnsuitableDraw(t(`Escalier incompatible avec le niveau protégé ${floor}.`, `A stair no longer connects to locked floor ${floor}.`));
      }
      if (nodes.some(n => !n.reachable)) throw new UnsuitableDraw(t(`Niveau ${floor} inaccessible. Vérifiez les portes, les escaliers et les niveaux protégés.`, `Floor ${floor} is inaccessible. Check doors, stairs and locked floors.`));
      if (nodes.some(n => n.privateCellar || n.incompatible)) throw new UnsuitableDraw(t('Une chambre dessert une pièce de service ou la cave. Séparez les accès.', 'Sleeping quarters serve a service room or the cellar. Separate the routes.'));
      if (levels[i].fixed) continue;
      const issues = accessIssues(nodes);
      if (issues.disconnected.length || issues.indirect.length || issues.privateStairs.length) throw new UnsuitableDraw(t(`Niveau ${floor} — la distribution impose un passage privé.`, `Floor ${floor} — the route requires crossing a private room.`));
    }
    // Validate the real footprint and actual wall widths before changing
    // the journal.
    const faults = walkEdited(plan, solver, levels) ?? [];
    let existing: [number, number][] = [];
    if (faults.some(([i]) => levels[i].fixed)) {
      const old = current.levels.map(l => l.fixed ?? l.layout);
      if (old.every((s): s is PlanStorey => !!s)) existing = walkEdited({ ...plan, storeys: old }, solver, current.levels) ?? [];
    }
    const blocked = faults.find(([i, j]) => !levels[i].fixed || !existing.some(([a, b]) => a === i && b === j));
    if (blocked) {
      const floor = blocked[0] - ground;
      throw new UnsuitableDraw(t(`Passage trop étroit ou bloqué vers le niveau ${floor}. Vérifiez les paliers et l’épaisseur des murs.`, `Narrow or blocked route to floor ${floor}. Check landings and wall thickness.`));
    }
  }
  for (const [i, storey] of plan.storeys.entries()) {
    const l = levels[i];
    if (!l.parts.length || l.fixed) continue;
    if (!fits(storey, maps[i].land)) throw Error(t(`Surface incorrecte au niveau ${i - ground}.`, `The footprint does not match floor ${i - ground}.`));
    l.layout = structuredClone(storey);
    if (!isSite(familyOf(design.role)) || i < ground) delete l.layout.furniture;
  }
  return validateDesign(design);
}
