import { projectionOffset } from './plotLimit';
import { localStorey } from './document';
import type { InteriorCard } from '../interiors/contract';
import { MAX_WORKSHOP_BYTES, type StandaloneBuilding } from '../standaloneBuildings';
import { t } from './catalogue';
import { readDesign } from './document';
import { projectCity } from './projection';
import { atelierModel } from './scene';
import type { Design, Point } from './types';

export const placementKey = 'mu-atelier:placement';

function checkedSource(source: string): Design {
  if (source.length > MAX_WORKSHOP_BYTES || new TextEncoder().encode(source).length > MAX_WORKSHOP_BYTES) throw Error('8 MB maximum');
  const design = readDesign(source);
  if (!design.levels[design.basements ?? 0]?.parts.length) throw Error(t('Dessinez un volume au rez-de-chaussée.', 'Draw a volume on the ground floor.'));
  return design;
}

export function readPlacement(source: string, center: Point): StandaloneBuilding {
  return projectCity(checkedSource(source), center, source);
}

export function preparePlacement(d: Design): void {
  const source = JSON.stringify(d);
  readPlacement(source, { x: 0, y: 0 });
  localStorage.setItem(placementKey, source);
}

/** The plan and the cutaway share the workshop coordinate system, independent
 * of the position, rotation and state of preservation of the map copy. */
export async function workshopInterior(source: string) {
  const design = checkedSource(source);
  const { propose } = await import('./propose');
  const { plan } = await propose(design);
  const ground = design.basements ?? 0;
  const rdc = design.levels[ground];
  const card: InteriorCard = {
    id: 'atelier',
    role: design.role,
    culture: design.culture,
    neighbours: [],
    entrance: plan.storeys[ground].doors.find(door => door.front)?.at ?? design.entrance ?? rdc.parts[0].outer[0],
    bodies: rdc.parts.map(p => ({ outline: p.outer, floors: 1 })),
  };
  plan.storeys.forEach((s, i) => {
    const level = design.levels[i];
    if (level.wallThickness !== undefined && s.wall !== 0) s.wall = level.wallThickness;
    if (level.partitionThickness) s.partition = level.partitionThickness;
    if (level.looseWalls?.length) s.looseWalls = level.looseWalls;
  });
  return { design, card, plan, ground, model: (index: number) => atelierModel(design, plan, index) };
}

/** Undo the same centring as projectCity, then apply the map placement.
 * Roofless maps count up from ground level. Basements stay in the editor. */
export function planAt({ design, plan, ground }: Awaited<ReturnType<typeof workshopInterior>>, center: Point, angle: number) {
  const { x, y } = projectionOffset(design);
  const c = Math.cos((angle * Math.PI) / 180),
    s = Math.sin((angle * Math.PI) / 180);
  function rotate(p: Point) {
    return { x: c * p.x - s * p.y, y: s * p.x + c * p.y };
  }
  function move(p: Point) {
    const q = rotate({ x: p.x - x, y: p.y - y });
    return { x: q.x + center.x, y: q.y + center.y };
  }
  const placed = {
    ...plan,
    ground: 0,
    storeys: plan.storeys.slice(ground).map(storey => {
      const level = localStorey(storey, move);
      for (const o of [...level.windows, ...level.doors]) o.along = rotate(o.along);
      if (level.looseWalls) level.looseWalls = level.looseWalls.map(w => ({ a: move(w.a), b: move(w.b) }));
      return level;
    }),
  };
  // A roof shadow is not a floor. A live cutaway needs the original
  // slabs, storey heights and stair wells, in the same frame as the rooms.
  const above = { ...design, basements: 0, entrance: design.entrance && move(design.entrance), levels: design.levels.slice(ground).map(l => ({ ...l, parts: l.parts.map(p => ({ ...p, outer: p.outer.map(move), holes: p.holes.map(ring => ring.map(move)) })) })) };
  return { ...placed, cutaway: (index: number, bare: boolean) => atelierModel(above, placed, index, undefined, undefined, false, false, 'crafted', { bare }) };
}
