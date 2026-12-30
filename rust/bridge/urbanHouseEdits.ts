import type { HouseConfig } from './housesContract';
import type { LayoutConfig, ParcelConfig } from './urbanConfig';
import type { Layout } from './urban';
import type { HouseMix, PlacementBatch, PlacementRequest, PlacementBatchSettings } from './urbanArchitecture';
import { pointInRing } from '../../web/src/gen/geo/poly';
import { blockEditKey } from './urbanBlockEdits';
import { quarterEditKey } from './urbanQuarterEdits';

export type HouseEditConfig = Partial<HouseConfig> & { culture?: string };
export function mergeHouseEdits(...values: (Partial<HouseConfig> | undefined)[]): Partial<HouseConfig> {
  const result: Partial<HouseConfig> = {};
  for (const value of values)
    if (value) {
      const overrides = value.overrides ? { overrides: { ...result.overrides, ...value.overrides } } : {};
      Object.assign(result, value, overrides);
    }
  return result;
}
/** Geometry is the retained engine's authority, including IDs that contain slashes. */
export function siteQuarter(layouts: readonly Layout[], site: { surface?: PlacementRequest['cadastral']; cadastral?: PlacementRequest['cadastral'] }): string | undefined {
  const ring = (site.surface ?? site.cadastral)?.[0]?.outer;
  if (!ring?.length) return;
  const centre = ring.reduce((p, v) => ({ x: p.x + v.x / ring.length, y: p.y + v.y / ring.length }), { x: 0, y: 0 });
  for (const layout of layouts) {
    const index = layout.quarters.findIndex(q => pointInRing(q.shape.outer, centre) && !q.shape.holes.some(h => pointInRing(h, centre)));
    if (index >= 0) return quarterEditKey(layout, index);
  }
}
export function siteBlock(layouts: readonly Layout[], site: { surface?: PlacementRequest['cadastral']; cadastral?: PlacementRequest['cadastral'] }): string | undefined {
  const ring = (site.surface ?? site.cadastral)?.[0]?.outer;
  if (!ring?.length) return;
  const centre = ring.reduce((p, v) => ({ x: p.x + v.x / ring.length, y: p.y + v.y / ring.length }), { x: 0, y: 0 });
  for (const layout of layouts) {
    const index = layout.blocks.findIndex(b => b.kind !== 'deleted' && pointInRing(b.shape.outer, centre) && !b.shape.holes.some(h => pointInRing(h, centre)));
    if (index >= 0) return blockEditKey(layout, index);
  }
}
/** House-only edits do not invalidate the street or cadastral stages. */
export function geometryConfigs(layout: LayoutConfig, parcels: ParcelConfig): { layout: LayoutConfig; parcels: ParcelConfig } {
  const result = {
    layout: {
      ...layout,
      ...(layout.overrides
        ? {
            overrides: {
              ...layout.overrides,
              quarters: Object.fromEntries(
                Object.entries(layout.overrides.quarters ?? {}).flatMap(([id, edit]) => {
                  const { buildingCulture: _culture, houseConfig: _house, ...geometry } = edit;
                  return Object.keys(geometry).length ? [[id, geometry]] : [];
                }),
              ),
            },
          }
        : {}),
    },
    parcels: {
      ...parcels,
      ...(parcels.overrides
        ? {
            overrides: {
              ...parcels.overrides,
              parcels: Object.fromEntries(
                Object.entries(parcels.overrides.parcels ?? {}).flatMap(([id, edit]) => {
                  const { culture: _culture, houseConfig: _house, ...geometry } = edit;
                  return Object.keys(geometry).length ? [[id, geometry]] : [];
                }),
              ),
            },
          }
        : {}),
    },
  };
  if (result.parcels.overrides && parcels.overrides?.blocks)
    result.parcels.overrides.blocks = Object.fromEntries(
      Object.entries(parcels.overrides.blocks).flatMap(([id, edit]) => {
        // `buildingCulture` is an architecture-only block style (cultureScopeEdit): it never reaches the cadastre.
        const { houseConfig: _house, buildingCulture: _style, ...geometry } = edit as typeof edit & { buildingCulture?: string };
        return Object.keys(geometry).length ? [[id, geometry]] : [];
      }),
    );
  if (result.layout.overrides && !Object.values(result.layout.overrides).some(entries => Object.keys(entries ?? {}).length)) delete result.layout.overrides;
  if (result.parcels.overrides && !Object.values(result.parcels.overrides).some(entries => Object.keys(entries ?? {}).length)) delete result.parcels.overrides;
  return result;
}
export function localArchitectureSettings(settings: PlacementBatchSettings, layout: LayoutConfig, parcels: ParcelConfig, buildings: Record<string, HouseEditConfig>): PlacementBatchSettings {
  const single = (culture: string): HouseMix => ({ styles: [{ culture, weight: 1 }], spread: 'lot' });
  const houses = { ...settings.houses, quarters: { ...settings.houses?.quarters }, blocks: { ...settings.houses?.blocks }, parcels: { ...settings.houses?.parcels }, buildings: { ...settings.houses?.buildings }, massing: { ...settings.houses?.massing } };
  for (const [id, edit] of Object.entries(layout.overrides?.quarters ?? {})) {
    const culture = edit.buildingCulture || edit.culture;
    if (culture) houses.quarters[id] = single(culture);
  }
  for (const [id, edit] of Object.entries(parcels.overrides?.blocks ?? {})) {
    const culture = (edit as typeof edit & { buildingCulture?: string }).buildingCulture || edit.culture;
    if (culture) houses.blocks[id] = single(culture);
  }
  for (const [id, edit] of Object.entries(parcels.overrides?.parcels ?? {})) if (edit.culture) houses.parcels[id] = single(edit.culture);
  for (const [id, edit] of Object.entries(buildings)) if (edit.culture) houses.buildings[id] = single(edit.culture);
  for (const [id, edit] of Object.entries(layout.overrides?.quarters ?? {})) if (isMassingEdit(edit.houseConfig)) houses.massing[`q:${id}`] = edit.houseConfig!;
  for (const [id, edit] of Object.entries(parcels.overrides?.blocks ?? {})) if (isMassingEdit(edit.houseConfig)) houses.massing[`block:${id}`] = edit.houseConfig!;
  for (const [id, edit] of Object.entries(parcels.overrides?.parcels ?? {})) if (isMassingEdit(edit.houseConfig)) houses.massing[`p:${id}`] = edit.houseConfig!;
  for (const [id, { culture: _culture, ...edit }] of Object.entries(buildings)) if (isMassingEdit(edit)) houses.massing[`b:${id}`] = edit;
  return { ...settings, houses };
}
/** Roof, material and storey edits preserve the footprint. */
export function isMassingEdit(patch?: Partial<HouseConfig>): boolean {
  return (
    !!patch &&
    Object.keys(patch).every(key => key === 'overrides' || key === 'seed') &&
    !!patch.overrides &&
    Object.entries(patch.overrides).some(([, value]) => value != null) &&
    Object.entries(patch.overrides).every(([key, value]) => value == null || ['roof', 'floors', 'roof_pitch_deg', 'infill', 'cladding'].includes(key))
  );
}
/** Roof systems the city-volume renderer (urban/massing.rs) can apply to a retained footprint. */
export const massingRoofs: Record<string, string> = { 'RF-GABLE': 'gable', 'RF-HIP': 'hip', 'RF-FLAT': 'flat', 'RF-DOME': 'dome', 'RF-PYRAMID': 'pyramid', 'RF-CONICAL': 'cone', 'RF-CONE': 'cone', 'RF-SHED': 'shed', 'RF-BARREL': 'barrel' };
type MassingBody = { wall?: string; cover?: string; minor?: boolean; form?: string; roof?: string; floors?: number; volumes?: MassingBody[] | null };
const massingBody = (value: unknown): value is MassingBody => !!value && typeof value === 'object' && !Array.isArray(value);
/** Details the native in-place edit keeps as they are (urban/massing/edits.rs `fixed_detail`): minor pieces or volumes
 * (porch, dormer, log pile, bake oven…) and the vault of a snow-house entrance tunnel. */
