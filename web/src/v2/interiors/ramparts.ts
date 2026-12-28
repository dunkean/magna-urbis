/** The towers and gatehouses of the town walls, as buildings one can go into. */
import type { World } from '../../gen/types';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { Enclosure, Point, Shape } from '../../../../rust/bridge/urban';
import { siteVisualScene } from '../../ui/urbanSilhouettes';
import { city3dWalls } from '../../render/city3d/walls';
import { CITY3D_MATERIALS } from '../../render/city3d/materials';
import type { PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import { nativeCitiesOf } from '../nativeProducts';

/** Of the 3D pieces of the walls (render/city3d/walls.ts), which these buildings stand for. */
export const RAMPART = 'city3d-wall:';

// The map raises the parapet, timber roofs and gate lintel with its wall renderer.
// Keep only a pointer while browsing the map. Build the mesh on the first card.
const sources = new WeakMap<PlacedBuilding, { wall: Enclosure; suffix: string; scene?: PlacementBatch }>();
/** Narrower, a tower is a post: it has its card, and no roof to take off the map. */
const MIN_ROOM = 2.4;
const roofless = new WeakSet<PlacedBuilding>();
/** The posts of a palisade and the plain gates, whose 3D stays on the map when the roofs are off. */
export const isRoofless = (building: PlacedBuilding): boolean => roofless.has(building);
export function rampartScene(building: PlacedBuilding): PlacementBatch | undefined {
  const source = sources.get(building);
  if (!source || source.scene) return source?.scene;
  const { wall, suffix } = source;
  const pieces = city3dWalls([{ ...wall, moat: undefined, ditch: [], outworks: [], bastions: [], attached: [] }], undefined, 'card', building.culture.culture);
  const piece = pieces.find(p => p.id === RAMPART + 'card:0:' + suffix);
  if (!piece) return;
  return (source.scene = { schema_version: '1', generator_version: 'city3d-wall', materials: CITY3D_MATERIALS, buildings: [{ ...piece, id: building.id }], open_spaces: [], refusals: [] });
}
const step = (from: Point, to: Point, by: number): Point => {
  const l = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) / l) * by, y: from.y + ((to.y - from.y) / l) * by };
};
export function rampart(id: string, role: string, culture: string, footprint: Shape[], entrance: Point, height: number): PlacedBuilding {
  // The platform is a parapet above the last ceiling.
  const eave = Math.max(3, (height || 7) - 0.8),
    floors = Math.max(1, Math.min(4, Math.round(eave / 4.2)));
  const programme = { role, massing: footprint.map(() => ({ floors, eave_m: eave, rise_m: 0, roof: 'flat', ridges: [], cover: 'stone', wall: 'stone', tone: 0.5, openings: 'none' })) };
  return siteVisualScene([{ id, parcel_id: id, offset: 0, function: 'collective', culture: { culture, pack: '', mode: 'historical_inspired', borrowing: null }, surface: footprint, entrance, programme, preview: true, ground_z_m: 0, access_id: '' }]).buildings[0];
}

/** One is let in from the town, or from the passage of the gate. */
export function rampartBuildings(world: World): PlacedBuilding[] {
  return nativeCitiesOf(world)
    .flatMap(city => city.layouts ?? [])
    .flatMap((layout, li) =>
      (layout.enclosures ?? []).flatMap((wall, ei) => {
        if (!wall.path.length) return [];
        const id = `${RAMPART}${li}:${ei}`,
          heart = { x: wall.path.reduce((sum, p) => sum + p.x, 0) / wall.path.length, y: wall.path.reduce((sum, p) => sum + p.y, 0) / wall.path.length },
          towers = (wall.towers_detail ?? []).flatMap((tower, ti) =>
            tower.footprint?.outer.length > 2 ? [rampart(`${id}:tower:${ti}`, 'defence.tower', layout.culture ?? '', [tower.footprint], step(tower.center, heart, tower.radius_m + 1), tower.height_m || (wall.height_m ?? 7) + 3)] : [],
          ),
          gates = (wall.gatehouses ?? []).flatMap((gate, gi) => {
            const [a, b] = gate.passage ?? [];
            const shapes = gate.masses?.length ? gate.masses : gate.shape?.outer.length ? [gate.shape] : [];
            return shapes.length && a && b ? [rampart(`${id}:gate:${gi}`, 'defence.gate', layout.culture ?? '', shapes, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gate.height_m)] : [];
          });
        const parts = [...towers, ...gates];
        for (const part of parts) {
          const suffix = part.id.slice(id.length + 1),
            [what, index] = suffix.split(':'),
            gate = wall.gatehouses?.[Number(index)];
          sources.set(part, { wall, suffix });
          if (wall.kind !== 'wall' || (what === 'tower' ? !(wall.towers_detail![Number(index)].radius_m >= MIN_ROOM) : !gate?.masses?.length || ['timber', 'shore', 'water'].includes(gate.kind))) roofless.add(part);
        }
        return parts;
      }),
    );
}
