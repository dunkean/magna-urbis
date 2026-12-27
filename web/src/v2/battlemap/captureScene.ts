/**
 * Reads the semantic scene of a frame (scene.ts) from the world on screen: the water the ground draws, the crowns of its
 * woods and yards, the buildings with their lights and hearths, the boats at the quays.
 */
import type { World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import type { Shape } from '../../../../rust/bridge/urban';
import type { Building3dVisual } from '../../render/urbanBuildingGeometry';
import { building3dHeight } from '../../render/urbanBuildingGeometry';
import { buildCityScene } from '../../render/city/model/scene';
import { blockLamps, hearthLit, nightHouseLights, parcelLamps, streetLamps, type NightHouse } from '../../render/cityNight';
import { cityCanopy, yardCanopySteps } from '../../render/cityGrove';
import { moatFill, moatForm, moatState } from '../../render/moatModel';
import { cityPaletteLook } from '../../render/style/cityPalette';
import { resolveSettingsAppearance } from '../appearance';
import { displayTerrainSettings } from '../displayBiome';
import { materialConfiguration } from '../display/materialInputs';
import { exportRoots, exportTreeInputs } from '../exportTrees';
import { drawnNativeCities } from '../nativeSceneEdits';
import { renderScene } from '../renderScene';
import { chimneyPoint, clipDomain, emptyScene, frameContains, ringArea, roundPoint as r2, type BattlemapScene, type Domain, type Frame, type Ring, type SceneBuilding, type OpenedHouses } from './scene';

type Points = readonly { x: number; y: number }[];
const flat = (ring: Points): Ring => ring.flatMap(p => [r2(p.x), r2(p.y)]);
const domainOf = (shape: { outer: Points; holes?: readonly Points[] }): Domain => [flat(shape.outer), ...(shape.holes ?? []).map(flat)];
/** Things rooted this far out of the frame still reach into it: crowns, light pools, smoke. */
const MARGIN = 12;
/** Under this floor area (m²) a building is a shed without a hearth. */
const HEATED_AREA = 45;
const WET: ReadonlySet<string> = new Set(['marsh', 'stagnant', 'low', 'full', 'tidal']);

/** Runs generator work in slices, so that a capture never freezes the page. */
async function finish<T>(steps: Generator<void, T>): Promise<T> {
  for (let until = performance.now() + 12; ;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() < until) continue;
    await new Promise(resolve => setTimeout(resolve));
    until = performance.now() + 12;
  }
}

function buildingOf(building: Building3dVisual): SceneBuilding | undefined {
  const outer = building.footprint[0];
  if (!outer || outer.outer.length < 3) return undefined;
  const rings = domainOf(outer),
    out: SceneBuilding = { rings, height: r2(building3dHeight(building)) };
  const use = building.function,
    heated = use === 'domestic' || use === 'mixed' || use === 'collective' || use === 'workshop';
  if (heated && ringArea(rings[0]) >= HEATED_AREA) {
    const ridge = 'cartographic' in building ? building.cartographic?.ridges[0] : undefined;
    out.chimney = chimneyPoint(building.id, rings[0], ridge && [ridge[0].x, ridge[0].y, ridge[1].x, ridge[1].y]);
  }
  return out;
}

