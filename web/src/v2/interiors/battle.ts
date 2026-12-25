/** The houses of a battlemap with their roofs off: their ground floor on the picture, its walls and doors in the scene. */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { World } from '../../gen/types';
import type { ExportRect } from '../../ui/exportCropGeometry';
import { canvasPng } from '../../ui/canvasExport';
import { nativeCitiesOf, nativeCityRecords } from '../nativeProducts';
import { editedNativeCities } from '../nativeSceneEdits';
import type { TableScene } from '../uvtt';
import { rect4, WALKED, type BattleObjects } from '../vttScene';
import { loneBuildings, placedHouse, type House } from './card';
import type { InteriorPlan, Point } from './contract';
import { paintStorey } from './draw';
import { interiorPlan } from './plans';
import { RAMPART } from './ramparts';
import { obstacles } from './sheet';
import { isPlanned } from './walls';

export interface OpenHouse {
  house: House;
  plan: InteriorPlan;
}
/** The houses in a frame, drawn inside; those without rooms keep their roof. `draws`: the plan chosen for a house. */
export async function openHouses(world: World, rect: ExportRect, draws: Readonly<Record<string, number>> = {}, progress: (done: number, all: number) => void = () => {}): Promise<OpenHouse[]> {
  if (Math.max(rect.width, rect.height) > WALKED) return [];
  // The walls of a town stay closed on a battlemap: they are drawn whole, walk and all.
  const frame = rect4(rect),
    inside = (ring: readonly Point[]): boolean => ring.some(p => p.x > frame.minX && p.x < frame.maxX && p.y > frame.minY && p.y < frame.maxY),
    inFrame = (list: readonly PlacedBuilding[]): (House | undefined)[] => list.filter(b => b.function !== 'open_space' && b.footprint.some(s => inside(s.outer))).map(b => placedHouse(b, list)),
    houses = [...editedNativeCities(world, nativeCitiesOf(world), nativeCityRecords(world)).map(({ scene }) => scene?.buildings ?? []), loneBuildings(world).filter(({ id }) => !id.startsWith(RAMPART))].flatMap(inFrame).filter(house => !!house);
  let done = 0;
  progress(0, houses.length);
  const plans = await Promise.all(
    houses.map(house =>
      interiorPlan(house.card, draws[house.card.id] ?? 0)
        .catch(() => undefined)
        .finally(() => progress(++done, houses.length)),
    ),
  );
  return houses.flatMap((house, i) => (plans[i] && plans[i].fallback < 2 && plans[i].storeys[0].rooms.length ? [{ house, plan: plans[i] }] : []));
}

/** The doors of the opened houses are those of their plans, and their outline no longer hides anything. */
export function withOpenHouses(objects: BattleObjects, opened: readonly OpenHouse[]): BattleObjects {
  if (!opened.length) return objects;
  const plans = new Map(opened.map(({ house, plan }) => [house.card.id, plan])),
    ids = new Set(plans.keys()),
    doors = opened.flatMap(({ house, plan }) =>
      plan.storeys[0].doors
        .filter(door => door.rooms[1] === null)
        .map(({ at, along, width }) => ({ a: { x: at.x - (along.x * width) / 2, y: at.y - (along.y * width) / 2 }, b: { x: at.x + (along.x * width) / 2, y: at.y + (along.y * width) / 2 }, building: house.card.id, width })),
    );
  return { ...objects, outlines: objects.outlines.filter(shape => !plans.has(shape.building) || !isPlanned(shape.outer, plans.get(shape.building)!)), doors: [...objects.doors.filter(door => !ids.has(door.building)), ...doors] };
}
/** The walls, doors and fires inside the opened houses, on their ground floor or on the storey the picture shows. */
export function openScene(scene: TableScene, opened: readonly OpenHouse[], storey = 0): TableScene {
  if (!opened.length) return scene;
  const objects = withOpenHouses(scene.objects, opened),
    ids = new Set(opened.map(({ house }) => house.card.id)),
    found = opened.map(({ plan }) => {
      const level = Math.min(storey, plan.storeys.length - 1);
      return obstacles(plan.storeys[level], level === 0);
    });
  return {
    ...scene,
    // Those of the plans come with their walls.
    objects: { ...objects, doors: objects.doors.filter(door => !ids.has(door.building)), lights: [...objects.lights, ...found.flatMap(({ fires }) => fires.map(p => ({ ...p, kind: 'fire' as const, radius: 6 })))] },
    town: { walls: [...scene.town.walls, ...found.flatMap(({ walls }) => walls.map(points => ({ points, closed: false })))], gates: [...scene.town.gates, ...found.flatMap(({ doors }) => doors)] },
  };
}

/** The picture of the map with the ground floor of the houses in place of their roofs. `leaves`: doors ajar. */
export async function openPicture(blob: Blob, rect: ExportRect, opened: readonly OpenHouse[], leaves = false): Promise<Blob> {
  if (!opened.length) return blob;
  const source = await createImageBitmap(blob),
    canvas = document.createElement('canvas');
  Object.assign(canvas, { width: source.width, height: source.height });
  try {
    const ctx = canvas.getContext('2d')!,
      scale = canvas.width / rect.width;
    ctx.drawImage(source, 0, 0);
    source.close();
    ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
    // What the eaves covered: a footing of trodden earth.
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = '#8d8064';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const { house, plan } of opened)
      for (const { outer, holes } of house.footprint.filter(shape => isPlanned(shape.outer, plan)))
        for (const ring of [outer, ...holes]) {
          ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
        }
    ctx.stroke();
    ctx.fill('evenodd');
    for (const { plan } of opened) paintStorey(ctx, plan, 0, { floors: true, leaves, arrows: leaves });
    return await canvasPng(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}
