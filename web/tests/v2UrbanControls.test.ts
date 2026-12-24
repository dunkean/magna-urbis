import { describe, expect, it, vi } from 'vitest';
import { makeOptions } from '../src/gen/options';
import { defaultHouseConfig } from '../../rust/bridge/houses';
import { defaultLayoutConfig, defaultParcelConfig, normalizeLayoutConfig, normalizeParcelConfig, PROGRAMME_FUNCTIONS } from '../../rust/bridge/urbanConfig';
import { houseControlDefaults, morphologyTemplate, scalarLeaves, urbanCatalogue, urbanControlFields, urbanSectionOrder, workshopControlDefaults } from '../src/v2/urbanControlSchema';
import { localFields, urbanEffectiveValues, urbanInheritedValues, urbanScopeValues, writeUrbanControl } from '../src/v2/urbanControls';
import { mountUrbanParameterForm, readSettingPath } from '../src/v2/parameterForm';
import { resolveRustUrbanControls } from '../src/v2/rustUrban';
import { translate } from '../src/v2/i18n';
import type { V2Settings } from '../src/v2/contracts';

function settings(): V2Settings {
  return { options: makeOptions({ seed: 'city-parity', culture: 'roman-core', population: 300 }), extent: 3000, settlementCount: 1, local: {}, generation: 'procedural', urban: { backend: 'rust' } };
}
const global = { kind: 'global' } as const;

// Minimal form DOM for the scalar renderer, so this test runs without a browser or DOM dependency.
class FormElement extends EventTarget {
  constructor(readonly tag: string) {
    super();
  }
  readonly dataset: Record<string, string> = {};
  readonly children: FormElement[] = [];
  readonly classList = { add: (..._classes: string[]) => {} };
  readonly attributes = new Map<string, string>();
  parent?: FormElement;
  className = '';
  textContent = '';
  type = '';
  value = '';
  hidden = false;
  checked = false;
  onclick?: (event: Event) => void;
  append(...children: FormElement[]) {
    this.children.push(...children);
    for (const child of children) child.parent = this;
  }
  replaceChildren() {
    this.children.length = 0;
  }
  querySelectorAll(selector: string): FormElement[] {
    return this.children.flatMap(child => {
      const matches = selector === '*' || (selector === '[data-setting-path]' && child.dataset.settingPath !== undefined) || selector === `.${child.className}`;
      return [...(matches ? [child] : []), ...child.querySelectorAll(selector)];
    });
  }
  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector: string): FormElement | null {
    return selector === this.tag ? this : (this.parent?.closest(selector) ?? null);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
}