const tunnelVault = (body: MassingBody): boolean => body.form === 'igloo' && body.roof === 'barrel';
/** The bodies whose roof and storeys a native massing edit rewrites: every volume of a composite piece, else the piece
 * itself, without the fixed details. A snow house edited to a barrel vault keeps its bodies (nothing else to check). */
export function editableMassingBodies(programme: PlacementRequest['programme']): MassingBody[] {
  const pieces = (programme as { massing?: unknown } | null | undefined)?.massing;
  if (!Array.isArray(pieces)) return [];
  const major = pieces.flatMap(piece => (!massingBody(piece) ? [] : Array.isArray(piece.volumes) ? piece.volumes.filter(massingBody) : [piece])).filter(body => body.minor !== true);
  const bodies = major.filter(body => !tunnelVault(body));
  return bodies.length ? bodies : major;
}
/** Whether the retained site already carries a roof/storey edit, as urban/massing/edits.rs applies it: the main body takes the roof
 * asked for (a ring of pans around a court), a narrow annex may keep a lean-to or a flat one. */
export function massingEditApplied(programme: PlacementRequest['programme'], patch: Partial<HouseConfig>): boolean {
  const bodies = editableMassingBodies(programme);
  const roof = patch.overrides?.roof,
    floors = patch.overrides?.floors;
  const shape = roof ? massingRoofs[roof] : undefined;
  const { infill, cladding } = patch.overrides ?? {};
  return (
    bodies.length > 0 &&
    (!infill || bodies.every(body => body.wall === infill)) &&
    (!cladding || bodies.every(body => body.cover === cladding)) &&
    (!roof || (!!shape && bodies.some(body => body.roof === shape || (body.roof === 'ring' && ['gable', 'hip', 'shed'].includes(shape))))) &&
    (floors == null || bodies.every(body => body.floors === floors))
  );
}
/** A saved lot can acquire a courtyard when replayed. Only the incompatible
 * roof may be lost, never silently accept an unrelated material/storey failure. */
