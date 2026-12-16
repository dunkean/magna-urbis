import type { PageActions, PageState } from './contract';
import type { TownGrowth } from '../contracts';
import type { UrbanControls } from '../urbanControls';
import { onLanguageChange, registerMessages, setText, translate } from '../i18n';
import { activitySitesOf } from '../activitySites';
import {
  computedTownActivities,
  GROWTH_BAKED_ERROR,
  GROWTH_ENGINE_ERROR,
  GROWTH_HOUSE_EDITS_ERROR,
  GROWTH_IMPORTED_ERROR,
  GROWTH_INDEXED_EDITS_ERROR,
  GROWTH_POPULATION_ERROR,
  GROWTH_PROTECTION_ERROR,
  GROWTH_STREET_SEED_ERROR,
  parseActivities,
  TOWN_POPULATION_LIMIT,
  townFacts,
  townMetadata,
  validTownGrowth,
  writeTownMetadata,
} from '../townGrowth';
import { placeTypeLabel } from './places';
import './townGrowthPanel.css';

registerMessages({
  'Use Explore growth to extend this history.': { en: 'Use Explore growth to extend this history.', fr: 'Utilisez Parcourir la croissance pour prolonger cet historique.' },
  [GROWTH_POPULATION_ERROR]: { en: GROWTH_POPULATION_ERROR, fr: 'Saisissez deux populations entières de 1 à 5 000 000 habitants, de valeurs distinctes.' },
  [GROWTH_ENGINE_ERROR]: { en: GROWTH_ENGINE_ERROR, fr: 'L’historique du lieu nécessite un moteur urbain Rust compatible.' },
  [GROWTH_STREET_SEED_ERROR]: { en: GROWTH_STREET_SEED_ERROR, fr: 'L’historique du lieu requiert la même graine pour la composition et les rues.' },
  [GROWTH_INDEXED_EDITS_ERROR]: { en: GROWTH_INDEXED_EDITS_ERROR, fr: 'Le plan historique ne peut pas rattacher les retouches de secteurs, de rues ou de maisons de ce lieu.' },
  [GROWTH_IMPORTED_ERROR]: { en: GROWTH_IMPORTED_ERROR, fr: 'L’historique du lieu est indisponible pour les plans importés ou remplacés directement.' },
  [GROWTH_BAKED_ERROR]: { en: GROWTH_BAKED_ERROR, fr: 'Ce lieu contient des retouches directes qui ne peuvent pas être conservées dans son plan historique.' },
  [GROWTH_HOUSE_EDITS_ERROR]: { en: GROWTH_HOUSE_EDITS_ERROR, fr: 'Protégez les maisons retouchées de ce lieu avant de générer son plan historique.' },
  [GROWTH_PROTECTION_ERROR]: { en: GROWTH_PROTECTION_ERROR, fr: 'Le plan historique ne peut pas conserver une maison protégée ou ses retouches.' },
});

