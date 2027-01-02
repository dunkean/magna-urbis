import { t } from './catalogue';
import { level, part } from './document';
import { area, combine, LEVEL_LIMIT } from './geometry';
import { clip, size } from './planFootprint';
import { roofSurfaces } from './roofLayer';
import type { Design, Level, Part } from './types';

// A new storey inherits construction choices, never the source rooms,
// stair openings, manual locks or the layout seed.
export function upperFloor(source: Level, parts: Part[] = []): Level {
  const { height, windows, wallThickness, partitionThickness, wallMaterial, innerMaterial, coverMaterial } = source;
  return { ...level(parts, nextHeight(height)), windows, wallThickness, partitionThickness, wallMaterial, innerMaterial, coverMaterial };
}

// Match by covered area, never array order. A small tower and the main
// hall may use different roof forms on the very same floor.
export function inheritRoof(target: Part, source: Level) {
  let best: Part | undefined,
    coverage = 0;
  for (const body of source.parts) {
    const overlap = size(clip([target], [body], 'intersection'));
    if (overlap > coverage) {
      best = body;
      coverage = overlap;
    }
  }
  if (!best) return;
  target.roof = best.roof;
  target.pitch = best.pitch;
  target.turn = best.turn;
  if (best.coverMaterial) target.coverMaterial = best.coverMaterial;
}

// A map plan owns the rooms and outlines. Its native massing supplies
// the finishes which the interior card does not store.
export function inheritFinishes(plan: Design, native: Design) {
  for (const [index, floor] of plan.levels.entries()) {
    const source = native.levels[Math.min(index, native.levels.length - 1)];
    if (!source) continue;
    floor.wallMaterial = source.wallMaterial;
    floor.innerMaterial = source.innerMaterial;
    floor.coverMaterial = source.coverMaterial;
    floor.windows = source.windows;
    for (const body of floor.parts) inheritRoof(body, source);
  }
}

export function raiseVolume(d: Design, index: number, selected?: string): Part {
  const lower = d.levels[index];
  const source = lower.parts.find(p => p.id === selected);
  if (!source) throw Error(t('Sélectionnez un corps à monter.', 'Select a body to raise.'));
  const upper = d.levels[index + 1];
  if (upper && combine([source], upper.parts, 'intersection').length) {
    throw Error(t('Le corps recouvre une surface du niveau supérieur.', 'The body overlaps a surface on the floor above.'));
  }
  const raised = part(structuredClone(source), source);
  delete raised.roofGroup;
  if (upper) {
    // Don't repaint existing neighbours. Local overrides keep the new
    // body's windows and roof when the upper storey has another finish.
    raised.coverMaterial ??= lower.coverMaterial;
    raised.windows ??= lower.windows;
    upper.parts.push(raised);
  } else d.levels.push(upperFloor(lower, [raised]));
  return raised;
}

/** Above this (m) a level is a hall, or what the home stands on (the trunk under a tree house): the next storey is an ordinary one. */
const HALL_M = 9;
const STOREY_M = 3.2;
const nextHeight = (height: number): number => (height > HALL_M ? STOREY_M : height);

export function duplicateFloor(source: Level): Level {
  const copy = structuredClone(source);
  const result = level(
    copy.parts.map(p => part(p, p)),
    nextHeight(copy.height),
  );
  const layout = copy.fixed ?? copy.layout;
  if (layout) {
    layout.doors = layout.doors.filter(d => d.rooms[1] !== null);
    layout.stairs = [];
  }
  return { ...copy, id: result.id, height: result.height, parts: result.parts, fixed: undefined, layout };
}

export function repeatFloors(d: Design, first: number, last: number, count: number): number {
  if (![first, last, count].every(Number.isInteger) || first < 0 || last < first || last >= d.levels.length || count < 1 || d.levels.length + (last - first + 1) * count > LEVEL_LIMIT) {
    throw Error(t('Choisissez une plage et un nombre de répétitions compatibles avec la limite de niveaux.', 'Choose a floor range and repetition count within the floor limit.'));
  }
  const pattern = d.levels.slice(first, last + 1);
  const start = d.levels.length;
  for (let i = 0; i < count; i++) d.levels.push(...pattern.map(duplicateFloor));
  return start;
}

/** Use the actual exposed contour so the handle stays clear of neighbouring
 * upper floors. On a shared roof, restrict the target to the selected body. */
export function volumeLift(d: Design, index: number, selected?: string) {
  const floor = d.levels[index];
  const local = floor.parts.length > 1;
  const body = local ? floor.parts.find(p => p.id === selected) : floor.parts[0];
  if (!body) return;
  if (!local) return { points: body.outer, part: undefined };
  const surfaces = roofSurfaces(d, index).filter(p => p.id === body.id || (body.roofGroup && p.roofGroup === body.roofGroup));
  const exposed = surfaces.flatMap(s => clip([body], [s], 'intersection')).filter(s => area(s) > 1e-8);
  if (exposed.length) return { points: exposed.flatMap(s => s.outer), part: body.id };
}
