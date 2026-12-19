import type { World, UrbanLayer } from '../gen/types';
import { offsetRibbon } from '../gen/core/geom';
import { enclosurePlan } from '../render/curtainPlan';
import { cityBridgeStreets, cityRegionalNetwork } from '../render/cityBridges';
import type { Shape, Street } from '../../../rust/bridge/urban';
import type { RenderScene } from './renderScene';
import { minimalWaterPolygons, type MinimalFeature } from '../render/flatMapGeometry';

const polygon = (layer: string, shape: Shape): MinimalFeature => ({ layer, points: shape.outer, holes: shape.holes, closed: true });

/** Adapts only retained products. No city renderer, roof builder, naming engine or display worker. */
/** `roofOf`: a fill colour per native building id; its buildings then go to the layer `building#rrggbb` (`landmark#…`). */
export function* minimalFeatures(world: World, scene: Pick<RenderScene, 'cities' | 'cityByKey'>, parcels = false, showsStreet?: (street: Pick<Street, 'role'>) => boolean, roofOf?: (id: string) => string | undefined, markReserveBlocks = false): Generator<MinimalFeature> {
  for (const area of world.landuse?.areas ?? []) yield { layer: area.kind, points: area.poly, holes: area.holes, closed: true };
  // These are the projection's retained coast/lake rings, already derived from native water at generation time.
  for (const sea of minimalWaterPolygons([...world.terrain.coastline, ...(world.terrain.islands ?? [])])) yield { ...sea, layer: 'sea' };
  yield* minimalWaterPolygons(world.terrain.lakes);
  for (const river of world.terrain.rivers) {
    if (river.path.length < 2) continue;
    const widths = river.path.map((_, i) => Math.max(0.5, river.width[i] ?? 1));
    yield { layer: 'river', closed: true, points: offsetRibbon(river.path, widths) };
  }
  // Town streets the road editor exposes as roads (`urban`) are drawn once, as the streets of their layout.
  const layouts = scene.cities.flatMap(city => city.layouts);
  const regional = cityRegionalNetwork(
    world.roads?.filter(r => !r.urban),
    world.bridges,
    layouts,
  );
  for (const road of regional.roads ?? []) for (let i = 1; i < road.path.length; i++) yield { layer: road.kind === 'track' ? 'path' : road.kind, points: [road.path[i - 1], road.path[i]] };
  for (const { a, b, width } of regional.bridges ?? []) yield { layer: 'bridge', points: offsetRibbon([a, b], width), closed: true };
  for (const street of cityBridgeStreets(layouts, [])) {
    if (street.role !== 'bridge' || street.path.length < 2 || (showsStreet && !showsStreet(street))) continue;
    yield {
      layer: 'bridge',
      points: offsetRibbon(
        street.path,
        street.path.map((_, i) => street.widths[i] ?? street.widths[0] ?? 4),
      ),
      closed: true,
    };
  }
  const nativeKeys = new Set(Object.keys(scene.cityByKey));
  for (const city of scene.cities) {
    for (const layout of city.layouts) {
      for (const block of layout.blocks) {
        if (block.kind === 'deleted') continue;
        const reserve = markReserveBlocks && (block.kind === 'reserve' || block.kind.startsWith('reserve:'));
        yield polygon(reserve ? 'reserve' : 'block', block.shape);
      }
      for (const quarter of layout.quarters) yield polygon('quarter', quarter.shape);
      for (const street of layout.streets) {
        if (street.role === 'bridge' || (showsStreet && !showsStreet(street))) continue;
        for (let i = 1; i < street.path.length; i++) yield { layer: street.rank <= 1 ? 'streetMajor' : 'streetMinor', points: [street.path[i - 1], street.path[i]] };
      }
      for (const wall of layout.enclosures ?? []) {
        const plan = enclosurePlan(wall);
        for (const { points, closed } of plan?.pieces ?? []) yield { layer: 'wall', points, closed };
        for (const jamb of plan?.jambs ?? []) yield polygon('wall-work', jamb);
        for (const tower of wall.towers_detail ?? []) yield polygon('wall-work', tower.footprint);
        for (const gate of wall.gatehouses ?? []) for (const mass of gate.masses ?? []) yield polygon('wall-work', mass);
      }
      for (const waterway of layout.structure?.waterways ?? []) {
        yield polygon('water', waterway.shape);
        for (const bridge of waterway.crossings) yield polygon('bridge', bridge);
      }
    }
    if (parcels) for (const partition of city.partitions ?? []) for (const parcel of partition.parcels) yield polygon('parcel', parcel.shape);
    const landmarkParcels = new Set(city.sites?.filter(site => site.programme?.landmark).map(site => site.parcel_id));
    if (city.scene?.buildings.length) {
      for (const building of city.scene.buildings) {
        const layer = landmarkParcels.has(building.parcel_id) || (building as typeof building & { programme?: { landmark?: boolean } }).programme?.landmark ? 'landmark' : 'building',
          roof = roofOf?.(building.id);
        for (const shape of building.footprint) yield polygon(roof ? layer + '#' + roof.slice(1) : layer, shape);
      }
    } else for (const site of city.sites ?? []) if (site.function !== 'open_space') for (const shape of site.surface) yield polygon(site.programme?.landmark ? 'landmark' : 'building', shape);
  }
  function* urbanFeatures(urban: UrbanLayer): Generator<MinimalFeature> {
    for (const block of urban.blocks) yield { layer: 'block', points: block, closed: true };
    for (const street of urban.streets) {
      if (showsStreet && !showsStreet(street)) continue;
      for (let i = 1; i < street.path.length; i++) yield { layer: street.rank <= 1 ? 'streetMajor' : 'streetMinor', points: [street.path[i - 1], street.path[i]] };
    }
    for (const building of urban.buildings) yield { layer: 'building', points: building.poly, holes: building.courtyards, closed: true };
    for (const landmark of urban.landmarks) yield { layer: 'landmark', points: landmark.poly, closed: true };
    for (const wall of urban.walls ?? []) for (const points of wall.pieces ?? [wall.path]) yield { layer: 'wall', points, closed: !wall.pieces && wall.closed };
  }
  if (!scene.cities.length && world.urban) yield* urbanFeatures(world.urban);
  for (const place of world.settlements ?? []) if (!nativeKeys.has(place.key) && place.urban && place.urban !== world.urban) yield* urbanFeatures(place.urban);
  for (const farm of world.landuse?.farmsteads ?? []) for (const building of farm.buildings ?? []) yield { layer: 'building', points: building, closed: true };
}
