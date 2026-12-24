import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { byHand, mapNotInCode } from '../../src/v2/cityCode';
import { automaticCulture, cultureOnMap, plausibleCultures } from '../../src/v2/environmentCultures';
import { onlyNextGround, regionalParentKey } from '../../src/v2/generationEdits';
import { defaultSettings } from '../../src/v2/settings';

const world = (culture: string): World => ({ options: { culture }, stats: {} }) as unknown as World;

describe('a relief chosen for the next map', () => {
  const now = defaultSettings(),
    next = structuredClone(now);
  next.terrain = { ...next.terrain, relief: 'mountains' };
  next.options.culture = automaticCulture(next);
  it('leaves the map on screen its culture, its towns and their edits', () => {
    expect(plausibleCultures(next)).not.toContain(now.options.culture);
    expect(cultureOnMap(world(now.options.culture), next)).toBe(now.options.culture);
    expect(onlyNextGround(next, regionalParentKey(now), regionalParentKey(next))).toBe(true);
  });
  it('is told from a culture somebody chose', () => {
    const chosen = structuredClone(now);
    chosen.options.culture = plausibleCultures(now).find(id => id !== now.options.culture)!;
    expect(cultureOnMap(world(now.options.culture), chosen)).toBe(chosen.options.culture);
    expect(onlyNextGround(chosen, regionalParentKey(now), regionalParentKey(chosen))).toBe(false);
  });
});

it('says the code is broken once the map is changed by hand', () => {
  const settings = defaultSettings(),
    map = world(settings.options.culture);
  expect(mapNotInCode(settings, map, [])).toBe(false);
  expect(mapNotInCode(settings, byHand(map), [])).toBe(true);
  expect(mapNotInCode(settings, map, [{ op: 'transform' }])).toBe(true);
  settings.roadOverrides = { routes: { a: [] } };
  expect(mapNotInCode(settings, map, [])).toBe(false);
});
