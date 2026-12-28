import type { V2Settings } from './contracts';
import { compositionFields } from '../ui/compositionControls';
import { mountParameterForm, readSettingPath } from './parameterForm';
import { currentComposition, writeAppearanceControl } from './renderControls';
import { NAME_LEVELS, TEXT_AMOUNTS, nameLevelValue, type NameLevel, type TextGroup } from '../render/textLayer';
import { registerMessages, setText, translate, onLanguageChange } from './i18n';
import { SETTLEMENT_ICON_SETS, type SettlementIconSet } from '../render/settlementIcon';

export const NAME_CATEGORY_TITLES: Record<NameLevel, [string, string]> = {
  places: ['Cities and localities', 'Villes et lieux-dits'],
  rivers: ['River names', 'Fleuves et rivières'],
  water: ['Seas, lakes and coves', 'Mers, lacs et anses'],
  nature: ['Forests, peaks, islands and fields', 'Forêts, sommets, îles et champs'],
  streets: ['Street names', 'Noms des rues'],
  landmarks: ['Main buildings and monuments', 'Bâtiments principaux et monuments'],
  districts: ['District names', 'Noms des quartiers'],
  buildings: ['House names', 'Noms des maisons'],
  pins: ['Personal pins', 'Repères personnels'],
};
const copies = {
  'Show names on the map': 'Afficher les noms sur la carte',
  'Names shown on the map': 'Noms affichés sur la carte',
  'Settlement icons and population at a distance': 'Icônes et population des localités au dézoom',
  'Icon style': 'Style des icônes',
  Houses: 'Maisons',
  Dots: 'Points',
  Squares: 'Carrés',
  Diamonds: 'Losanges',
  Towers: 'Tours',
  'Label detail': 'Détail des noms',
  Essential: 'Essentiel',
  Normal: 'Normale',
  Detailed: 'Détaillé',
  All: 'Tous',
  'Choose individual names…': 'Choisir les noms individuellement…',
  'House names appear when selected. Enable a category or choose individual names to show more.': 'Les noms de maisons apparaissent à la sélection. Activez une catégorie ou choisissez les noms individuellement pour en voir davantage.',
};
const ICON_SET_TITLES: Record<SettlementIconSet, string> = { houses: 'Houses', dots: 'Dots', squares: 'Squares', diamonds: 'Diamonds', towers: 'Towers' };
registerMessages(Object.fromEntries([...Object.entries(copies), ...Object.values(NAME_CATEGORY_TITLES)].map(([en, fr]) => [en, { en, fr }])));