describe('V2 native city inspector parity and scoped persistence', () => {
  it('renders every numeric field as a labeled value readout with its unit and keeps it in sync with edits', () => {
    const root = new FormElement('div');
    const scopes = [global, { kind: 'settlement', key: 'main' }, ...(['quarter', 'block', 'parcel', 'building'] as const).map(kind => ({ kind, key: 'main', id: '1' }))] as const;
    vi.stubGlobal('document', { createElement: (tag: string) => new FormElement(tag), createTreeWalker: () => ({ nextNode: () => null }) });
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
    vi.stubGlobal('HTMLElement', FormElement);
    vi.stubGlobal('HTMLInputElement', FormElement);
    vi.stubGlobal('HTMLSelectElement', class {});
    try {
      for (const scope of scopes) {
        const fields = localFields(scope).filter(field => field.type === 'number' || field.type === 'boolean');
        const config = settings();
        const form = mountUrbanParameterForm(root as unknown as HTMLElement, fields, {
          getValue: path => readSettingPath(urbanEffectiveValues(config, scope), path),
          setValue: (path, value) => writeUrbanControl(config, scope, path, value),
          isOverridden: path => readSettingPath(urbanScopeValues(config, scope), path) !== undefined,
        });
        const inputs = root.querySelectorAll('[data-setting-path]');
        expect(inputs).toHaveLength(fields.length);
        for (const [i, field] of fields.entries()) {
          const input = inputs[i],
            row = input.closest('label')!;
          expect(input.getAttribute('aria-label'), field.path).toBeTruthy();
          if (field.type === 'boolean') {
            expect(input.type, field.path).toBe('checkbox');
            continue;
          }
          expect(input.type, field.path).toBe('number');
          expect(input.dataset.valueReadout, field.path).toBe('');
          expect(row.querySelector('.parameter-unit')?.textContent, field.path).toBeTruthy();
          if (field.min !== undefined && field.max !== undefined) expect(row.querySelector('.parameter-slider')?.type, field.path).toBe('range');
        }
        if (scope.kind === 'global') {
          const density = inputs.find(input => input.dataset.settingPath === 'layout.density')!;
          expect(density.value).toBe('1');
          const slider = density.closest('label')!.querySelector('.parameter-slider')!;
          slider.value = '2';
          slider.dispatchEvent(new Event('input'));
          form.sync();
          expect(Number(density.value)).toBe(readSettingPath(resolveRustUrbanControls(config, 'main', config.options), 'layout.density'));
          expect(density.value).not.toBe('1');
          const stairs = inputs.find(input => input.dataset.settingPath === 'layout.allowStairs')!;
          const reset = stairs.closest('label')!.querySelector('.urban-boolean-reset')!;
          expect(stairs.checked).toBe(true);
          expect(reset.hidden).toBe(true);
          stairs.checked = false;
          stairs.dispatchEvent(new Event('change'));
          form.sync();
          expect(resolveRustUrbanControls(config, 'main', config.options).layout.allowStairs).toBe(false);
          expect(reset.hidden).toBe(false);
          reset.onclick!(new Event('click', { cancelable: true }));
          form.sync();
          expect(stairs.checked).toBe(true);
        }
        form.dispose();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('maps every schema field to a known layout, parcel, or native house contract path', () => {
    const layout = defaultLayoutConfig();
    const contract = {
      layout: { ...layout, params: morphologyTemplate('quarters'), siteArchetype: '', programme: { ...layout.programme, template: '', resources: '', lore: '', state: 'thriving', decay: null, functions: Object.fromEntries(PROGRAMME_FUNCTIONS.map(key => [key, 0])) } },
      parcels: { ...defaultParcelConfig(), params: morphologyTemplate('parcels'), streetAlignedHomes: false, denserSmallholdings: false, plotEnclosure: null, fieldEnclosure: null, enclosureMaterial: '' },
      houses: { culture: '', parcel_fit: true, floors: 1, typology: 'common', house_config: { ...defaultHouseConfig(), workshop: { ...workshopControlDefaults(), support: { kind: 'ground', material: null, height_m: [0, 0] } } } },
    };
    for (const field of urbanControlFields()) expect(readSettingPath(contract, field.path), field.path).not.toBeUndefined();
    expect(localFields(global).map(field => field.path)).not.toContain('layout.gateVillages');
  });
  it('orders settlement-wide choices first and puts site-specific and exact model overrides later', () => {
    expect(urbanSectionOrder.slice(0, 11)).toEqual(['layout', 'footprint', 'streets', 'parcels', 'growth', 'fortifications', 'programme', 'ports', 'placement', 'house', 'workshop']);
    const fields = localFields(global),
      paths = fields.map(field => field.path);
    expect([...new Set(fields.map(field => field.section))]).toEqual(urbanSectionOrder.slice(0, 11));
    for (const [earlier, later] of [
      ['layout.settlementForm', 'layout.count'],
      ['layout.footprint.family', 'layout.footprint.gapSize'],
      ['layout.tissue', 'layout.roadMouths'],
      ['parcels.operator', 'parcels.params.lotMergeChance'],
      ['layout.fortification', 'layout.wallTowerSpacing'],
      ['houses.house_config.recipe', 'houses.house_config.overrides.cladding'],
    ])
      expect(paths.indexOf(earlier), earlier).toBeLessThan(paths.indexOf(later));
  });
  it('writes project architecture where city generation reads it even with a settlement selected', () => {
    const config = settings();
    writeUrbanControl(config, { kind: 'settlement', key: 'east' }, 'architecture', 'detailed');
    expect(config.urban?.architecture).toBe('detailed');
    expect(config.urban?.local?.east?.architecture).toBeUndefined();
  });
  it('uses the specialised form on the principal settlement while other places use their own forms', () => {
    const config = settings();
    writeUrbanControl(config, global, 'layout.settlementForm', 'garrison-fort');
    const hamlet = { kind: 'settlement', key: 'east' } as const;
    expect(urbanEffectiveValues(config, hamlet)).toMatchObject({ layout: { settlementForm: 'auto' } });
    expect(resolveRustUrbanControls(config, 'main', config.options).layout.settlementForm).toBe('garrison-fort');
    expect(resolveRustUrbanControls(config, hamlet.key, config.options).layout.settlementForm).toBe('auto');
    writeUrbanControl(config, hamlet, 'layout.settlementForm', 'monastic-village');
    expect(resolveRustUrbanControls(config, hamlet.key, config.options).layout.settlementForm).toBe('monastic-village');
  });
  it('shows actual site culture and options without materializing local changes when opening the editor', () => {
    const config = settings(),
      before = structuredClone(config);
    const scope = { kind: 'settlement', key: 'east', defaults: { culture: 'medina', sprawl: 1.5 } } as const;
    const current = urbanEffectiveValues(config, scope) as any;
    expect(current.layout.culture).toBe('medina');
    expect(current.layout.density).toBeCloseTo(1 / 1.5);
    expect(config).toEqual(before);
    writeUrbanControl(config, scope, 'layout.density', 1.7);
    expect((urbanEffectiveValues(config, scope) as any).layout.density).toBe(1.7);
    expect((urbanEffectiveValues(config, global) as any).layout.density).toBe(1);
  });
  it('represents every default layout/parcel leaf and every morphology field consumed by the native bench', () => {
    const fields = urbanControlFields(),
      paths = new Set(fields.map(field => field.path));
    expect(paths.size).toBe(fields.length);
    for (const leaf of scalarLeaves(defaultLayoutConfig(), 'layout')) expect(paths.has(leaf.path), leaf.path).toBe(true);
    for (const leaf of scalarLeaves(defaultParcelConfig(), 'parcels')) expect(paths.has(leaf.path), leaf.path).toBe(true);
    for (const [kind, stage] of [
      ['quarters', 'layout'],
      ['parcels', 'parcels'],
    ] as const)
      for (const key of urbanCatalogue.fields[kind])
        expect(
          fields.some(f => f.path === `${stage}.params.${key}` || f.path.startsWith(`${stage}.params.${key}.`)),
          `${stage}.${key}`,
        ).toBe(true);
    expect(paths.has('layout.footprint.gapSize')).toBe(true);
    expect(paths.has('layout.programme.functions.port')).toBe(true);
    expect(paths.has('houses.house_config.overrides.roof_pitch_deg')).toBe(true);
    expect(paths.has('houses.house_config.workshop.support.height_m.1')).toBe(true);
  });
  it('does not load houses WASM for source defaults and keeps them identical to the shared native bridge', () => {
    expect(houseControlDefaults()).toEqual(defaultHouseConfig());
  });
  it('changes a range endpoint without creating sparse arrays, resets to the selected preset and preserves all other endpoints', () => {
    const config = settings(),
      before = urbanEffectiveValues(config, global) as any;
    const spacing = before.layout.params.gridSpacing as number[];
    writeUrbanControl(config, global, 'layout.params.gridSpacing.1', 117);
    expect(config.urban?.layout?.params?.gridSpacing).toEqual([spacing[0], 117]);
    writeUrbanControl(config, global, 'layout.params.gridSpacing.1', undefined);
    expect(config.urban?.layout?.params?.gridSpacing).toBeUndefined();
    const preset = Object.entries(urbanCatalogue.presets).find(([, preset]) => Array.isArray(preset.params.gridSpacing) && JSON.stringify(preset.params.gridSpacing) !== JSON.stringify(spacing))!;
    writeUrbanControl(config, global, 'layout.preset', preset[0]);
    writeUrbanControl(config, global, 'layout.params.gridSpacing.0', 83);
    expect((config.urban?.layout?.params?.gridSpacing as number[])[1]).toBe((preset[1].params.gridSpacing as number[])[1]);
  });
  it('keeps global/local inheritance, native null and exact identifiers independent', () => {
    const config = settings(),
      local = { kind: 'settlement', key: 'east/main.v2' } as const;
    writeUrbanControl(config, global, 'layout.wallTowerSpacing', 37);
    writeUrbanControl(config, local, 'layout.wallTowerSpacing', null);
    expect((urbanEffectiveValues(config, local) as any).layout.wallTowerSpacing).toBeNull();
    writeUrbanControl(config, local, 'layout.wallTowerSpacing', undefined);
    expect((urbanEffectiveValues(config, local) as any).layout.wallTowerSpacing).toBe(37);
    const quarter = { kind: 'quarter', key: local.key, id: 'q/4.2' } as const;
    writeUrbanControl(config, quarter, 'wealth', 0.83);
    expect(config.urban!.local![local.key].layout?.overrides?.quarters?.['q/4.2'].wealth).toBe(0.83);
    const building = { kind: 'building', key: local.key, id: 'b/1.3' } as const;
    writeUrbanControl(config, building, 'overrides.roof_pitch_deg', 42.5);
    expect(config.urban!.buildings![`${local.key}/b/1.3`].overrides?.roof_pitch_deg).toBe(42.5);
    expect(config.urban!.buildings!['b/1.3']).toBeUndefined();
    expect(urbanScopeValues(config, quarter)).toEqual({ wealth: 0.83 });
  });
  it('asks the engine for its concentric walls when the town has a double enclosure', () => {
    const wall = (options: object) => {
      const { layout } = resolveRustUrbanControls(settings(), 'main', { ...settings().options, ...options });
      return [layout.fortification, layout.fortificationStyle];
    };
    expect(wall({ walls: 'double' })).toEqual(['culture', 'concentric']);
    expect(wall({ walls: 'double', wallStyle: 'bastioned' })).toEqual(['culture', 'bastioned']);
    expect(wall({ walls: 'single' })).toEqual(['wall', 'auto']);
  });
  it('passes advanced geometry, functions, zones, parcel and exact house settings into the real runtime configuration unchanged', () => {
    const config = settings(),
      local = { kind: 'settlement', key: 'main' } as const;
    const fields: [string, unknown][] = [
      ['layout.footprint.gapSize', 213],
      ['layout.maxStreetGrade', 0.075],
      ['layout.fortificationStyle', 'wengcheng'],
      ['layout.portEnclosure', 'outside'],
      ['layout.programme.functions.port', 0.8],
      ['layout.phaseOverrides.faubourg.tissue', 'organic'],
      ['parcels.zoneOperators.faubourg', 'frontage'],
      ['parcels.params.frontage.core.1', 17],
      ['houses.parcel_fit', false],
      ['houses.house_config.overrides.roof', 'RF-GABLE'],
    ];
    for (const [path, value] of fields) writeUrbanControl(config, local, path, value);
    const resolved = resolveRustUrbanControls(config, 'main', config.options);
    expect(resolved.layout.footprint.gapSize).toBe(213);
    expect(resolved.layout.maxStreetGrade).toBe(0.075);
    expect(resolved.layout.fortificationStyle).toBe('wengcheng');
    expect(resolved.layout.portEnclosure).toBe('outside');
    expect(resolved.layout.programme.functions?.port).toBe(0.8);
    expect(resolved.layout.phaseOverrides?.faubourg.tissue).toBe('organic');
    expect(resolved.parcels.zoneOperators?.faubourg).toBe('frontage');
    expect((resolved.parcels.params.frontage as Record<string, number[]>).core[1]).toBe(17);
    expect(resolved.houses.parcel_fit).toBe(false);
    expect(resolved.houses.house_config?.overrides.roof).toBe('RF-GABLE');
    expect(normalizeLayoutConfig(resolved.layout)).toEqual(resolved.layout);
    expect(normalizeParcelConfig(resolved.parcels)).toEqual(resolved.parcels);
    expect((urbanInheritedValues(config, local) as any).layout.maxStreetGrade).toBe(defaultLayoutConfig().maxStreetGrade);
  });
  it('registers English and French control and policy labels without translating native identifiers', () => {
    expect(translate('House style', 'fr')).toBe('Style de la maison');
    expect(translate('Building style', 'fr')).toBe('Style des bâtiments');
    expect(translate('Footprint family', 'fr')).toBe('Famille d’emprise');
    expect(translate('Accessibility growth', 'fr')).toBe('Croissance par accessibilité');
    expect(translate('Strict historical', 'en')).toBe('Strict historical');
    expect(translate('roof_pitch_deg', 'fr')).toBe('roof_pitch_deg');
    expect(translate('1', 'fr')).toBe('1');
  });
  it('constructs complete optional workshop and support records when the first edit is a nested field', () => {
    const config = settings(),
      scope = { kind: 'building', key: 'main', id: 'native-request' } as const;
    writeUrbanControl(config, scope, 'workshop.support.kind', 'posts');
    writeUrbanControl(config, scope, 'workshop.support.height_m.1', 2.5);
    const workshop = config.urban!.buildings!['main/native-request'].workshop!;
    expect(workshop).toMatchObject({ preset_id: '', footprint: null, roof: null, width_m: null, depth_m: null, roof_frame: null, base: null });
    expect(workshop.support).toEqual({ kind: 'posts', material: null, height_m: [0, 2.5] });
  });
});
