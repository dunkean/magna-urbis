/**
 * "Change culture" box of the town, quarter, block, parcel and building inspectors: a scope selector (the open area or
 * one of its parents), a culture, and two explicit actions, "Architecture only" and "Rebuild with this culture"
 * (cultureScopeEdit). Each action is one settings transaction: a refused, cancelled or failed run restores the previous
 * settings; a successful run is saved with the project and undone like any other generation.
 */
import type { PageActions, PageState } from './page/contract';
import type { UrbanControls } from './urbanControls';
import type { SubdivisionChildren } from './subdivisionEdits';
import { runSettingsTransaction } from './subdivisionEdits';
import { validateSettings } from './project';
import { registerMessages, translate } from './i18n';
import { urbanField } from './urbanControlSchema';
import { cultureScopeEdit, cultureScopeRun, cultureScopeTargets, type CultureEditMode, type CultureEditScope } from './cultureScopeEdit';
import { cultureScopeDescendants, cultureScopeTown, mergeCultureScopeChildren } from './cultureScopeChildren';

registerMessages({
  'Change culture': { en: 'Change culture', fr: 'Changer de culture' },
  'Apply to': { en: 'Apply to', fr: 'Appliquer à' },
  'New culture': { en: 'New culture', fr: 'Nouvelle culture' },
  'Choose a culture…': { en: 'Choose a culture…', fr: 'Choisir une culture…' },
  'Architecture only': { en: 'Architecture only', fr: 'Architecture seule' },
  'Rebuild with this culture': { en: 'Rebuild with this culture', fr: 'Reconstruire avec cette culture' },
  'This building': { en: 'This building', fr: 'Ce bâtiment' },
  'This parcel': { en: 'This parcel', fr: 'Cette parcelle' },
  'This block': { en: 'This block', fr: 'Cet îlot' },
  'This quarter': { en: 'This quarter', fr: 'Ce quartier' },
  'This town': { en: 'This town', fr: 'Cette ville' },
  'Its parcel': { en: 'Its parcel', fr: 'Sa parcelle' },
  'Its block': { en: 'Its block', fr: 'Son îlot' },
  'Its quarter': { en: 'Its quarter', fr: 'Son quartier' },
  'The whole town': { en: 'The whole town', fr: 'Toute la ville' },
  'Restyles every house in the chosen area with this culture’s architecture. Streets, blocks, parcel outlines, uses, other towns and everything outside the area stay unchanged.': {
    en: 'Restyles every house in the chosen area with this culture’s architecture. Streets, blocks, parcel outlines, uses, other towns and everything outside the area stay unchanged.',
    fr: 'Applique l’architecture de cette culture à toutes les maisons de la zone choisie. Rues, îlots, contours des parcelles, usages, autres villes et tout ce qui est hors de la zone restent inchangés.',
  },
  'Regenerates the chosen area with this culture: its inner streets, parcels and houses can change. On a building, only that house is rebuilt. Everything outside the area stays.': {
    en: 'Regenerates the chosen area with this culture: its inner streets, parcels and houses can change. On a building, only that house is rebuilt. Everything outside the area stays.',
    fr: 'Régénère la zone choisie avec cette culture : ses rues intérieures, ses parcelles et ses maisons peuvent changer. Sur un bâtiment, seule cette maison est reconstruite. Tout ce qui est hors de la zone reste en place.',
  },
  'Choose a culture first.': { en: 'Choose a culture first.', fr: 'Choisissez d’abord une culture.' },
  'Wait for the current generation to finish.': { en: 'Wait for the current generation to finish.', fr: 'Attendez la fin de la génération en cours.' },
  'Architecture applied.': { en: 'Architecture applied.', fr: 'Architecture appliquée.' },
  'Area rebuilt with the new culture.': { en: 'Area rebuilt with the new culture.', fr: 'Zone reconstruite avec la nouvelle culture.' },
  'The culture change failed. The previous settings are restored.': { en: 'The culture change failed. The previous settings are restored.', fr: 'Le changement de culture a échoué. Les réglages précédents sont rétablis.' },
});

const scopeLabel = (target: CultureEditScope, open: CultureEditScope): string => {
  const own = target.kind === open.kind;
  if (target.kind === 'building') return 'This building';
  if (target.kind === 'parcel') return own ? 'This parcel' : 'Its parcel';
  if (target.kind === 'block') return own ? 'This block' : 'Its block';
  if (target.kind === 'quarter') return own ? 'This quarter' : 'Its quarter';
  return own ? 'This town' : 'The whole town';
};
/** House cultures (the choices of the building culture field), without the automatic and site entries. */
export function cultureScopeChoices(): { value: string; label: string }[] {
  return (urbanField('culture', '', 'building').options ?? []).filter(o => o.value && o.value !== '__native_auto__' && o.value !== 'site');
}

