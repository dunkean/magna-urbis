/**
 * Group edits of houses in one town (backlog E28): pick houses by rectangle, lasso or type, show the mixed roof
 * values, explain the houses left out, then plan one roof edit or one protection change for all of them.
 *
 * Pure planning only (no DOM, no map): `page/houseGroupTools.ts` draws the panel and commits the plan as one
 * transaction. Two kinds of house take a roof edit:
 * - engine houses (`nativeRequestId`): the existing per-house settings override `urban.buildings["<town>/<request>"]
 *   .overrides.roof` (a native roof system), applied by one regeneration of the town's buildings;
 * - other houses: their retained metadata edit (`op: 'patch'`), whose other patched properties are kept.
 * Only the roof changes: culture, house type, seed, storeys, moves and copies of each house stay as they are.
 */
import type { UrbanBuilding, Vec2 } from '../gen/types';
import type { V2Settings } from './contracts';
import { pointInRing } from '../gen/geo/poly';
import { isBuildingEdit, sameSourceBuilding, type BuildingEdit } from './edits';

/** Roof shapes offered to a group: each one exists for both kinds of house. */
export const GROUP_ROOF_SHAPES = {
  gable: { legacy: 'gable', native: 'RF-GABLE', label: ['Gable', 'Deux pans'] },
  hip: { legacy: 'hip', native: 'RF-HIP', label: ['Hip', 'Quatre pans'] },
  flat: { legacy: 'flat', native: 'RF-FLAT', label: ['Flat', 'Plat'] },
  dome: { legacy: 'dome', native: 'RF-DOME', label: ['Dome', 'Dôme'] },
  pyramidal: { legacy: 'pyramidal', native: 'RF-PYRAMID', label: ['Pyramidal', 'Pyramidal'] },
  conical: { legacy: 'conical', native: 'RF-CONE', label: ['Conical', 'Conique'] },
  barrel: { legacy: 'barrel', native: 'RF-BARREL', label: ['Barrel', 'En berceau'] },
} as const;
export type GroupRoofShape = keyof typeof GROUP_ROOF_SHAPES;

/** Legacy roofs, native roof systems and massing shapes, read as one of the group shapes. */
const ROOF_ALIASES: Record<string, GroupRoofShape> = { 'tiled-hip': 'hip', pyramid: 'pyramidal', cone: 'conical', 'RF-CONICAL': 'conical' };
export function groupRoofShape(value: string | undefined | null): GroupRoofShape | undefined {
  if (!value) return;
  if (value in GROUP_ROOF_SHAPES) return value as GroupRoofShape;
  const native = (Object.keys(GROUP_ROOF_SHAPES) as GroupRoofShape[]).find(shape => GROUP_ROOF_SHAPES[shape].native === value);
  return native ?? ROOF_ALIASES[value];
}

/** The source identity of a house (see `houseEditTarget`); absent when the generated source is gone. */
export type GroupHouseTarget = { edit: Pick<BuildingEdit, 'settlement' | 'index' | 'nativeId' | 'nativeRequestId' | 'signature'>; source: UrbanBuilding; copyId?: string };

export interface GroupHouse {
  /** Index of the displayed building in the town layer. */
  index: number;
  building: UrbanBuilding;
  target: GroupHouseTarget | undefined;
}

export type GroupExclusion = 'filtered' | 'copy' | 'no-source' | 'protected' | 'courtyard';
/** Why a house does not take a group edit, for the panel. */
export const GROUP_EXCLUSION_TEXT: Record<GroupExclusion, string> = {
  courtyard: 'This roof would cover the courtyard',
  filtered: 'Other type than the filter',
  copy: 'Copy: edit its original house',
  'no-source': 'Generated source not found: regenerate the town first',
  protected: 'Protected: remove its protection to edit it',
};

const requestIdOf = (b: UrbanBuilding): string | undefined => (b as UrbanBuilding & { nativeRequestId?: string }).nativeRequestId;
const nativeKey = (settlement: string, requestId: string) => `${settlement}/${requestId}`;

