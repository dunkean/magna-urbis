/** Land-use class contract (rust/crates/core/src/landuse/classes.json): the Rust stage emits refined classes (paddock,
 * vineyard, hay-meadow, ...) that the styles do not draw yet. Until each style has its own entry (lot LU-5), such an area
 * renders as its declared parent class: `kind` becomes the parent and `landClass` keeps the class the stage emitted. */
import contract from '../../../../rust/crates/core/src/landuse/classes.json';
import type { LandKind, LandUseLayer } from '../types';

const CLASSES: Record<string, { parent?: string; group: string }> = contract.classes;

/** Base class of a land-use class id, following parents (a base class is its own). */
export function parentClass(kind: string): LandKind {
  let k = kind;
  for (let parent = CLASSES[k]?.parent; parent; parent = CLASSES[k]?.parent) k = parent;
  return k as LandKind;
}

/** Areas of a refined class take their parent kind and keep the refined class in `landClass`. */
export function withParentClasses<T extends { layer: LandUseLayer } | LandUseLayer>(value: T): T {
  const layer: LandUseLayer = 'layer' in value ? value.layer : value;
  for (const area of layer.areas) {
    const base = parentClass(area.kind);
    if (base !== area.kind) {
      area.landClass = area.kind;
      area.kind = base;
    }
  }
  return value;
}
