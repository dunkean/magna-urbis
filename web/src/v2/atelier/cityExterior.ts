import { facadeDetails } from './facadeDetails';
import type { InteriorPlan } from './types';
import { millRole } from './millSites';
import { houseSurfaceMapper } from '../../render/houseSurfaceUv';
import { houseSurfaceLayer, HOUSE_TILE_LAYERS } from '../../render/houseSurfaceTexture';
import { CITY3D_MATERIALS } from '../../render/city3d/materials';
import { craftedLayer } from '../../render/world/buildingsMesh';
import { standaloneFarmstead } from '../standaloneBuildings';
import { city3dFarmBuildings, city3dFarmSources } from '../../render/city3d/display';
import { city3dScene } from '../../render/city3d/scene';
import { eachBuildingTriangle, type BuildingTriangle, type Building3dVisual } from '../../render/urbanBuildingGeometry';
import { rgb, STRIDE, type HouseModel } from '../interiors/model';
import type { RoofRange } from './pickVolume';
import { familyOf, isSite } from '../interiors/families';
import { isSpire } from './arcane';
import { projectCity } from './projection';
import { keptCity, keptIsolatedScene } from './citySource';
import type { Design } from './types';

const patterns = new Map(CITY3D_MATERIALS.map(m=>[m.id,m.pattern]));
export function exposure(d?:Design) {
  return ({new:-1, maintained:0, weathered:0.52, neglected:1, ruin:1} as const)[d?.condition ?? 'maintained'];
}

// Use the close-up MU pass for ordinary generated shells. Keep the
// editable mesh for real cantilevers, tree supports and open sites:
// projecting their roofs onto the ground would fill the voids below.
export function detailedExterior(d:Design):boolean {
  if (keptCity(d)) return true;
  if (!d.variant || (millRole(d.role) && (d.variant==="auto" || d.variant.startsWith("mill."))) || d.isolated || d.culture==='elven' || isSpire(d.role) ||
      d.role==='commerce.skyscraper' || d.role==='rural.windmill' || d.role==='wind_gristmill' || isSite(familyOf(d.role)) ||
      d.levels.some(l=>l.authored || l.fixed || l.looseWalls?.length)) return false;
  return true;
}

// Same placed sources, silhouette stage and final Extra geometry as the
// world's standalone pass. The workshop owns the ground disc and camera.
export function cityExterior(d: Design, base: HouseModel, ranges?: RoofRange[], plan?: InteriorPlan): HouseModel {
  const site = d.condition==='ruin' ? undefined : keptIsolatedScene(d);
  if (site) return mapExterior(city3dScene(site).buildings, base, d, ranges);
  const native = d.condition==='ruin' ? undefined : keptCity(d);
  const city = native ?? projectCity(d, base.centre);
  // Preserve native and isolated city geometry verbatim. On workshop
  // projections use only the openings of the current plan.
  const measured= !native && !d.isolated && d.condition!=='ruin' && plan?.storeys.length===d.levels.length ? plan : undefined;
  if(measured)for(const piece of city.pieces??[])piece.massing.openings='none';
  const buildings = city3dFarmBuildings(city3dFarmSources([standaloneFarmstead(city)], undefined, undefined), {});
  return mapExterior(buildings, base, d, ranges, measured);
}

export function mapExterior(buildings: readonly Building3dVisual[], base: HouseModel, d?: Design, ranges?: RoofRange[], measured?: InteriorPlan): HouseModel {
  const colors = new Map<string, ReturnType<typeof rgb>>();
  const buffer: number[] = [];
  let radius = base.radius, high = 0;
  ranges?.push({level:-1, id:'', end:base.data.length});
  let mapper:ReturnType<typeof houseSurfaceMapper>;
  let culture = '';
  const emit = (face:BuildingTriangle) => {
    const {points,normal,material,materials,surface}=face;
    const raw = material ?? (surface === 'roof' ? materials.cladding : materials.coating);
    const tint = /@([0-9a-f]{6})$/i.exec(raw)?.[1] ??
      (/opening|lit|door/.test(raw) ? '382919' : surface === 'roof' ? '957454' : 'bdad96');
    let c = colors.get(tint);
    if (!c) colors.set(tint, c = rgb('#' + tint));
    const id=raw.replace(/@[0-9a-f]{6}$/i,'');
    const aperture=/^city3d:wall:(opening|lit)$/.test(id) && Math.abs(normal[2])<0.5;
    const drawing=aperture
      ? houseSurfaceLayer('wall',culture,face.entrance || points.some(p=>p[2]<=(face.ground?.[0]??0)+0.3) ? 'door':'window')
      : face.surface==='yard' ? 0 : craftedLayer(face,id,culture,patterns,d?.role??'');
    const layer=drawing && !aperture ? drawing+((d?.seed??0)%4)*HOUSE_TILE_LAYERS : drawing;
    const project=layer ? mapper(face,id,aperture) : undefined;
    for (const point of points) {
      const [x,y,z]=point;
      const uv=project?.(point);
      const dx = x - base.centre.x, dy = y - base.centre.y;
      radius = Math.max(radius, Math.hypot(dx,dy));
      high = Math.max(high,z);
      buffer.push(dx,z,dy,normal[0],normal[2],normal[1],...c,uv?.[0]??0,uv?.[1]??0,project ? -layer-(project.underEave?0.25:0) : 0);
    }
  };
  for (const b of buildings) {
    mapper=houseSurfaceMapper(b);
    culture=b.culture?.culture??d?.culture??'';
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
  if(d&&measured){
    const accents=facadeDetails(d,measured);
    for(const {vertices,normal:[nx,ny,nz],material} of accents.faces){
      const color=rgb('#'+material.slice(-6));
      for(let j=2;j<vertices.length;j++)for(const k of [0,j-1,j]){
        const v=accents.vertices[vertices[k]];
        buffer.push(v.x-base.centre.x,v.z,v.y-base.centre.y,nx,nz,ny,...color,0,0,0);
      }
    }
  }
  if (!buffer.length || !Number.isFinite(radius+high)) throw Error('MU · Invalid map exterior');
  const data = new Float32Array(base.data.length + buffer.length);
  data.set(base.data);
  data.set(buffer, base.data.length);
  // The workshop plinth uses the same shadow receiver as the house.
  // Reserve pattern 15 for the drafting grid on its top face only.
  if(d&&ranges)for(let i=0;i<base.data.length;i+=STRIDE){
    if(data[i+4]>.99&&Math.abs(data[i+1])<.001)data[i+11]=15;
  }
  const factor = (radius+7)/(base.radius+7);
  for (let i=0; i<base.data.length; i+=STRIDE) {
    data[i] *= factor;
    data[i+2] *= factor;
  }
  return {...base, exposure:exposure(d), data, count:data.length/STRIDE, radius, pitch:d && familyOf(d.role)==='fort' ? 0.53 : 0.58, bounds:[-0.4,high], floor:high/2-0.8};
}
