import { describe, expect, it } from 'vitest';
import { architectureProfile } from '../../../rust/bridge/urbanArchitecture';
import { culturePavement, layoutStreetPavements, withStreetSurface } from '../../src/render/roadPavement';
import { assignPalette } from '../../src/v2/buildingPalettes';
import { readCultureVariant, stageCultureVariant, stageVariantPalette, townCultureVariant } from '../../src/v2/cultureVariant';
import { resolveRustUrbanControls } from '../../src/v2/rustUrban';
import { validateSettings } from '../../src/v2/project';
import { defaultSettings } from '../../src/v2/settings';
import { writeUrbanControl } from '../../src/v2/urbanControls';

const variant = { base: 'bastide', streets: 'american-grid', houses: 'copper-bastide', monuments: 'roman-core', palette: 'preset:slate' };

describe('town culture variants', () => {
  it('accepts a portable recipe and rejects invalid fields before staging', () => {
    expect(readCultureVariant(JSON.stringify(variant))).toEqual(variant);
    for (const input of ['{', 'null', '[]', '{}', '{"base":"unknown"}', '{"base":"bastide","plots":3}', '{"base":"bastide","palette":"own:1"}', '{"base":"bastide","layout":{}}']) {
      expect(readCultureVariant(input)).toBeUndefined();
    }
  });

  it('overrides only the finish and restores the original street culture on reset', () => {
    const draft = defaultSettings();
    const recipe = { ...variant, surface: 'earth' as const };
    expect(readCultureVariant(JSON.stringify(recipe))).toEqual(recipe);
    expect(readCultureVariant(JSON.stringify({ ...recipe, surface: 'unknown' }))).toBeUndefined();
    stageCultureVariant(draft, 'main', recipe);
    validateSettings(draft);
    expect(townCultureVariant(draft, 'main', 'medina').surface).toBe('earth');
    const config = resolveRustUrbanControls(draft, 'main', draft.options).layout;
    const original = [
      {
        key: 'main',
        center: { x: 0, y: 0 },
        culture: variant.base,
        config,
        streets: [
          {
            path: [
              { x: 0, y: 0 },
              { x: 9, y: 2 },
            ],
            widths: [4, 4],
            role: 'street' as const,
            rank: 2 as const,
          },
        ],
        blocks: [],
        quarters: [],
        warnings: [],
      },
    ];
    const changed = withStreetSurface(original, draft.urban?.local?.main.streetSurface);
    expect(changed[0].streets).toBe(original[0].streets);
    expect(layoutStreetPavements(original[0])).toEqual(['asphalt']);
    expect(layoutStreetPavements(changed[0])).toBeUndefined();
    expect(withStreetSurface(changed, 'earth')).toBe(changed);
    stageCultureVariant(draft, 'main', variant);
    expect(draft.urban?.local?.main.streetSurface).toBeUndefined();
    expect(layoutStreetPavements(withStreetSurface(changed, draft.urban?.local?.main.streetSurface)[0])).toEqual(['asphalt']);
    expect(resolveRustUrbanControls(draft, 'main', draft.options).layout).toEqual(config);
  });

  it('sends independent sources to the town generator and reads the matching street material', () => {
    const project = defaultSettings();
    project.local.main = { population: 1320 };
    project.local.other = { culture: 'medina' };
    const draft = structuredClone(project);
    stageCultureVariant(draft, 'main', variant);
    stageVariantPalette(project, 'main', variant.palette)?.(draft);
    expect(townCultureVariant(draft, 'main', 'medina')).toEqual(variant);
    expect(project.urban).toBeUndefined();
    expect(project.local.main).toEqual({ population: 1320 });
    expect(draft.local.main).toEqual({ population: 1320, culture: 'bastide' });
    expect(draft.local.other).toEqual(project.local.other);
    const { layout, houses } = resolveRustUrbanControls(draft, 'main', { ...draft.options, ...draft.local.main });
    expect(layout.culture).toBe('bastide');
    expect(architectureProfile(houses)).toBeFalsy();
    expect(layout.styleSheet.plots?.city?.styles).toEqual([{ culture: 'bastide', weight: 100 }]);
    expect(layout.styleSheet.houses?.city?.styles[0].culture).toBe('copper-bastide');
    expect(layout.styleSheet.monuments?.city?.styles[0].culture).toBe('roman-core');
    expect(culturePavement(variant.base)).toBe('earth');
    expect(
      layoutStreetPavements({
        key: 'main',
        center: { x: 0, y: 0 },
        culture: variant.base,
        config: layout,
        streets: [
          {
            path: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
            ],
            widths: [4, 4],
            rank: 2,
            role: 'street',
          },
        ],
        quarters: [],
        blocks: [],
        warnings: [],
      }),
    ).toEqual(['asphalt']);
  });

  it('stages the palette for regeneration and honours a later change in Colours', () => {
    const project = defaultSettings();
    const apply = stageVariantPalette(project, 'main', variant.palette)!;
    expect(project.palettes).toBeUndefined();
    const next = structuredClone(project);
    apply(next);
    expect(next.palettes?.towns.main.town).toBe('preset:slate');
    project.palettes = assignPalette(undefined, { level: 'town', town: 'main' }, 'preset:thatch');
    apply(project);
    expect(project.palettes.towns.main.town).toBe('preset:thatch');
    expect(stageVariantPalette(project, 'main')).toBeUndefined();
  });

  it('keeps explicit architecture, house floors, parcel controls and zoned rules', () => {
    const draft = defaultSettings();
    const zone = { styles: [{ culture: 'medina', weight: 100 }] };
    draft.urban = { layout: { styleSheet: { streets: { zones: { core: zone } } } }, houses: { houses: { massing: { 'q:2': { wealth: 0.6 } } } }, local: { main: { houses: { culture: 'chinese' }, parcels: { density: 0.8 } } } };
    writeUrbanControl(draft, { kind: 'building', key: 'main', id: 'lot/2' }, 'overrides.floors', 3);
    stageCultureVariant(draft, 'main', variant);
    const { layout, houses, parcels } = resolveRustUrbanControls(draft, 'main', { ...draft.options, ...draft.local.main });
    expect(draft.urban.buildings?.['main/lot/2'].overrides?.floors).toBe(3);
    expect(houses.culture).toBe('chinese');
    expect(houses.houses?.massing?.['q:2'].wealth).toBe(0.6);
    expect(parcels.density).toBe(0.8);
    expect(layout.styleSheet.streets?.zones?.core).toEqual(zone);
    expect(draft.urban.layout?.styleSheet?.streets?.city).toBeUndefined();
  });
});
