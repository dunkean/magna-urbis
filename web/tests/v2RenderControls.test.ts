import { describe, expect, it, vi } from 'vitest';
import { appearanceCustomized, renderControlFields, renderControlMessages, renderControlValues, writeAppearanceControl } from '../src/v2/renderControls';
import { defaultSettings } from '../src/v2/settings';
import { validateSettings, parseProject, serializeProject } from '../src/v2/project';
import { readSettingPath } from '../src/v2/parameterForm';
import { DIAGNOSTICS } from '../src/render/displayDiagnostics';
import { terrainCacheKey } from '../src/v2/engine';

describe('V2 retained-map render controls', () => {
  it('exposes physical city layers and existing terrain diagnostics without duplicate controls', () => {
    const paths = renderControlFields.map(field => field.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.every(path => path.startsWith('appearance.'))).toBe(true);
    expect(paths.filter(path => path.startsWith('appearance.city.layers.'))).toEqual(['streets', 'enclosures', 'lotEnclosures', 'gardens', 'places'].map(name => `appearance.city.layers.${name}`));
    expect(renderControlFields.find(field => field.path === 'appearance.diagnostic')?.options?.map(choice => choice.value)).toEqual(DIAGNOSTICS.map(diagnostic => diagnostic.id));
    expect(renderControlFields.find(field => field.path === 'appearance.city.view')?.options).toHaveLength(5);
    expect(renderControlFields.find(field => field.path === 'appearance.city.palette')?.options).toHaveLength(5);
    // The detail level is the toolbar's Quality control; roof edges are an independent style switch.
    expect(renderControlFields.find(field => field.path === 'appearance.composition.buildings.roof')).toBeUndefined();
    expect(renderControlFields.find(field => field.path === 'appearance.composition.buildings.edges')?.type).toBe('boolean');
  });
  it('keeps the base style across pass and ground edits, remembers each style and resets on a second choice', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) });
    const settings = defaultSettings();
    const start = settings.appearance!.composition!.preset,
      // A style whose preset draws no roof edges (Atlas and Painted map declare them).
      other = start === 'parchment' ? 'topographic' : 'parchment',
      ground = start === 'parchment' ? 'render-v2' : 'parchment';
    writeAppearanceControl(settings, 'appearance.composition.buildings.edges', true);
    expect(settings.appearance?.composition).toMatchObject({ preset: start, buildings: { edges: true } });
    expect(appearanceCustomized(settings)).toBe(true);
    // An edit returned to its default is no change.
    writeAppearanceControl(settings, 'appearance.composition.buildings.edges', false);
    expect(appearanceCustomized(settings)).toBe(false);
    writeAppearanceControl(settings, 'appearance.composition.buildings.edges', true);
    writeAppearanceControl(settings, 'appearance.composition.effects.season', 0.8);
    writeAppearanceControl(settings, 'appearance.composition.ground.variant', ground);
    expect(settings.appearance?.composition).toMatchObject({ preset: start, ground: { variant: ground }, buildings: { edges: true } });
    writeAppearanceControl(settings, 'appearance.composition.preset', other);
    expect(settings.appearance?.composition?.buildings.edges).toBeUndefined();
    expect(settings.appearance?.composition?.effects.season).toBe(0.8);
    expect(appearanceCustomized(settings)).toBe(false);
    // The first style comes back as it was left, stored under its own name; choosing it again resets it.
    writeAppearanceControl(settings, 'appearance.composition.preset', start);
    expect(settings.appearance?.composition).toMatchObject({ preset: start, ground: { variant: ground }, buildings: { edges: true } });
    writeAppearanceControl(settings, 'appearance.composition.preset', start);
    expect(settings.appearance?.composition?.buildings.edges).toBeUndefined();
    expect(settings.appearance?.composition?.effects.season).toBe(0.8);
    expect(appearanceCustomized(settings)).toBe(false);
    vi.unstubAllGlobals();
  });
  it('accepts every displayed numeric bound and choice without changing generation inputs', () => {
    for (const field of renderControlFields) {
      const choices = field.type === 'number' ? [field.min, field.max] : field.type === 'boolean' ? [false, true] : (field.options?.map(option => option.value).filter(value => value !== 'custom') ?? []);
      for (const choice of choices) {
        const settings = defaultSettings(),
          generation = structuredClone(settings),
          key = terrainCacheKey(settings);
        delete generation.appearance;
        const value = field.fromInput ? field.fromInput(choice) : choice;
        writeAppearanceControl(settings, field.path, value);
        expect(() => validateSettings(settings), `${field.path} = ${choice}`).not.toThrow();
        expect(terrainCacheKey(settings)).toBe(key);
        const { appearance: _appearance, ...unchanged } = settings;
        expect(unchanged).toEqual(generation);
        expect(readSettingPath(parseProject(serializeProject(settings)).settings, field.path)).toEqual(value);
      }
    }
  });
  it('reads legacy and style-dependent defaults without expanding a saved recipe or losing inactive values', () => {
    const settings = defaultSettings(),
      original = structuredClone(settings);
    const defaults = renderControlValues(settings);
    expect(defaults.city?.painted).toBe(true);
    expect(settings).toEqual(original);
    writeAppearanceControl(settings, 'appearance.composition.effects.lighting.strength', 2.2);
    expect(settings.appearance?.composition?.effects.lighting).toMatchObject({ enabled: true, azimuth: 315, elevation: 45, strength: 2.2, exaggeration: 2 });
    expect(settings.appearance).not.toHaveProperty('fantasy');
    settings.appearance!.city = { layers: { fronts: true } };
    expect(renderControlValues(settings).city?.layers?.fronts).toBe(false);
    // Another style starts from its own values and keeps the scene; the first style's values come back with it.
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) });
    const first = settings.appearance!.composition!.preset,
      other = first === 'satellite' ? 'parchment' : 'satellite';
    writeAppearanceControl(settings, 'appearance.composition.preset', other);
    expect(settings.appearance?.composition?.effects.lighting.strength).toBe(2.2);
    expect(settings.appearance?.city?.layers?.fronts).toBeUndefined();
    writeAppearanceControl(settings, 'appearance.composition.preset', first);
    expect(renderControlValues(settings).city?.painted).toBe(true);
    expect(settings.appearance?.city?.layers?.fronts).toBe(true);
    vi.unstubAllGlobals();
  });
  it('has intentional English and French copy for every field and choice', () => {
    for (const field of renderControlFields)
      for (const text of [field.label, field.help, ...(field.options?.map(option => option.label) ?? [])]) {
        if (text) {
          expect(renderControlMessages[text]?.en, text).toBeTruthy();
          expect(renderControlMessages[text]?.fr, text).toBeTruthy();
        }
      }
  });
});