/** A cheap point for region tests: the mean of the footprint vertices. */
export function footprintCentre(poly: readonly Vec2[]): Vec2 {
  let x = 0,
    y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  return poly.length ? { x: x / poly.length, y: y / poly.length } : { x: NaN, y: NaN };
}

/** Indices of the buildings whose footprint centre lies in `region` (a rectangle or a lasso ring, world metres). */
export function housesInRegion(buildings: readonly UrbanBuilding[], region: readonly Vec2[]): number[] {
  if (region.length < 3) return [];
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of region) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const out: number[] = [];
  buildings.forEach((b, i) => {
    if (!b.poly?.length) return;
    const c = footprintCentre(b.poly);
    if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) return;
    if (pointInRing(region as Vec2[], c)) out.push(i);
  });
  return out;
}

/** Building kinds of a town with their counts, most frequent first. */
export function houseKinds(buildings: readonly UrbanBuilding[]): { kind: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const b of buildings) counts.set(b.kind || 'house', (counts.get(b.kind || 'house') ?? 0) + 1);
  return [...counts].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

export function isProtected(mods: readonly unknown[], target: GroupHouseTarget | undefined): boolean {
  return !!target && mods.some(m => isBuildingEdit(m) && m.op === 'protect' && sameSourceBuilding(m, target.edit));
}

/** The shape a house's roof shows or will show: its retained override or edit first, then the drawn roof. */
export function currentRoofShape(settings: V2Settings, mods: readonly unknown[], settlement: string, house: GroupHouse): GroupRoofShape | undefined {
  const requestId = requestIdOf(house.building);
  if (requestId) {
    const own = settings.urban?.buildings?.[nativeKey(settlement, requestId)] as { overrides?: { roof?: string } } | undefined;
    const shape = groupRoofShape(own?.overrides?.roof);
    if (shape) return shape;
  } else if (house.target) {
    const patch = mods.find(m => isBuildingEdit(m) && (m.op ?? 'patch') === 'patch' && sameSourceBuilding(m, house.target!.edit)) as BuildingEdit | undefined;
    const shape = groupRoofShape(patch?.patch.roof);
    if (shape) return shape;
  }
  return groupRoofShape(house.building.roof);
}

/** One value for the whole group, `'mixed'` when they differ, undefined when none is known; with the counts. */
export function groupRoofValue(settings: V2Settings, mods: readonly unknown[], settlement: string, houses: readonly GroupHouse[]): { value: GroupRoofShape | 'mixed' | undefined; counts: Map<GroupRoofShape | 'unknown', number> } {
  const counts = new Map<GroupRoofShape | 'unknown', number>();
  for (const house of houses) {
    const shape = currentRoofShape(settings, mods, settlement, house) ?? 'unknown';
    counts.set(shape, (counts.get(shape) ?? 0) + 1);
  }
  const keys = [...counts.keys()];
  const value = keys.length === 0 ? undefined : keys.length === 1 ? (keys[0] === 'unknown' ? undefined : keys[0]) : 'mixed';
  return { value, counts };
}

/**
 * Splits a selection into the houses an edit applies to and the ones left out, with the reason. `kind` filters by
 * building type; `forProtection` keeps protected houses (protecting or unprotecting them is the edit).
 */
export function groupEligibility(houses: readonly GroupHouse[], mods: readonly unknown[], options: { kind?: string; forProtection?: boolean; roof?: GroupRoofShape } = {}): { eligible: GroupHouse[]; excluded: { house: GroupHouse; reason: GroupExclusion }[] } {
  const eligible: GroupHouse[] = [],
    excluded: { house: GroupHouse; reason: GroupExclusion }[] = [];
  for (const house of houses) {
    const reason: GroupExclusion | undefined =
      options.kind && (house.building.kind || 'house') !== options.kind
        ? 'filtered'
        : !house.target
          ? 'no-source'
          : house.target.copyId
            ? 'copy'
            : !options.forProtection && isProtected(mods, house.target)
              ? 'protected'
              : options.roof && incompatibleCourt(house, options.roof)
                ? 'courtyard'
                : undefined;
    if (reason) excluded.push({ house, reason });
    else eligible.push(house);
  }
  return { eligible, excluded };
}

