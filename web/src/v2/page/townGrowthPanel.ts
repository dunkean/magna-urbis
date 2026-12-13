/**
 * Town inspector sections for backlog E35: the growth phase (distinct from the ordinary settings above it) with its
 * before/after facts, and the town's description and activities (author text over computed values).
 *
 * A phase is one undoable transaction (`actions.generate` is wrapped by the edit history): the recipe change is made in
 * the same task as the run, a failed or cancelled run gives back the previous recipe, and a run that lost a protected
 * house is undone at once. Metadata edits are recipe-only changes stored in `state.mods` (see `townGrowth.ts`).
 */
import type { PageActions, PageState } from './contract';
import type { UrbanControls } from '../urbanControls';
import { onLanguageChange, registerMessages, setText, translate } from '../i18n';
import { activitySitesOf } from '../activitySites';
import {
  TOWN_GROWTH_FACTORS,
  beginTownGrowth,
  computedTownActivities,
  finishTownGrowth,
  planTownGrowth,
  protectedHousesShown,
  townFacts,
  townGrowthPhases,
  townMetadata,
  writeTownMetadata,
  parseActivities,
  type TownFacts,
  type TownGrowthRefusal,
} from '../townGrowth';
import { placeTypeLabel } from './places';
import './townGrowthPanel.css';

