import { describe, expect, it } from 'vitest';
import { calendarSeason, seasonWeights, SEASON_CALENDAR_FIELDS, ZONE_SEASONS } from '../../rust/bridge/terrainRenderV2Zones';
import { compositionFields, writeCompositionField } from '../src/ui/compositionControls';
import { defaultSettings } from '../src/v2/settings';
import { parseProject, serializeProject } from '../src/v2/project';
import { resolveStyle } from '../src/render/style/resolve';

describe('sea ice display calendar', () => {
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
