import { describe, expect, it } from 'vitest';
import { compatibleBuildingTypes, LARGE_NOTE } from '../src/v2/buildingChoices';
import { forcedUseRefusal, polygonArea, garrisonWarning, floorsForHeight, GARRISON_FORT_ROLE } from '../src/v2/urbanEditOptions';
import '../src/v2/urbanControls';
import { urbanField } from '../src/v2/urbanControlSchema';
import { translate } from '../src/v2/i18n';

const choices = (culture: string, area?: number) => compatibleBuildingTypes({ culture, area });
const find = (culture: string, area: number | undefined, role: string) => choices(culture, area).find(choice => choice.value === role);
describe('contextual urban editor choices', () => {
  it('offers the homes, what every culture has, the trades and the specialities, under the names of the culture', () => {
    const list = choices('chinese', 6000),
      groups = [...new Set(list.map(choice => choice.group))];
    expect(list.slice(0, 2).map(choice => choice.value)).toEqual(['dwelling', 'open.garden']);
    expect(groups).toEqual([undefined, 'Housing', 'Shared by every culture', 'Trades', 'Specialities', 'Other places']);
    expect(new Set(list.map(choice => choice.value)).size).toBe(list.length);
    expect(find('chinese', 6000, 'civic.yamen')).toMatchObject({ label: 'Yamen (magistrate’s seat) — seat of government', group: 'Shared by every culture' });
    expect(find('chinese', 6000, 'craft.smithy')).toMatchObject({ label: 'Smithy', group: 'Trades' });
    // The engine gives a culture its own building of the same use: no other is offered, but the one that stands there.
    expect(find('chinese', 6000, 'civic.townhall')).toBeUndefined();
    expect(compatibleBuildingTypes({ culture: 'chinese', current: 'civic.townhall' }).some(choice => choice.value === 'civic.townhall')).toBe(true);
  });
  it('marks a type larger than the lot without hiding it, fitting types first', () => {
    expect(find('elven', 500, 'civic.arena')?.note).toBe(LARGE_NOTE);
    expect(find('elven', 6000, 'civic.arena')?.note).toBeUndefined();
    expect(find('roman-core', 9000, 'civic.amphitheatre')?.note).toBeUndefined();
    const shared = choices('elven', 500).filter(choice => choice.group === 'Shared by every culture');
    expect(shared.findIndex(choice => choice.note)).toBe(shared.length - shared.filter(choice => choice.note).length);
    expect(choices('elven').every(choice => !choice.note)).toBe(true);
  });
  it('subtracts reserved holes from the usable area', () => {
    const ring = (size: number) => [
      { x: 0, y: 0 },
      { x: size, y: 0 },
      { x: size, y: size },
      { x: 0, y: size },
    ];
    expect(polygonArea({ outer: ring(100), holes: [ring(80)] })).toBe(3600);
  });
  it('words a refused forced use by its cause', () => {
    expect(forcedUseRefusal('forme', 'worship.parish')).toBe('This lot is too small for Parish church. Enlarge it by merging it with a neighbour.');
    expect(translate('This lot is too small for {type}. Enlarge it by merging it with a neighbour.', 'fr')).toContain('fusionnant');
    expect(forcedUseRefusal(undefined, 'worship.parish')).toBeUndefined();
  });
  it('localizes the building and district lists while preserving their stable role identifiers', () => {
    const roles = urbanField('role', '', 'parcel').options!;
    expect(roles.find(choice => choice.value === 'civic.wizard-tower')?.label).toBe('Wizard tower');
    expect(translate('Wizard tower', 'en')).toBe('Wizard tower');
    expect(translate('Wizard tower', 'fr')).toBe('Tour du mage');
    expect(translate('Parish church', 'en')).toBe('Parish church');
    expect(translate('Parish church', 'fr')).toBe('Église paroissiale');
    expect(urbanField('role', '', 'quarter').options!.find(choice => choice.value === 'craft:tanners')?.label).toBe('Tanners district');
  });
  it('offers the garrison fort as an area purpose and finds its engine refusal for that quarter only', () => {
    expect(urbanField('role', '', 'quarter').options!.find(choice => choice.value === GARRISON_FORT_ROLE)?.label).toBe('Garrison fort');
    // Text of rust/crates/core/src/urban/warnings.rs `garrison_no_site(2)`.
    const refusal = 'Aucun îlot constructible desservi par une rue ne peut accueillir de fort de garnison dans le quartier 3';
    expect(garrisonWarning(['Other warning', refusal], 2)).toBe(refusal);
    expect(garrisonWarning([refusal], 1)).toBeUndefined();
    expect(translate(refusal, 'en')).toBe('No buildable block with a street frontage can fit a garrison fort in quarter 3');
  });
  it('turns a height edit into the storeys that reach it', () => {
    expect(floorsForHeight(12, { height: 9, storeys: 3 })).toBe(4);
    expect(floorsForHeight(1, { height: 9, storeys: 3 })).toBe(1);
    expect(floorsForHeight(7, {})).toBe(2);
  });
});
