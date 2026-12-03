import { describe, expect, it } from 'vitest';
import { DEFAULT_CITY_LAYERS } from '../src/render/style/defaults';
import { resolveStyle } from '../src/render/style/resolve';
import { presetComposition } from '../src/render/composition';
import { city3dPlanOptions } from '../src/render/cityDrawOptions';
import { planFrame, footprintOps, blockOps, parcelOps } from '../src/render/city/look';

describe('Atlas display', () => {
  it('shows contour lines by default in 2D, 3D and exports', () => {
    const composition = presetComposition('atlas');
    expect(composition.ground.contours).toBe(true);
    for (const target of ['view2d', 'view3d', 'export'] as const) {
      const appearance = resolveStyle({ style: 'atlas', composition, contours: true }, { mapStyle: 'atlas', contours: true }, { nativeCities: true }, target);
      expect(appearance.ground.contours).toBe(true);
    }
  });

  it('shares houses-and-roads-only town layers with 2D, 3D and exports', () => {
    const composition = presetComposition('atlas');
    // An existing recipe cannot reintroduce an urban tint or block fill over Atlas.
    composition.landuse.urban = 'categorical';
    const retained = { ...composition, buildings: { ...composition.buildings, blocks: true, parcels: true } };
    const shape = {
      outer: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    };
    for (const target of ['view2d', 'view3d', 'export'] as const) {
      const appearance = resolveStyle({ style: 'atlas', composition: retained, city: { layers: { ...DEFAULT_CITY_LAYERS } } }, { mapStyle: 'atlas' }, { nativeCities: true }, target);
      expect(appearance.composition.landuse.urban).toBe('off');
      expect(appearance.city.visible).toBe(true);
      expect(appearance.city.layers.streets).toBe(true);
      for (const [name, shown] of Object.entries(appearance.city.layers)) if (name !== 'streets') expect(shown, name).toBe(false);
      expect(city3dPlanOptions(appearance).layers).toMatchObject(appearance.city.layers);
      const frame = planFrame({ view: 'buildings', lod: 'near', palette: appearance.city.palette, layers: appearance.city.layers, width: appearance.city.width });
      expect(footprintOps(frame)).toEqual([]);
      expect(blockOps(frame, { shape, kind: 'block' } as never, false)).toBeUndefined();
      for (const use of ['plot', 'garden', 'common', 'place', 'market', 'reserve']) expect(parcelOps(frame, { shape, use } as never, false)).toBeUndefined();
    }
  });
});
