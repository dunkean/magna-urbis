import { describe, expect, it } from 'vitest';
import { defaultLayoutConfig, defaultParcelConfig } from '../../rust/bridge/urbanConfig';
import type { PlacementRequest } from '../../rust/bridge/urbanArchitecture';
import { houseControlDefaults } from '../src/v2/urbanControlSchema';
import { editCount, emptyEdits, layoutWithEdits, normalizeEdits, parcelWithEdits, setEdit } from '../src/ui/cityEdits';
import { lotRoleChoices, roleLabel } from '../src/render/cityRoles';

/** City Bench per-item edits: persisted through the share JSON, injected only when present. */
describe('city edits', () => {
  it('retains independent descendant architecture through the shared edit contract', () => {
    let edits = setEdit(emptyEdits(), 'quarters', '2', { culture: 'medina', buildingCulture: 'byzantine', houseConfig: { seed: 'quarter', overrides: { ...houseControlDefaults().overrides, floors: 3 } } });
    edits = setEdit(edits, 'parcels', 'p/2', { culture: 'myconid-colony', houseConfig: { seed: 'parcel', pack: 'MYC-FUN' } });
    const restored = normalizeEdits(JSON.parse(JSON.stringify(edits)));
    expect(restored).toEqual(edits);
    expect(layoutWithEdits(defaultLayoutConfig(), restored).overrides?.quarters?.['2']).toMatchObject({ culture: 'medina', buildingCulture: 'byzantine', houseConfig: { overrides: { floors: 3 } } });
    expect(parcelWithEdits(defaultParcelConfig(), restored).overrides?.parcels?.['p/2']).toMatchObject({ culture: 'myconid-colony', houseConfig: { pack: 'MYC-FUN' } });
  });
  it('round-trips quarter and lot edits and injects them into each stage', () => {
    let edits = setEdit(emptyEdits(), 'quarters', '3', { role: 'market', wealth: 2, tissue: 'grid' });
    edits = setEdit(edits, 'parcels', 'p/12', { role: 'craft.smithy', function: 'workshop' });
    // Share query round trip, with junk from an old or hand-edited link dropped.
    const restored = normalizeEdits({ ...JSON.parse(JSON.stringify(edits)), parcels: { ...edits.parcels, bad: {} }, junk: 1 });
    expect(restored).toEqual(edits);
    expect(restored.quarters['3'].wealth).toBe(1);
    expect(editCount(restored)).toBe(2);
    // Unedited stages send the strict contract unchanged.
    const layout = defaultLayoutConfig(),
      parcels = defaultParcelConfig();
    expect(layoutWithEdits(layout, emptyEdits())).toBe(layout);
    expect((layoutWithEdits(layout, edits) as unknown as { overrides: unknown }).overrides).toEqual({ quarters: edits.quarters });
    expect((parcelWithEdits(parcels, edits) as unknown as { overrides: unknown }).overrides).toEqual({ parcels: edits.parcels });
    // Reset removes the item.
    expect(editCount(setEdit(edits, 'quarters', '3', undefined))).toBe(1);
    // Role labels: never a raw id tail; English by default, French as translation.
    expect(roleLabel('worship.mosque.friday', 'fr')).toBe('Mosquée du vendredi');
    expect(roleLabel('worship.mosque.friday', 'en')).toBe('Friday mosque');
    expect(roleLabel('commerce.tavern', 'en', 'medina')).toBe('Coffee house (qahwa)');
    expect(lotRoleChoices('medina', 'fr').some(c => c.role === 'worship.mosque.friday' && c.label === 'Mosquée du vendredi')).toBe(true);
  });
});
