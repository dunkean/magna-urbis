import { describe, expect, it } from 'vitest';
import { fmgAutomaticForm, fmgFormSettings, FMG_SPREAD_SPRAWL } from '../../src/v2/externalCity/fmgSettlementForm';
import { applyExternalCity } from '../../src/v2/externalCity/apply';
import { defaultSettings } from '../../src/v2/settings';
import { cityEmbedSettings } from '../../src/v2/cityEmbedGeneration';
import { cityEmbedHints } from '../../src/v2/cityEmbedInput';
import { embedOptions, resolveEmbedOptions, withPayloadOptions } from '../../src/v2/cityEmbedOptions';
import type { ExternalCityHints } from '../../src/v2/externalCity/types';

const burg = (population: number, extra: Partial<ExternalCityHints> = {}): ExternalCityHints => ({ source: 'azgaar-burg', seed: 'mfcg-7', population, ...extra });

describe('FMG settlement forms', () => {
  it('bands FMG burgs into villages, spread towns, towns and cities', () => {
    expect(fmgAutomaticForm(999)).toBeUndefined();
    expect(fmgAutomaticForm(1000)).toBe('village');
    expect(fmgAutomaticForm(1499)).toBe('village');
    expect(fmgAutomaticForm(1500)).toBe('spread-town');
    expect(fmgAutomaticForm(3999)).toBe('spread-town');
    expect(fmgAutomaticForm(4000)).toBe('town');
    expect(fmgAutomaticForm(19999)).toBe('town');
    expect(fmgAutomaticForm(20000)).toBe('city');
  });

  it('turns a form into the Rust kind and the sprawl, only for FMG burgs', () => {
    expect(fmgFormSettings(burg(1200))).toEqual({ kind: 'nucleated-village', room: 1 });
    expect(fmgFormSettings(burg(1200, { river: 'river', roads: 2 }))).toEqual({ kind: 'street-village', room: 1.5 });
    expect(fmgFormSettings(burg(2500))).toEqual({ sprawl: FMG_SPREAD_SPRAWL, room: 1 });
    expect(fmgFormSettings(burg(2500), 'town')).toEqual({ room: 1 });
    expect(fmgFormSettings(burg(8000), 'village').kind).toBe('nucleated-village');
    // From 20,000 inhabitants a forced form is ignored: the city stays automatic.
    for (const forced of ['village', 'spread-town', 'town'] as const) expect(fmgFormSettings(burg(30000, { walls: true }), forced)).toEqual({ room: 1 });
    expect(fmgFormSettings(burg(600), 'town')).toEqual({ kind: 'market-town', room: 1 });
    expect(fmgFormSettings(burg(600))).toEqual({ room: 1 });
    expect(applyExternalCity(burg(1200), defaultSettings()).urban?.layout?.settlementForm).toBe('nucleated-village');
    expect(applyExternalCity(burg(2500), defaultSettings()).options.sprawl).toBe(FMG_SPREAD_SPRAWL);
    expect(applyExternalCity({ ...burg(1200), source: 'watabou-village' }, defaultSettings()).urban?.layout?.settlementForm).toBeUndefined();
    // The iframe keeps the kind through its own urban settings, and widens the map for a ribbon.
    expect(cityEmbedSettings(burg(1200), false).urban?.layout?.settlementForm).toBe('nucleated-village');
    expect(cityEmbedSettings(burg(1200, { river: 'river', roads: 2 }), false).extent).toBeGreaterThanOrEqual(cityEmbedSettings(burg(1200), false).extent as number);
  });

  it('persists a forced form with the other options and applies it from the payload', () => {
    expect(embedOptions({ form: 'spread-town', size: 'normal' })).toEqual({ form: 'spread-town', size: 'normal' });
    expect(embedOptions({ form: 'hamlet' })).toEqual({});
    const source = JSON.stringify({ format: 'fmg-burg-v1', i: 3, name: 'Holm', population: 1200, mfcgSeed: 'map0003' });
    const forced = withPayloadOptions(source, { form: 'town' });
    expect(JSON.parse(forced).magnaUrbis).toEqual({ form: 'town' });
    expect(cityEmbedHints(forced).form).toBe('town');
    expect(cityEmbedSettings(cityEmbedHints(forced), false).urban?.layout?.settlementForm).toBeUndefined();
    expect(cityEmbedSettings(cityEmbedHints(source), false).urban?.layout?.settlementForm).toBe('nucleated-village');
    expect(resolveEmbedOptions(forced, 'seed', '{"form":"village"}')).toEqual({ form: 'village' });
  });

  it.each([
    ['fort', 980, false, 'garrison-fort'],
    ['monastery', 710, false, 'monastic-village'],
    ['caravanserai', 35, false, 'caravanserai'],
    ['caravanserai', 80, false, 'caravan-village'],
    ['caravanserai', 790, false, 'caravan-village'],
    ['trading_post', 755, false, 'market-village'],
    ['trading_post', 755, true, 'landing-hamlet'],
  ] as const)('maps %s (%i, port %s) to %s in the shared recipe', (group, population, port, expected) => {
    const hints = cityEmbedHints(JSON.stringify({ format: 'fmg-burg-v1', i: 3, name: 'Holm', population, group, port }));
    expect(hints.group).toBe(group);
    expect(cityEmbedSettings(hints, false).urban?.layout?.settlementForm).toBe(expected);
    expect(applyExternalCity(hints, defaultSettings()).urban?.layout?.settlementForm).toBe(expected);
  });
});
