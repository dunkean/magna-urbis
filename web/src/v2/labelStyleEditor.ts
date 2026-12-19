import { LABEL_FONTS, type LabelTypography } from '../render/labelStyles';
import { POPULATION_MARKER_ZOOM, type LabelZoomRange } from '../render/mapLabels';
import { NAME_LEVELS, type NameLevel } from '../render/textLayer';
import type { V2Settings } from './contracts';
import { onLanguageChange, registerMessages, setText, translate } from './i18n';
import { NAME_CATEGORY_TITLES } from './nameVisibilityControls';

const labels = {
  Inherit: 'Hériter',
  'Label typography': 'Typographie des noms',
  'Typography by category': 'Typographie par catégorie',
  'Name category': 'Catégorie de noms',
  'Font family': 'Police',
  'Letter case': 'Casse',
  'As written': 'Casse du texte',
  Uppercase: 'Majuscules',
  'Small capitals': 'Petites capitales',
  Regular: 'Normal',
  Upright: 'Romain',
  'Custom colour': 'Couleur personnalisée',
  'Relative size': 'Taille relative',
  'Population markers': 'Repères de population',
  'Minimum zoom (px/m)': 'Zoom minimal (px/m)',
  'Maximum zoom (px/m)': 'Zoom maximal (px/m)',
  'No limit': 'Sans limite',
};
registerMessages(Object.fromEntries(Object.entries(labels).map(([en, fr]) => [en, { en, fr }])));

export function labelField(title: string, control: HTMLElement): HTMLLabelElement {
  const field = document.createElement('label'),
    caption = document.createElement('span');
  field.className = 'map-label-field';
  setText(caption, title);
  field.append(caption, control);
  return field;
}

export function styleTypographySample(element: HTMLElement, look: LabelTypography = {}) {
  element.style.fontFamily = look.family ? LABEL_FONTS[look.family] : LABEL_FONTS.georgia;
  element.style.fontWeight = look.bold ? '600' : '400';
  element.style.fontStyle = look.italic ? 'italic' : 'normal';
  element.style.fontVariant = look.caps === 'small' ? 'small-caps' : 'normal';
  element.style.textTransform = look.caps === 'upper' ? 'uppercase' : 'none';
  element.style.fontSize = 17 * (look.size ?? 1) + 'px';
  element.style.color = look.color ?? '#493c2b';
}

const fontNames = { georgia: 'Georgia', times: 'Times New Roman', arial: 'Arial', verdana: 'Verdana', monospace: 'Courier New' } satisfies Record<keyof typeof LABEL_FONTS, string>;

export function mountLabelTypography(host: HTMLElement, onChange: (style: LabelTypography | undefined) => void) {
  const row = document.createElement('div');
  row.className = 'map-label-style-row';
  const family = document.createElement('select'),
    caps = document.createElement('select'),
    bold = document.createElement('select'),
    italic = document.createElement('select');
  const customColor = document.createElement('input'),
    color = document.createElement('input'),
    size = document.createElement('input');
  customColor.type = 'checkbox';
  color.type = 'color';
  color.setAttribute('aria-label', translate('Colour'));
  color.dataset.i18nAriaLabel = 'Colour';
  size.type = 'number';
  size.min = '0.25';
  size.max = '4';
  size.step = 'any';
  const colorField = labelField('Custom colour', customColor);
  colorField.append(color);
  row.append(labelField('Font family', family), labelField('Relative size', size), labelField('Letter case', caps), labelField('Bold', bold), labelField('Italic', italic), colorField);
  host.append(row);

  const selects: [HTMLSelectElement, [string, string][]][] = [
    [family, Object.entries(fontNames)],
    [
      caps,
      [
        ['none', 'As written'],
        ['upper', 'Uppercase'],
        ['small', 'Small capitals'],
      ],
    ],
    [
      bold,
      [
        ['yes', 'Bold'],
        ['no', 'Regular'],
      ],
    ],
    [
      italic,
      [
        ['yes', 'Italic'],
        ['no', 'Upright'],
      ],
    ],
  ];
  function localize(): void {
    size.placeholder = translate('Inherit');
    for (const [select, options] of selects) {
      const current = select.value;
      select.replaceChildren(new Option(translate('Inherit'), ''), ...options.map(([value, name]) => new Option(translate(name), value)));
      select.value = current;
    }
  }
  const asChoice = (value: boolean | undefined): string => (value === undefined ? '' : value ? 'yes' : 'no');
  const sample = document.createElement('div');
  sample.className = 'typography-sample';
  sample.dataset.l10nKeep = '';
  row.before(sample);
  let sampleText = 'Aa',
    inherited: LabelTypography | undefined;
  function preview(style?: LabelTypography) {
    const look = { ...inherited, ...style };
    sample.textContent = sampleText || 'Aa';
    styleTypographySample(sample, look);
  }
  function sync(style?: LabelTypography, text = sampleText, parent = inherited): void {
    sampleText = text;
    inherited = parent;
    preview(style);
    family.value = style?.family ?? '';
    caps.value = style?.caps ?? '';
    bold.value = asChoice(style?.bold);
    italic.value = asChoice(style?.italic);
    size.value = style?.size === undefined ? '' : String(style.size);
    customColor.checked = !!style?.color;
    color.value = style?.color ?? '#493c2b';
    color.disabled = !customColor.checked;
  }
  const read = (): LabelTypography => {
    const updated: LabelTypography = {};
    if (family.value) updated.family = family.value as LabelTypography['family'];
    if (caps.value) updated.caps = caps.value as LabelTypography['caps'];
    if (bold.value) updated.bold = bold.value === 'yes';
    if (italic.value) updated.italic = italic.value === 'yes';
    if (size.value) updated.size = Math.min(4, Math.max(0.25, size.valueAsNumber));
    if (customColor.checked) updated.color = color.value;
    return updated;
  };
  const write = (): void => {
    const updated = read();
    sync(updated);
    onChange(Object.keys(updated).length ? updated : undefined);
  };
  for (const control of [family, caps, bold, italic, size, customColor, color]) control.addEventListener('change', write);
  color.oninput = size.oninput = () => preview(read());
  const dispose = onLanguageChange(localize);
  localize();
  sync();
  return { sync, dispose };
}

