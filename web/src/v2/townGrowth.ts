import type { World } from '../gen/types';
import { endpoints } from './townTimeline';
import type { TownGrowth, V2Settings } from './contracts';
import { buildingOrigin, buildingSignature, isBuildingEdit, layerHasBakedEdits, retainProtectedBuildingEdits, townUrban, type BuildingEdit } from './edits';

export const TOWN_POPULATION_LIMIT = 5_000_000;
const DESCRIPTION_LIMIT = 4000;
const ACTIVITY_LIMIT = 40;
const ACTIVITY_LENGTH = 80;

export interface TownFacts {
  population: number;
  quarters: number;
  parcels: number;
  buildings: number;
  /** Built footprint in hectares (holes removed). */
  builtHectares: number;
}
export interface TownMetadataRecord {
  type: 'town-meta';
  town: string;
  description?: string;
  activities?: string[];
}
/** A nearby activity site as the region publishes it (`activitySites.ts`); only the fields read here. */
export interface TownActivitySource {
  parent: string;
  kind: string;
  template?: string;
  resource?: string;
}

const isRecord = (m: unknown): m is Record<string, unknown> => !!m && typeof m === 'object';
export const isTownMetadataRecord = (m: unknown): m is TownMetadataRecord => isRecord(m) && m.type === 'town-meta' && typeof m.town === 'string';

