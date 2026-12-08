import { expect, it } from 'vitest';
import trancoril from './fixtures/fmg-trancoril.json';
import { cityEmbedHints } from '../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../src/v2/cityEmbedGeneration';
import { fmgBurgSettings } from '../src/v2/externalCity/fmgBurgSettings';
import { normalizeLayoutConfig } from '../../rust/bridge/urbanConfig';
import { createUrbanEngine } from '../../rust/bridge/urban';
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
  expect(layout.fortification).toBe('none');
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
  expect(reopened.fortification).toBe('none');
});

it.each([false, undefined, true])('uses FMG fortification flag %s in the native layout instead of culture defaults', walls => {
  const source = { format: 'fmg-burg-v1', i: 1, mfcgSeed: 'walls-1', population: 2856, walls, citadel: false };
  const hints = { ...cityEmbedHints(JSON.stringify(source)), culture: 'medina' };
  const studio = fmgBurgSettings(hints);
  expect(normalizeLayoutConfig(studio.urban?.layout).fortification).toBe(walls ? 'wall' : 'none');
  expect(cityEmbedSettings(hints, false).urban?.layout?.fortification).toBe(walls ? 'wall' : 'none');
});

it('generates no outer curtain for an unfortified FMG town with a normally fortified culture', async () => {
  const hints = { ...cityEmbedHints(JSON.stringify({ format: 'fmg-burg-v1', i: 1, mfcgSeed: 'walls-1', population: 2856, walls: false, citadel: false })), culture: 'medina' };
  const settings = fmgBurgSettings(hints),
    engine = await createUrbanEngine();
  const n = 32;
  const result = await engine.run({
    id: 1,
    kind: 'quarters',
    seed: settings.options.seed,
    raster: { width: 3000, n, height: new Float32Array(n * n).fill(20), water: new Uint8Array(n * n), waterLevel: new Float32Array(n * n), riverWidth: new Float32Array(n * n), riverIds: new Int32Array(n * n).fill(-1) },
    sites: [{ key: 'main', culture: 'medina', population: 2856, center: { x: 1500, y: 1500 }, radius: 400 }],
    layoutConfig: normalizeLayoutConfig(settings.urban?.layout),
  });
  expect(result.error).toBeUndefined();
  expect(result.layouts).toHaveLength(1);
  expect(result.layouts![0].quarters.length).toBeGreaterThan(0);
  expect(result.layouts![0].enclosures?.filter(wall => wall.purpose !== 'castle' && wall.purpose !== 'quarter') ?? []).toHaveLength(0);
}, 60000);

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
