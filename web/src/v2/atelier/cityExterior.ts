import { craftedMode, type RoofMode } from '../../render/roofMode';
import { buildingBox } from '../../render/world/buildingsBlocks';
import { clip } from './planFootprint';
import { area } from './geometry';
import { planExterior } from './planExterior';
import { createUltraRoof } from './ultraRoof';
import { houseSurfaceLayer } from '../../render/houseSurfaceTexture';
import { ultraDetails } from './ultraDetails';
import type { RoofBuilder } from '../../render/city3d/roofGeometry';
import type { InteriorPlan } from './types';
import { millRole } from './millSites';
import { CITY3D_MATERIALS } from '../../render/city3d/materials';
import { buildingBatches, type BuildingPaint } from '../../render/world/buildingsMesh';
import { standaloneFarmstead } from '../standaloneBuildings';
import { city3dFarmBuildings, city3dFarmSources } from '../../render/city3d/display';
import { city3dScene } from '../../render/city3d/scene';
import { isBuildingProjection, type Building3dVisual, type OverviewVolume } from '../../render/urbanBuildingGeometry';
import { rgb, STRIDE, type HouseModel } from '../interiors/model';
import type { RoofRange } from './pickVolume';
import { familyOf, isSite } from '../interiors/families';
import { isSpire } from './arcane';
import { projectCity } from './projection';
import { keptCity, keptIsolatedScene, ownFront } from './citySource';
import type { Design } from './types';

export function exposure(d?: Design) {
  return ({ new: -1, maintained: 0, weathered: 0.52, neglected: 1, ruin: 1 } as const)[d?.condition ?? 'maintained'];
}

// Use the close-up MU pass for ordinary generated shells. Keep the
// editable mesh for real cantilevers, tree supports and open sites:
// projecting their roofs onto the ground would fill the voids below.
export function detailedExterior(d: Design): boolean {
  if (keptCity(d)) return true;
  if (
    (millRole(d.role) && (d.variant === 'auto' || d.variant?.startsWith('mill.'))) ||
    d.isolated ||
    d.culture === 'elven' ||
    isSpire(d.role) ||
    d.role === 'commerce.skyscraper' ||
    d.role === 'rural.windmill' ||
    d.role === 'wind_gristmill' ||
    isSite(familyOf(d.role)) ||
    d.levels.some(l => l.looseWalls?.length)
  )
    return false;
  if (!d.variant || d.levels.some(l => l.authored || l.fixed)) {
    for (let i = (d.basements ?? 0) + 1; i < d.levels.length; i++) {
      const upper = d.levels[i].parts,
        lower = d.levels[i - 1].parts;
      if (upper.length && (!lower.length || clip(upper, lower, 'difference').some(p => area(p) > 0.01))) return false;
    }
  }
  return true;
}

// Same placed sources, silhouette stage and final Extra geometry as the
// world's standalone pass. The workshop owns the ground disc and camera.
export function cityExterior(d: Design, base: HouseModel, ranges?: RoofRange[], plan?: InteriorPlan, ultra = false, cut = -1, quality: RoofMode = 'crafted'): HouseModel {
  const damaged = d.condition === 'neglected' || d.condition === 'ruin';
  const site = damaged ? undefined : keptIsolatedScene(d);
  const city = site ? undefined : ((damaged ? undefined : keptCity(d)) ?? projectCity(d, base.centre));
  const own = !damaged && !!city && ownFront(city, d, plan);
  const measured = !damaged && !own && quality === 'crafted' && plan?.storeys.length === d.levels.length && plan.storeys.some(s => s.wall !== 0 && s.rooms.some(r => r.area > 0)) ? plan : undefined;
  if (!city) return mapExterior(city3dScene(site!).buildings, base, d, ranges, measured, ultra, quality);
  // A massing piece with sub-volumes reads the opening policy of each volume.
  // Never write a preview policy back into the imported city model.
  const source = measured ? { ...city, pieces: city.pieces?.map(p => ({ ...p, massing: { ...p.massing, openings: 'none' as const, volumes: p.massing.volumes?.map(v => ({ ...v, openings: 'none' as const })) } })) } : city;
  const buildings = city3dFarmBuildings(city3dFarmSources([standaloneFarmstead(source)], undefined, undefined), {});
  if (d.condition === 'ruin') {
    // Clip only the fresh display geometry. The original storeys, openings
    // and furniture remain available when the building is restored.
    const limit = cut < 0 ? undefined : d.levels.slice(0, cut).reduce((h, l) => h + l.height, 1.05);
    for (const b of buildings)
      if (!isBuildingProjection(b))
        for (const v of b.volumes as OverviewVolume[]) {
          if (v.ruin) v.ruin = { ...v.ruin, bottom: -0.06, cut: limit };
        }
  }
  const model = mapExterior(buildings, base, d, ranges, measured, ultra, own && ultra ? 'ultra' : quality);
  if (cut >= 0) model.pitch = 1.06;
  return model;
}

