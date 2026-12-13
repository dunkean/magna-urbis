/**
 * Culture change of a local scope (town, quarter, block, parcel, building), in two explicit modes:
 *
 * - `architecture`: every house in the scope takes the chosen culture's architecture. Only house-stage fields are
 *   written (house mixes, quarter/block `buildingCulture`, lot and building cultures), so the street plan, road graph,
 *   cadastral outlines, uses, the other towns and every sibling outside the scope stay as they are. Style pins of the
 *   old culture (pack, house type, roof, variant) are cleared inside the scope: they belong to the old pack.
 * - `rebuild`: the normal scoped cultural regeneration (the scope's culture with its descendants reset). A building
 *   rebuilds that one house with a new seed.
 *
 * Pure settings edits; the page runs them as one transaction (cultureScopeActions).
 */
import type { V2Settings, V2TownStage } from './contracts';
import type { HouseMix } from '../../../rust/bridge/urbanArchitecture';
import { urbanScopeValues, writeUrbanControl, type UrbanControlScope } from './urbanControls';
import { rerollSubdivisionBuildings, resetSubdivisionChildren, type SubdivisionChildren } from './subdivisionEdits';
import { resetUrbanChildren } from './generationEdits';

export type CultureEditMode = 'architecture' | 'rebuild';
export type CultureEditScope = Exclude<UrbanControlScope, { kind: 'global' }>;
type Rec = Record<string, any>;

const single = (culture: string): HouseMix => ({ styles: [{ culture, weight: 1 }], spread: 'lot' });

/** Removes the old culture's style pins of one house config (in place). */
export function unpinHouseStyle(config: Rec | undefined): void {
  if (!config || typeof config !== 'object') return;
  delete config.pack;
  delete config.recipe;
  if (config.overrides && typeof config.overrides === 'object') {
    delete config.overrides.roof;
    delete config.overrides.variant;
    if (!Object.keys(config.overrides).length) delete config.overrides;
  }
}
const dropEmpty = (owner: Rec, field: string): void => {
  if (owner[field] && typeof owner[field] === 'object' && !Object.keys(owner[field]).length) delete owner[field];
};
/** A building edit restyled: no own culture, no pins of the old pack (seed and massing edits kept). */
function restyleBuilding(settings: V2Settings, key: string, id: string): void {
  const edits = settings.urban?.buildings as Rec | undefined;
  if (!edits) return;
  for (const name of [`${key}/${id}`, id]) {
    const edit = edits[name];
    if (!edit) continue;
    delete edit.culture;
    unpinHouseStyle(edit);
    if (!Object.keys(edit).length) delete edits[name];
  }
}
/** A block or quarter descendant restyled: its own culture keeps its plan role, the architecture follows the scope. */
function restyleArea(edit: Rec | undefined, culture: string): void {
  if (!edit) return;
  if (edit.culture || edit.buildingCulture) edit.buildingCulture = culture;
  unpinHouseStyle(edit.houseConfig);
  dropEmpty(edit, 'houseConfig');
}
function restyleParcel(edit: Rec | undefined): void {
  if (!edit) return;
  delete edit.culture;
  unpinHouseStyle(edit.houseConfig);
  dropEmpty(edit, 'houseConfig');
}

/** Descendants the architecture of a whole town reaches: every saved edit of that town. */
function townChildren(settings: V2Settings, key: string): Required<SubdivisionChildren> {
  const local = settings.urban?.local?.[key];
  return {
    blocks: Object.keys(local?.parcels?.overrides?.blocks ?? {}),
    parcels: Object.keys(local?.parcels?.overrides?.parcels ?? {}),
    requests: Object.keys(settings.urban?.buildings ?? {})
      .filter(id => id.startsWith(`${key}/`))
      .map(id => id.slice(key.length + 1)),
  };
}

/** Saved house mixes (`houses.houses.<level>[id]`) of the scope and its descendants are dropped: they would keep
 * the old architecture over the scope's new culture (most specific mix wins). Mixes outside the scope stay. */
export function clearScopeMixes(settings: V2Settings, scope: CultureEditScope, children: SubdivisionChildren | undefined): void {
  const mixes = (settings.urban?.local?.[scope.key] as Rec | undefined)?.houses?.houses as Rec | undefined;
  if (!mixes || scope.kind === 'settlement') return;
  const drop = (level: string, ids: readonly string[]) => {
    const table = mixes[level] as Rec | undefined;
    if (!table) return;
    for (const id of ids) {
      delete table[id];
      delete table[`${scope.key}/${id}`];
    }
    dropEmpty(mixes, level);
  };
  if (scope.kind === 'quarter') drop('quarters', [scope.id]);
  if (scope.kind === 'block') drop('blocks', [scope.id]);
  if (scope.kind === 'parcel') drop('parcels', [scope.id]);
  if (scope.kind === 'building') drop('buildings', [scope.id]);
  if (scope.kind === 'quarter') drop('blocks', children?.blocks ?? []);
  if (scope.kind === 'quarter' || scope.kind === 'block') drop('parcels', children?.parcels ?? []);
  if (scope.kind !== 'building') drop('buildings', children?.requests ?? []);
}

