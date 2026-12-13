/**
 * Town growth phases and town metadata (backlog E35). Pure logic, no DOM: the inspector panel
 * (`page/townGrowthPanel.ts`) drives it.
 *
 * A growth phase is not an ordinary edit. An ordinary population or culture change resets the town's urban child
 * controls and drops its building edits (protected houses excepted). A growth phase raises the population from the
 * current state and keeps everything the author chose: protected houses and all their edits, deleted or overridden
 * quarters and parcels, local urban controls, seeds, names and metadata. Unprotected house edits would not survive
 * the new layout: the phase refuses to run while some exist, unless the author explicitly drops them.
 *
 * Both records live in the project modifications (`state.mods`), so they travel with saves, autosaves and undo:
 * - `town-growth`: one entry per phase, with the facts before and after;
 * - `town-meta`: the author's description and activities. Computed values are never stored: they follow the map.
 * Neither record carries a `settlement` field, so town regenerations (which drop the edits whose `settlement`
 * matches) never remove them.
 */
import type { World, UrbanBuilding } from '../gen/types';
import { buildingOrigin, buildingSignature, isBuildingEdit, layerHasBakedEdits, retainProtectedBuildingEdits, townUrban, type BuildingEdit } from './edits';

export const TOWN_GROWTH_FACTORS = [1.25, 1.5, 2] as const;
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
export interface TownGrowthRecord {
  type: 'town-growth';
  town: string;
  phase: number;
  from: number;
  target: number;
  before: TownFacts;
  /** Written once the phase has been built. */
  after?: TownFacts;
  /** Unprotected house edits the author chose to drop for this phase. */
  droppedEdits?: number;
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
export const isTownGrowthRecord = (m: unknown): m is TownGrowthRecord => isRecord(m) && m.type === 'town-growth' && typeof m.town === 'string';
export const isTownMetadataRecord = (m: unknown): m is TownMetadataRecord => isRecord(m) && m.type === 'town-meta' && typeof m.town === 'string';

function ringArea(ring: readonly { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  return Math.abs(sum) / 2;
}

/** What the inspector compares before and after a phase. Undefined when the town is not built. */
export function townFacts(world: World | undefined, key: string): TownFacts | undefined {
  const urban = world && townUrban(world, key);
  if (!world || !urban) return undefined;
  const place = world.settlements?.find(s => s.key === key);
  const area = (urban.footprintH ?? []).reduce((sum, poly) => sum + ringArea(poly.outer) - poly.holes.reduce((h, hole) => h + ringArea(hole), 0), 0);
  return {
    population: place?.population ?? urban.population,
    quarters: urban.quarters?.length ?? 0,
    parcels: urban.parcels?.length ?? 0,
    buildings: urban.buildings?.length ?? 0,
    builtHectares: Math.round(area / 100) / 100,
  };
}

/** The phases already grown for this town, oldest first. */
export function townGrowthPhases(mods: readonly unknown[], key: string): TownGrowthRecord[] {
  return mods.filter((m): m is TownGrowthRecord => isTownGrowthRecord(m) && m.town === key).sort((a, b) => a.phase - b.phase);
}
/** Towns grown by at least one phase: their local population is the author's, not the region's. */
export function grownTowns(mods: readonly unknown[]): Set<string> {
  return new Set(mods.filter(isTownGrowthRecord).map(m => m.town));
}

const townEdits = (mods: readonly unknown[], key: string) => mods.filter((m): m is BuildingEdit => isBuildingEdit(m) && m.settlement === key);
/** House edits of this town that a new layout would lose: those of houses that are not protected. */
export function unprotectedHouseEdits(mods: readonly unknown[], key: string): number {
  const edits = townEdits(mods, key);
  return edits.length - retainProtectedBuildingEdits(edits, () => true).retained;
}

/** Protected houses of this town still standing on the map (by source signature, moved or reinstated ones included). */
export function protectedHousesShown(world: World | undefined, mods: readonly unknown[], key: string): { expected: number; shown: number } {
  const signatures = new Set(townEdits(mods, key).filter(m => m.op === 'protect').map(m => m.signature));
  const urban = world && townUrban(world, key);
  if (!urban || !signatures.size) return { expected: signatures.size, shown: 0 };
  const found = new Set<string>();
  for (const b of urban.buildings as UrbanBuilding[]) {
    const origin = buildingOrigin(b)?.signature;
    if (origin && signatures.has(origin)) found.add(origin);
    else {
      const own = buildingSignature(b);
      if (signatures.has(own)) found.add(own);
    }
  }
  return { expected: signatures.size, shown: found.size };
}

export type TownGrowthPlan =
  | { ok: true; key: string; phase: number; from: number; target: number; before: TownFacts; protectedHouses: number; keptOverrides: number; droppedEdits: number }
  | { ok: false; reason: TownGrowthRefusal; count?: number };
export type TownGrowthRefusal = 'not-built' | 'baked-edits' | 'no-growth' | 'over-limit' | 'unprotected-edits';

export interface TownGrowthInput {
  world: World | undefined;
  mods: readonly unknown[];
  key: string;
  factor: number;
  /** Count of author overrides (deleted or edited quarters and parcels) kept by the phase, for the preview. */
  keptOverrides?: number;
  /** The author accepted to lose the unprotected house edits of this town. */
  dropUnprotected?: boolean;
}

/** Checks a growth phase without changing anything. A refusal names its cause; nothing is ever half-applied. */
export function planTownGrowth(input: TownGrowthInput): TownGrowthPlan {
  const { world, mods, key, factor } = input;
  const before = townFacts(world, key);
  if (!world || !before) return { ok: false, reason: 'not-built' };
  if (layerHasBakedEdits(townUrban(world, key))) return { ok: false, reason: 'baked-edits' };
  const from = before.population;
  const target = Math.round(from * factor);
  if (!(factor > 1) || target <= from) return { ok: false, reason: 'no-growth' };
  if (target > TOWN_POPULATION_LIMIT) return { ok: false, reason: 'over-limit' };
  const unprotected = unprotectedHouseEdits(mods, key);
  if (unprotected && !input.dropUnprotected) return { ok: false, reason: 'unprotected-edits', count: unprotected };
  const phases = townGrowthPhases(mods, key);
  return {
    ok: true,
    key,
    phase: (phases.at(-1)?.phase ?? 0) + 1,
    from,
    target,
    before,
    protectedHouses: townEdits(mods, key).filter(m => m.op === 'protect').length,
    keptOverrides: input.keptOverrides ?? 0,
    droppedEdits: unprotected,
  };
}

/**
 * Writes the phase into the recipe: the town's local population becomes the target (its other local settings,
 * urban controls and seeds are left as they are), unprotected house edits go only when the plan accepted it, and the
 * phase record is appended. Returns the new modifications; the caller assigns them and starts the town run.
 */
export function beginTownGrowth(settings: { local: Record<string, { population?: number }> }, mods: readonly unknown[], plan: Extract<TownGrowthPlan, { ok: true }>): unknown[] {
  settings.local[plan.key] = { ...settings.local[plan.key], population: plan.target };
  const kept = plan.droppedEdits ? retainProtectedBuildingEdits([...mods], m => isBuildingEdit(m) && m.settlement === plan.key).mods : [...mods];
  const record: TownGrowthRecord = { type: 'town-growth', town: plan.key, phase: plan.phase, from: plan.from, target: plan.target, before: plan.before, ...(plan.droppedEdits ? { droppedEdits: plan.droppedEdits } : {}) };
  return [...kept, record];
}

/** Completes the phase record with the facts of the built town. */
export function finishTownGrowth(mods: readonly unknown[], key: string, phase: number, after: TownFacts | undefined): unknown[] {
  if (!after) return [...mods];
  return mods.map(m => (isTownGrowthRecord(m) && m.town === key && m.phase === phase ? { ...m, after } : m));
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
