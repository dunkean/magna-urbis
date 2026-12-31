import { describe, expect, it } from 'vitest';
import { calendarSeason, seasonWeights, SEASON_CALENDAR_FIELDS, ZONE_SEASONS } from '../../rust/bridge/terrainRenderV2Zones';
import { compositionFields, writeCompositionField } from '../src/ui/compositionControls';
import { defaultSettings } from '../src/v2/settings';
import { parseProject, serializeProject } from '../src/v2/project';
import { resolveStyle } from '../src/render/style/resolve';
import { seasonPaint } from '../src/render/seasonPalette';
import { mapWeather } from '../src/v2/display/mapWeather';
import { materialWorldInputs } from '../src/v2/display/materialInputs';
import { displayTerrainSettings } from '../src/v2/displayBiome';
import type { World } from '../src/gen/types';

describe('sea ice display calendar', () => {
  it('keeps the default pack in the Arctic and confines Nordic and Alpine ice to midwinter', () => {
    for (const zone of ['temperate', 'continental', 'steppe', 'wetland', 'desert', 'savanna', 'tropical', 'mediterranean'] as const) {
      expect(calendarSeason(zone).seaIce).toEqual([0, 0, 0, 0]);
    }
    for (const zone of ['alpine', 'nordic'] as const) {
      const ice = (date: number) => seasonPaint(date, zone).seaIce;
      expect(ice(0)).toBeGreaterThan(0);
      expect(ice(1 / 24)).toBeCloseTo(ice(0) / 2);
      expect(ice(23 / 24)).toBeCloseTo(ice(1 / 24));
      for (const date of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(ice(date)).toBe(0);
    }
    expect(seasonPaint(0.5, 'arctic').seaIce).toBeGreaterThan(0);
    expect(seasonPaint(0.5, 'temperate', { seaIceSummer: 0.2 }).seaIce).toBe(0.2);
  });

  it('shares the displayed climate across the GPU, palette and flat map, independently of lake ice', () => {
    const settings = defaultSettings();
    const world = { options: { biome: 'temperate' }, mapSize: 4000 } as World;
    for (const zone of ['continental', 'alpine', 'arctic'] as const) {
      settings.appearance!.biome = zone;
      const terrain = displayTerrainSettings(settings, world.mapSize);
      for (const date of [0, 1 / 24, 0.125, 0.5]) {
        settings.appearance!.composition!.effects.season = date;
        const r = resolveStyle(settings.appearance, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
        const { water } = materialWorldInputs(terrain, r, '42', true).world;
        const flat = mapWeather(world, settings, date);
        expect(water.seaIce).toBe(seasonPaint(date, zone).seaIce);
        expect(flat.seaIce).toBe(water.seaIce);
        if (zone === 'continental' && date === 0) expect(flat.freshIce).toBeGreaterThan(0);
      }
    }
  });

  it('maps the four season centres and applies zone defaults or explicit overrides', () => {
    for (let index = 0; index < 4; index++) expect(seasonWeights(index / 4)).toEqual([0, 1, 2, 3].map(i => Number(i === index)));
    expect(calendarSeason('arctic').seaIce).toEqual(ZONE_SEASONS.arctic.seaIce);
    expect(calendarSeason('arctic', { seaIceSummer: 0.2 }).seaIce[2]).toBe(0.2);
  });

  it('retains all bilingual controls in recipes and invalidates the ground appearance', () => {
    const settings = defaultSettings(),
      composition = settings.appearance!.composition!;
    const resolved = resolveStyle(settings.appearance, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
    const fields = SEASON_CALENDAR_FIELDS.filter(field => field.key.startsWith('seaIce'));
    expect(fields).toHaveLength(4);
    for (const field of fields) {
      expect(field.en).toMatch(/^Sea ice/);
      expect(field.fr).toMatch(/^Banquise/);
      expect(compositionFields[`composition.effects.calendar.${field.key}`].optional).toBe(true);
    }
    settings.appearance!.composition = writeCompositionField(composition, 'effects.calendar.seaIceSummer', 0.2);
    const restored = parseProject(serializeProject(settings)).settings;
    expect(restored.appearance!.composition!.effects.calendar!.seaIceSummer).toBe(0.2);
    const changed = resolveStyle(restored.appearance, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');
    // Sea ice is the ground shader's: the water pass reads the date through its drawn regime only (waterRegime.ts).
    expect(changed.keys.terrainLook).not.toBe(resolved.keys.terrainLook);
  });
});