function applyArchitecture(settings: V2Settings, scope: CultureEditScope, culture: string, children: SubdivisionChildren | undefined): void {
  clearScopeMixes(settings, scope, children);
  const key = scope.key;
  if (scope.kind === 'building') {
    // writeUrbanControl drops the building's recipe, pack, roof and variant with its culture change.
    writeUrbanControl(settings, scope, 'culture', culture);
    return;
  }
  const local = urbanScopeValues(settings, { kind: 'settlement', key }, true) as Rec;
  if (scope.kind === 'settlement') {
    local.houses ??= {};
    const mixes = (local.houses.houses ??= {}) as Rec;
    for (const name of ['zones', 'quarters', 'blocks', 'parcels', 'buildings']) delete mixes[name];
    mixes.city = single(culture);
    unpinHouseStyle(local.houses.house_config);
    for (const quarter of Object.values((local.layout?.overrides?.quarters ?? {}) as Rec)) restyleArea(quarter, culture);
  } else {
    const root = urbanScopeValues(settings, scope, true) as Rec;
    if (scope.kind === 'parcel') root.culture = culture;
    else root.buildingCulture = culture;
    unpinHouseStyle(root.houseConfig);
    dropEmpty(root, 'houseConfig');
  }
  const own = scope.kind === 'settlement' ? townChildren(settings, key) : children;
  const blocks = local.parcels?.overrides?.blocks as Rec | undefined,
    parcels = local.parcels?.overrides?.parcels as Rec | undefined;
  if (scope.kind === 'settlement' || scope.kind === 'quarter') for (const id of own?.blocks ?? []) restyleArea(blocks?.[id], culture);
  if (scope.kind !== 'parcel') for (const id of own?.parcels ?? []) restyleParcel(parcels?.[id]);
  for (const id of own?.requests ?? []) restyleBuilding(settings, key, id);
}

function applyRebuild(settings: V2Settings, scope: CultureEditScope, culture: string, children: SubdivisionChildren | undefined): void {
  const key = scope.key;
  if (scope.kind === 'settlement') {
    // Same writes as the town inspector's culture field: the town's culture, its plan and products below.
    settings.local[key] = { ...settings.local[key], culture };
    resetUrbanChildren(settings, scope, 'layout.culture');
    if ((settings.urban?.backend ?? settings.runtime?.backend) !== 'typescript') writeUrbanControl(settings, { kind: 'settlement', key }, 'layout.culture', culture);
    return;
  }
  if (scope.kind === 'building') {
    writeUrbanControl(settings, scope, 'culture', culture);
    rerollSubdivisionBuildings(settings, key, { parcels: [], requests: [scope.id] });
    return;
  }
  clearScopeMixes(settings, scope, children);
  if (children) resetSubdivisionChildren(settings, key, scope.kind, children);
  writeUrbanControl(settings, scope, 'culture', culture);
  // An architecture-only style left on the area would still dress the rebuilt houses in the old culture.
  delete (urbanScopeValues(settings, scope, true) as Rec).buildingCulture;
  if (scope.kind === 'parcel' && children?.requests.length) rerollSubdivisionBuildings(settings, key, children);
}

/** Applies a culture change to a copy of the settings and returns it with the town stage to run. `children`: saved
 * blocks, lots and building requests inside a quarter/block/parcel scope (undefined when unknown: then the scope's own
 * style is set and descendants keep their own pins). */
export function cultureScopeEdit(settings: V2Settings, scope: CultureEditScope, culture: string, mode: CultureEditMode, children?: SubdivisionChildren): V2Settings {
  if (!culture) throw new Error('Choose a culture first.');
  const next = structuredClone(settings);
  if (mode === 'architecture') applyArchitecture(next, scope, culture, children);
  else applyRebuild(next, scope, culture, children);
  return next;
}

/** The `actions.generate('town', …)` arguments of a culture change. Below the town, both modes are a local run up to
 * the buildings stage (as the area inspectors' edits are): the local edit region regenerates only the changed scope
 * and keeps the published stages, so the rest of the town keeps its streets and houses. A non-local run stopped at the
 * layout or parcels stage would leave the whole town without buildings. A town rebuild regenerates the whole town. */
export function cultureScopeRun(scope: CultureEditScope, mode: CultureEditMode): { stage?: V2TownStage; local: boolean } {
  if (mode === 'rebuild' && scope.kind === 'settlement') return { local: false };
  return { stage: 'buildings', local: true };
}

/** Scopes a culture change can target from an open scope: itself, then its known parents up to the town. */
export function cultureScopeTargets(scope: CultureEditScope): CultureEditScope[] {
  const out: CultureEditScope[] = [scope];
  const { key } = scope;
  if (scope.kind === 'building' && scope.parcel) out.push({ kind: 'parcel', key, id: scope.parcel, quarter: scope.quarter, block: scope.block });
  if ((scope.kind === 'building' || scope.kind === 'parcel') && scope.block) out.push({ kind: 'block', key, id: scope.block, quarter: scope.quarter });
  if (scope.kind !== 'settlement' && scope.kind !== 'quarter' && scope.quarter) out.push({ kind: 'quarter', key, id: scope.quarter });
  if (scope.kind !== 'settlement') out.push({ kind: 'settlement', key });
  return out;
}