export interface CultureScopeOptions {
  /** Saved descendants of a target (blocks, lots, building requests) the change reaches; undefined when unknown. */
  children?: (target: CultureEditScope) => SubdivisionChildren | undefined;
  /** The current culture, preselected. */
  culture?: () => string | undefined;
}

/** Mounts the box right after `anchor` and returns it as an inspector form (sync/dispose). */
export function mountCultureScopeActions(anchor: HTMLElement, state: PageState, actions: PageActions, scope: CultureEditScope, options: CultureScopeOptions = {}): UrbanControls {
  const box = document.createElement('section');
  box.id = 'culture-scope-edit';
  box.className = 'culture-scope-edit';
  const title = document.createElement('h4');
  title.textContent = translate('Change culture');
  const targets = cultureScopeTargets(scope);
  const targetRow = document.createElement('label');
  targetRow.className = 'label';
  targetRow.textContent = translate('Apply to');
  const target = document.createElement('select');
  target.id = 'culture-scope-target';
  targets.forEach((t, i) => target.add(new Option(translate(scopeLabel(t, scope)), String(i))));
  targetRow.append(target);
  const cultureRow = document.createElement('label');
  cultureRow.className = 'label';
  cultureRow.textContent = translate('New culture');
  const culture = document.createElement('select');
  culture.id = 'culture-scope-culture';
  culture.add(new Option(translate('Choose a culture…'), ''));
  for (const choice of cultureScopeChoices()) culture.add(new Option(translate(choice.label), choice.value));
  const current = options.culture?.();
  if (current && Array.from(culture.options).some(option => option.value === current)) culture.value = current;
  cultureRow.append(culture);
  const row = document.createElement('div');
  row.className = 'button-row';
  const help = (text: string): HTMLParagraphElement => {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = translate(text);
    return p;
  };
  const archHelp = 'Restyles every house in the chosen area with this culture’s architecture. Streets, blocks, parcel outlines, uses, other towns and everything outside the area stay unchanged.';
  const rebuildHelp = 'Regenerates the chosen area with this culture: its inner streets, parcels and houses can change. On a building, only that house is rebuilt. Everything outside the area stays.';
  const button = (mode: CultureEditMode, label: string, text: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.cultureMode = mode;
    b.textContent = translate(label);
    b.title = translate(text);
    b.onclick = () => void run(mode);
    return b;
  };
  const architecture = button('architecture', 'Architecture only', archHelp),
    rebuild = button('rebuild', 'Rebuild with this culture', rebuildHelp);
  row.append(architecture, rebuild);
  box.append(title, targetRow, cultureRow, row, help(archHelp), help(rebuildHelp));
  anchor.after(box);

  async function run(mode: CultureEditMode): Promise<void> {
    if (state.busy) {
      actions.toast(translate('Wait for the current generation to finish.'), true);
      return;
    }
    const chosen = targets[Number(target.value)] ?? scope;
    if (!culture.value) {
      actions.toast(translate('Choose a culture first.'), true);
      return;
    }
    let ok = false,
      thrown = false;
    try {
      // Every descendant of the chosen target, also when it is a parent of the open area: the inspector's own list
      // (the open area) joined with the one derived from the generated town.
      const children = mergeCultureScopeChildren(options.children?.(chosen), cultureScopeDescendants(cultureScopeTown(state.world, state.settings, chosen.key), chosen));
      const next = cultureScopeEdit(state.settings, chosen, culture.value, mode, children);
      validateSettings(next);
      const { stage, local } = cultureScopeRun(chosen, mode);
      const host = {
        get: () => state.settings,
        set: (settings: typeof next) => {
          state.settings = settings;
          actions.touchRecipe();
        },
      };
      ok = await runSettingsTransaction(host, next, () => actions.generate('town', chosen.key, stage, undefined, undefined, undefined, false, local));
    } catch (e) {
      thrown = true;
      actions.toast(String(e instanceof Error ? e.message : e), true);
    }
    state.inspectorForms.forEach(form => form.sync());
    if (ok) actions.toast(translate(mode === 'architecture' ? 'Architecture applied.' : 'Area rebuilt with the new culture.'));
    else if (!thrown) actions.toast(translate('The culture change failed. The previous settings are restored.'), true);
  }
  return {
    sync() {
      architecture.disabled = rebuild.disabled = state.busy;
    },
    dispose() {
      box.remove();
    },
  };
}
