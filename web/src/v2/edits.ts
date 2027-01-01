import type { World, UrbanBuilding, UrbanLayer, Settlement, Vec2 } from '../gen/types';
import { pointInRing } from '../gen/geo/poly';
import { buildingCandidates } from './buildingPicker';
import { bodyTransform, checkPlacement, footprintsOverlap, ringCentroid, transformBuilding, validateTransform, type BuildingTransform } from './buildingPlacement';
import { copyBuildingId, emptyNativeSceneEdits, setNativeSceneEdits, type NativeSceneEdits } from './nativeSceneEdits';

const nativeIdOf = (b: UrbanBuilding | undefined): string | undefined => (b as (UrbanBuilding & { nativeId?: string }) | undefined)?.nativeId;

/**
 * One retained building modification (project `mods`). `index`, `nativeId` and `signature` always name the source
 * building in the generated (pristine) layer, so successive edits of one house chain whatever its current shape.
 * - `op` absent or 'patch': metadata/footprint `patch`;
 * - 'transform': rigid move/rotation `transform` about the footprint centroid;
 * - 'delete': the building is removed (restore = drop this edit);
 * - 'copy': a new building `copyId`, made from the source as edited so far, placed by `transform`;
 * - 'protect': `keep` holds the source building; when a parent regeneration removes or reshapes it, it is reinstated
 *   and the generated buildings it overlaps are displaced (reported in `conflicts`), never silently lost.
 */
export interface BuildingEdit {
  type: 'building';
  op?: 'patch' | 'transform' | 'delete' | 'copy' | 'protect';
  settlement: string;
  index: number;
  nativeId?: string;
  nativeRequestId?: string;
  signature: string;
  patch: Partial<UrbanBuilding>;
  transform?: BuildingTransform;
  /** Shared by all bodies of one duplicate. The source signature distinguishes the individual bodies. */
  copyId?: string;
  /** A painted copy's volume id for swatch inheritance only. Geometry always comes from the native source or keep. */
  paletteSource?: string;
  keep?: UrbanBuilding;
}
/** Where a displayed building comes from: its source index in the generated layer, or the copy edit that made it. */
export interface BuildingOrigin {
  settlement: string;
  sourceIndex: number;
  signature: string;
  copyId?: string;
  copyVolume?: string;
  reinstated?: boolean;
  /** The house a copy was made from, once no run draws it any more. */
  kept?: UrbanBuilding;
}
export interface BuildingEditConflict {
  settlement: string;
  signature: string;
  /** Generated buildings removed because a protected or edited building now stands on them. */
  displaced: number;
  reinstated: boolean;
}
const origins = new WeakMap<UrbanBuilding, BuildingOrigin>();
/** Edited town layer -> the generated layer it was made from, and the same by its list of buildings: a copy of the
 * layer with other streets or names keeps that list. */
const pristineLayers = new WeakMap<UrbanLayer, UrbanLayer>();
const pristineOfBuildings = new WeakMap<UrbanBuilding[], UrbanLayer>();
/** The layer without the building edits it shows; itself when it shows none. */
function generatedLayer(layer: UrbanLayer): UrbanLayer {
  const known = pristineLayers.get(layer);
  if (known) return known;
  const source = pristineOfBuildings.get(layer.buildings);
  return source ? { ...layer, buildings: source.buildings, masses: source.masses } : layer;
}
/**
 * A map edited as it is shown (a road, a relief, a town drawn again) told apart into the generated map, without any
 * building edit, and the map to show. Only the generated one may be saved or given to a run: the edits are applied to
 * it again, and twice on a map that already shows them. Towns that still show theirs keep their layer.
 */
export function separateBuildingEdits(shown: World, edits: unknown[]): { pristine: World; world: World } {
  const generated = (layer: UrbanLayer | undefined) => layer && generatedLayer(layer);
  const urban = generated(shown.urban),
    settlements = shown.settlements?.map(place => {
      const own = place.urban === shown.urban ? urban : generated(place.urban);
      return own === place.urban ? place : { ...place, urban: own };
    });
  const clean = urban === shown.urban && !settlements?.some((place, i) => place !== shown.settlements![i]);
  const toShow = edits.filter(edit => {
    const layer = isBuildingEdit(edit) && townUrban(shown, edit.settlement);
    return layer && !pristineLayers.has(layer);
  });
  return { pristine: clean ? shown : { ...shown, urban, settlements }, world: toShow.length ? applyBuildingEdits(shown, toShow).world : shown };
}
/**
 * The modifications kept when a parent stage of the `affected` edits is regenerated (town reroll, local setting,
 * stage form): protected buildings keep their protection and every edit of theirs (moves, patches, copies), the
 * other affected edits go. `dropped` counts the lost building edits, for the warning shown to the user.
 */
