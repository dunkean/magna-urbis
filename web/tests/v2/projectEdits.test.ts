import { describe, expect, it } from 'vitest';
import { freshFor, isChanged, resetSetting } from '../../src/v2/beta/changes';
import { setMapDimensions } from '../../src/v2/mapDimensions';
import { defaultSettings } from '../../src/v2/settings';
import { dropPartNames, renameToponym } from '../../src/v2/toponymOverrides';

describe('what a project keeps', () => {
  it('counts the size of the map as a changed setting, whichever side changes', () => {
    const now = defaultSettings(),
      base = freshFor(now, defaultSettings());
    expect(isChanged('extent', now, base)).toBe(false);
    setMapDimensions(now, now.extent as number, 4000);
    expect(isChanged('extent', now, base)).toBe(true);
    resetSetting('extent', now, base);
    expect(isChanged('extent', now, base)).toBe(false);
  });

  it('forgets the names of the parts of a town with its plan, not those of the town and of its neighbours', () => {
    const settings = defaultSettings();
    renameToponym(settings, { id: 'settlement:main', town: 'main' }, 'Harrow');
    for (const id of ['free:entity:main:block:7', 'urban:main:quarter:k:2', 'urban:main:building:b1', 'free:entity:place-1:block:7', 'free:note']) renameToponym(settings, { id }, id);
    dropPartNames(settings, 'main', true);
    expect(Object.keys(settings.naming!.labels!)).toEqual(['urban:main:building:b1', 'free:entity:place-1:block:7', 'free:note']);
    dropPartNames(settings, 'main', false);
    expect(Object.keys(settings.naming!.labels!)).toEqual(['free:entity:place-1:block:7', 'free:note']);
    expect(settings.naming!.places!.main).toBe('Harrow');
  });
});
