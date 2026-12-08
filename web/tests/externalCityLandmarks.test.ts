import { expect, it } from 'vitest';
import trancoril from './fixtures/fmg-trancoril.json';
import { cityEmbedHints } from '../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../src/v2/cityEmbedGeneration';
import { fmgBurgSettings } from '../src/v2/externalCity/fmgBurgSettings';
import { normalizeLayoutConfig } from '../../rust/bridge/urbanConfig';
import { decodeCityCode, encodeCityCode } from '../src/v2/cityCode';

const roles = ['defence.keep', 'defence.castle', 'defence.kasbah'];
it('retains the exact Trancoril URL-only citadel as a required native fortress in an unwalled town', () => {
  const hints = cityEmbedHints(JSON.stringify(trancoril));
  expect(hints.citadel).toBe(true);
  expect(hints.urbanCastle).toBe(false);
  const imported = fmgBurgSettings(hints),
    layout = normalizeLayoutConfig(imported.urban?.layout);
  expect(imported.options.castle).toBe('yes');
  expect(imported.options.walls).toBe('none');
  expect(layout.programme.countMode).toBe('force');
  expect(roles.reduce((sum, role) => sum + (layout.programme.counts?.[role] ?? 0), 0)).toBe(1);
  expect(layout.oldEnclosureCitadel).toBe(true);
  expect(layout.powerHighGround).toBe(true);
  expect(layout.programme.minHousingOccupancy).toBe(6);
  expect(cityEmbedSettings(hints, false).urban?.layout).toEqual(imported.urban?.layout);
  const shared = structuredClone(imported);
  shared.options.seed = 'magnas';
  const reopened = normalizeLayoutConfig(decodeCityCode(encodeCityCode(shared)).settings.urban?.layout);
  expect(reopened.programme.counts).toEqual(layout.programme.counts);
  expect(reopened.programme.countMode).toBe('force');
  expect(reopened.oldEnclosureCitadel).toBe(true);
});

it('honors explicit absence and an urban castle, while leaving missing source castle data automatic', () => {
  const absent = cityEmbedHints(JSON.stringify({ ...trancoril, citadel: false }));
  const noCastle = normalizeLayoutConfig(fmgBurgSettings(absent).urban?.layout);
  expect(roles.every(role => noCastle.programme.counts?.[role] === 0)).toBe(true);
  expect(noCastle.heightsCastle).toBe('none');
  const urban = new URL(trancoril.mfcg);
  urban.searchParams.set('citadel', '0');
  urban.searchParams.set('urban_castle', '1');
  const urbanHints = cityEmbedHints(JSON.stringify({ ...trancoril, mfcg: urban.href }));
  const inTown = normalizeLayoutConfig(fmgBurgSettings(urbanHints).urban?.layout);
  expect(inTown.programme.countMode).toBe('force');
  expect(inTown.powerHighGround).toBe(false);
  const automatic = new URL(trancoril.mfcg);
  automatic.searchParams.delete('citadel');
  const unknown = normalizeLayoutConfig(fmgBurgSettings(cityEmbedHints(JSON.stringify({ ...trancoril, mfcg: automatic.href }))).urban?.layout);
  expect(unknown.programme.counts).toBeUndefined();
});
