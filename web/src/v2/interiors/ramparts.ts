/** The towers and gatehouses of the town walls, as buildings one can go into. */
import type { World } from '../../gen/types';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { Point, Shape } from '../../../../rust/bridge/urban';
import { nativeCitiesOf } from '../nativeProducts';

/** Of the 3D pieces of the walls (render/city3d/walls.ts), which these buildings stand for. */
export const RAMPART = 'city3d-wall:';
const MIN_ROOM = 2.4;

const step = (from: Point, to: Point, by: number): Point => {
  const l = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) / l) * by, y: from.y + ((to.y - from.y) / l) * by };
};
function building(id: string, role: string, culture: string, footprint: Shape[], entrance: Point, height: number): PlacedBuilding {
  // The platform is a parapet above the last ceiling.
  const eave = Math.max(3, height - 0.8),
    floors = Math.max(1, Math.min(4, Math.round(eave / 4.2)));
  return {
    id,
    function: 'institutional',
    culture: { culture },
    footprint,
    entrance,
    programme: { role, massing: footprint.map(() => ({ floors, eave_m: eave, rise_m: 0, roof: 'flat', ridges: [], cover: 'stone', wall: 'stone', tone: 0.5, openings: 'none' })) },
  } as unknown as PlacedBuilding;
}

/** One is let in from the town, or from the passage of the gate. */
export function rampartBuildings(world: World): PlacedBuilding[] {
  return nativeCitiesOf(world)
    .flatMap(city => city.layouts ?? [])
    .flatMap((layout, li) =>
      (layout.enclosures ?? []).flatMap((wall, ei) => {
        // A post of a palisade has no room.
        if (wall.kind !== 'wall' || !wall.path.length) return [];
        const id = `${RAMPART}${li}:${ei}`,
          heart = { x: wall.path.reduce((sum, p) => sum + p.x, 0) / wall.path.length, y: wall.path.reduce((sum, p) => sum + p.y, 0) / wall.path.length },
          towers = (wall.towers_detail ?? []).flatMap((tower, ti) =>
            tower.radius_m >= MIN_ROOM && tower.footprint?.outer.length > 2 ? [building(`${id}:tower:${ti}`, 'defence.tower', layout.culture ?? '', [tower.footprint], step(tower.center, heart, tower.radius_m + 1), tower.height_m || (wall.height_m ?? 7) + 3)] : [],
          ),
          gates = (wall.gatehouses ?? []).flatMap((gate, gi) => {
            const [a, b] = gate.passage ?? [];
            return gate.masses?.length && a && !['timber', 'shore', 'water'].includes(gate.kind) ? [building(`${id}:gate:${gi}`, 'defence.gate', layout.culture ?? '', gate.masses, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gate.height_m)] : [];
          });
        return [...towers, ...gates];
      }),
    );
}
