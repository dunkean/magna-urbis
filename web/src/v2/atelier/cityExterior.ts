import { standaloneFarmstead } from '../standaloneBuildings';
import { city3dFarmBuildings, city3dFarmSources } from '../../render/city3d/display';
import { city3dScene } from '../../render/city3d/scene';
import { eachBuildingTriangle, type BuildingTriangle, type Building3dVisual } from '../../render/urbanBuildingGeometry';
import { rgb, STRIDE, type HouseModel } from '../interiors/model';
import type { RoofRange } from './pickVolume';
import { projectCity } from './projection';
import { keptCity, keptIsolatedScene } from './citySource';
import type { Design } from './types';

// Same placed sources, silhouette stage and final Extra geometry as the
// world's standalone pass. The workshop owns the ground disc and camera.
export function cityExterior(d: Design, base: HouseModel, ranges?: RoofRange[]): HouseModel {
  const site = keptIsolatedScene(d);
  if (site) return mapExterior(city3dScene(site).buildings, base, d, ranges);
  const native = keptCity(d);
  const city = native ?? projectCity(d, base.centre);
  const buildings = city3dFarmBuildings(city3dFarmSources([standaloneFarmstead(city)], undefined, undefined), {});
  return mapExterior(buildings, base, d, ranges);
}

export function mapExterior(buildings: readonly Building3dVisual[], base: HouseModel, d?: Design, ranges?: RoofRange[]): HouseModel {
  const colors = new Map<string, ReturnType<typeof rgb>>();
  const buffer: number[] = [];
  let radius = base.radius, high = 0;
  ranges?.push({level:-1, id:'', end:base.data.length});
  const emit = ({points, normal, material, materials, surface}: BuildingTriangle) => {
    const raw = material ?? (surface === 'roof' ? materials.cladding : materials.coating);
    const tint = /@([0-9a-f]{6})$/i.exec(raw)?.[1] ??
      (/opening|lit|door/.test(raw) ? '382919' : surface === 'roof' ? '957454' : 'bdad96');
    let c = colors.get(tint);
    if (!c) colors.set(tint, c = rgb('#' + tint));
    for (const [x,y,z] of points) {
      const dx = x - base.centre.x, dy = y - base.centre.y;
      radius = Math.max(radius, Math.hypot(dx,dy));
      high = Math.max(high,z);
      buffer.push(dx,z,dy,normal[0],normal[2],normal[1],...c,0,0,0);
    }
  };
  for (const b of buildings) {
    eachBuildingTriangle(b, emit, false, undefined, 0, false, true, true);
    if (!ranges || !d) continue;
    // A placed body can represent several stacked levels. Pick its roof
    // using the closest exposed body, even beyond an overhanging canopy.
    const ring = b.footprint[0].outer;
    const cx = ring.reduce((s,p)=>s+p.x,0)/ring.length, cy = ring.reduce((s,p)=>s+p.y,0)/ring.length;
    let best = Infinity, id = '', level = 0;
    for (const [i,l] of d.levels.entries()) for (const part of l.parts) {
      const x = part.outer.reduce((s,p)=>s+p.x,0)/part.outer.length;
      const y = part.outer.reduce((s,p)=>s+p.y,0)/part.outer.length;
      const dist = (x-cx)**2+(y-cy)**2;
      if (dist <= best) { best=dist; id=part.id; level=i; }
    }
    ranges.push({level,id,end:base.data.length+buffer.length});
  }
  if (!buffer.length || !Number.isFinite(radius+high)) throw Error('MU · Invalid map exterior');
  const data = new Float32Array(base.data.length + buffer.length);
  data.set(base.data);
  data.set(buffer, base.data.length);
  const factor = (radius+7)/(base.radius+7);
  for (let i=0; i<base.data.length; i+=STRIDE) {
    data[i] *= factor;
    data[i+2] *= factor;
  }
  return {...base, data, count:data.length/STRIDE, radius, pitch:0.58, bounds:[-0.4,high], floor:high/2-0.8};
}