/** Prominent display controls; the recipe remains the shared 2D/3D/export source. */
export function mountNameVisibilityControls(panel: HTMLElement, api: { getSettings(): V2Settings; onChange(): void; onLabels?(): void }) {
  const card = document.createElement('section');
  card.className = 'name-visibility-controls';
  card.id = 'name-visibility-controls';
  const title = document.createElement('h3');
  setText(title, 'Names shown on the map');
  card.append(title);
  const row = document.createElement('label'),
    caption = document.createElement('span'),
    detail = document.createElement('input'),
    value = document.createElement('output');
  setText(caption, 'Label detail');
  detail.type = 'range';
  detail.min = '0';
  detail.max = '3';
  detail.step = '1';
  detail.id = 'name-detail';
  detail.setAttribute('aria-label', translate('Label detail'));
  row.className = 'name-detail-control';
  row.append(caption, detail, value);
  card.append(row);
  const choices = document.createElement('div');
  choices.className = 'name-category-choices';
  card.append(choices);
  const remembered: Partial<Record<NameLevel, number>> = {},
    inputs = new Map<HTMLInputElement, NameLevel>();
  const editor = document.getElementById('label-categories');
  let appearance: ReturnType<typeof mountParameterForm> | undefined;
  const visible = document.createElement('input');
  if (editor) {
    const label = document.createElement('label'),
      text = document.createElement('span');
    visible.type = 'checkbox';
    setText(text, 'Show names on the map');
    label.append(visible, text);
    editor.append(label);
    const style = document.createElement('div');
    editor.after(style);
    appearance = mountParameterForm(
      style,
      ['size', 'look'].map(path => ({ ...compositionFields[`composition.text.${path}`], path, id: `labels-map-${path}` })),
      {
        getValue: path => readSettingPath(currentComposition(api.getSettings()).text, path),
        setValue: (path, value) => {
          writeAppearanceControl(api.getSettings(), `appearance.composition.text.${path}`, value);
          api.onChange();
        },
      },
    );
    visible.onchange = () => {
      writeAppearanceControl(api.getSettings(), 'appearance.composition.text.visible', visible.checked);
      api.onChange();
      sync();
    };
  }
  const groups: Record<NameLevel, TextGroup[]> = { places: ['places', 'countryside'], rivers: ['water'], water: ['water'], nature: ['nature'], districts: ['city'], streets: ['city', 'countryside'], landmarks: ['landmarks'], buildings: ['landmarks'], pins: ['pins'] };
  function category(host: HTMLElement, key: NameLevel): void {
    const label = document.createElement('label'),
      input = document.createElement('input'),
      text = document.createElement('span');
    input.type = 'checkbox';
    if (host === choices) input.dataset.nameCategory = key;
    else input.dataset.labelCategory = key;
    setText(text, NAME_CATEGORY_TITLES[key][0]);
    label.append(input, text);
    host.append(label);
    inputs.set(input, key);
    input.onchange = () => {
      const settings = api.getSettings(),
        layer = currentComposition(settings).text,
        current = nameLevelValue(layer, key);
      if (current > 0) remembered[key] = current;
      writeAppearanceControl(settings, `appearance.composition.text.levels.${key}`, input.checked ? (remembered[key] ?? 60) : 0);
      if (input.checked) {
        if (!layer.visible) writeAppearanceControl(settings, 'appearance.composition.text.visible', true);
        for (const group of groups[key]) if (!layer.groups[group]) writeAppearanceControl(settings, `appearance.composition.text.groups.${group}`, true);
      }
      api.onChange();
      sync();
    };
  }
  for (const key of NAME_LEVELS) {
    category(choices, key);
    if (editor) category(editor, key);
  }
  const markers = document.createElement('input'),
    markerRow = document.createElement('label'),
    markerText = document.createElement('span');
  markers.type = 'checkbox';
  markers.id = 'settlement-markers';
  markerRow.className = 'checkline';
  setText(markerText, 'Settlement icons and population at a distance');
  markerRow.append(markers, markerText);
  const iconRow = document.createElement('label'),
    iconText = document.createElement('span'),
    icons = document.createElement('select');
  iconRow.className = 'checkline';
  setText(iconText, 'Icon style');
  iconRow.append(iconText, icons);
  card.append(markerRow, iconRow);
  markers.onchange = () => {
    const naming = (api.getSettings().naming ??= {});
    naming.populationMarkers = { ...naming.populationMarkers, enabled: markers.checked };
    iconRow.hidden = !markers.checked;
    (api.onLabels ?? api.onChange)();
  };
  icons.onchange = () => {
    const naming = (api.getSettings().naming ??= {});
    naming.populationMarkers = { ...naming.populationMarkers, icons: icons.value as SettlementIconSet };
    (api.onLabels ?? api.onChange)();
  };
  const hint = document.createElement('p');
  hint.className = 'hint';
  setText(hint, 'House names appear when selected. Enable a category or choose individual names to show more.');
  card.append(hint);
  const individual = document.createElement('button');
  individual.type = 'button';
  individual.className = 'quiet small';
  setText(individual, 'Choose individual names…');
  individual.onclick = () => {
    panel.hidePopover();
    document.querySelector<HTMLButtonElement>('#labels-open')?.click();
  };
  card.append(individual);
  panel.querySelector(':scope > header')!.after(card);
  detail.oninput = () => {
    writeAppearanceControl(api.getSettings(), 'appearance.composition.text.amount', TEXT_AMOUNTS[Number(detail.value)]);
    api.onChange();
    sync();
  };
  function sync(): void {
    const text = currentComposition(api.getSettings()).text,
      index = TEXT_AMOUNTS.indexOf(text.amount ?? 'normal');
    markers.checked = api.getSettings().naming?.populationMarkers?.enabled !== false;
    icons.replaceChildren(...SETTLEMENT_ICON_SETS.map(set => new Option(translate(ICON_SET_TITLES[set]), set)));
    icons.value = api.getSettings().naming?.populationMarkers?.icons ?? 'houses';
    iconRow.hidden = !markers.checked;
    detail.value = String(index);
    setText(value, ['Essential', 'Normal', 'Detailed', 'All'][index]);
    visible.checked = text.visible;
    appearance?.sync();
    for (const [input, key] of inputs) input.checked = nameLevelValue(text, key) > 0 && groups[key].some(group => text.groups[group]);
  }
  onLanguageChange(sync);
  sync();
  return { sync };
}
