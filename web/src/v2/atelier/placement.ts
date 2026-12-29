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
  return { card, plan, ground, model: (index: number) => atelierModel(design, plan, index) };
}
