import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import type { V2Settings } from '../../src/v2/contracts';
import { presetComposition } from '../../src/render/composition';
import { adaptStyle, applySavedStyle, appearanceCustomized } from '../../src/v2/renderControls';
import { checkedStyle, styleSnapshot, type SavedStyle } from '../../src/v2/page/savedStyles';
import { withVersion } from '../../src/v2/page/styleVersions';
import { defaultSettings } from '../../src/v2/settings';

const look = (preset: 'parchment' | 'atlas' | 'cadastre') => styleSnapshot({ style: 'parchment', composition: presetComposition(preset) });
const mine: SavedStyle = {
  name: 'Mine',
  appearance: look('parchment'),
  versions: [
    { when: 'season:winter', appearance: look('atlas') },
    { when: 'relief:mountains', appearance: look('cadastre') },
  ],
};
const world = (top: number): World => ({ options: { biome: 'temperate' }, terrain: { height: { data: Float32Array.from({ length: 70 }, (_, i) => (i / 69) * top) } } }) as unknown as World;
const start = (): V2Settings => {
  const settings = defaultSettings();
  applySavedStyle(settings, checkedStyle(mine), false);
  settings.appearance!.composition!.effects.season = 0.5;
  return settings;
};
const preset = (settings: V2Settings) => settings.appearance!.composition!.preset;

describe('versions of a saved style', () => {
  it('takes the version of the season, then of the relief, then its main look', () => {
    const settings = start();
    expect(adaptStyle(settings, world(50))).toBe(false);
    settings.appearance!.composition!.effects.season = 0;
    expect(adaptStyle(settings, world(900))).toBe(true);
    expect(preset(settings)).toBe('atlas');
    expect(appearanceCustomized(settings)).toBe(false);
    settings.appearance!.composition!.effects.season = 0.5;
    expect(adaptStyle(settings, world(900))).toBe(true);
    expect(preset(settings)).toBe('cadastre');
    expect(adaptStyle(settings, world(50))).toBe(true);
    expect(preset(settings)).toBe('parchment');
    expect(settings.appearance!.base).not.toHaveProperty('version');
  });
  it('leaves a look changed by hand alone', () => {
    const settings = start();
    settings.appearance!.composition!.landuse.rural = settings.appearance!.composition!.landuse.rural === 'off' ? 'categorical' : 'off';
    settings.appearance!.composition!.effects.season = 0;
    expect(appearanceCustomized(settings)).toBe(true);
    expect(adaptStyle(settings, world(50))).toBe(false);
  });
  it('checks the versions of a file and replaces one by circumstance', () => {
    expect(() => checkedStyle({ ...mine, versions: [{ when: 'season:monsoon', appearance: mine.appearance }] })).toThrow('versions.when');
    const next = withVersion(mine.versions, 'season:winter', { when: 'season:winter', appearance: mine.appearance });
    expect(next?.map(version => version.when)).toEqual(['season:winter', 'relief:mountains']);
    expect(withVersion(withVersion(next, 'season:winter'), 'relief:mountains')).toBeUndefined();
  });
});
