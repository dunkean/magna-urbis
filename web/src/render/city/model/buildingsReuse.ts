/**
 * The town items made again after an edit. A house's plan drawing (outline, roof pans, snow patches, shadows) depends on
 * its own record and its culture only, and a local edit gives back the records it did not change
 * (v2/localEditIntern.ts): those take their part of the last build, and the others alone are built.
 */
import type { Shape } from '../../../../../rust/bridge/urban';
import type { PlacedBuilding, PlacementBatch } from '../../../../../rust/bridge/urbanArchitecture';
import { buildCityBuildings, cityBuildingBins, cityBuildingCulture, cityBuildingLink, citySnowAltitudes } from './buildings';
import type { CityBuilding, CityBuildings, CityRoofShape, CityScene } from './contract';

interface BuildOptions {
  roofs: boolean;
  native: boolean;
}
interface Build extends BuildOptions {
  set: CityBuildings;
  /** The first roof pan of each item, and the end of the last one. */
  pans: Uint32Array;
}
/** The last build that holds each record. */
const builds = new WeakMap<PlacedBuilding, Build>();

function buildOf(set: CityBuildings, options: BuildOptions): Build {
  const count = set.items.length,
    pans = new Uint32Array(count + 1),
    owner = set.roofs?.owner;
  let k = 0;
  for (let i = 0; i < count; i++) {
    pans[i] = k;
    while (owner && k < owner.length && owner[k] === i) k++;
  }
  pans[count] = k;
  return { set, pans, ...options };
}

/** Keeps a finished build of a town for the next edit. */
export function keepCityBuildings(set: CityBuildings, options: BuildOptions): void {
  const build = buildOf(set, options);
  for (const item of set.items) builds.set(item.building, build);
}

/** The items of `scene`, equal to `buildCityBuildings`: undefined when less than half of the town was built before. */
export function reuseCityBuildings(scene: Pick<PlacementBatch, 'buildings'>, plan: CityScene, options: BuildOptions): CityBuildings | undefined {
  const kept = scene.buildings.map(building => {
    const build = builds.get(building),
      index = build?.set.byId.get(building.id);
    if (!build || index === undefined || build.roofs !== options.roofs || build.native !== options.native || (options.roofs && !build.set.roofs)) return undefined;
    const item = build.set.items[index];
    return item.building === building && item.material?.culture === cityBuildingCulture(building, plan) ? { build, index } : undefined;
  });
  const fresh = scene.buildings.filter((_, i) => !kept[i]);
  if (fresh.length * 2 > scene.buildings.length) return undefined;
  const made = buildOf(buildCityBuildings({ buildings: fresh }, plan, { ...options, rawRoofs: options.roofs }), options);
  const items: CityBuilding[] = [],
    byId = new Map<string, number>(),
    shapes: CityRoofShape[] = [],
    shadows: Shape[][] = [],
    cover: string[] = [],
    wall: string[] = [],
    tint: (string | undefined)[] = [],
    owner: number[] = [],
    light: number[] = [],
    tone: number[] = [],
    dir: number[] = [],
    flat: number[] = [],
    snow: number[] = [],
    patch: number[] = [],
    grain: number[] = [],
    rim: number[] = [];
  let next = 0;
  for (const [i, building] of scene.buildings.entries()) {
    // A record without a footprint has no item.
    if (!kept[i] && made.set.items[next]?.building !== building) continue;
    const { build, index } = kept[i] ?? { build: made, index: next++ };
    let item = build.set.items[index];
    if (kept[i]) {
      const { parcel, role, family, landmark } = cityBuildingLink(building, plan);
      if (item.parcel !== parcel || item.role !== role || item.family !== family || item.landmark !== landmark) item = { ...item, parcel, role, family, landmark };
    }
    byId.set(building.id, items.length);
    const roofs = build.set.roofs;
    if (options.roofs && roofs) {
      for (let k = build.pans[index]; k < build.pans[index + 1]; k++) {
        shapes.push(roofs.shapes[k]);
        owner.push(items.length);
        light.push(roofs.light[k]);
        cover.push(roofs.cover[k]);
        wall.push(roofs.wall![k]);
        tone.push(roofs.tone[k]);
        dir.push(roofs.dir[k]);
        flat.push(roofs.flat![k]);
        snow.push(roofs.snow![k]);
        patch.push(roofs.patch![k]);
        grain.push(roofs.grain![k]);
        rim.push(roofs.rim![k]);
        tint.push(roofs.tint![k]);
      }
      shadows.push(roofs.shadows[index]);
    }
    items.push(item);
  }
  // The fresh items took the snow line of their own few houses.
  for (const item of made.set.items) item.snowAltitude = undefined;
  citySnowAltitudes(items, plan);
  return {
    items,
    byId,
    bins: cityBuildingBins(items),
    ...(shapes.length
      ? {
          roofs: {
            shapes,
            owner: Uint32Array.from(owner),
            light: Float32Array.from(light),
            cover,
            wall,
            tone: Float32Array.from(tone),
            dir: Float32Array.from(dir),
            flat: Uint8Array.from(flat),
            snow: Float32Array.from(snow),
            patch: Uint8Array.from(patch),
            grain: Uint8Array.from(grain),
            rim: Uint8Array.from(rim),
            tint,
            shadows,
          },
        }
      : {}),
  };
}