export function recoveredCourtRoof(programme: PlacementRequest['programme'], patch: Partial<HouseConfig>): boolean {
  const controls = patch.overrides;
  return !!controls?.roof && ['dome', 'pyramid', 'cone', 'barrel'].includes(massingRoofs[controls.roof])
    && massingEditApplied(programme, { overrides: { ...controls, roof: null, roof_pitch_deg: null } });
}
export function scopedHouseEdit(layout: LayoutConfig, parcels: ParcelConfig, quarter: string | undefined, parcel: string, own?: HouseEditConfig, block?: string): Partial<HouseConfig> {
  const { culture: _culture, ...house } = own ?? {};
  const inherited = mergeHouseEdits(quarter === undefined ? undefined : layout.overrides?.quarters?.[quarter]?.houseConfig, block === undefined ? undefined : parcels.overrides?.blocks?.[block]?.houseConfig, parcels.overrides?.parcels?.[parcel]?.houseConfig);
  // A scope seed is a stream, so siblings get different houses within the same style.
  if (inherited.seed) inherited.seed = `${inherited.seed}/${parcel}/building`;
  return mergeHouseEdits(inherited, house);
}
export function requireHouseEditSuccess(scene: PlacementBatch, requests: readonly Pick<PlacementRequest, 'id' | 'parcel_id'>[]): void {
  const success = new Set(scene.buildings.map(b => b.id));
  const parcels = new Set(scene.buildings.map(b => b.parcel_id));
  const missing = requests.filter(request => !success.has(request.id) && !parcels.has(request.parcel_id)).map(request => request.id);
  if (!missing.length) return;
  const refusal = scene.refusals.find(r => missing.includes(r.id));
  throw new Error(refusal ? `${refusal.code}: ${refusal.message}` : 'House edit refused. The previous buildings have been retained.');
}
/** A use given by hand, and the lots that answer for it together: one lot, or every lot of a block. */
export interface GivenUse {
  role: string;
  parcels: string[];
}
interface UsedSite {
  parcel_id: string;
  function: string;
  programme?: unknown;
}
/** The first given use that nothing carries. A lot carries it with a building, or as ground its use leaves open (a market,
 * a common); a block needs one such lot, since its cut can leave a corner too small to build on. `cause`: the engine's own. */
export function refusedUse(uses: readonly GivenUse[], sites: readonly UsedSite[], scene: PlacementBatch): (GivenUse & { cause?: string }) | undefined {
  const carried = new Set(scene.buildings.map(building => building.parcel_id)),
    causes = new Map<string, string>();
  for (const space of scene.open_spaces) if (space.deficit) causes.set(space.parcel_id, space.deficit.cause);
  for (const site of sites) {
    const programme = site.programme as { deficit?: { cause: string }; empty_reason?: string } | null | undefined;
    if (programme?.deficit) causes.set(site.parcel_id, programme.deficit.cause);
    else if (site.function === 'open_space' && !programme?.empty_reason && !causes.has(site.parcel_id)) carried.add(site.parcel_id);
  }
  const refused = uses.find(use => use.parcels.length && !use.parcels.some(id => carried.has(id)));
  return refused && { ...refused, cause: refused.parcels.map(id => causes.get(id)).find(Boolean) };
}