/** `opened`: houses shown without their roof, which have neither smoke nor the shade of a roof. */
export async function captureScene(world: World, settings: V2Settings, frame: Frame, opened?: OpenedHouses): Promise<BattlemapScene> {
  const crops: Domain[] = [],
    scene = { ...emptyScene(frame), crops },
    look = resolveSettingsAppearance(settings, world, 'export'),
    towns = drawnNativeCities(world),
    inside = (x: number, y: number, pad = MARGIN) => frameContains(frame, x, y, pad);

  const configuration = materialConfiguration(renderScene(world, settings).terrain, displayTerrainSettings(settings, world.mapSize), look, world, towns, true, '');
  const rivers = configuration?.rivers;
  if (rivers)
    for (let i = 0; i + 8 < rivers.length; i += 9) {
      const [x0, y0, x1, y1, w0, w1] = rivers.subarray(i, i + 6),
        pad = Math.max(w0, w1);
      if (Math.max(x0, x1) < frame.x0 - pad || Math.min(x0, x1) > frame.x0 + frame.width + pad || Math.max(y0, y1) < frame.y0 - pad || Math.min(y0, y1) > frame.y0 + frame.height + pad) continue;
      scene.rivers.push([r2(x0), r2(y0), r2(x1), r2(y1), r2(w0), r2(w1)]);
    }
  const still = (domain: Domain): void => {
    const clipped = clipDomain(domain, frame, MARGIN);
    if (clipped.length) scene.waters.push(clipped);
  };
  const { coastline, islands = [], lakes } = world.terrain;
  if (coastline.length) still([...coastline, ...islands].map(flat));
  for (const lake of lakes) still([flat(lake)]);

  for (const area of world.landuse?.areas ?? []) {
    if ((area.kind !== 'field' && area.kind !== 'meadow') || area.stage === 'fallow' || area.stage === 'cleared') continue;
    // Each strip carries its own crop, so its own colour.
    const plots: Domain[] = area.strips?.length ? area.strips.map(strip => [flat(strip)]) : [[flat(area.poly), ...(area.holes ?? []).map(flat)]];
    for (const plot of plots) {
      const clipped = clipDomain(plot, frame, MARGIN);
      if (clipped.length) crops.push(clipped);
    }
  }

  for (const town of towns) {
    const buildings = town.scene?.buildings ?? [],
      plan = buildCityScene(town.layouts, town.programmePartitions ?? town.partitions ?? []),
      lamps: number[] = [],
      addLight = (x: number, y: number, reach: number, strength: number): void => {
        if (inside(x, y)) scene.lights.push([r2(x), r2(y), r2(reach), r2(strength)]);
      };
    for (const building of buildings) {
      const first = building.footprint[0]?.outer;
      if (!first?.some(p => inside(p.x, p.y))) continue;
      const kept = opened && building.id in opened.draws ? undefined : buildingOf(building);
      if (kept) scene.buildings.push(kept);
      nightHouseLights(building as NightHouse, addLight);
    }
    const camp = (layout: number): boolean => hearthLit(plan.layouts[layout]?.culture);
    for (const street of plan.streets) streetLamps(street, camp(street.layout), lamps);
    for (const block of plan.blocks) blockLamps(block, camp(block.layout), lamps);
    for (const parcel of plan.parcels) parcelLamps(parcel, camp(parcel.layout), lamps);
    for (let i = 0; i < lamps.length; i += 4) addLight(lamps[i], lamps[i + 1], lamps[i + 2], lamps[i + 3]);

    const yards = cityPaletteLook(look.city.palette).townTrees;
    const crowns = [...cityCanopy(town.layouts, town.scene?.buildings).trees, ...(yards ? await finish(yardCanopySteps(plan.parcels, buildings, yards.yardScale, plan.layouts)) : [])];
    for (const crown of crowns) if (inside(crown.x, crown.y, crown.r)) scene.crowns.push([r2(crown.x), r2(crown.y), r2(crown.r)]);
    for (const layout of town.layouts) {
      for (const item of (layout.structure?.quays ?? []) as readonly { kind: string; shape: Shape }[]) if (item.kind === 'boat' && item.shape.outer.some(p => inside(p.x, p.y, 0))) scene.boats.push(flat(item.shape.outer));
      for (const wall of layout.enclosures ?? []) {
        if (!wall.moat) continue;
        const form = moatForm(wall),
          state = moatState(wall);
        // The band between the two lips. The picture says how much of it is water (waterMask.ts).
        for (const run of wall.moat.runs ?? []) {
          const wet = run.reaches.some(reach => WET.has(moatFill(reach.supply === 'fed' ? 'wet' : reach.supply, 0, form, undefined, state)));
          if (wet) still(run.closed ? [flat(run.outer), flat(run.inner)] : [[...flat(run.outer), ...flat([...run.inner].reverse())]]);
        }
      }
    }
  }

  const trees = await exportTreeInputs(world, settings);
  if (trees) {
    const { w, h, cell, data } = world.terrain.height,
      heightAt = (x: number, y: number): number => data[Math.max(0, Math.min(h - 1, Math.floor(y / cell))) * w + Math.max(0, Math.min(w - 1, Math.floor(x / cell)))],
      area = { x: Math.max(0, frame.x0 - MARGIN), y: Math.max(0, frame.y0 - MARGIN), width: frame.width + 2 * MARGIN, height: frame.height + 2 * MARGIN };
    const roots = await finish(exportRoots({ ...trees, height: heightAt }, area));
    for (const { data, at } of roots) if (data[at + 3] > 0.8) scene.crowns.push([r2(data[at]), r2(data[at + 1]), r2(data[at + 3])]);
  }
  if (opened && Object.keys(opened.draws).length) scene.opened = opened;
  return scene;
}