function incompatibleCourt(house: GroupHouse, roof: GroupRoofShape): boolean {
  return !!house.building.courtyards?.length && roof !== 'gable' && roof !== 'hip' && roof !== 'flat';
}

/** Counts of the exclusions by reason, in a stable order. */
export function exclusionCounts(excluded: readonly { reason: GroupExclusion }[]): { reason: GroupExclusion; count: number }[] {
  return (Object.keys(GROUP_EXCLUSION_TEXT) as GroupExclusion[]).map(reason => ({ reason, count: excluded.filter(e => e.reason === reason).length })).filter(e => e.count > 0);
}

export interface RoofPlan {
  settings: V2Settings;
  mods: unknown[];
  /** Engine houses whose override changed: they need one regeneration of the town's buildings. */
  native: number;
  /** Other houses whose metadata edit changed: they need the edits applied again. */
  legacy: number;
  /** Houses already showing this roof, left untouched. */
  unchanged: number;
}

/**
 * The new settings and modifications that give `shape` to every eligible house, and nothing else. The inputs are
 * not mutated. Each engine house keeps its own override record (culture, house type, seed, other overrides); each
 * other house keeps its other patched properties and its move, deletion and protection edits.
 */
export function planGroupRoof(settings: V2Settings, mods: readonly unknown[], settlement: string, houses: readonly GroupHouse[], shape: GroupRoofShape): RoofPlan {
  const roof = GROUP_ROOF_SHAPES[shape];
  let nextSettings = settings;
  const nextMods = [...mods];
  let native = 0,
    legacy = 0,
    unchanged = 0;
  for (const house of houses) {
    if (!house.target || house.target.copyId || incompatibleCourt(house, shape)) continue;
    const requestId = requestIdOf(house.building);
    if (requestId) {
      const key = nativeKey(settlement, requestId);
      const own = (nextSettings.urban?.buildings?.[key] ?? {}) as { overrides?: Record<string, unknown> };
      if (own.overrides?.roof === roof.native) {
        unchanged++;
        continue;
      }
      if (nextSettings === settings) nextSettings = structuredClone(settings);
      nextSettings.urban ??= { backend: nextSettings.runtime?.backend ?? 'rust' };
      nextSettings.urban.buildings ??= {};
      nextSettings.urban.buildings[key] = { ...own, overrides: { ...own.overrides, roof: roof.native } } as never;
      native++;
      continue;
    }
    const at = nextMods.findIndex(m => isBuildingEdit(m) && (m.op ?? 'patch') === 'patch' && sameSourceBuilding(m, house.target!.edit));
    const previous = at >= 0 ? (nextMods[at] as BuildingEdit) : undefined;
    if ((previous?.patch.roof ?? house.target.source.roof) === roof.legacy) {
      unchanged++;
      continue;
    }
    const value = roof.legacy as UrbanBuilding['roof'];
    const edit: BuildingEdit = previous ? { ...previous, patch: { ...previous.patch, roof: value } } : { type: 'building', ...house.target.edit, patch: { roof: value } };
    if (previous) nextMods[at] = edit;
    else nextMods.push(edit);
    legacy++;
  }
  return { settings: nextSettings, mods: nextMods, native, legacy, unchanged };
}

/** The modifications that protect (or unprotect) every eligible house; other edits stay. Copies are left out. */
export function planGroupProtection(mods: readonly unknown[], houses: readonly GroupHouse[], protect: boolean): { mods: unknown[]; changed: number } {
  const targets = houses.filter(h => h.target && !h.target.copyId).map(h => h.target!);
  if (!protect) {
    const next = mods.filter(m => !(isBuildingEdit(m) && m.op === 'protect' && targets.some(t => sameSourceBuilding(m, t.edit))));
    return { mods: next, changed: mods.length - next.length };
  }
  const added: BuildingEdit[] = [];
  for (const target of targets) {
    if (isProtected(mods, target) || added.some(e => sameSourceBuilding(e, target.edit))) continue;
    added.push({ type: 'building', op: 'protect', ...target.edit, patch: {}, keep: structuredClone(target.source) });
  }
  // Protections go first, as the single-house tool does.
  return { mods: [...added, ...mods], changed: added.length };
}