registerMessages(
  Object.fromEntries(
    Object.entries({
      'Description and activities': 'Description et activités',
      Description: 'Description',
      Activities: 'Activités',
      Computed: 'Calculé',
      'Written by you': 'Saisi par vous',
      'Use the computed value': 'Reprendre la valeur calculée',
      'Separate activities with commas.': 'Séparez les activités par des virgules.',
      'Your text is kept when the town is rebuilt or grows; computed values follow the map.': 'Votre texte est conservé quand la ville est reconstruite ou s’agrandit ; les valeurs calculées suivent la carte.',
      '{type} of {population} inhabitants, {quarters} quarters and {buildings} buildings.': '{type} de {population} habitants, {quarters} quartiers et {buildings} bâtiments.',
      'Activities: {list}.': 'Activités : {list}.',
      'No activity found on the map yet.': 'Aucune activité trouvée sur la carte pour l’instant.',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), translate(text));
const number = (n: number) => n.toLocaleString(document.documentElement.lang || undefined);

/** Adds an optional historical origin to the existing population input. */
export function mountTownHistoryFields(populationLabel: HTMLLabelElement, population: HTMLInputElement, options: { id: string; label: string; origin: number; growth?: TownGrowth; available: boolean }) {
  const panel = document.createElement('div');
  panel.className = 'town-history';
  panel.dataset.townGrowth = options.id;
  const label = document.createElement('label');
  label.className = 'checkline';
  const enabled = document.createElement('input');
  enabled.type = 'checkbox';
  enabled.id = options.id + '-history';
  enabled.dataset.townGrowthEnabled = '';
  enabled.checked = !!options.growth;
  enabled.disabled = !options.available && !options.growth;
  const caption = document.createElement('span');
  setText(caption, 'Settlement history');
  label.append(enabled, caption);

  const originLabel = document.createElement('label');
  originLabel.className = 'label';
  const origin = document.createElement('input');
  origin.id = options.id + '-population-from';
  originLabel.htmlFor = origin.id;
  setText(originLabel, 'Original population');
  origin.type = 'number';
  origin.min = '1';
  origin.max = String(TOWN_POPULATION_LIMIT);
  origin.step = '1';
  origin.value = String(options.growth?.from ?? options.origin);
  origin.dataset.townGrowthFrom = '';
  population.dataset.townGrowthTarget = '';
  if (options.growth) population.value = String(options.growth.target);
  const fields = document.createElement('div');
  fields.className = 'town-history-populations';
  const original = document.createElement('div'),
    target = document.createElement('div');
  original.append(originLabel, origin);
  fields.append(original, target);
  panel.append(label, fields);
  populationLabel.before(panel);
  target.append(populationLabel, population);

  const sync = () => {
    fields.classList.toggle('has-origin', enabled.checked);
    original.hidden = !enabled.checked;
    origin.disabled = !enabled.checked;
    origin.required = enabled.checked;
    setText(populationLabel, enabled.checked ? 'Final population' : options.label);
    population.setCustomValidity('');
  };
  enabled.addEventListener('change', sync);
  origin.addEventListener('input', () => population.setCustomValidity(''));
  population.addEventListener('input', () => population.setCustomValidity(''));
  sync();
  return {
    enabled,
    panel,
    read(): TownGrowth | undefined {
      if (!enabled.checked) return;
      const growth = { from: origin.valueAsNumber, target: population.valueAsNumber };
      if (validTownGrowth(growth)) {
        const saved = options.growth;
        if (saved?.from === growth.from && saved.target === growth.target) return saved;
        if (saved?.legs?.length || saved?.events?.length) {
          population.setCustomValidity(translate('Use Explore growth to extend this history.'));
          population.reportValidity();
          return;
        }
        return growth;
      }
      population.setCustomValidity(translate(GROWTH_POPULATION_ERROR));
      population.reportValidity();
    },
  };
}

export function mountTownMetadataPanel(host: HTMLElement, state: PageState, actions: PageActions, key: string): UrbanControls {
  const meta = document.createElement('details');
  meta.className = 'town-section town-metadata';
  meta.dataset.townMetadata = key;
  const metaTitle = document.createElement('summary');
  setText(metaTitle, 'Description and activities');
  const metaHint = document.createElement('p');
  metaHint.className = 'hint';
  setText(metaHint, 'Your text is kept when the town is rebuilt or grows; computed values follow the map.');
  const field = (title: string, input: HTMLInputElement | HTMLTextAreaElement, id: string) => {
    const row = document.createElement('div');
    row.className = 'town-metadata-field';
    const caption = document.createElement('label');
    caption.className = 'label';
    caption.htmlFor = input.id = `${id}-${key}`;
    const name = document.createElement('span');
    setText(name, title);
    const badge = document.createElement('small');
    badge.className = 'town-metadata-source';
    caption.append(name, badge);
    const computed = document.createElement('p');
    computed.className = 'hint town-metadata-computed';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'quiet small';
    setText(reset, 'Use the computed value');
    row.append(caption, input, computed, reset);
    meta.append(row);
    return { row, badge, computed, reset };
  };
  const description = document.createElement('textarea');
  description.rows = 4;
  description.maxLength = 4000;
  description.dataset.townDescription = '';
  const activities = document.createElement('input');
  activities.type = 'text';
  activities.dataset.townActivities = '';
  meta.append(metaTitle, metaHint);
  const descriptionField = field('Description', description, 'town-description');
  const activitiesField = field('Activities', activities, 'town-activities');
  const activitiesHint = document.createElement('small');
  setText(activitiesHint, 'Separate activities with commas.');
  activities.after(activitiesHint);
  host.append(meta);

  function computedDescription(): string {
    const facts = townFacts(state.world, key),
      place = state.world?.settlements?.find(s => s.key === key);
    if (!place) return '';
    const type = placeTypeLabel(state.world, key, place.archetype);
    const list = computedTownActivities(state.world, key, activitySitesOf(state.world));
    const head = fill('{type} of {population} inhabitants, {quarters} quarters and {buildings} buildings.', {
      type: type.charAt(0).toUpperCase() + type.slice(1),
      population: number(facts?.population ?? place.population),
      quarters: facts?.quarters ?? 0,
      buildings: facts?.buildings ?? 0,
    });
    return list.length ? `${head} ${fill('Activities: {list}.', { list: list.join(', ') })}` : head;
  }
  function commitMetadata(patch: Parameters<typeof writeTownMetadata>[2]): void {
    const next = writeTownMetadata(state.mods, key, patch);
    if (JSON.stringify(next) === JSON.stringify(state.mods)) return;
    state.mods = next;
    actions.touchRecipe();
    sync();
  }
  description.onchange = () => commitMetadata({ description: description.value });
  activities.onchange = () => commitMetadata({ activities: parseActivities(activities.value) });
  descriptionField.reset.onclick = () => commitMetadata({ description: null });
  activitiesField.reset.onclick = () => commitMetadata({ activities: null });

  function sync(): void {
    const own = townMetadata(state.mods, key),
      computedText = computedDescription(),
      computedList = computedTownActivities(state.world, key, activitySitesOf(state.world));
    description.placeholder = computedText;
    if (document.activeElement !== description) description.value = own?.description ?? '';
    descriptionField.computed.textContent = `${translate('Computed')} · ${computedText}`;
    descriptionField.computed.hidden = own?.description === undefined;
    descriptionField.reset.disabled = own?.description === undefined;
    setText(descriptionField.badge, own?.description === undefined ? 'Computed' : 'Written by you');
    descriptionField.row.classList.toggle('is-manual', own?.description !== undefined);
    activities.placeholder = computedList.join(', ') || translate('No activity found on the map yet.');
    if (document.activeElement !== activities) activities.value = own?.activities?.join(', ') ?? '';
    activitiesField.computed.textContent = `${translate('Computed')} · ${computedList.join(', ') || translate('No activity found on the map yet.')}`;
    activitiesField.computed.hidden = !own?.activities;
    activitiesField.reset.disabled = !own?.activities;
    setText(activitiesField.badge, own?.activities ? 'Written by you' : 'Computed');
    activitiesField.row.classList.toggle('is-manual', !!own?.activities);
    if (own) meta.open = true;
  }
  const stopLanguage = onLanguageChange(sync);
  sync();
  return {
    sync,
    dispose() {
      stopLanguage();
    },
  };
}
