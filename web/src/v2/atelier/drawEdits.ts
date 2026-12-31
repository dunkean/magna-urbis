import { t } from './catalogue';
import { accessGraph } from './accessGraph';
import { sameFlight } from './planStairs';
import type { Design, Level, PlanStorey } from './types';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const geometry = (l: Level) => l.parts.map(p => [p.outer, p.holes]);
const parts = (l: Level) => l.parts.map(p => [p.id, p.outer, p.holes, p.roof, p.pitch, p.turn, p.windows, p.coverMaterial, p.extra, p.roofGroup, p.annexUse, p.program]);
const settings = ({ height, windows, wallThickness, partitionThickness, looseWalls, wallMaterial, innerMaterial, coverMaterial }: Level) => ({ height, windows, wallThickness, partitionThickness, looseWalls, wallMaterial, innerMaterial, coverMaterial });

export class DrawConflict extends Error {}

function conflict(floor?: number): never {
  throw new DrawConflict(floor === undefined ? t('Ce tirage ne conserve pas les niveaux modifiés.', 'This draw cannot keep the edited floors.') : t(`Ce tirage ne conserve pas les modifications du niveau ${floor}.`, `This draw cannot keep the edits on floor ${floor}.`));
}

/** The document keeps the accepted geometry and plans. These markers identify
 * which exterior settings are authored, including removed levels and entrances. */
export function markDrawEdits(before: Design, draft: Design) {
  const name = before.name !== draft.name;
  const entrance = !same(before.entrance, draft.entrance);
  const levels =
    before.basements !== draft.basements ||
    !same(
      before.levels.map(l => l.id),
      draft.levels.map(l => l.id),
    );
  if (name || entrance || levels) draft.authored = { ...draft.authored, ...(name && { name: true as const }), ...(entrance && { entrance: true as const }), ...(levels && { levels: true as const }) };
  const existing = new Map(before.levels.map(l => [l.id, l]));
  for (const l of draft.levels) {
    const old = existing.get(l.id);
    if (!old || !same(parts(old), parts(l)) || !same(settings(old), settings(l))) l.authored = true;
  }
}

/** Reapply edits only to an unambiguous counterpart. Coordinates and body order
 * must both match: plans index into their source bodies and cannot be shifted. */
export function keepBuildingEdits(before: Design, candidate: Design): Design {
  const next = structuredClone(candidate);
  if (before.isolated && !same(before.isolated, next.isolated)) conflict();
  const ground = before.basements ?? 0;
  const nextGround = next.basements ?? 0;
  if (before.authored?.levels && (ground !== nextGround || before.levels.length !== next.levels.length)) conflict();
  if (before.authored?.name) next.name = before.name;
  if (before.authored?.entrance) {
    if (!next.levels[nextGround] || !same(geometry(before.levels[ground]), geometry(next.levels[nextGround]))) conflict(0);
    next.entrance = structuredClone(before.entrance);
  }
  for (const [index, original] of before.levels.entries()) {
    if (!original.fixed && !original.authored) continue;
    const floor = index - ground;
    const target = next.levels[floor + nextGround];
    if (!target || !same(geometry(original), geometry(target))) conflict(floor);
    if (original.fixed && (before.role !== next.role || (floor === 0 && !same(before.entrance, next.entrance)))) conflict(floor);
    // Ordinal and exact ordered footprint identify the same level even when a
    // freshly generated candidate supplied new UUIDs for that geometry.
    target.id = original.id;
    if (original.authored) {
      Object.assign(target, structuredClone(settings(original)));
      target.parts = structuredClone(original.parts);
      target.authored = true;
    } else
      target.parts.forEach((p, i) => {
        p.id = original.parts[i].id;
      });
    if (original.fixed) {
      delete target.layout;
      delete target.extend;
      target.fixed = structuredClone(original.fixed);
    }
  }
  if (before.authored) next.authored = { ...next.authored, ...before.authored };
  return next;
}

const saved = (l: Level | undefined) => l?.fixed ?? l?.layout;

/** The planner already accepts locked floor plans. Use that same contract for
 * a scoped draw, then remove the temporary locks from the accepted result. */
export function roomDrawInput(before: Design, only?: number) {
  const draft = structuredClone(before);
  if (only !== undefined)
    for (const [i, level] of draft.levels.entries()) {
      if (i !== only && level.layout && !level.fixed) {
        level.fixed = level.layout;
        delete level.layout;
      }
    }
  return draft;
}

export function acceptsRoomDraw(before: Design, index: number, only?: number) {
  const floor = before.levels[index];
  return !!floor?.parts.length && !floor.fixed && (only === undefined || index === only);
}

export function keepRoomDraw(before: Design, result: Design, only?: number): Design {
  const draft = structuredClone(before);
  if (only === undefined) draft.seed = result.seed;
  else draft.levels[only].seed = result.seed;
  const ground = before.basements ?? 0;
  for (const [index, floor] of draft.levels.entries()) {
    if (!acceptsRoomDraw(before, index, only)) continue;
    const target = result.levels[index];
    const layout = saved(target);
    if (!target || target.id !== floor.id || target.extend || !layout) conflict(index - ground);
    if (only !== undefined) {
      const old = saved(floor)?.stairs ?? [];
      if (old.length !== layout.stairs.length || old.some(flight => !layout.stairs.some(next => sameFlight(flight, next) && same(flight.outline, next.outline)))) conflict(index - ground);
    }
    floor.layout = structuredClone(layout);
    delete floor.extend;
  }
  checkPreservedRoutes(before, draft, index => !acceptsRoomDraw(before, index, only));
  return draft;
}

/** Preserve existing access to untouched rooms and both ends of a shared flight. */
export function checkPreservedRoutes(before: Design, after: Design, keep = (i: number) => !!before.levels[i].fixed) {
  const oldGround = before.basements ?? 0;
  const ground = after.basements ?? 0;
  const oldPlans = before.levels.map(saved);
  const plans = after.levels.map(saved);
  const retained = oldPlans.flatMap((plan, index) => (plan && keep(index) ? [{ plan, index }] : []));
  if (!retained.length) return;
  const graph = (levels: (PlanStorey | undefined)[], entry: number) =>
    accessGraph(
      levels.map(plan => plan ?? { rooms: [], doors: [], windows: [], stairs: [], hearths: [] }),
      entry,
    );
  const oldAccess = graph(oldPlans, oldGround);
  const nextAccess = graph(plans, ground);
  for (const { plan, index } of retained) {
    const floor = index - oldGround;
    const target = floor + ground;
    if (!same(plan, plans[target])) conflict(floor);
    for (const offset of [-1, 1]) {
      if (plan.stairs.some(f => oldPlans[index + offset]?.stairs.some(s => sameFlight(f, s)) && !plans[target + offset]?.stairs.some(s => sameFlight(f, s)))) conflict(floor);
    }
    if (oldAccess[index].some((node, room) => node.reachable && !nextAccess[target][room]?.reachable)) conflict(floor);
  }
}