export function retainProtectedBuildingEdits(mods: unknown[], affected: (m: unknown) => boolean): { mods: unknown[]; dropped: number; retained: number } {
  const protectedEdits = mods.filter((m): m is BuildingEdit => isBuildingEdit(m) && m.op === 'protect' && affected(m));
  let dropped = 0,
    retained = 0;
  const next = mods.filter(m => {
    if (!affected(m)) return true;
    if (isBuildingEdit(m) && protectedEdits.some(p => sameSourceBuilding(p, m))) {
      retained++;
      return true;
    }
    if (isBuildingEdit(m)) dropped++;
    return false;
  });
  return { mods: next, dropped, retained };
}
/** The origin of a building of an edited world; undefined for an untouched town (its index is the source index). */
export function buildingOrigin(b: UrbanBuilding): BuildingOrigin | undefined {
  return origins.get(b);
}
export const isBuildingEdit = (m: unknown): m is BuildingEdit => !!m && typeof m === 'object' && (m as BuildingEdit).type === 'building';
/** Same source building (settlement + native id or source index + signature). */
export function sameSourceBuilding(a: Pick<BuildingEdit, 'settlement' | 'index' | 'nativeId' | 'signature'>, b: Pick<BuildingEdit, 'settlement' | 'index' | 'nativeId' | 'signature'>): boolean {
  return a.settlement === b.settlement && a.signature === b.signature && (a.nativeId || b.nativeId ? a.nativeId === b.nativeId : a.index === b.index);
}
export function buildingSignature(b: UrbanBuilding): string {
  return b.poly.map(p => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(';');
}
/** The index of `before` among the buildings of a new run that pass `same`. A house of several bodies (a wing, an
 * outbuilding) shares one id: the body that stands where `before` stood; -1 when none passes. */
export function sameBody<T extends UrbanBuilding>(buildings: readonly T[], before: UrbanBuilding, same: (building: T) => boolean): number {
  const at = ringCentroid(before.poly);
  let best = -1,
    distance = Infinity;
  buildings.forEach((building, i) => {
    if (!same(building)) return;
    const c = ringCentroid(building.poly),
      d = Math.hypot(c.x - at.x, c.y - at.y);
    if (d < distance) [best, distance] = [i, d];
  });
  return best;
}
/** The edits after a run that built houses again on their lots: one given to a house whose outline changed follows the
 * house of the same lot place. A removal does not: new houses were asked for. */
export function followRebuiltHouses(mods: unknown[], before: World, after: World): unknown[] {
  const idOf = (b: UrbanBuilding) => (b as UrbanBuilding & { nativeId?: string }).nativeId;
  const sameMove = (a: BuildingEdit, b: BuildingEdit): boolean => a.op === 'transform' && b.op === 'transform' && a.settlement === b.settlement && a.nativeId === b.nativeId,
    done = new Set<unknown>();
  let changed = false;
  const next = mods.flatMap((m): unknown[] => {
    if (done.has(m)) return [];
    if (!isBuildingEdit(m) || !m.nativeId || (m.op !== 'transform' && m.op !== 'patch') || (m.patch as Partial<UrbanBuilding> | undefined)?.poly) return [m];
    const old = generatedTownUrban(before, m.settlement)?.buildings,
      now = generatedTownUrban(after, m.settlement)?.buildings;
    if (!old || !now || old === now || now.some(b => idOf(b) === m.nativeId && buildingSignature(b) === m.signature)) return [m];
    const from = old.find(b => idOf(b) === m.nativeId && buildingSignature(b) === m.signature);
    if (!from) return [m];
    const on = (index: number, transform = m.transform): BuildingEdit => ({ ...m, index, signature: buildingSignature(now[index]), ...(transform && { transform }) });
    // A house moved with all its bodies moves with all those of the new one, whatever their number.
    const moves = mods.filter((other): other is BuildingEdit => isBuildingEdit(other) && sameMove(m, other));
    if (m.transform && moves.length >= old.filter(b => idOf(b) === m.nativeId).length) {
      const bodies = now.flatMap((b, i) => (idOf(b) === m.nativeId ? [i] : []));
      if (!bodies.length) return [m];
      moves.forEach(move => done.add(move));
      changed = true;
      return bodies.map(i => on(i, bodyTransform(m.transform!, undefined, from.poly, now[i].poly)));
    }
    const index = sameBody(now, from, b => idOf(b) === m.nativeId);
    if (index < 0) return [m];
    changed = true;
    return [on(index)];
  });
  return changed ? next : mods;
}
/** The bodies of the house shown at `index` (a hall and its wings share one id): their indices, that one first. */
export function houseBodies(world: World, settlement: string, index: number): number[] {
  const buildings = townUrban(world, settlement)?.buildings ?? [],
    id = nativeIdOf(buildings[index]),
    copy = origins.get(buildings[index])?.copyId;
  if (!id && !copy) return [index];
  return [index, ...buildings.flatMap((b, i) => (i !== index && (copy ? origins.get(b)?.copyId === copy : nativeIdOf(b) === id) ? [i] : []))];
}
export function townUrban(w: World, key: string): UrbanLayer | undefined {
  const place = w.settlements?.find(s => s.key === key);
  return key === 'main' || place?.main ? (w.urban ?? place?.urban) : place?.urban;
}
/** The generated layer of a town, also from a map that shows its edits. */
export function generatedTownUrban(w: World, key: string): UrbanLayer | undefined {
  const layer = townUrban(w, key);
  return layer && generatedLayer(layer);
}
export function buildingAt(w: World, p: Vec2): { settlement: string; index: number; building: UrbanBuilding } | null {
  const main = w.settlements?.find(s => s.main);
  const towns = [{ key: main?.key ?? 'main', urban: w.urban ?? main?.urban }, ...(w.settlements ?? []).filter(s => !s.main && s.key !== 'main')];
  for (const s of towns) {
    if (!s.urban) continue;
    const candidates = buildingCandidates(s.urban.buildings, p);
    for (let k = candidates.length - 1; k >= 0; k--) {
      const i = candidates[k],
        building = s.urban.buildings[i];
      if (pointInRing(building.poly, p) && !building.courtyards?.some(hole => pointInRing(hole, p))) return { settlement: s.key, index: i, building };
    }
  }
  return null;
}
export function applyBuildingEdits(source: World, edits: unknown[]): { world: World; applied: number; skipped: number; conflicts: BuildingEditConflict[] } {
  if (!edits.length) return { world: source, applied: 0, skipped: 0, conflicts: [] };
  // Only the edited towns' settlements are copied: the others keep their identity, which the display caches use.
  const world: World = { ...source, settlements: source.settlements?.slice() };
  let applied = 0,
    skipped = 0;
  const conflicts: BuildingEditConflict[] = [];
  interface Town {
    original: UrbanLayer;
    layer: UrbanLayer;
    removed: Set<number>;
    extra: { building: UrbanBuilding; origin: BuildingOrigin }[];
    /** Source key (nativeId|index + signature) -> working index, for reinstated protected buildings. */
    reinstated: Map<string, number>;
    /** Generated geometry of reinstated buildings, by working index. */
    pristineAt: Map<number, UrbanBuilding>;
    geometry: boolean;
    /** The same edits for the native 3D scene (nativeSceneEdits.ts). */
    native: NativeSceneEdits;
    /** Working indices of patched footprints and reinstated houses, whose final 2D shape the native scene takes. */
    reshapedAt: Set<number>;
    reinstatedAt: Map<number, { nativeId?: string; key: string }>;
  }
  const towns = new Map<string, Town>();
  function writableTown(key: string): Town | undefined {
    if (towns.has(key)) return towns.get(key);
    const given = townUrban(source, key);
    if (!given) return;
    // The edits always start again from the generated layer, never on top of their own result.
    const original = generatedLayer(given);
    const layer = { ...original, buildings: original.buildings.slice() };
    const town: Town = { original, layer, removed: new Set(), extra: [], reinstated: new Map(), pristineAt: new Map(), geometry: false, native: emptyNativeSceneEdits(), reshapedAt: new Set(), reinstatedAt: new Map() };
    towns.set(key, town);
    const main = key === 'main' || source.settlements?.some(s => s.key === key && s.main);
    if (main) world.urban = layer;
    const index = world.settlements?.findIndex(s => (main ? s.main || s.key === 'main' : s.key === key)) ?? -1;
    if (index >= 0) world.settlements![index] = { ...world.settlements![index], urban: layer };
    return town;
  }
  const sourceKey = (edit: BuildingEdit) => `${edit.nativeId ?? `#${edit.index}`}|${edit.signature}`;
  /** The working index of an edit's source building, matched in the generated layer (never in its edited copy). */
  function locate(town: Town, edit: BuildingEdit): number {
    const kept = town.reinstated.get(sourceKey(edit));
    if (kept !== undefined) return kept;
    const index = edit.nativeId ? town.original.buildings.findIndex(b => (b as UrbanBuilding & { nativeId?: string }).nativeId === edit.nativeId && buildingSignature(b) === edit.signature) : edit.index;
    const building = town.original.buildings[index];
    return building && buildingSignature(building) === edit.signature ? index : -1;
  }
  const valid = edits.filter((value): value is BuildingEdit => {
    if (isBuildingEdit(value)) return true;
    skipped++;
    return false;
  });
  // Protected buildings first: a regenerated parent loses them only visibly, and later edits find them again.
  for (const edit of valid) {
    if (edit.op !== 'protect') continue;
    const town = writableTown(edit.settlement);
    if (!town || !edit.keep?.poly || edit.keep.poly.length < 3) {
      skipped++;
      continue;
    }
    const found = locate(town, edit);
    if (found >= 0) {
      // Still generated: its native model is remembered, to stand again in 3D if a regeneration loses it.
      const id = edit.nativeId ?? nativeIdOf(town.original.buildings[found]);
      if (id) town.native.protectedIds.add(id);
      applied++;
      continue;
    }
    const keep = { ...edit.keep, poly: edit.keep.poly.map(p => ({ x: p.x, y: p.y })) };
    const sameNative = edit.nativeId ? town.layer.buildings.findIndex(b => (b as UrbanBuilding & { nativeId?: string }).nativeId === edit.nativeId) : -1;
    let displaced = 0;
    town.layer.buildings.forEach((b, i) => {
      if (i === sameNative || town.removed.has(i) || !footprintsOverlap(keep.poly, b.poly)) return;
      town.removed.add(i);
      displaced++;
    });
    let at: number;
    if (sameNative >= 0) {
      town.layer.buildings[sameNative] = keep;
      at = sameNative;
    } else {
      at = town.layer.buildings.length;
      town.layer.buildings.push(keep);
    }
    town.reinstated.set(sourceKey(edit), at);
    town.reinstatedAt.set(at, { nativeId: edit.nativeId ?? nativeIdOf(edit.keep), key: `protected:${edit.settlement}:${sourceKey(edit)}` });
    town.pristineAt.set(at, keep);
    origins.set(keep, { settlement: edit.settlement, sourceIndex: edit.index, signature: edit.signature, reinstated: true });
    town.geometry = true;
    conflicts.push({ settlement: edit.settlement, signature: edit.signature, displaced, reinstated: true });
    applied++;
  }
  for (const edit of valid) {
    if (edit.op === 'protect') continue;
    const town = writableTown(edit.settlement);
    const index = town ? locate(town, edit) : -1;
    // A copy stands by itself: it stays when the house it was made from is drawn otherwise.
    const kept = edit.op === 'copy' && index < 0 ? edit.keep : undefined;
    const building = kept ?? town?.layer.buildings[index];
    if (!town || !building) {
      skipped++;
      continue;
    }
    try {
      if (edit.op === 'delete') {
        town.removed.add(index);
        town.geometry = true;
      } else if (edit.op === 'transform') {
        const t = validateTransform(edit.transform);
        town.layer.buildings[index] = transformBuilding(building, t);
        town.geometry = true;
        // The native model turns about the same centre as the 2D footprint, edit after edit.
        const id = nativeIdOf(building) ?? edit.nativeId;
        if (id) {
          const moves = town.native.moves.get(id) ?? [];
          moves.push({ t, pivot: ringCentroid(building.poly), body: index, outline: building.poly });
          town.native.moves.set(id, moves);
        }
      } else if (edit.op === 'copy') {
        if (!edit.copyId) throw new Error('Copy without id.');
        // The copy takes the source's retained properties but its generated placement: its transform is relative to
        // the source footprint, so moving the original later never moves its copies.
        const placed = kept ?? town.pristineAt.get(index) ?? town.original.buildings[index],
          own = validateBuildingPatch(edit.patch),
          id = nativeIdOf(placed) ?? edit.nativeId;
        const t = validateTransform(edit.transform);
        const copy = transformBuilding({ ...building, ...own, poly: placed.poly, courtyards: placed.courtyards, orientation: placed.orientation }, t);
        // Its model is remembered, for the day the original goes.
        if (id && !kept) town.native.protectedIds.add(id);
        town.native.copies.push({
          nativeId: id,
          copyId: edit.copyId,
          ...(typeof edit.paletteSource === 'string' && { paletteSource: edit.paletteSource }),
          move: { t, pivot: ringCentroid(placed.poly), body: edit.index, outline: placed.poly },
          shown: copy,
          ...(kept && { alone: true }),
          ...(Object.keys(own).length && { patch: { before: placed, after: { ...placed, ...own } } }),
        });
        if (!placed.courtyards) delete copy.courtyards;
        if (placed.orientation === undefined) delete copy.orientation;
        // A copy is not the engine's house: it carries no native identity that a regeneration could target.
        const plain = copy as UrbanBuilding & { nativeId?: string; nativeRequestId?: string };
        delete plain.nativeId;
        delete plain.nativeRequestId;
        town.extra.push({ building: copy, origin: { settlement: edit.settlement, sourceIndex: edit.index, signature: edit.signature, copyId: edit.copyId, copyVolume: copyBuildingId(id ?? 'house', edit.copyId), ...(kept && { kept }) } });
        town.geometry = true;
      } else {
        const patch = validateBuildingPatch(edit.patch);
        town.layer.buildings[index] = { ...building, ...patch };
        if (patch.poly) {
          town.geometry = true;
          town.reshapedAt.add(index);
        } else if (patch.storeys !== undefined || patch.height !== undefined || patch.roof !== undefined) {
          const id = nativeIdOf(building) ?? edit.nativeId,
            generated = town.pristineAt.get(index) ?? town.original.buildings[index];
          if (id && generated) town.native.patched.set(id, [...(town.native.patched.get(id) ?? []), { before: generated, after: { ...generated, ...patch } }]);
        }
      }
      applied++;
    } catch {
      skipped++;
    }
  }
  for (const [key, town] of towns) {
    const native = town.native;
    for (const i of town.removed) {
      // The generated ring of the piece: the native footprint it matches has not moved.
      const piece = town.pristineAt.get(i) ?? town.original.buildings[i] ?? town.layer.buildings[i],
        id = nativeIdOf(town.layer.buildings[i]) ?? nativeIdOf(piece);
      if (!id || !piece) continue;
      native.removed.set(id, [...(native.removed.get(id) ?? []), piece.poly]);
    }
    for (const i of town.reshapedAt) {
      const id = nativeIdOf(town.layer.buildings[i]);
      if (id && !town.removed.has(i)) native.reshaped.set(id, town.layer.buildings[i]);
    }
    for (const [i, r] of town.reinstatedAt) if (!town.removed.has(i)) native.reinstated.push({ ...r, shown: town.layer.buildings[i] });
    setNativeSceneEdits(town.layer, native);
    const kept: UrbanBuilding[] = [];
    town.layer.buildings.forEach((b, i) => {
      if (town.removed.has(i)) return;
      const sourceBuilding = town.original.buildings[i],
        reinstated = town.pristineAt.get(i);
      if (reinstated) origins.set(b, origins.get(reinstated)!);
      else if (sourceBuilding) origins.set(b, { settlement: key, sourceIndex: i, signature: buildingSignature(sourceBuilding) });
      kept.push(b);
    });
    for (const { building, origin } of town.extra) {
      origins.set(building, origin);
      kept.push(building);
    }
    town.layer.buildings = kept;
    pristineLayers.set(town.layer, town.original);
    pristineOfBuildings.set(town.layer.buildings, town.original);
    if (town.geometry) town.layer.masses = kept.map(b => ({ outer: b.poly, holes: b.courtyards ?? [] }));
  }
  return { world, applied, skipped, conflicts };
}

/** Where a building of the displayed world comes from, for an inspector that edits it by its source. */
export function sourceBuildingOf(pristine: World, world: World, settlement: string, worldIndex: number): { index: number; building: UrbanBuilding; signature: string; copyId?: string } | undefined {
  const shown = townUrban(world, settlement)?.buildings[worldIndex];
  const original = generatedTownUrban(pristine, settlement);
  if (!shown || !original) return;
  const origin = buildingOrigin(shown);
  if (origin && origin.settlement === settlement) {
    const index = origin.sourceIndex,
      candidate = original.buildings[index];
    const building = candidate && buildingSignature(candidate) === origin.signature ? candidate : origin.kept;
    // A reinstated protected building no longer exists in the generated layer: its edits carry its source identity.
    return building ? { index, building, signature: origin.signature, copyId: origin.copyId } : origin.reinstated ? { index: origin.sourceIndex, building: shown, signature: origin.signature, copyId: origin.copyId } : undefined;
  }
  const building = original.buildings[worldIndex];
  return building ? { index: worldIndex, building, signature: buildingSignature(building) } : undefined;
}

/** Checks one building edit before it is retained: collisions and lot boundary, computed on the displayed town. */
/** `beside`: other bodies of the same house, which move with it. */
export function previewBuildingPlacement(world: World, settlement: string, worldIndex: number | undefined, candidate: UrbanBuilding, lotOf?: UrbanBuilding, beside: readonly number[] = []) {
  const layer = townUrban(world, settlement);
  if (!layer) return undefined;
  const reference = lotOf ?? (worldIndex !== undefined ? layer.buildings[worldIndex] : undefined);
  const lot = reference ? lotIndex(layer, reference) : undefined;
  return checkPlacement(layer, candidate, worldIndex === undefined ? beside : [worldIndex, ...beside], lot);
}
function lotIndex(layer: UrbanLayer, b: UrbanBuilding): number | undefined {
  if (b.parcel !== undefined && layer.parcels?.[b.parcel]) return b.parcel;
  const nativeParcel = (b as UrbanBuilding & { nativeParcelId?: string }).nativeParcelId;
  if (nativeParcel) {
    const found = layer.parcels?.findIndex(parcel => parcel.nativeId === nativeParcel) ?? -1;
    if (found >= 0) return found;
  }
  const c = b.poly.reduce((s, p) => ({ x: s.x + p.x / b.poly.length, y: s.y + p.y / b.poly.length }), { x: 0, y: 0 });
  const found = layer.parcels?.findIndex(parcel => parcel.poly.length >= 3 && pointInRing(parcel.poly, c)) ?? -1;
  return found >= 0 ? found : undefined;
}
export function validateBuildingPatch(input: unknown): Partial<UrbanBuilding> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Réglages de bâtiment invalides.');
  const p = input as Record<string, unknown>,
    out: Partial<UrbanBuilding> = {};
  if (p.storeys !== undefined) {
    if (!Number.isInteger(p.storeys) || Number(p.storeys) < 1 || Number(p.storeys) > 100) throw new Error('Nombre d’étages : 1 à 100.');
    out.storeys = Number(p.storeys);
  }
  if (p.height !== undefined) {
    if (!Number.isFinite(p.height) || Number(p.height) < 0.5 || Number(p.height) > 1000) throw new Error('Hauteur : 0,5 à 1 000 mètres.');
    out.height = Number(p.height);
  }
  const roofs = ['gable', 'hip', 'flat', 'dome', 'pyramidal', 'pagoda', 'thatch-round', 'none', 'tiled-hip', 'conical', 'barrel', 'terraced'];
  if (p.roof !== undefined) {
    if (!roofs.includes(String(p.roof))) throw new Error('Forme de toit inconnue.');
    out.roof = p.roof as UrbanBuilding['roof'];
  }
  for (const key of ['kind', 'arch', 'material'] as const)
    if (p[key] !== undefined) {
      if (typeof p[key] !== 'string' || String(p[key]).length > 100) throw new Error('Texte de bâtiment invalide.');
      out[key] = p[key] as string;
    }
  if (p.poly !== undefined) {
    if (!Array.isArray(p.poly) || p.poly.length < 3 || p.poly.length > 1000 || !p.poly.every(v => v && Number.isFinite(v.x) && Number.isFinite(v.y) && Math.abs(v.x) < 1e6 && Math.abs(v.y) < 1e6)) throw new Error('Emprise de bâtiment invalide.');
    out.poly = p.poly.map(v => ({ x: v.x, y: v.y }));
  }
  return out;
}
export function nearestSettlement(world: World, p: Vec2): Settlement | undefined {
  // A place is picked round its published centre (its built core when the town stands beside its placed centre).
  const reach = (s: Settlement) => {
    const c = s.core ?? s.center;
    return Math.hypot(c.x - p.x, c.y - p.y);
  };
  return world.settlements?.filter(s => reach(s) < Math.max(s.radius, world.mapSize * 0.025)).sort((a, b) => reach(a) - reach(b))[0];
}
