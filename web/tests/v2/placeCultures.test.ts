import { expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { placeCultures, withPlaceCultures } from '../../src/v2/workerWorld';
import { writeUrbanControl } from '../../src/v2/urbanControls';
import { defaultSettings } from '../../src/v2/settings';

const world = (culture: string): World =>
  ({
    stats: { 'v2.culture:main': culture },
    settlements: [
      { key: 'main', culture },
      { key: 'site-1', culture },
    ],
  }) as unknown as World;

it('builds the towns in the culture chosen after the map was sent to the engine', () => {
  const retained = world('european-organic'),
    page = world('chinese');
  const next = withPlaceCultures(retained, placeCultures(page));
  expect(placeCultures(next)).toEqual({ main: 'chinese', 'site-1': 'chinese' });
  expect(next.settlements!.map(place => place.culture)).toEqual(['chinese', 'chinese']);
  expect(retained.settlements![0].culture).toBe('european-organic');
  expect(withPlaceCultures(retained, placeCultures(retained))).toBe(retained);
});

it('leaves a quarter to the culture of its town instead of naming one the engine does not know', () => {
  const settings = defaultSettings(),
    scope = { kind: 'quarter', key: 'main', id: '2' } as Parameters<typeof writeUrbanControl>[1];
  writeUrbanControl(settings, scope, 'culture', 'chinese');
  expect(settings.urban?.local?.main?.layout?.overrides?.quarters?.['2']?.culture).toBe('chinese');
  writeUrbanControl(settings, scope, 'culture', 'site');
  expect(settings.urban?.local?.main?.layout?.overrides?.quarters?.['2']?.culture).toBeUndefined();
});
