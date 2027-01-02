import { describe, it, expect, afterEach } from 'vitest';
import { visualEffects, updateEffects, fittingsKey, onEffectsChange } from '../../src/render/visualEffects';
import { houseFittings } from '../../src/render/world/houseFittings';
import { funeraryPlan } from '../../src/v2/interiors/funerary';
import { floorOf } from '../../src/v2/interiors/floors';
import { isArch } from '../../src/v2/interiors/walls';
import { drawExterior } from '../../src/v2/atelier/lotFit';
import { projectWorkshopEdit } from '../../src/v2/atelier/workshopEdit';
import { rectangle } from '../../src/v2/atelier/geometry';
import type { InteriorPlan } from '../../src/v2/interiors/contract';
import type { BuildingTriangle } from '../../src/render/urbanBuildingGeometry';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { Parcel } from '../../../rust/bridge/urban';

describe('workshop and map profiles', () => {
  afterEach(() => updateEffects('ultra'));
  it('switches lighting without a geometry rebuild, and keeps Extra independent', () => {
    const full = visualEffects('ultra');
    expect(full.light && full.shadows && full.courts).toBe(true);
    updateEffects('ultra', { light: false });
    expect(fittingsKey(visualEffects('ultra'))).toBe(fittingsKey(full));
    updateEffects('ultra', { lamps: false });
    expect(fittingsKey(visualEffects('ultra'))).not.toBe(fittingsKey(full));
    expect(visualEffects('crafted').flowers).toBe(false);
  });
  it('keeps only what differs from the level, and says what the map has to draw again', () => {
    const heard: unknown[] = [];
    onEffectsChange(change => heard.push(change));
    updateEffects('ultra', { courts: false });
    updateEffects('ultra', { patina: false });
    updateEffects('ultra', { courts: true });
    expect(heard).toEqual([
      { resize: false, ground: true },
      { resize: false, ground: false },
      { resize: false, ground: true },
    ]);
    expect(visualEffects('ultra')).toMatchObject({ courts: true, patina: false });
  });
  it('retains open passages, not domestic props, on every necropolis floor', () => {
    const floor = { doors: [{ width: 0.9 }], windows: [{}], hearths: [{}], furniture: [{}] };
    const source = { culture: 'necropolis', storeys: [floor, floor] } as unknown as InteriorPlan;
    for (const s of funeraryPlan(source).storeys) {
      expect(isArch(s.doors[0])).toBe(true);
      expect([...s.windows, ...s.hearths, ...(s.furniture ?? [])]).toEqual([]);
    }
    expect(floorOf('necropolis', 'chamber', 'boards')[1]).toBe('stones');
    expect(source.storeys[0].windows).toHaveLength(1);
  });
  it('anchors workshop props to real bays only for inhabited cultures', () => {
    const shape = rectangle({ x: 0, y: 0 }, { x: 12, y: 9 });
    const faces = [
      {
        material: 'city3d:wall:opening',
        normal: [0, -1, 0],
        points: [
          [4, 0, 0],
          [5, 0, 0],
          [4, 0, 2],
        ],
      },
    ] as BuildingTriangle[];
    const mesh = (culture: string) => houseFittings(faces, [shape], culture, 'commerce.inn', 2, 0, 0.7, visualEffects('ultra'));
    expect(mesh('european-organic')?.faces.length).toBeGreaterThan(0);
    expect(mesh('necropolis')).toBeUndefined();
    updateEffects('ultra', { lamps: false, flowers: false, ivy: false });
    expect(mesh('european-organic')).toBeUndefined();
  });
  it('varies castle structure on one lot and rejects a return outside the parcel', async () => {
    const lot = { width: 64, depth: 72, wealth: 0.72 };
    const draw = (seed: number) => drawExterior('defence.castle.european', 'medieval', seed, lot, 'auto');
    const ds = await Promise.all([1, 2, 3, 4, 5].map(draw));
    const structure = ds.map(d =>
      d.levels
        .map(l =>
          l.parts
            .map(p => p.outer.length)
            .sort()
            .join(','),
        )
        .join('/'),
    );
    expect(new Set(structure).size).toBeGreaterThanOrEqual(3);
    const home = { id: 'a', culture: { culture: 'medieval' }, transform: {} } as PlacedBuilding;
    const plot = { shape: rectangle({ x: -40, y: -40 }, { x: 40, y: 40 }) } as Parcel;
    const edit = { source: JSON.stringify(ds[0]), center: { x: 0, y: 0 }, angle: 0, parcel: 'p' };
    const placed = projectWorkshopEdit(home, plot, edit);
    expect(placed.programme.workshop?.source).toBe(edit.source);
    expect(placed.footprint.length).toBeGreaterThan(3);
    expect(() => projectWorkshopEdit(home, plot, { ...edit, center: { x: 50, y: 0 } })).toThrow();
  });
});
