import { describe, expect, it } from 'vitest';
import { editableMassingBodies, massingEditApplied, recoveredCourtRoof } from '../../rust/bridge/urbanHouseEdits';

const patch = { overrides: { roof: 'RF-HIP', floors: 3 } as never };
const programme = (massing: unknown[]) => ({ massing }) as never;

describe('massingEditApplied follows urban/massing/edits.rs', () => {
  it('allows only the incompatible part of a saved courtyard edit to be reported as skipped', () => {
    const court = programme([{ roof: 'ring', floors: 3 }]);
    expect(recoveredCourtRoof(court, { overrides: { roof: 'RF-DOME', floors: 3 } as never })).toBe(true);
    expect(recoveredCourtRoof(court, { overrides: { roof: 'RF-DOME', floors: 4 } as never })).toBe(false);
    expect(recoveredCourtRoof(court, patch)).toBe(false);
  });
  it('ignores minor pieces the native edit keeps (yard details, porches, dormers)', () => {
    const edited = programme([
      { roof: 'hip', floors: 3, eave_m: 9 },
      { roof: 'flat', floors: 1, minor: true, eave_m: 1.4 },
      {
        roof: 'gable',
        floors: 3,
        volumes: [
          { roof: 'hip', floors: 3 },
          { roof: 'shed', floors: 1, minor: true },
        ],
      },
    ]);
    expect(editableMassingBodies(edited)).toHaveLength(2);
    expect(massingEditApplied(edited, patch)).toBe(true);
  });
  it('takes the lean-to of a narrow annex and the ring of a court, and still reports a building the engine did not edit', () => {
    const annex = programme([
      { roof: 'hip', floors: 3 },
      { roof: 'shed', floors: 3 },
    ]);
    expect(massingEditApplied(annex, patch)).toBe(true);
    expect(massingEditApplied(programme([{ roof: 'ring', floors: 3 }]), patch)).toBe(true);
    expect(massingEditApplied(programme([{ roof: 'gable', floors: 3 }]), patch)).toBe(false);
    expect(massingEditApplied(programme([{ roof: 'hip', floors: 2 }]), patch)).toBe(false);
    expect(massingEditApplied(programme([{ roof: 'flat', floors: 1, minor: true }]), patch)).toBe(false);
    expect(massingEditApplied(undefined as never, patch)).toBe(false);
    expect(massingEditApplied(programme([{ roof: 'hip', floors: 3 }]), { overrides: { roof: 'RF-MANSARD' } as never })).toBe(false);
  });
  it('keeps the snow-house tunnel vault and tolerates empty pieces', () => {
    const igloo = programme([{ form: 'igloo', roof: 'dome', floors: 3 }, { form: 'igloo', roof: 'barrel', floors: 1 }, null]);
    expect(massingEditApplied(igloo, { overrides: { floors: 3 } as never })).toBe(true);
    expect(massingEditApplied(programme([{ form: 'igloo', roof: 'barrel', floors: 1 }]), { overrides: { roof: 'RF-BARREL' } as never })).toBe(true);
  });
  it('checks storeys alone and roof alone on composite volumes', () => {
    const composite = programme([
      {
        roof: 'hip',
        floors: 2,
        volumes: [
          { roof: 'hip', floors: 2 },
          { roof: 'hip', floors: 2, base_m: 0 },
        ],
      },
    ]);
    expect(massingEditApplied(composite, { overrides: { floors: 2 } as never })).toBe(true);
    expect(massingEditApplied(composite, { overrides: { roof: 'RF-HIP' } as never })).toBe(true);
    expect(massingEditApplied(composite, { overrides: { roof: 'RF-GABLE' } as never })).toBe(false);
  });
});
