import { describe, expect, it } from 'vitest';
import contract from '../../rust/crates/core/src/landuse/classes.json';
import { parentClass, withParentClasses } from '../src/gen/landuse/landClasses';
import type { LandKind, LandUseLayer } from '../src/gen/types';

const BASE: LandKind[] = ['field', 'meadow', 'pasture', 'forest', 'orchard', 'garden', 'marsh', 'commons'];

describe('land-use class contract', () => {
  it('resolves every class to a base kind the styles draw, keeping the refined class', () => {
    for (const kind of Object.keys(contract.classes)) expect(BASE).toContain(parentClass(kind));
    const layer: LandUseLayer = {
      areas: [
        { kind: 'paddock' as LandKind, poly: [] },
        { kind: 'field', poly: [] },
      ],
      farmsteads: [],
      reserve: [],
    };
    withParentClasses(layer);
    expect(layer.areas.map(a => [a.kind, a.landClass])).toEqual([
      ['pasture', 'paddock'],
      ['field', undefined],
    ]);
  });
});
