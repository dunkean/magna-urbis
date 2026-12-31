import type { UrbanLayer, World } from '../gen/types';
import { siteVisualScene } from '../ui/urbanSilhouettes';
import type { RustTownSnapshot } from './rustUrban';

// Imported JSON and the first, single-line .muproj files lost object identity.
// Only compare known pairs of native products, without stringifying a town or
// relying on a seed, a generation key, a rounded coordinate or a hash.
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameData(a[i], b[i])) return false;
    return true;
  }
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  for (const key of Object.keys(left)) if (!Object.hasOwn(right, key) || !sameData(left[key], right[key])) return false;
  for (const key of Object.keys(right)) if (!Object.hasOwn(left, key)) return false;
  return true;
}

// Rebuild small batches from fresh site records: a cached building could itself
// have been edited in place. Validate the header and both ordered lists. This
// makes a partial edit, a materials catalogue or an extra property lossless.
function matchesSites(scene: NonNullable<RustTownSnapshot['scene']>, sites: NonNullable<RustTownSnapshot['sites']>) {
  const { buildings, open_spaces, ...header } = scene;
  if (!Array.isArray(buildings) || !Array.isArray(open_spaces) || !sameData(header, { schema_version: '1', generator_version: 'silhouette', refusals: [] })) return false;
  let b = 0,
    o = 0;
  try {
    for (let i = 0; i < sites.length; i += 512) {
      const expected = siteVisualScene(sites.slice(i, i + 512).map(site => ({ ...site })));
      for (const building of expected.buildings) if (!sameData(buildings[b++], building)) return false;
      for (const space of expected.open_spaces) if (!sameData(open_spaces[o++], space)) return false;
    }
  } catch {
    // Older sites need not carry enough data for a modern silhouette.
    return false;
  }
  return b === buildings.length && o === open_spaces.length;
}

/** Reuse the existing binary line format, including for objects below the
 * ordinary sharing depth. Never merge different lots by geometric proximity.
 * The live map and the undo history must not be modified by a save. */
export function projectTowns(world?: World) {
  const aliases = new WeakMap<object, object>();
  const scenes = new WeakSet<object>(),
    snapshots = new WeakSet<object>();
  const debug = world?.debug;
  const cities = debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  function link(value: unknown, original: unknown) {
    if (!value || !original || typeof value !== 'object' || typeof original !== 'object' || !sameData(value, original)) return false;
    const source = aliases.get(original) ?? original;
    aliases.set(value, source);
    aliases.set(source, source);
    return true;
  }
  function layer(urban: UrbanLayer | undefined, city: RustTownSnapshot | undefined) {
    if (!urban || !city) return;
    const parcels = city.partitions?.[0]?.parcels;
    if (parcels && urban.parcels?.length === parcels.length) {
      for (let i = 0; i < parcels.length; i++) {
        const p = urban.parcels[i] as { nativeId?: string; poly: unknown };
        if (p?.nativeId && p.nativeId === parcels[i]?.id) link(p.poly, parcels[i].shape?.outer);
      }
    }
    let i = 0;
    for (const building of city.scene?.buildings ?? []) {
      const surface = aliases.get(building.footprint) as typeof building.footprint | undefined;
      for (const piece of surface ?? building.footprint ?? []) {
        const flat = urban.buildings?.[i] as { nativeId?: string; poly: unknown } | undefined;
        if (flat?.nativeId && flat.nativeId === building.id) {
          link(flat.poly, piece.outer);
          link(urban.masses?.[i]?.outer, piece.outer);
        }
        i++;
      }
    }
  }
  if (cities) {
    for (const city of Object.values(cities)) {
      if (!city || typeof city !== 'object') continue;
      snapshots.add(city);
      const { partitions, programmePartitions, sites, scene } = city;
      // The street stage normally reuses the composition plan. An import can
      // have two equal copies, or a separately seeded, genuinely different plan.
      if (Array.isArray(city.layouts) && Array.isArray(city.compositionLayouts) && city.layouts !== city.compositionLayouts) link(city.compositionLayouts, city.layouts);
      // These two normally share one immutable array. The earlier cadastre
      // may have different uses or cuts and must remain independent.
      if (Array.isArray(partitions) && Array.isArray(programmePartitions) && partitions !== programmePartitions) link(programmePartitions, partitions);
      const cadastre = city.cadastralPartitions;
      if (Array.isArray(partitions) && Array.isArray(cadastre) && cadastre !== partitions) {
        for (let i = 0; i < partitions.length; i++) {
          const parcels = partitions[i]?.parcels,
            previous = cadastre[i]?.parcels;
          if (!Array.isArray(parcels) || !Array.isArray(previous)) continue;
          for (let j = 0; j < parcels.length; j++) {
            const parcel = parcels[j];
            if (!parcel?.id || parcel.id !== previous[j]?.id) continue;
            // Share the complete immutable record only when it survived the
            // programme untouched. A reassigned lot may still share its outline.
            if (!link(previous[j], parcel)) link(previous[j].shape?.outer, parcel.shape?.outer);
          }
        }
      }
      if (!scene || !Array.isArray(sites) || !Array.isArray(scene.buildings) || scene.generator_version !== 'silhouette') continue;
      const implicit = matchesSites(scene, sites);
      if (implicit) scenes.add(city);
      // A custom house or a material catalogue keeps the scene explicit.
      // Its neighbours may still use the original site programme and rings.
      const byId = new Map(sites.map(site => [site.id, site]));
      for (const building of scene.buildings ?? []) {
        const site = byId.get(building.id);
        if (!site || site.parcel_id !== building.parcel_id) continue;
        if (!implicit) {
          link((building as { programme?: unknown }).programme, site.programme);
          link(building.roof_footprint, site.surface);
        }
        if (!implicit || building.footprint !== site.surface) link(building.footprint, site.surface);
      }
    }
    for (const place of world?.settlements ?? []) {
      const city = cities[place.key];
      layer(place.urban, city);
      if (place.main && world?.urban !== place.urban) layer(world?.urban, city);
    }
  }
  return {
    scenes,
    aliases,
    omit(parent: object, key: string | number) {
      if (parent === debug) return key === 'v2ActivityPlans';
      return (key === 'siteQuery' || key === 'requests' || key === 'capacityBasis') && snapshots.has(parent);
    },
  };
}
