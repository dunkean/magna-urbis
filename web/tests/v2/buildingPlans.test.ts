import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { hasRoof, placedHouse } from '../../src/v2/interiors/card';
import type { Inside } from '../../src/v2/interiors/open';
import { HouseShow } from '../../src/v2/interiors/show';

it('opens every building and installation and keeps the model and outline if planning fails', async () => {
  const data = (name: string) => JSON.parse(readFileSync(new URL('../../../rust/crates/core/src/urban/' + name + '.json', import.meta.url), 'utf8'));
  const services = data('services'),
    activities = data('activities');
  const roles = new Set([...Object.keys(services.labels), 'defence.gate', 'defence.tower', 'defence.castle.european', 'dwelling.house.abandoned']);
  function collect(value: unknown): void {
    if (!value || typeof value !== 'object') return;
    if ('role' in value && typeof value.role === 'string') roles.add(value.role);
    for (const child of Object.values(value)) collect(child);
  }
  collect(services);
  collect(activities);
  const building = (description: object) =>
    ({
      id: 'selected',
      culture: { culture: 'medieval' },
      footprint: [
        {
          outer: [
            { x: 0, y: 0 },
            { x: 8, y: 0 },
            { x: 8, y: 6 },
            { x: 0, y: 6 },
          ],
          holes: [],
        },
      ],
      roof_footprint: [],
      ...description,
    }) as unknown as PlacedBuilding;
  for (const role of roles) expect(placedHouse(building({ programme: { role } }), [])?.card.role, role).toBe(role);
  for (const use of [...Object.keys(data('catalogue').farmstead.buildings), 'house', 'fence', 'pen', 'paddock', 'platform', 'threshing-floor', 'hedge', 'bank', 'lean-to', 'cultivation', 'room', 'covered-yard', 'wall'])
    expect(placedHouse(building({ sitePart: { use } }), [])?.card.role, use).toBeTruthy();
  for (const { id: use, kind } of activities.archetypes) {
    const b = building({ sitePart: { use, installation: kind !== 'building' } });
    expect(placedHouse(b, [])?.card.role, use).toBeTruthy();
    if (kind !== 'building') expect(hasRoof(b), use).toBe(false);
  }
  const b = building({ programme: { role: 'dwelling.platform' } });
  expect(hasRoof(b)).toBe(true);
  expect(hasRoof(building({ programme: { role: 'worship.grove' } }))).toBe(false);
  const house = placedHouse(b, [])!;
  const show = vi.fn();
  vi.doMock('../../src/v2/buildingPreview', () => ({
    BuildingTurntable: class {
      show = show;
      setSpinning() {}
      dispose() {}
    },
  }));
  vi.doMock('../../src/v2/interiors/view', () => ({
    HouseView: class {
      dispose() {}
    },
  }));
  const elements: { hidden: boolean; textContent?: string }[] = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const el = { hidden: false, append() {}, setAttribute() {}, replaceChildren() {} };
      elements.push(el);
      return el;
    },
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        throw new Error('worker unavailable');
      }
    },
  );
  try {
    const card = new HouseShow();
    const outside: Inside['outside'] = { scene: { buildings: [b] }, appearance: { style: 'cartographic', diagnostic: 'none' } };
    card.show({ house, outside, facade: '#ffffff' });
    await vi.waitFor(() => expect(elements.some(e => e.textContent === 'Plan')).toBe(true));
    expect(show).toHaveBeenCalledWith(outside.scene, outside.appearance);
    expect(card.element.hidden).toBe(false);
    expect(elements[1].hidden).toBe(false);
    card.dispose();
  } finally {
    vi.unstubAllGlobals();
    vi.doUnmock('../../src/v2/buildingPreview');
    vi.doUnmock('../../src/v2/interiors/view');
  }
});