function ringArea(ring: readonly { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  return Math.abs(sum) / 2;
}

export function townBuildingCount(buildings: readonly { historicalCondition?: string }[]): number {
  const remains = new Set<string>();
  let total = 0;
  for (const building of buildings) {
    const id = (building as { nativeId?: string }).nativeId;
    if (id && (building.historicalCondition === 'ruined' || building.historicalCondition === 'partial-ruin')) remains.add(id);
    else total++;
  }
  return total + remains.size;
}

/** Built geometry used by the inspector’s computed description. */
export function townFacts(world: World | undefined, key: string): TownFacts | undefined {
  const urban = world && townUrban(world, key);
  if (!world || !urban) return undefined;
  const place = world.settlements?.find(s => s.key === key);
  const area = (urban.footprintH ?? []).reduce((sum, poly) => sum + ringArea(poly.outer) - poly.holes.reduce((h, hole) => h + ringArea(hole), 0), 0);
  return { population: place?.population ?? urban.population, quarters: urban.quarters?.length ?? 0, parcels: urban.parcels?.length ?? 0, buildings: townBuildingCount(urban.buildings ?? []), builtHectares: Math.round(area / 100) / 100 };
}

export const GROWTH_POPULATION_ERROR = 'Enter two whole populations from 1 to 5,000,000. The two populations must differ.';
export const GROWTH_ENGINE_ERROR = 'Settlement history requires an urban Rust engine that supports it.';
export const GROWTH_STREET_SEED_ERROR = 'Settlement history requires a shared seed for composition and streets.';
export const GROWTH_INDEXED_EDITS_ERROR = 'The historical plan cannot safely match this settlement’s existing subdivision, street or house edits.';
export const GROWTH_IMPORTED_ERROR = 'Settlement history is unavailable for imported or directly replaced layouts.';
export const GROWTH_BAKED_ERROR = 'This settlement contains direct map edits that cannot be carried into its historical plan.';
export const GROWTH_HOUSE_EDITS_ERROR = 'Protect this settlement’s edited houses before generating its historical plan.';
export const GROWTH_PROTECTION_ERROR = 'The historical plan cannot retain a protected house or its edits.';

export function validTownGrowth(growth: unknown): growth is TownGrowth {
  if (!isRecord(growth)) return false;
  if (growth.protectedBuildings !== undefined && (!Array.isArray(growth.protectedBuildings) || growth.protectedBuildings.some(s => typeof s !== 'string'))) return false;
  const { from, target, at, leg = 0, legs = [], events = [] } = growth;
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= TOWN_POPULATION_LIMIT;
  if (!count(from) || !count(target) || from === target || !Array.isArray(legs) || legs.length > 256 || !Array.isArray(events) || events.length > 2048) return false;
  const points = [from, target, ...legs];
  if (points.some((n, i) => !count(n) || n === points[i - 1])) return false;
  const validLeg = (i: unknown): i is number => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < points.length - 1;
  const onLeg = (i: number, n: number) => n >= Math.min(points[i], points[i + 1]) && n <= Math.max(points[i], points[i + 1]);
  if (!validLeg(leg) || (at !== undefined && (!count(at) || (!(leg === 0 && from < target && at < from) && !onLeg(leg, at))))) return false;
  const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && !Object.hasOwn(Object.prototype, v);
  return events.every(e => {
    if (!isRecord(e) || !validLeg(e.leg) || !count(e.population) || !onLeg(e.leg, e.population)) return false;
    switch (e.kind) {
      case 'weather':
        return typeof e.exposure === 'number' && e.exposure >= 0 && e.exposure <= 1;
      case 'culture':
        return id(e.culture) && /^[a-z0-9_./-]+$/i.test(e.culture);
      case 'wall':
        if (e.path === undefined) return e.remove === undefined || id(e.remove);
        return e.remove === undefined && Array.isArray(e.path) && e.path.length >= 3 && e.path.length <= 512 && e.path.every(p => isRecord(p) && Number.isFinite(p.x) && Number.isFinite(p.y));
      case 'use':
        return id(e.parcelId) && id(e.role) && /^[a-z0-9_.-]+$/i.test(e.role) && Number.isFinite(e.x) && Number.isFinite(e.y);
      default:
        return false;
    }
  });
}

export function setTownGrowth(settings: V2Settings, key: string, growth: TownGrowth): void {
  if (!validTownGrowth(growth)) throw new Error(GROWTH_POPULATION_ERROR);
  const local = ((settings.urban ??= {}).local ??= {});
  local[key] = { ...local[key], growth };
  settings.local[key] = { ...settings.local[key], population: growth.at ?? endpoints(growth)[(growth.leg ?? 0) + 1] };
}

export function clearTownGrowth(settings: V2Settings, key: string): void {
  const local = settings.urban?.local;
  if (!local?.[key]?.growth) return;
  const { growth: _growth, ...controls } = local[key];
  if (Object.keys(controls).length) local[key] = controls;
  else delete local[key];
}

export const townBuildingEdits = (mods: readonly unknown[], key: string): BuildingEdit[] => mods.filter((edit): edit is BuildingEdit => isBuildingEdit(edit) && edit.settlement === key);

export function townGrowthEditIssue(world: World | undefined, mods: readonly unknown[], key: string): string | undefined {
  if (world && layerHasBakedEdits(townUrban(world, key))) return GROWTH_BAKED_ERROR;
  if (retainProtectedBuildingEdits(townBuildingEdits(mods, key), () => true).dropped) return GROWTH_HOUSE_EDITS_ERROR;
}

/** Identities of visible protected houses, including houses restored or moved by edits. */
export function shownTownProtections(world: World | undefined, mods: readonly unknown[], key: string): Set<string> {
  const signatures = new Set(
    townBuildingEdits(mods, key)
      .filter(edit => edit.op === 'protect')
      .map(edit => edit.signature),
  );
  const shown = new Set<string>();
  if (!world || !signatures.size) return shown;
  for (const building of townUrban(world, key)?.buildings ?? []) {
    const signature = buildingOrigin(building)?.signature ?? buildingSignature(building);
    if (signatures.has(signature)) shown.add(signature);
  }
  return shown;
}

// ---- metadata

const humanize = (id: string) => id.replace(/[_-]+/g, ' ').trim();

/** Activities read from the built town and its attached activity sites (computed, never stored). */
export function computedTownActivities(world: World | undefined, key: string, sites: readonly TownActivitySource[] = []): string[] {
  const out = new Set<string>();
  const urban = world && townUrban(world, key);
  for (const site of urban?.sites ?? []) {
    if (site.role === 'market') out.add('market');
    else if (site.role === 'port') out.add('port');
    out.add(humanize(site.kind));
  }
  for (const landmark of urban?.landmarks ?? []) out.add(humanize(landmark.kind));
  for (const site of sites) {
    if (site.parent !== key) continue;
    const what = humanize(site.template ?? site.kind);
    out.add(site.resource ? `${what} (${humanize(site.resource)})` : what);
  }
  out.delete('');
  return [...out];
}

export function townMetadata(mods: readonly unknown[], key: string): TownMetadataRecord | undefined {
  return mods.find((m): m is TownMetadataRecord => isTownMetadataRecord(m) && m.town === key);
}

/** Normalizes a typed activity list: comma, semicolon or line separated; trimmed, deduplicated, bounded. */
export function parseActivities(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[,;\n]/)) {
    const value = part.trim().slice(0, ACTIVITY_LENGTH);
    if (value && ![...seen].some(v => v.toLowerCase() === value.toLowerCase())) seen.add(value);
    if (seen.size >= ACTIVITY_LIMIT) break;
  }
  return [...seen];
}

/**
 * The author's text for one town. `null` returns a field to its computed value; `undefined` leaves it as it is.
 * The record goes when both fields are computed again. Returns new modifications; other entries keep their order.
 */
export function writeTownMetadata(mods: readonly unknown[], key: string, patch: { description?: string | null; activities?: string[] | null }): unknown[] {
  const current = townMetadata(mods, key);
  const next: TownMetadataRecord = { type: 'town-meta', town: key, ...(current?.description !== undefined ? { description: current.description } : {}), ...(current?.activities ? { activities: current.activities } : {}) };
  if (patch.description === null) delete next.description;
  else if (patch.description !== undefined) {
    const text = patch.description.trim().slice(0, DESCRIPTION_LIMIT);
    if (text) next.description = text;
    else delete next.description;
  }
  if (patch.activities === null) delete next.activities;
  else if (patch.activities !== undefined) {
    const list = parseActivities(patch.activities.join('\n'));
    if (list.length) next.activities = list;
    else delete next.activities;
  }
  const empty = next.description === undefined && next.activities === undefined;
  const rest = mods.filter(m => m !== current);
  if (empty) return rest;
  if (!current) return [...rest, next];
  return mods.map(m => (m === current ? next : m));
}
