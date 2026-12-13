/**
 * Complete descendants of a culture-change target (quarter, block, parcel, town), derived from the generated town
 * (native layout, projected parcels, native sites and projected buildings) and the saved edits. Every target the
 * culture box offers gets its own descendants, so choosing a parent from a building or a smaller area still reaches
 * every saved block, lot and building request below it.
 */
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import type { SubdivisionChildren } from './subdivisionEdits';
import type { CultureEditScope } from './cultureScopeEdit';
import { blockEditKey } from '../../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../../rust/bridge/urbanQuarterEdits';
import { nativeCityRecords } from './nativeProducts';
import { townUrban } from './edits';

/** The generated town, reduced to what the descendant lookup reads. */
export interface CultureScopeTown {
  /** Number of blocks, the quarter index of a block, and the saved edit keys of blocks and quarters. */
  blockCount: number;
  blockQuarter(index: number): number | undefined;
  blockKey(index: number): string | undefined;
  quarterCount: number;
  quarterKey(index: number): string;
  parcels: readonly { nativeId?: string; block: number }[];
  /** Native building sites (request id, parcel id) and projected buildings. */
  sites: readonly { id?: string; parcel_id?: string }[];
  buildings: readonly { nativeParcelId?: string; nativeRequestId?: string }[];
}

const uniq = (items: Iterable<string | undefined>): string[] => [...new Set([...items].filter((id): id is string => !!id))];

/** Descendants of `target` in a generated town; undefined for a building (it has none) or without a town. */
export function cultureScopeDescendants(town: CultureScopeTown | undefined, target: CultureEditScope): SubdivisionChildren | undefined {
  if (!town || target.kind === 'building') return undefined;
  const all = (n: number) => Array.from({ length: n }, (_, i) => i);
  let blocks: number[] = [];
  if (target.kind === 'settlement') blocks = all(town.blockCount);
  else if (target.kind === 'quarter') {
    const quarters = new Set(all(town.quarterCount).filter(i => town.quarterKey(i) === target.id));
    blocks = all(town.blockCount).filter(i => quarters.has(town.blockQuarter(i) ?? -1));
  } else if (target.kind === 'block') blocks = all(town.blockCount).filter(i => town.blockKey(i) === target.id);
  const inBlocks = new Set(blocks);
  const parcels = new Set(target.kind === 'parcel' ? [target.id] : uniq(town.parcels.map(p => (target.kind === 'settlement' || inBlocks.has(p.block) ? p.nativeId : undefined))));
  const requests = uniq([...town.sites.map(s => (s.parcel_id && parcels.has(s.parcel_id) ? s.id : undefined)), ...town.buildings.map(b => (b.nativeParcelId && parcels.has(b.nativeParcelId) ? b.nativeRequestId : undefined))]);
  return { blocks: target.kind === 'parcel' ? [] : uniq(blocks.map(i => town.blockKey(i))), parcels: [...parcels], requests };
}

/** The generated town of `key` as a CultureScopeTown (undefined when the town has no native plan yet). */
export function cultureScopeTown(world: World | undefined, settings: V2Settings, key: string): CultureScopeTown | undefined {
  if (!world) return undefined;
  const native = nativeCityRecords(world)?.[key] as Record<string, any> | undefined,
    urban = townUrban(world, key) as Record<string, any> | undefined,
    layout = native?.layouts?.[0];
  if (!layout && !urban) return undefined;
  const savedBlocks = settings.urban?.local?.[key]?.parcels?.overrides?.blocks as Record<string, unknown> | undefined;
  const parcels = ((urban?.parcels ?? []) as { nativeId?: string; block: number }[]).map(p => ({ nativeId: p.nativeId, block: p.block }));
  const blockCount = layout?.blocks?.length ?? parcels.reduce((n, p) => Math.max(n, p.block + 1), 0);
  const quarterCount = Math.max(urban?.quarters?.length ?? 0, ...((layout?.blocks ?? []) as { quarter?: number }[]).map(b => (b.quarter ?? -1) + 1), 0);
  return {
    blockCount,
    blockQuarter: i => layout?.blocks?.[i]?.quarter,
    blockKey: i => (layout ? blockEditKey(layout, i, savedBlocks) : undefined),
    quarterCount,
    quarterKey: i => urban?.quarters?.[i]?.nativeId ?? (layout ? quarterEditKey(layout, i) : String(i)),
    parcels,
    sites: (native?.sites ?? native?.requests ?? []) as { id?: string; parcel_id?: string }[],
    buildings: (urban?.buildings ?? []) as { nativeParcelId?: string; nativeRequestId?: string }[],
  };
}

/** Union of descendant lists (inspector-provided and derived); undefined when both are unknown. */
export function mergeCultureScopeChildren(...lists: (SubdivisionChildren | undefined)[]): SubdivisionChildren | undefined {
  const known = lists.filter((l): l is SubdivisionChildren => !!l);
  if (!known.length) return undefined;
  return { blocks: uniq(known.flatMap(l => l.blocks ?? [])), parcels: uniq(known.flatMap(l => l.parcels)), requests: uniq(known.flatMap(l => l.requests)) };
}