export function mapExterior(input: readonly Building3dVisual[], base: HouseModel, d?: Design, ranges?: RoofRange[], measured?: InteriorPlan, ultra = false, quality: RoofMode = 'crafted'): HouseModel {
  const overview = quality === 'minimal';
  const resolved = d && measured ? planExterior(input, d, measured, ultra) : undefined;
  const ridges = ultra && d && d.condition !== 'ruin' ? createUltraRoof(d) : undefined;
  const buffer: number[] = [];
  let radius = base.radius,
    high = 0;
  ranges?.push({ level: -1, id: '', end: base.data.length });
  // Use the city pass through paint, metric UVs, joinery and grain class.
  // Only the last packing step differs for the editable viewer (linear RGB).
  const paint: BuildingPaint = {
    ultra,
    // The MU cartographic pass carries the material class alongside the UV layer.
    appearance: { roof: quality, style: 'cartographic', diagnostic: 'none' },
    materials: CITY3D_MATERIALS,
    snowAltitudes: new Map(),
    collectPalette: false,
    onFace(face, c, cls, layer, project) {
      ridges?.face(face, c, cls);
      const [nx, ny, nz] = face.normal;
      const glass = ultra && !face.entrance && /^city3d:wall:(opening|lit)(@|$)/.test(face.material ?? '') && face.points.every(p => p[2] > (face.seat ?? 0) + 0.3);
      const grain = !craftedMode(quality) && cls > 0 && cls < 32;
      const pattern = grain ? 18 : glass ? 16 : project ? -layer - (project.underEave ? 0.25 : 0) - (cls > 0 && cls < 32 ? cls / 256 : 0) : 0;
      const red = c[0] ** 2.2,
        green = c[1] ** 2.2,
        blue = c[2] ** 2.2;
      for (const point of face.points) {
        const [x, y, z] = point,
          uv = project?.(point);
        const dx = x - base.centre.x,
          dy = y - base.centre.y;
        radius = Math.max(radius, Math.hypot(dx, dy));
        high = Math.max(high, z);
        buffer.push(dx, z, dy, nx, nz, ny, red, green, blue, grain ? cls : (uv?.[0] ?? 0), uv?.[1] ?? 0, pattern);
      }
    },
  };
  for (const b of resolved?.buildings ?? input) {
    buildingBatches([overview ? buildingBox(b, true) : b], [0, 0], paint, overview);
    if (!ranges || !d) continue;
    // A placed body can represent several stacked levels. Pick its roof
    // using the closest exposed body, even beyond an overhanging canopy.
    const ring = b.footprint[0].outer;
    const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length,
      cy = ring.reduce((s, p) => s + p.y, 0) / ring.length;
    let best = Infinity,
      id = '',
      level = 0;
    for (const [i, l] of d.levels.entries())
      for (const part of l.parts) {
        const x = part.outer.reduce((s, p) => s + p.x, 0) / part.outer.length;
        const y = part.outer.reduce((s, p) => s + p.y, 0) / part.outer.length;
        const dist = (x - cx) ** 2 + (y - cy) ** 2;
        if (dist <= best) {
          best = dist;
          id = part.id;
          level = i;
        }
      }
    ranges.push({ level, id, end: base.data.length + buffer.length });
  }
  function detail(accents: RoofBuilder) {
    for (const {
      vertices,
      normal: [nx, ny, nz],
      material,
    } of accents.faces) {
      const color = rgb('#' + material.slice(-6));
      const straw = d && material.includes('stitched-thatch-ridge') ? houseSurfaceLayer('roof', d.culture, 'thatch') : 0;
      const oak = d && material.includes('oiled-oak') ? houseSurfaceLayer('wall', d.culture, 'joinery') : 0;
      const h = Math.hypot(nx, ny) || 1;
      // Plane the rails along their longest edge. Share the local axes
      // between the triangles, including on rotated and pitched trim.
      let ax = 0,
        ay = 0,
        az = 1,
        longest = 0;
      if (oak)
        for (let k = 0; k < vertices.length; k++) {
          const a = accents.vertices[vertices[k]],
            b = accents.vertices[vertices[(k + 1) % vertices.length]];
          const dx = b.x - a.x,
            dy = b.y - a.y,
            dz = b.z - a.z,
            len = Math.hypot(dx, dy, dz);
          if (len > longest) {
            ax = dx / len;
            ay = dy / len;
            az = dz / len;
            longest = len;
          }
        }
      for (let j = 2; j < vertices.length; j++)
        for (const k of [0, j - 1, j]) {
          const v = accents.vertices[vertices[k]];
          const u = (ny * az - nz * ay) * v.x + (nz * ax - nx * az) * v.y + (nx * ay - ny * ax) * v.z;
          const along = ax * v.x + ay * v.y + az * v.z;
          buffer.push(v.x - base.centre.x, v.z, v.y - base.centre.y, nx, nz, ny, ...color, straw ? (v.y * nx - v.x * ny) / h : oak ? u * 1.6 : 0, straw ? -v.z : oak ? along : 0, straw ? -straw - 7 / 256 : oak ? -oak - 21 / 256 : 0);
        }
    }
  }
  if (ridges) detail(ridges.finish());
  if (resolved) detail(resolved.accents);
  if (ultra && measured && d) detail(ultraDetails(d, measured, resolved?.lift));
  if (!buffer.length || !Number.isFinite(radius + high)) throw Error('MU · Invalid map exterior');
  const data = new Float32Array(base.data.length + buffer.length);
  data.set(base.data);
  data.set(buffer, base.data.length);
  // The workshop plinth uses the same shadow receiver as the house.
  // The workshop disc receives shadows. Ruins expose rough earth instead of paving.
  if (d && ranges)
    for (let i = 0; i < base.data.length; i += STRIDE) {
      if (data[i + 4] > 0.99 && Math.abs(data[i + 1]) < 0.001) data[i + 11] = d.condition === 'ruin' || d.condition === 'neglected' ? 17 : 15;
    }
  const factor = (radius + 7) / (base.radius + 7);
  for (let i = 0; i < base.data.length; i += STRIDE) {
    data[i] *= factor;
    data[i + 2] *= factor;
  }
  return { ...base, exposure: exposure(d), data, count: data.length / STRIDE, radius, pitch: d && familyOf(d.role) === 'fort' ? 0.53 : 0.36, bounds: [-0.4, high], floor: high / 2 - 0.8 };
}
