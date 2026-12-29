import type { FreePlotBuilding } from '../../../../rust/bridge/urbanFreePlot';
import { standaloneVolume, validateStandaloneBuilding, type StandaloneBuilding } from '../standaloneBuildings';
import type { Design } from './types';

// A level is an editable approximation of a city volume. It cannot encode
// tree_seed, body_scale, stilt decks, mesh panels or secondary roof features.
// Preserve those separately while the exterior matches, including on disk.
function shell(d: Design) {
  return JSON.stringify([d.role, d.culture, d.levels.slice(d.basements ?? 0).map(l => [
    l.height, l.wallMaterial, l.coverMaterial, l.windows, l.parts.map(p => [
      p.outer, p.holes, p.roof, p.pitch, p.turn, p.extra, p.windows, p.coverMaterial, p.roofGroup
    ])
  ])]);
}

export function keptCity(d: Design) {
  return d.city && d.city.shell === shell(d) ? d.city.building : undefined;
}

export function readCity(d: Design, value: unknown): Design {
  if (!value || typeof value !== 'object' || !('shell' in value) || !('building' in value) || value.shell !== shell(d)) return d;
  const building = validateStandaloneBuilding(value.building);
  if (!building.pieces || building.atelier || building.ruin || building.culture !== d.culture || building.role !== d.role ||
      building.angle || building.center.x || building.center.y) throw Error('Invalid MU exterior');
  return {...d, city: {shell: value.shell, building}};
}

export function rememberCity(d: Design, source: FreePlotBuilding) {
  const b: StandaloneBuilding = {
    ...standaloneVolume(source), id:'standalone-preview', angle:0, ruin:false,
    center:{x:0,y:0}, role:d.role, culture:d.culture, seed:String(d.seed),
    lot:[d.lot?.width ?? 1, d.lot?.depth ?? 1],
  };
  return readCity(d, {shell:shell(d), building:b});
}
