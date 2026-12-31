import type { FreePlotBuilding } from '../../../../rust/bridge/urbanFreePlot';
import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { standaloneVolume, validateStandaloneBuilding, type StandaloneBuilding } from '../standaloneBuildings';
import type { Design } from './types';

// A level is an editable approximation of a city volume. It cannot encode
// tree_seed, body_scale, stilt decks, mesh panels or secondary roof features.
// Preserve those separately while the exterior matches, including on disk.
function shell(d: Design) {
  const levels = d.levels.slice(d.basements ?? 0);
  const signature: unknown[] = [d.role, d.culture, levels.map(l => [l.height, l.wallMaterial, l.coverMaterial, l.windows, l.parts.map(p => [p.outer, p.holes, p.roof, p.pitch, p.turn, p.extra, p.windows, p.coverMaterial, p.roofGroup])])];
  if (d.isolated) signature.push(levels.map(l => l.parts.map(p => p.siteBody)));
  return JSON.stringify(signature);
}

export function keptCity(d: Design) {
  return d.city && d.city.shell === shell(d) ? d.city.building : undefined;
}

/** Rebuild the same silhouette input in workshop metres, including the compound
 * programme the renderer uses to associate rural details with native pieces. */
export function keptIsolatedScene(d: Design): PlacementBatch | undefined {
  const site = d.isolated;
  const native = keptCity(d);
  if (!site || !native?.pieces?.length || native.pieces.length !== site.bodies.length) return undefined;
  const footprint = native.rings.map((outer, i) => ({ outer, holes: native.pieces![i].holes }));
  const zero = { x: 0, y: 0 };
  const source: PlacedBuilding & { programme: object } = {
    id: site.id,
    parcel_id: site.id,
    function: site.function,
    culture: { culture: native.culture, pack: '', mode: 'historical_inspired', borrowing: null },
    recipe_id: 'silhouette',
    variant_id: 'silhouette',
    transform: { origin: zero, orientation_deg: 0 },
    ground_z_m: 0,
    footprint,
    roof_footprint: footprint,
    courtyards: [],
    circulation: [],
    entrance: d.entrance ?? footprint[0].outer[0],
    access_id: '',
    volumes: [],
    useful_area_m2: 0,
    domestic_units: 0,
    structural_features: [],
    simplification: 'recipe_volumes',
    diagnostics: ['silhouette:preview'],
    resolved: null,
    programme: {
      role: native.role,
      landmark: site.landmark,
      archetype: site.archetype,
      ...(site.activity && { activity: { template: site.template, archetypes: site.bodies.map(b => b.archetype), forms: site.bodies.map(b => b.form) } }),
      ...(site.outbuildings && { farmstead: { outbuildings: site.outbuildings } }),
      massing: native.pieces.map(p => p.massing),
    },
  };
  return { schema_version: '1', generator_version: 'silhouette', buildings: [source], refusals: [], open_spaces: [] };
}

export function readCity(d: Design, value: unknown): Design {
  if (!value || typeof value !== 'object' || !('shell' in value) || !('building' in value) || typeof value.shell !== 'string' || value.shell.length > 8_000_000 || (!d.isolated && value.shell !== shell(d))) return d;
  const building = validateStandaloneBuilding(value.building);
  if (!building.pieces || building.atelier || building.ruin || building.culture !== d.culture || building.role !== d.role || building.angle || building.center.x || building.center.y || (d.isolated && building.pieces.length !== d.isolated.bodies.length))
    throw Error('Invalid MU exterior');
  return { ...d, city: { shell: value.shell, building } };
}

export function rememberCity(d: Design, source: FreePlotBuilding) {
  const b: StandaloneBuilding = { ...standaloneVolume(source), id: 'standalone-preview', angle: 0, ruin: false, center: { x: 0, y: 0 }, role: d.role, culture: d.culture, seed: String(d.seed), lot: [d.lot?.width ?? 1, d.lot?.depth ?? 1] };
  return readCity(d, { shell: shell(d), building: b });
}
