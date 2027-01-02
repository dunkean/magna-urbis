/**
 * One building of the gallery, from its culture, type and seed to the vertices the map's program draws. Every step is the
 * map's: the engine's free lot, the town's volumes and meshes (blockPart) and the paint of the Satellite town (roofFrame, slotLooks).
 */
import servicesJson from '../../../rust/crates/core/src/urban/services.json';
import type { PlacedBuilding, PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { FreePlotBuilding, FreePlotRequest } from '../../../rust/bridge/urbanFreePlot';
import { roofFrame, type VolumeTownLook } from '../render/city/buildingLook';
import { buildCityBuildings } from '../render/city/model/buildings';
import { city3dScene } from '../render/city3d/scene';
import { homeCrowns } from '../render/cityGrove';
import { houseSurfaceCount, houseSurfacesFrom } from '../render/houseSurfaceTexture';
import { houseRecord } from '../render/houseTypes';
import { roofSceneSun } from '../render/roofPlaneLight';
import type { UrbanBuildingAppearance } from '../render/urbanBuildingStyle';
import { shapePlan } from '../render/shapes/planRecord';
import { isYardMesh, type BuildingTriangle } from '../render/urbanBuildingGeometry';
import { blockPart, worldPaint, worldSeat, type BuildingBlock, type TownAltitudes } from '../render/world/buildingsBlocks';
import { BUILDING_STRIDE, LOOK_TABLE_WIDTH, slotLooks } from '../render/world/buildingsMesh';
import { BuildingColorSlots } from '../render/world/buildingsSlots';
import { siteVisualScene } from '../ui/urbanSilhouettes';
import { buildingDefaults } from '../v2/buildingDefaults';
import { GALLERY_LIGHTING, GALLERY_PALETTE } from './light';
import { neighbours } from './neighbours';
import type { Facts, Job, Made } from './protocol';
import { zoneOf } from './seeds';
import { YARD_HOUSE, YARD_TYPE, yardOf } from './yard';

type Entry = { role: string; landmark?: boolean };
const services = servicesJson as unknown as { families: Record<string, Entry[]>; cultureServices: Record<string, Entry[]>; rural: Entry[]; harbour: Entry[] };
/** The engine's landmarks (roles.rs `is_landmark`). */
const landmarks = new Set([...Object.values(services.families).flat(), ...Object.values(services.cultureServices).flat(), ...services.rural, ...services.harbour].filter(entry => entry.landmark).map(entry => entry.role));

const sun = roofSceneSun(GALLERY_LIGHTING);
const frame = roofFrame({ palette: GALLERY_PALETTE, mpp: 0.1, dpr: 1, diagnostic: 'none', rendered: true, sun });
const level = { heightAt: () => 0 } as unknown as Parameters<typeof worldSeat>[0];
const seat = worldSeat(level, 1);
const noSnow = { get: () => 0 } as unknown as TownAltitudes;

export interface Engine {
  urban_free_plot(request: string): string;
}

/** The building of the engine alone on its lot, as a town's list of buildings. */
export function engineBuilding(engine: Engine, job: Pick<Job, 'culture' | 'role' | 'seed'>): { batch: PlacementBatch; lot: [number, number]; plan: FreePlotBuilding } {
  const { culture, seed } = job,
    role = job.role === YARD_TYPE ? YARD_HOUSE : job.role,
    { width, depth, wealth } = buildingDefaults(culture, role, seed),
    zone = zoneOf(role, seed),
    request: FreePlotRequest = { role, culture, width, depth, seed, wealth, ...(zone ? { zone } : {}) },
    plan: FreePlotBuilding = JSON.parse(engine.urban_free_plot(JSON.stringify(request))),
    id = `${culture}|${role}|${seed}`;
  const programme = { role, wealth, landmark: landmarks.has(role), massing: plan.parts.map(part => part.massing) };
  return {
    lot: [width, depth],
    plan,
    batch: siteVisualScene([
      {
        id,
        parcel_id: id,
        offset: 0,
        function: plan.function,
        culture: { culture, pack: plan.pack, mode: 'historical_inspired', borrowing: null },
        programme,
        surface: plan.parts.map(part => part.shape),
        preview: true,
        ground_z_m: 0,
        entrance: { x: 0, y: depth / 2 },
        access_id: '',
      },
    ]),
  };
}
/** The building of a job as it stands in the gallery: on its lot. */
export function shownBuilding(engine: Engine, job: Pick<Job, 'culture' | 'role' | 'seed'>): { batch: PlacementBatch; shown: PlacedBuilding; facts: Facts } {
  const { batch, lot, plan } = engineBuilding(engine, job),
    shown = batch.buildings[0];
  if (!shown) throw new Error('This building has no volume.');
  const facts = factsOf(shown, job.role, lot, plan);
  // No window gives on the wall of a neighbour (houseTypeRear.ts).
  Object.assign((shown as { programme?: object }).programme ?? {}, { party: neighbours(facts).map(({ edge, back, face, top }) => [edge, back, edge, face, top]) });
  if (job.role === YARD_TYPE) return { batch: { ...batch, buildings: [shown, ...yardOf(shown, job.culture, job.seed, buildingDefaults(job.culture, YARD_HOUSE, job.seed).wealth ?? 0.5)] }, shown, facts };
  return { batch, shown, facts };
}

const appearanceAt = (detail: Job['detail'], wear?: Job['wear']): UrbanBuildingAppearance => ({ style: 'cartographic', roof: detail, wear, diagnostic: 'none', palette: GALLERY_PALETTE });
// From High up a building has the level of the houses next to the camera, as in a town: the reveals, frames, rafters, verge tiles and sills are
// drawn there alone (buildingsMesh.ts levelPaint). Low has no such level and Minimal draws its boxes however near.
const blockOf = (buildings: BuildingBlock['buildings'], detail: Job['detail']): BuildingBlock => ({ origin: [0, 0], buildings, yard: false, nearest: detail === 'minimal' || detail === 'flat' ? 0 : detail === 'v2' ? 1 : 2, levels: 3 }) as unknown as BuildingBlock;

/** The house raised as in a town. What closes its yard already is a mesh: towns add it after their houses are raised. */
const raised = (batch: PlacementBatch): PlacementBatch => {
  const scene = city3dScene({ ...batch, buildings: batch.buildings.filter(building => !isYardMesh(building)) });
  return { ...scene, buildings: [...scene.buildings, ...batch.buildings.filter(building => isYardMesh(building))] };
};

/** The faces of the finished mesh with their materials, for the audit of the buildings (scripts/building_checks). */
export function galleryFaces(batch: PlacementBatch, detail: Job['detail']): BuildingTriangle[] {
  const scene = raised(batch),
    faces: BuildingTriangle[] = [],
    paint = { ...worldPaint(scene, appearanceAt(detail), noSnow), sun, onFace: (face: BuildingTriangle) => void faces.push(face) };
  blockPart(blockOf(scene.buildings, detail), 0, paint, seat, 0, scene.buildings.length);
  return faces;
}

/** One array over the town's own block mesher: a block of one building. */
function mesh(batch: PlacementBatch, { detail, wear }: Pick<Job, 'detail' | 'wear'>): Pick<Made, 'vertices' | 'look' | 'bounds' | 'surfaces'> {
  const scene = raised(batch),
    appearance = appearanceAt(detail, wear),
    items = new Map(buildCityBuildings(batch, undefined, { roofs: false }).items.map(item => [item.id, item])),
    look: VolumeTownLook = { frame, item: id => items.get(id) },
    slots = new BuildingColorSlots(),
    paint = { ...worldPaint(scene, appearance, noSnow, look, slots), sun };
  const vertices = blockPart(blockOf(scene.buildings, detail), detail === 'minimal' ? 2 : 0, paint, seat, 0, scene.buildings.length);
  const table = new Float32Array(Math.max(1, Math.ceil(slots.length / LOOK_TABLE_WIDTH)) * LOOK_TABLE_WIDTH * 4);
  slotLooks(slots, 0, slots.length, paint, table);
  const bounds: Made['bounds'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += BUILDING_STRIDE) {
    const x = vertices[i],
      z = vertices[i + 1] + vertices[i + BUILDING_STRIDE - 1],
      y = vertices[i + 2];
    bounds[0] = Math.min(bounds[0], x);
    bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.min(bounds[2], z);
    bounds[3] = Math.max(bounds[3], x);
    bounds[4] = Math.max(bounds[4], y);
    bounds[5] = Math.max(bounds[5], z);
  }
  if (!Number.isFinite(bounds[0])) throw new Error('This building has no volume.');
  return { vertices, look: table, bounds, surfaces: houseSurfaceCount() };
}

/** Types built wall against wall in a street. */
const IN_ROWS = new Set(['dwelling.row', 'dwelling.shop', 'dwelling.townhouse', 'dwelling.tenement']);
function factsOf(building: PlacedBuilding, role: string, lot: [number, number], plan: FreePlotBuilding): Facts {
  const points = building.footprint.flatMap(part => part.outer),
    xs = points.map(p => p.x),
    ys = points.map(p => p.y),
    at: Facts['plan'] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    record = houseRecord(building)?.record,
    home = plan.parts.some(({ massing }) => massing.volumes?.some(volume => shapePlan((volume as { plan?: unknown }).plan)));
  return { lot, size: [at[2] - at[0], at[3] - at[1]], plan: at, height: plan.height, floors: record?.floors ?? plan.floors, ...(record ? { houseType: record.type, trade: record.who } : {}), redrawn: !!record || home, front: at[3], row: IN_ROWS.has(role) };
}

export async function produce(engine: Engine, job: Job, known: number): Promise<Made> {
  const started = performance.now(),
    { batch, shown, facts } = shownBuilding(engine, job),
    made = mesh(batch, job);
  facts.front = made.bounds[4];
  const crowns = homeCrowns([shown]),
    grove = crowns.length ? (await import('./trees')).treesOf(crowns) : undefined;
  if (grove) made.bounds = made.bounds.map((v, i) => (i < 2 ? Math.min(v, grove.box[i]) : i > 2 ? Math.max(v, grove.box[i - 1]) : v)) as Made['bounds'];
  const inside = job.inside ? (await import('./inside')).insideOf(shown, facts.floors, facts.height) : undefined;
  return { id: job.id, ...made, facts, trees: grove?.trees, inside, named: { first: known, list: houseSurfacesFrom(known) }, ms: performance.now() - started };
}
