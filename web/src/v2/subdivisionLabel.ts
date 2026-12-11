/** The map name of a quarter, block or parcel, addressed by the subdivision itself rather than by where its label stands:
 * the entity sheet, the inspectors and the name search read and write the same label. */
import type { World } from '../gen/types';
import type { NameEntry } from '../gen/names/types';
import { nativeCityRecords } from './nativeProducts';
import { blockEditId } from '../../../rust/bridge/urbanBlockEdits';

export type SubdivisionKind = 'quarter' | 'block' | 'parcel';

/** `candidate`: the generated or native name candidate of the subdivision (mapLabels.ts nativeLabelCandidates), if it
 * has one. `attached`: an author label bound to it, the only way to name what has no candidate (a block). */
export function subdivisionLabelIds(world: World, town: string, kind: SubdivisionKind, index: number): { candidate?: string; attached: string } {
  const city = nativeCityRecords(world)?.[town],
    layout = city?.layouts[0],
    partition = city?.partitions?.[0],
    prefix = encodeURIComponent(town);
  let identity = String(index),
    candidate: string | undefined;
  if (layout) {
    if (kind === 'quarter') candidate = `urban:${prefix}:quarter:${encodeURIComponent(layout.key)}:${index}`;
    if (kind === 'parcel' && partition?.parcels[index]) {
      identity = partition.parcels[index].id ?? String(index);
      candidate = `urban:${prefix}:parcel:${encodeURIComponent(partition.key)}:${encodeURIComponent(identity)}`;
    }
    if (kind === 'block' && layout.blocks[index]) identity = blockEditId(layout, layout.blocks[index].shape);
  } else if (kind !== 'block') {
    const host = town === 'main' || world.settlements?.some(s => s.key === town && s.main) ? 'classic' : `classic:${prefix}`;
    candidate = `${host}:${kind}:${index}`;
  }
  return { candidate, attached: `free:entity:${prefix}:${kind}:${encodeURIComponent(identity)}` };
}

/** The name entry of a subdivision: its attached author label, else its candidate's entry. */
export function subdivisionNameEntry(world: World, town: string, kind: SubdivisionKind, index: number): NameEntry | undefined {
  const { attached, candidate } = subdivisionLabelIds(world, town, kind, index),
    entries = world.names?.entries;
  return entries?.find(entry => entry.id === attached) ?? (candidate ? entries?.find(entry => entry.id === candidate) : undefined);
}
