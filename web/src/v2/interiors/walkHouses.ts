/** A street door and its plan must overlap. A mismatched plan stays closed. */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { surfaceArea } from '../../render/city3d/roofGeometry';
import { streetDoors } from './streetDoor';
import type { Building3dVisual } from '../../render/urbanBuildingGeometry';
import type { View } from '../../render/view';
import { WALK_EYE_HEIGHT } from '../../render/world/camera';
import type { WorldRelief } from '../../render/world/contract';
import { walkingEye, type WalkInteriors } from '../../render/world/navigation';
import { houseGround, type OpenHouseMesh, type OpenHousesLayer } from '../../render/world/openHousesLayer';
import { WALK_RADIUS, type Terrain3dCollisions } from '../../render/world/terrain3dCollisions';
import type { MapState } from '../display/mapState';
import { hasRoof, placedHouse } from './card';
import { housePlan } from './housePlan';
import { interiorPlan } from './plans';
import { walkFloor, type WalkFloor } from './walkFloor';

export { streetDoors } from './streetDoor';

const building = (b: Building3dVisual): b is PlacedBuilding => !('projection' in b || 'yard' in b || b.walkSolids || b.recipe_id.startsWith('city3d-')) && b.function !== 'open_space';
interface Candidate {
  b: PlacedBuilding;
  draw: number;
  world: MapState['world'];
  doors: ReturnType<typeof streetDoors>;
  asked?: boolean;
  room?: WalkFloor;
  mesh?: OpenHouseMesh;
}

export function walkHouses(index: Terrain3dCollisions, map: Pick<MapState, 'world' | 'settings'>, layer: () => Pick<OpenHousesLayer, 'enter' | 'show'> | undefined, terrain: () => WorldRelief | undefined): WalkInteriors {
  let near: Candidate | undefined, inside: { room: WalkFloor; street: View; ground: number; layer: NonNullable<ReturnType<typeof layer>> } | undefined;
  const draw = (id: string) => map.settings?.interiors?.[id] ?? 0;
  // Lighting changes also repaint the town. Only a new world, collision scene, draw or renderer ends a visit.
  const valid = () => !near || (near.world === map.world && near.draw === draw(near.b.id) && (!inside || inside.layer === layer()));
  async function prepare(c: Candidate) {
    const { b } = c;
    const at = b.footprint[0].outer[0];
    const house = placedHouse(b, index.neighbours(at.x, at.y, 60).filter(building));
    if (!house || house.card.bodies.some(p => p.floors > 8)) return;
    const plan = await housePlan(house, () => interiorPlan(house.card, c.draw, false));
    if (near !== c || !valid()) return;
    const front = plan.storeys[0]?.doors.find(d => d.front);
    if (!front || Math.hypot(front.at.x - house.card.entrance.x, front.at.y - house.card.entrance.y) > 0.25) return;
    // Build the mesh in short slices. Abandon the remaining work if the visitor moved on.
    const steps = walkFloor(house, plan);
    let start = performance.now(),
      step = steps.next();
    while (!step.done) {
      if (performance.now() - start >= 4) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (near !== c || !valid()) return;
        start = performance.now();
      }
      step = steps.next();
    }
    const room = step.value;
    if (!room) return;
    const { data, count, centre, radius, corners } = room.model;
    c.mesh = { id: b.id, key: 'walk/' + b.id, data, count, x: centre.x, y: centre.y, radius: Math.hypot(radius, room.roof), corners };
    c.room = room;
  }
  function reset() {
    near = undefined;
    const was = inside;
    inside = undefined;
    was?.layer.show([]);
    return was?.street;
  }
  function altitude() {
    const { room, ground } = inside!;
    const eye = ground + room.height + WALK_EYE_HEIGHT;
    if (room.crossing === 1) return eye;
    const street = walkingEye(terrain(), room.position.x, room.position.y);
    return street + (eye - street) * room.crossing;
  }
  function position(view: View): View {
    const { room } = inside!;
    return { ...view, cx: room.position.x, cy: room.position.y, eye: altitude(), indoor: true };
  }
  return {
    valid,
    reset,
    get eye() {
      return inside && altitude();
    },
    contact(view, dx, dy) {
      const b = index.touched;
      if (near && (!valid() || (near.asked && !near.doors.some(d => Math.hypot(d.x - view.cx, d.y - view.cy) < 4)))) near = undefined;
      if (!b || !building(b)) return;
      if (near?.b !== b) {
        if (!hasRoof(b) || !b.footprint.length || surfaceArea(b.footprint) > 600) return;
        near = { b, draw: draw(b.id), world: map.world, doors: streetDoors(b) };
      }
      const door = near.doors.find(d => {
        const x = view.cx - d.x,
          y = view.cy - d.y;
        return dx * d.nx + dy * d.ny < -0.15 * Math.hypot(dx, dy) && Math.abs(x * d.ny - y * d.nx) < d.width / 2 && Math.abs(x * d.nx + y * d.ny - WALK_RADIUS) < 0.13;
      });
      if (!door) return;
      if (!near.asked) {
        near.asked = true;
        // A missing module, invalid plan or failed triangulation leaves the street solid.
        void prepare(near).catch(() => {});
      }
      const { room, mesh } = near,
        ground = terrain(),
        renderer = layer();
      if (!room || !mesh || !renderer || !ground || !room.enter({ x: view.cx, y: view.cy }) || !renderer.enter(mesh)) return;
      inside = { room, street: view, ground: houseGround(mesh, ground), layer: renderer };
      return position(view);
    },
    move(view, dx, dy) {
      const { room } = inside!;
      // Leave space to steer at town walking speed, even at a doorway on a slow frame.
      const scale = Math.min(0.25, 0.35 / Math.hypot(dx, dy));
      if (!room.move(dx * scale, dy * scale)) return position(view);
      const { x: cx, y: cy } = room.position;
      return { ...reset()!, cx, cy, eye: walkingEye(terrain(), cx, cy), pitch: view.pitch, yaw: view.yaw };
    },
  };
}