registerMessages(
  Object.fromEntries(
    Object.entries({
      'Growth phase': 'Phase de croissance',
      'A growth phase enlarges the town from its current state. Protected houses, deleted or edited quarters and parcels, local settings, seeds, names and descriptions are kept. The settings above rebuild the town instead.':
        'Une phase de croissance agrandit la ville à partir de son état actuel. Les maisons protégées, les quartiers et parcelles supprimés ou modifiés, les réglages locaux, les graines, les noms et les descriptions sont conservés. Les réglages ci-dessus reconstruisent la ville.',
      'Growth': 'Croissance',
      'Grow to the next phase': 'Passer à la phase suivante',
      'Drop {count} unprotected house edit(s) and grow': 'Abandonner {count} retouche(s) de maison non protégée(s) et agrandir',
      'Phase {phase}: {from} → {target} inhabitants · {protected} protected house(s) and {overrides} quarter or parcel edit(s) kept.':
        'Phase {phase} : {from} → {target} habitants · {protected} maison(s) protégée(s) et {overrides} retouche(s) de quartier ou de parcelle conservées.',
      'Build this settlement first.': 'Construisez d’abord ce lieu.',
      'A direct map edit is baked into this town. Undo it or rebuild the town before a growth phase.': 'Une modification directe de la carte est intégrée à cette ville. Annulez-la ou reconstruisez la ville avant une phase de croissance.',
      'A growth phase must add inhabitants.': 'Une phase de croissance doit ajouter des habitants.',
      'The target exceeds the limit of 5,000,000 inhabitants.': 'La cible dépasse la limite de 5 000 000 habitants.',
      '{count} house edit(s) of this town are not protected and would be lost. Protect those houses, or drop the edits explicitly.':
        '{count} retouche(s) de maison de cette ville ne sont pas protégées et seraient perdues. Protégez ces maisons ou abandonnez explicitement ces retouches.',
      'Wait for the current operation to finish.': 'Attendez la fin de l’opération en cours.',
      'The growth phase did not complete. The previous state is kept.': 'La phase de croissance n’a pas abouti. L’état précédent est conservé.',
      'The growth phase would lose {lost} protected house(s): it was undone.': 'La phase de croissance aurait perdu {lost} maison(s) protégée(s) : elle a été annulée.',
      'Growth phase {phase} built.': 'Phase de croissance {phase} construite.',
      'Before': 'Avant',
      'After': 'Après',
      'Inhabitants': 'Habitants',
      'Quarters': 'Quartiers',
      'Parcels': 'Parcelles',
      'Buildings': 'Bâtiments',
      'Built area (ha)': 'Surface bâtie (ha)',
      'Phase {phase}': 'Phase {phase}',
      'Description and activities': 'Description et activités',
      'Description': 'Description',
      'Activities': 'Activités',
      'Computed': 'Calculé',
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

const REFUSALS: Record<TownGrowthRefusal, string> = {
  'not-built': 'Build this settlement first.',
  'baked-edits': 'A direct map edit is baked into this town. Undo it or rebuild the town before a growth phase.',
  'no-growth': 'A growth phase must add inhabitants.',
  'over-limit': 'The target exceeds the limit of 5,000,000 inhabitants.',
  'unprotected-edits': '{count} house edit(s) of this town are not protected and would be lost. Protect those houses, or drop the edits explicitly.',
};
const FACT_ROWS: [keyof TownFacts, string][] = [
  ['population', 'Inhabitants'],
  ['quarters', 'Quarters'],
  ['parcels', 'Parcels'],
  ['buildings', 'Buildings'],
  ['builtHectares', 'Built area (ha)'],
];

const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), translate(text));
const number = (n: number) => n.toLocaleString(document.documentElement.lang || undefined);

/** Author overrides of this town kept by a phase: deleted or edited quarters and parcels. */
function overrideCount(state: PageState, key: string): number {
  const local = state.settings.urban?.local?.[key];
  return Object.keys(local?.layout?.overrides?.quarters ?? {}).length + Object.keys(local?.parcels?.overrides?.parcels ?? {}).length;
}

export function mountTownGrowthPanel(host: HTMLElement, state: PageState, actions: PageActions, key: string): UrbanControls {
  const growth = document.createElement('details');
  // Not `details.section`: organizeInspector would move it into Advanced. A phase is a primary action.
  growth.className = 'town-section town-growth';
  growth.dataset.townGrowth = key;
  const growthTitle = document.createElement('summary');
  setText(growthTitle, 'Growth phase');
  const growthHint = document.createElement('p');
  growthHint.className = 'hint';
  setText(growthHint, 'A growth phase enlarges the town from its current state. Protected houses, deleted or edited quarters and parcels, local settings, seeds, names and descriptions are kept. The settings above rebuild the town instead.');
  const factorLabel = document.createElement('label');
  factorLabel.className = 'label';
  factorLabel.htmlFor = `town-growth-factor-${key}`;
  setText(factorLabel, 'Growth');
  const factor = document.createElement('select');
  factor.id = `town-growth-factor-${key}`;
  factor.dataset.townGrowthFactor = '';
  for (const value of TOWN_GROWTH_FACTORS) factor.append(new Option(value === 2 ? '×2' : `+${Math.round((value - 1) * 100)} %`, String(value)));
  const preview = document.createElement('p');
  preview.className = 'hint town-growth-preview';
  preview.setAttribute('aria-live', 'polite');
  const refusal = document.createElement('p');
  refusal.className = 'warning town-growth-refusal';
  const grow = document.createElement('button');
  grow.type = 'button';
  grow.className = 'small';
  grow.dataset.townGrow = 'phase';
  setText(grow, 'Grow to the next phase');
  const growDropping = document.createElement('button');
  growDropping.type = 'button';
  growDropping.className = 'quiet small';
  growDropping.dataset.townGrow = 'drop-unprotected';
  const compare = document.createElement('div');
  compare.className = 'town-growth-compare';
  const phases = document.createElement('ol');
  phases.className = 'town-growth-phases';
  growth.append(growthTitle, growthHint, factorLabel, factor, preview, refusal, grow, growDropping, compare, phases);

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
  host.append(growth, meta);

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

  function currentPlan(dropUnprotected = false) {
    return planTownGrowth({ world: state.world, mods: state.mods, key, factor: Number(factor.value), keptOverrides: overrideCount(state, key), dropUnprotected });
  }
  async function runPhase(dropUnprotected: boolean): Promise<void> {
    if (state.busy) {
      actions.toast(translate('Wait for the current operation to finish.'));
      return;
    }
    const plan = currentPlan(dropUnprotected);
    if (!plan.ok) {
      sync();
      return;
    }
    const protectedBefore = protectedHousesShown(state.world, state.mods, key);
    // Same task as the run: the edit history keeps the pre-phase state as this transaction's "before".
    state.mods = beginTownGrowth(state.settings, state.mods, plan);
    actions.touchRecipe();
    const done = await actions.generate('town', key);
    if (!done) {
      actions.toast(translate('The growth phase did not complete. The previous state is kept.'), true);
      sync();
      return;
    }
    const protectedAfter = protectedHousesShown(state.world, state.mods, key);
    const lost = protectedBefore.shown - protectedAfter.shown;
    if (lost > 0) {
      await actions.undoEdit();
      actions.toast(fill('The growth phase would lose {lost} protected house(s): it was undone.', { lost }), true);
      return;
    }
    // Folded into the phase's undo entry (a recipe-only change joins the committed state).
    state.mods = finishTownGrowth(state.mods, key, plan.phase, townFacts(state.world, key));
    actions.touchRecipe();
    actions.toast(fill('Growth phase {phase} built.', { phase: plan.phase }));
    actions.showInspector(key);
  }
  grow.onclick = () => void runPhase(false);
  growDropping.onclick = () => void runPhase(true);
  factor.onchange = () => sync();

  function renderCompare(before: TownFacts, after: TownFacts | undefined): void {
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const title of ['', 'Before', 'After']) {
      const cell = document.createElement('th');
      if (title) setText(cell, title);
      head.append(cell);
    }
    const body = table.createTBody();
    for (const [field, title] of FACT_ROWS) {
      const row = body.insertRow();
      setText(row.insertCell(), title);
      row.insertCell().textContent = number(before[field]);
      const cell = row.insertCell();
      cell.textContent = after ? number(after[field]) : '…';
      if (after && after[field] !== before[field]) cell.className = after[field] > before[field] ? 'is-more' : 'is-less';
    }
    compare.replaceChildren(table);
  }

  function sync(): void {
    const plan = currentPlan();
    preview.hidden = !plan.ok;
    refusal.hidden = plan.ok;
    grow.disabled = !plan.ok || state.busy;
    growDropping.hidden = plan.ok || plan.reason !== 'unprotected-edits';
    if (plan.ok)
      preview.textContent = fill('Phase {phase}: {from} → {target} inhabitants · {protected} protected house(s) and {overrides} quarter or parcel edit(s) kept.', {
        phase: plan.phase,
        from: number(plan.from),
        target: number(plan.target),
        protected: plan.protectedHouses,
        overrides: plan.keptOverrides,
      });
    else {
      refusal.textContent = fill(REFUSALS[plan.reason], { count: plan.count ?? 0 });
      if (!growDropping.hidden) growDropping.textContent = fill('Drop {count} unprotected house edit(s) and grow', { count: plan.count ?? 0 });
    }
    const history = townGrowthPhases(state.mods, key);
    const last = history.at(-1);
    compare.hidden = !last;
    if (last) renderCompare(last.before, last.after ?? townFacts(state.world, key));
    phases.replaceChildren(
      ...history.map(p => {
        const item = document.createElement('li');
        item.textContent = `${fill('Phase {phase}', { phase: p.phase })} · ${number(p.from)} → ${number(p.after?.population ?? p.target)}`;
        return item;
      }),
    );
    if (history.length) growth.open = true;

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
