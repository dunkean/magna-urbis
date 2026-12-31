import { describe, expect, it } from 'vitest';
import { uses, cultures } from '../../src/v2/atelier/catalogue';
import { roleGroup, visibleRoles } from '../../src/v2/atelier/roleGroups';
import { familyOf } from '../../src/v2/interiors/families';
import { cultureRoles } from '../../src/v2/urbanEditOptions';
import { cityRole, variantsFor } from '../../src/v2/atelier/variants';

describe('workshop names and programmes', () => {
  const ids = Object.keys(uses);
  it('only groups known names of the same family, never redirects selected or imported IDs', () => {
    for (const id of ids) {
      const group = roleGroup(id);
      if (group.length === 1) continue;
      for (const other of group) {
        expect(uses[other], other).toBeTruthy();
        expect(familyOf(other), other).toBe(familyOf(id));
        expect(roleGroup(other)).toBe(group);
      }
      expect(visibleRoles(group, new Set([id]))).toEqual([id]);
      expect(visibleRoles(group, new Set(group), id)).toEqual([id]);
    }
  });
  it('preserves the full set of groups for every culture', () => {
    const all = new Set(ids.map(id => roleGroup(id)[0]));
    expect(all.size).toBeLessThan(ids.length - 70);
    for (const culture of Object.keys(cultures)) {
      const shown = visibleRoles(ids, new Set(cultureRoles(culture)));
      expect(shown).toHaveLength(all.size);
      expect(shown.every(id => all.has(roleGroup(id)[0]))).toBe(true);
    }
  });
  it('keeps distinct programmes even where the exterior is identical', () => {
    const roles = ['commerce.funduq', 'commerce.caravanserai', 'civic.hospital', 'civic.maristan', 'commerce.tavern', 'commerce.taberna', 'defence.castle', 'defence.fort'];
    expect(visibleRoles(roles, new Set())).toEqual(roles);
    for (const id of roles) expect(cityRole(id, 'medina')).toBe(id);
    expect(cityRole('public_latrine', 'medina')).toBeUndefined();
    expect(variantsFor('rural.windmill', 'medina').some(v => v.id === 'mu.city')).toBe(false);
  });
});
