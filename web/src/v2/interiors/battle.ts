/** The houses of a battlemap with their roofs off: their ground floor on the picture, its walls and doors in the scene. */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { World } from '../../gen/types';
import type { ExportRect } from '../../ui/exportCropGeometry';
import { canvasPng } from '../../ui/canvasExport';
import { nativeCitiesOf, nativeCityRecords } from '../nativeProducts';
import { editedNativeCities } from '../nativeSceneEdits';
import type { TableScene } from '../uvtt';
import { rect4, WALKED, type BattleLine, type BattleObjects } from '../vttScene';
import { hasRoof, loneBuildings, placedHouse, type House } from './card';
import { OUTER_WALL, type InteriorPlan, type Point } from './contract';
import { paintStorey } from './draw';
import { housePlan } from './housePlan';
import { widened } from './model';
import { interiorPlan } from './plans';
import { RAMPART } from './ramparts';
import { obstacles } from './sheet';
import { insideRing, isPlanned } from './walls';

export interface OpenHouse {
  house: House;
  plan: InteriorPlan;
}
/** The houses in a frame, drawn inside; those without rooms keep their roof. `draws`: the plan chosen for a house. */
export async function openHouses(world: World, rect: ExportRect, draws: Readonly<Record<string, number>> = {}, progress: (done: number, all: number) => void = () => {}): Promise<OpenHouse[]> {
  if (Math.max(rect.width, rect.height) > WALKED) return [];
  const frame = rect4(rect),
    inside = (ring: readonly Point[]): boolean => ring.some(p => p.x > frame.minX && p.x < frame.maxX && p.y > frame.minY && p.y < frame.maxY),
    inFrame = (list: readonly PlacedBuilding[]): (House | undefined)[] => list.filter(b => b.footprint.some(s => inside(s.outer)) && hasRoof(b)).map(b => placedHouse(b, list)),
    houses = [...editedNativeCities(world, nativeCitiesOf(world), nativeCityRecords(world)).map(({ scene }) => scene?.buildings ?? []), loneBuildings(world)].flatMap(inFrame).filter(house => !!house);
  let done = 0;
  progress(0, houses.length);
  const plans = await Promise.all(
    houses.map(house =>
      housePlan(house, () => interiorPlan(house.card, draws[house.card.id] ?? 0))
        .catch(() => undefined)
        .finally(() => progress(++done, houses.length)),
    ),
  );
  return houses.flatMap((house, i) => (plans[i] && plans[i].storeys[0]?.wall !== 0 && plans[i].fallback < 2 && plans[i].storeys[0].rooms.length ? [{ house, plan: plans[i] }] : []));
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
/** The parts of a line outside every ring. */
function outside({ points, closed }: BattleLine, rings: readonly (readonly Point[])[]): BattleLine[] {
  const out: BattleLine[] = [];
  let run: Point[] | undefined,
    cut = false;
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      at = (t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }),
      crossings = rings.flatMap(ring =>
        ring.flatMap((p, k) => {
          const q = ring[(k + 1) % ring.length],
            d = (b.x - a.x) * (q.y - p.y) - (b.y - a.y) * (q.x - p.x),
            t = ((p.x - a.x) * (q.y - p.y) - (p.y - a.y) * (q.x - p.x)) / d,
            u = ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / d;
          return d && t > 0 && t < 1 && u >= 0 && u <= 1 ? [t] : [];
        }),
      ),
      marks = [0, ...crossings.sort((s, t) => s - t), 1];
    for (let k = 1; k < marks.length; k++) {
      if (rings.some(ring => insideRing(ring, at((marks[k - 1] + marks[k]) / 2)))) {
        run = undefined;
        cut = true;
      } else if (run) run.push(at(marks[k]));
      else out.push({ points: (run = [at(marks[k - 1]), at(marks[k])]), closed: false });
    }
  }
  return cut ? out : [{ points, closed }];
}
/** The walls, doors and fires inside the opened houses, on their ground floor or on the storey the picture shows. */
export function openScene(scene: TableScene, opened: readonly OpenHouse[], storey = 0): TableScene {
  if (!opened.length) return scene;
  const objects = withOpenHouses(scene.objects, opened),
    ids = new Set(opened.map(({ house }) => house.card.id)),
    found = opened.map(({ plan }) => {
      const level = Math.min(storey, plan.storeys.length - 1);
      return obstacles(plan.storeys[level], level === 0);
    }),
    // The town wall stops in the wall of the towers and gatehouses one looks into.
    hollow = opened.flatMap(({ house, plan }) => (house.card.id.startsWith(RAMPART) ? plan.storeys[0].rooms.map(({ outline }) => widened(outline, -0.6 * (plan.storeys[0].wall ?? OUTER_WALL))) : [])),
    curtain = hollow.length ? scene.town.walls.flatMap(line => outside(line, hollow)) : scene.town.walls;
  return {
    ...scene,
    // Those of the plans come with their walls.
    objects: { ...objects, doors: objects.doors.filter(door => !ids.has(door.building)), lights: [...objects.lights, ...found.flatMap(({ fires }) => fires.map(p => ({ ...p, kind: 'fire' as const, radius: 6 })))] },
    town: { walls: [...curtain, ...found.flatMap(({ walls }) => walls.map(points => ({ points, closed: false })))], gates: [...scene.town.gates, ...found.flatMap(({ doors }) => doors)] },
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