export function mountLabelZoom(host: HTMLElement, onChange: (zoom: LabelZoomRange) => void, defaults?: Required<LabelZoomRange>) {
  const row = document.createElement('div');
  row.className = 'map-label-style-row';
  const min = document.createElement('input'),
    max = document.createElement('input');
  row.append(labelField('Minimum zoom (px/m)', min), labelField('Maximum zoom (px/m)', max));
  host.append(row);
  for (const [field, key] of [
    [min, 'minScale'],
    [max, 'maxScale'],
  ] as const) {
    field.type = 'number';
    field.min = '0';
    field.step = 'any';
    field.placeholder = defaults ? String(defaults[key]) : translate('No limit');
    field.onchange = () => {
      let a = min.value === '' ? undefined : Math.max(0, min.valueAsNumber);
      let b = max.value === '' ? undefined : Math.max(0, max.valueAsNumber);
      const lo = a ?? defaults?.minScale ?? 0,
        hi = b ?? defaults?.maxScale ?? Infinity;
      if (lo > hi) {
        if (field === min) b = lo;
        else a = hi;
      }
      const zoom = { minScale: a, maxScale: b };
      sync(zoom);
      onChange(zoom);
    };
  }
  function sync(zoom?: LabelZoomRange): void {
    min.value = zoom?.minScale === undefined ? '' : String(zoom.minScale);
    max.value = zoom?.maxScale === undefined ? '' : String(zoom.maxScale);
  }
  return { sync };
}

export function mountCategoryTypography(host: HTMLElement, api: { getSettings(): V2Settings; onChange(): void }) {
  const details = document.createElement('details'),
    title = document.createElement('summary'),
    category = document.createElement('select');
  details.className = 'map-label-style';
  setText(title, 'Typography by category');
  details.append(title, labelField('Name category', category));
  host.append(details);
  const typography = mountLabelTypography(details, updated => {
    const naming = (api.getSettings().naming ??= {});
    const categories = (naming.labelTypography ??= {});
    const key = category.value as NameLevel;
    if (updated) categories[key] = updated;
    else delete categories[key];
    if (!Object.keys(categories).length) delete naming.labelTypography;
    api.onChange();
  });
  const enabled = document.createElement('input');
  enabled.type = 'checkbox';
  details.append(labelField('Population markers', enabled));
  const zoom = mountLabelZoom(
    details,
    range => {
      const naming = (api.getSettings().naming ??= {});
      naming.populationMarkers = { ...naming.populationMarkers, ...range };
      api.onChange();
    },
    POPULATION_MARKER_ZOOM,
  );
  enabled.onchange = () => {
    const naming = (api.getSettings().naming ??= {});
    naming.populationMarkers = { ...naming.populationMarkers, enabled: enabled.checked };
    api.onChange();
  };
  function sync(): void {
    const naming = api.getSettings().naming;
    typography.sync(naming?.labelTypography?.[category.value as NameLevel], category.selectedOptions[0]?.text);
    enabled.checked = naming?.populationMarkers?.enabled !== false;
    zoom.sync(naming?.populationMarkers);
  }
  function locale(): void {
    const current = category.value || 'places';
    category.replaceChildren(...NAME_LEVELS.map(key => new Option(translate(NAME_CATEGORY_TITLES[key][0]), key)));
    category.value = current;
  }
  category.onchange = sync;
  onLanguageChange(locale);
  locale();
  sync();
  return { sync };
}
