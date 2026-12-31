/**
 * The settlement inspector: local settings of one town (culture, population, walls, recipe JSON), its rename and
 * name origin, rebuild and stage-by-stage runs, the engine report and restored deletions. Opened from the Places list,
 * a map click and the runs that targeted the town.
 */
import type { PageActions, PageState } from './contract';
import { setHTML, insertHTML, setText, translate, getLanguage, nameHTML, numberHTML, registerMessages } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import { groupCultureSelector } from '../workbenchLayout';
import { organizeInspector } from '../advancedPanel';
import { CULTURE_LABELS } from '../../gen/options';
import { nativeCityRecords } from '../nativeProducts';
import { populationText, populationShortfallText } from '../../render/cityPopulation';
import { validateSettings } from '../project';
import type { V2Settings, V2TownStage } from '../contracts';
import { runSettingsTransaction } from '../subdivisionEdits';
import { redrawTownPlan } from './editHistory';
import { urbanParameterHelp } from '../urbanParameterHelp';
import { townUrban, retainProtectedBuildingEdits, type BuildingEdit } from '../edits';
import { mountUrbanControls, writeUrbanControl } from '../urbanControls';
import { mountProgrammeCounts, programmeCountRows } from '../programmeCounts';
import { mountNameOriginControls } from '../nameOriginControls';
import { mountPlaceRename } from '../placeRename';
import { mountDeletedSubdivisions } from '../localUrbanEditor';
import { rerollSettlement, rerollTownEntrances, urbanSeed } from '../urbanSeeds';
import { resetUrbanChildren } from '../generationEdits';
import { dropPartNames } from '../toponymOverrides';
import { $, esc, options, wallStyles } from './dom';
import { mountCultureScopeActions } from '../cultureScopeActions';
import { placeTypeLabel, populationFormat } from './places';
import { appendRemoveCustomSettlement } from './settlementAdd';
import { editWall, editRemovedWalls } from './wallEditor';
import { mountSelectionParents } from './selectionParents';
import { townOutline } from '../entityPick';
import { mountTownHistoryFields, mountTownMetadataPanel } from './townGrowthPanel';
import { mountTimelineButton } from './townTimeline';
import { mountPaletteSection, paletteTarget } from './paletteSection';
import { stageCultureVariant, stageVariantPalette, townCultureVariant } from '../cultureVariant';
import { cultureVariantEditor } from './cultureVariantEditor';
import { townBuildingCount, clearTownGrowth, GROWTH_ENGINE_ERROR, GROWTH_STREET_SEED_ERROR, setTownGrowth, townGrowthEditIssue } from '../townGrowth';

registerMessages({
  'Changes pending. Regenerate to apply them to this settlement.': { en: 'Changes pending. Regenerate to apply them to this settlement.', fr: 'Modifications en attente. Régénérer les applique à ce lieu.' },
  'Local Rust settings kept as pending changes. Choose the stage to rebuild.': { en: 'Local Rust settings kept as pending changes. Choose the stage to rebuild.', fr: 'Paramètres Rust locaux gardés en attente. Choisissez l’étape à reconstruire.' },
  'Local recipe kept as pending changes. Regenerate this settlement to apply it.': { en: 'Local recipe kept as pending changes. Regenerate this settlement to apply it.', fr: 'Recette locale gardée en attente. Régénérez ce lieu pour l’appliquer.' },
});

export function createTownInspector(state: PageState, actions: PageActions) {
  /** A regeneration of this town: its modifications and the names of its parts go, except protected houses and all their edits. */
  function dropTownEdits(key: string, settings: V2Settings): void {
    const kept = retainProtectedBuildingEdits(state.mods, m => !!m && typeof m === 'object' && (m as BuildingEdit).settlement === key);
    state.mods = kept.mods;
    dropPartNames(settings, key, kept.retained > 0);
    if (kept.dropped) actions.log(`${kept.dropped} building edit(s) dropped by this change; protected houses keep theirs.`);
  }
  /** A new draw of every stage of one town. */
  async function rerollTown(key: string): Promise<void> {
    if (state.busy) return;
    await redrawTownPlan(state, async () => {
      resetUrbanChildren(state.settings, { kind: 'settlement', key }, 'layout.tissue');
      dropTownEdits(key, state.settings);
      rerollSettlement(state.settings, key);
      const entrances = rerollTownEntrances(state.settings, state.world, [key]);
      $<HTMLInputElement>('#seed').value = state.settings.options.seed;
      actions.touchRecipe();
      if (entrances && !(await actions.generate('roads'))) return false;
      return actions.generate('town', key);
    });
  }
  /** The town fields of the inspector edit a draft of the settings, never the project: a run of the town copies the
   * draft's entries of that town into the project as one transaction (a refused or failed run restores the settings and
   * the building edits). Discard, or leaving the town, keeps the project as it was. A project replaced meanwhile (a run,
   * an undo, another file) starts a new draft. `dropEdits`: a field that redraws the plan drops the town's building edits
   * when the run starts. */
  let draft: { key: string; base: V2Settings; settings: V2Settings; dropEdits: boolean; palette?: (next: V2Settings) => void } | undefined;
  function townDraft(key: string): NonNullable<typeof draft> {
    if (draft?.key !== key || draft.base !== state.settings) draft = { key, base: state.settings, settings: structuredClone(state.settings), dropEdits: false };
    return draft;
  }
  const townEntries = (settings: V2Settings, key: string): string => JSON.stringify([settings.local[key] ?? null, settings.urban?.local?.[key] ?? null]);
  const livePending = (key: string): boolean => draft?.key === key && draft.base === state.settings && (!!draft.palette || townEntries(draft.settings, key) !== townEntries(state.settings, key));
  /** The project with the draft's entries of town `key` (a copy: neither shares them). */
  function withDraft(key: string): V2Settings {
    const next = structuredClone(state.settings),
      edited = draft?.key === key && draft.base === state.settings ? draft.settings : undefined;
    if (!edited) return next;
    const local = edited.local[key],
      urban = edited.urban?.local?.[key];
    if (local) next.local[key] = structuredClone(local);
    else delete next.local[key];
    if (urban) ((next.urban ??= { backend: state.settings.runtime?.backend ?? 'rust' }).local ??= {})[key] = structuredClone(urban);
    else if (next.urban?.local) delete next.urban.local[key];
    draft?.palette?.(next);
    return next;
  }
  /** Runs the town on `next` as one transaction; the town's building edits go first when a plan field changed. */
  async function runTown(key: string, next: V2Settings, run: () => Promise<boolean>, dropEdits = draft?.key === key && draft.base === state.settings && draft.dropEdits): Promise<boolean> {
    const mods = state.mods;
    let ok = false;
    try {
      validateSettings(next);
      if (dropEdits) dropTownEdits(key, next);
      const host = {
        get: () => state.settings,
        set: (settings: V2Settings) => {
          state.settings = settings;
          actions.touchRecipe();
        },
      };
      ok = await runSettingsTransaction(host, next, run);
    } catch (e) {
      actions.toast(String(e), true);
    }
    if (!ok && state.settings !== next) state.mods = mods;
    return ok;
  }
  let opened = 0;
  /** The one inspector, in the Editor's selection section. Every entry (map click, Places list, names, entity sheet,
   * share links) comes here: the generation scope (the cities ticked for runs) is left as it is. A selection restored
   * after a run (`state.restoringSelection`) keeps the tab and the tool the user is on. */
  function openInspector(key: string, scope: 'settlement' | 'house' | 'quarter' | 'block' | 'parcel'): void {
    if (!state.restoringSelection) {
      if (state.chain.family() !== 'map') state.chain.selectFamily('map');
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'selection' }));
    }
    // One selection at a time: an entity sheet showing something else hands over to the inspector.
    window.dispatchEvent(new CustomEvent('v2-inspector-open', { detail: { key, scope } }));
    actions.disposeInspectorForms();
    state.selectedTown = key;
    state.selectedBuilding = null;
    state.selectedSubdivision = undefined;
    state.selectionOutline.set();
    actions.syncCitySelection();
    document.querySelectorAll<HTMLButtonElement>('[data-town]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.town === key)));
    const inspector = $('#inspector');
    inspector.dataset.scope = scope;
    inspector.hidden = false;
    if (scope !== 'settlement') {
      // Back to city builds the settlement controls from the world and settings then on screen.
      const child = document.createElement('div');
      child.id = 'building-inspector';
      inspector.replaceChildren(child);
      // The caller sets the selected house or area right after this call: the address is drawn once it is known.
      const token = ++opened;
      queueMicrotask(() => {
        if (token === opened && inspector.dataset.scope === scope && !inspector.hidden) showParents(key, scope);
      });
    }
  }
  /** Town › quarter › block › lot above the selected house or area; each one opens that level here. */
  function showParents(key: string, scope: 'house' | 'quarter' | 'block' | 'parcel'): void {
    const world = state.world,
      building = state.selectedBuilding?.settlement === key ? state.selectedBuilding.building.poly : undefined,
      point = scope === 'house' ? building && { x: building.reduce((sum, p) => sum + p.x, 0) / building.length, y: building.reduce((sum, p) => sum + p.y, 0) / building.length } : state.selectedSubdivision?.key === key ? state.selectedSubdivision.point : undefined;
    if (!world || !point) return;
    mountSelectionParents($('#inspector'), {
      world,
      settings: state.settings,
      key,
      current: scope,
      point,
      open: (level, at) => {
        const levelPicker = document.querySelector<HTMLSelectElement>('#inspect-target');
        if (levelPicker && levelPicker.value !== 'any') levelPicker.value = level;
        if (level === 'settlement') showInspector(key);
        else if (level !== 'house' && !actions.inspectSubdivision(level, at, key)) actions.toast('No geometry at this location. Build this stage first.');
      },
    });
  }
  function showInspector(key: string, focus = false): void {
    if (!state.world) return;
    const source = state.world.settlements?.find(s => s.key === key);
    if (!source) return;
    const s = { ...source, name: settlementDisplayName(state.world, key, state.settings) };
    if (!townUrban(state.world, key)) state.smallPlaces?.prioritize(key);
    // A selection restored after a world update keeps its draft; any other open starts from the project.
    if (!state.restoringSelection) draft = undefined;
    openInspector(key, 'settlement');
    // The town is outlined from every entry (map click, Places list, entity sheet, parents path).
    state.selectionOutline.set(townOutline(state.world, source), s.name);
    const shown = townDraft(key).settings;
    const urban = townUrban(state.world, key),
      local = shown.local[key] ?? {};
    const current = { ...shown.options, sprawl: shown.options.sprawl ?? 1, population: s.population, culture: s.culture, ...local } as Record<string, unknown>;
    if (shown.urban?.local?.[key]?.growth?.events?.some(e => e.kind === 'culture')) current.culture = s.culture;
    setHTML(
      $('#inspector'),
      `<button class="close" aria-label="Close inspector">×</button><span class="eyebrow">Local settings</span><h2>${nameHTML(s.name, s.main ? 'Main settlement' : s.key)}</h2><p class="hint">${actions.reachedPopulation(key, s.population) ? actions.populationMarkup(key, s.population) : `${numberHTML(s.population)} inhabitants`} · <span>${esc(placeTypeLabel(state.world, s.key, s.archetype))}</span></p>${populationShortfallText(actions.reachedPopulation(key, s.population), populationFormat()) ? `<p class="warning">${esc(populationShortfallText(actions.reachedPopulation(key, s.population), populationFormat()))}</p>` : ''}<div class="breadcrumbs">Territory › ${nameHTML(s.name, s.key)}</div><p class="inspect-note">The fields show the current values. Previous stages and other settlements are retained.</p><label class="label">Culture</label><select id="local-culture">${options(CULTURE_LABELS)}</select><label class="label">Population</label><input id="local-population" type="number" min="1" max="5000000" value="${current.population}"><label class="label">Sprawl</label><input id="local-sprawl" type="number" min="0.5" max="2" step="0.1" value="${current.sprawl ?? 1}"><label class="label">Fortifications</label><select id="local-walls">${options(
        [
          ['none', 'None'],
          ['single', 'Simple'],
          ['double', 'Double'],
          ['auto', 'Automatic'],
        ],
      )}</select><label class="label">Fortification style</label><select id="local-wallStyle">${options(wallStyles)}</select><button class="primary" id="build-town">${urban ? 'Rebuild this settlement' : 'Build this settlement'}</button><p class="hint" style="margin-top:8px">${urban ? `${urban.quarters.length} quarters · ${urban.parcels.length} parcels · ${townBuildingCount(urban.buildings)} buildings` : 'Site reserved · build on demand'}</p><details class="section"><summary>This settlement’s stages</summary><ol class="pipeline-list"><li>Plan & footprint<span>Population, culture and site.</span></li><li>Quarters & streets<span>Growth, layout and hierarchy.</span></li><li>Blocks & parcels<span>Land, access and occupation.</span></li><li>Buildings & houses<span>Typologies, envelopes and landmarks.</span></li></ol></details><details class="section"><summary>Full local recipe</summary><p class="hint">All exposed urban settings: growth plans, landmarks, defences and preferences. Terrain settings are global.</p><textarea id="local-json" spellcheck="false">${esc(JSON.stringify(local, null, 2))}</textarea><button id="local-apply" class="small">Apply</button><button id="local-reset" class="quiet small">Restore default settings</button></details><div id="building-inspector"></div>`,
    );
    for (const [name, helpKey] of Object.entries({ culture: 'culture', population: 'population', sprawl: 'sprawl', walls: 'walls', wallStyle: 'fortificationStyle' })) {
      const input = $<HTMLInputElement | HTMLSelectElement>(`#local-${name}`),
        caption = input.previousElementSibling!;
      caption.setAttribute('for', input.id);
      const description = document.createElement('small');
      description.hidden = true;
      description.id = `${input.id}-help`;
      setText(description, urbanParameterHelp[helpKey]);
      input.after(description);
      input.setAttribute('aria-describedby', description.id);
      for (const target of [caption, input]) {
        target.setAttribute('data-i18n-title', urbanParameterHelp[helpKey]);
        target.setAttribute('title', translate(urbanParameterHelp[helpKey]));
      }
    }
    $('#inspector .close').onclick = () => actions.closeInspector();
    const population = $<HTMLInputElement>('#local-population');
    const shownGrowth = shown.urban?.local?.[key]?.growth;
    const history = mountTownHistoryFields(population.previousElementSibling as HTMLLabelElement, population, {
      id: 'local-town',
      label: 'Population',
      origin: s.population,
      growth: shownGrowth,
      available: (state.settings.urban?.backend ?? state.settings.runtime?.backend ?? 'typescript') !== 'typescript',
    });
    const currentPopulation = document.createElement('div');
    currentPopulation.id = 'town-current-population';
    currentPopulation.textContent = translate('Current population') + ' · ' + s.population.toLocaleString(populationFormat().locale);
    history.panel.prepend(currentPopulation);
    currentPopulation.hidden = !history.enabled.checked;
    history.enabled.addEventListener('change', () => {
      currentPopulation.hidden = !history.enabled.checked;
    });
    for (const name of ['culture', 'population', 'sprawl', 'walls', 'wallStyle']) {
      const input = $<HTMLInputElement | HTMLSelectElement>(`#local-${name}`);
      if (name !== 'population') input.value = String(current[name] ?? '');
      input.onchange = () => {
        if (name === 'population' && history.enabled.checked) return;
        if (input instanceof HTMLInputElement && !input.checkValidity()) {
          input.reportValidity();
          return;
        }
        const edit = townDraft(key),
          settings = edit.settings;
        const next = { ...settings.local[key] } as Record<string, unknown>;
        if (input.value === '') delete next[name];
        else next[name] = name === 'population' || name === 'sprawl' ? Number(input.value) : input.value;
        if (name === 'population') clearTownGrowth(settings, key);
        resetUrbanChildren(settings, { kind: 'settlement', key }, name === 'culture' || name === 'population' ? 'layout.culture' : 'layout.tissue');
        edit.dropEdits = true;
        settings.local[key] = next;
        if (name === 'culture' && (settings.urban?.backend ?? settings.runtime?.backend) !== 'typescript') {
          edit.palette = undefined;
          writeUrbanControl(settings, { kind: 'settlement', key }, 'layout.culture', input.value || undefined);
        }
        state.inspectorForms.forEach(form => form.sync());
        syncPending();
      };
    }
    groupCultureSelector($<HTMLSelectElement>('#local-culture'));
    const editPlaceName = document.createElement('button');
    editPlaceName.type = 'button';
    editPlaceName.className = 'quiet small';
    editPlaceName.id = 'edit-place-name';
    setText(editPlaceName, 'Edit name and visibility');
    editPlaceName.onclick = () => {
      state.chain.selectFamily('map');
      state.labelEditor.selectPlace(key);
    };
    $('#inspector h2').after(editPlaceName);
    mountPlaceRename($('#inspector h2'), {
      key,
      getSettings: () => state.settings,
      getName: () => (state.world ? settlementDisplayName(state.world, key, state.settings) : undefined),
      changed: () => {
        void actions.redrawNames();
      },
    });
    const origin = document.createElement('section');
    $('#build-town').before(origin);
    state.inspectorForms.push(
      mountNameOriginControls(origin, 'city-name-origin', {
        getSettings: () => state.settings,
        busy: () => state.busy,
        city: key,
        getCulture: () => state.settings.local[key]?.culture ?? s.culture,
        changed: () => {
          void actions.redrawNames();
        },
      }),
    );
    const build = $<HTMLButtonElement>('#build-town');
    const historyBuild = document.createElement('button');
    historyBuild.type = 'button';
    historyBuild.className = 'primary town-history-generate';
    historyBuild.dataset.townGrow = 'history';
    setText(historyBuild, 'Generate with this history');
    history.panel.append(historyBuild);
    mountTimelineButton(history.panel, state, actions, state.world, key, s.name || translate('Settlement history'));
    const syncHistoryButton = () => {
      historyBuild.hidden = !history.enabled.checked;
    };
    history.enabled.addEventListener('change', syncHistoryButton);
    syncHistoryButton();
    // Regenerate applies the draft and the history fields together, in one run of the town.
    build.onclick = historyBuild.onclick = () => {
      if (state.busy) return;
      const next = withDraft(key);
      try {
        if (history.enabled.checked) {
          const growth = history.read();
          if (!growth) return;
          const changes = shownGrowth !== growth;
          const issue =
            (next.urban?.backend ?? next.runtime?.backend ?? 'typescript') === 'typescript'
              ? GROWTH_ENGINE_ERROR
              : urbanSeed(next, key, 'composition') !== urbanSeed(next, key, 'streets')
                ? GROWTH_STREET_SEED_ERROR
                : changes
                  ? townGrowthEditIssue(state.world, state.mods, key)
                  : undefined;
          if (issue) {
            actions.toast(translate(issue), true);
            return;
          }
          if (changes) setTownGrowth(next, key, growth);
        } else {
          if (!population.reportValidity()) return;
          if (shownGrowth) {
            clearTownGrowth(next, key);
            next.local[key] = { ...next.local[key], population: Number.isFinite(population.valueAsNumber) ? population.valueAsNumber : shownGrowth.target };
          }
        }
      } catch (e) {
        actions.toast(String(e), true);
        return;
      }
      void runTown(key, next, () => actions.generate('town', key));
    };
    const reroll = document.createElement('button');
    reroll.id = 'reroll-town';
    reroll.type = 'button';
    reroll.className = 'settlement-reroll';
    registerMessages({ 'Rebuild this settlement differently': { en: 'Rebuild this settlement differently', fr: 'Reconstruire ce lieu autrement' }, 'Reroll the whole city': { en: 'Reroll the whole city', fr: 'Relancer toute la ville' } });
    // The whole-city reroll: every stage of this town drawn again, named on the button.
    const rerollText = document.createElement('span');
    setText(rerollText, 'Reroll the whole city');
    reroll.innerHTML = '<i class="art art-dice" aria-hidden="true"></i>';
    reroll.append(rerollText);
    reroll.title = translate('Rebuild this settlement differently');
    const rebuildActions = document.createElement('div');
    rebuildActions.className = 'settlement-rebuild-actions';
    $('#build-town').before(rebuildActions);
    rebuildActions.append($('#build-town'), reroll);
    $('#build-town').classList.add('small');
    $('#build-town').textContent = '↻ ' + translate('Regenerate area');
    reroll.onclick = () => void rerollTown(key);
    const pending = document.createElement('p'),
      pendingText = document.createElement('span');
    pending.className = 'hint warning';
    pending.dataset.townPending = '';
    setText(pendingText, 'Changes pending. Regenerate to apply them to this settlement.');
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'quiet small';
    discard.dataset.discardPending = '';
    setText(discard, 'Discard pending');
    // The project was never written: the inspector opens again from it.
    discard.onclick = () => {
      draft = undefined;
      showInspector(key);
      actions.toast('Pending changes discarded.');
    };
    pending.append(pendingText, ' ', discard);
    rebuildActions.after(pending);
    function syncPending(): void {
      pending.hidden = !livePending(key);
    }
    syncPending();
    const backend = state.settings.urban?.backend ?? state.settings.runtime?.backend ?? 'typescript';
    if (backend !== 'typescript') {
      const currentCulture = $<HTMLSelectElement>('#local-culture');
      $('#local-culture-help').after(
        cultureVariantEditor(
          currentCulture,
          () => townCultureVariant(townDraft(key).settings, key, currentCulture.value),
          variant => {
            if (state.busy) return;
            const edit = townDraft(key);
            stageCultureVariant(edit.settings, key, variant);
            edit.palette = stageVariantPalette(state.settings, key, variant.palette);
            currentCulture.value = variant.base;
            $<HTMLTextAreaElement>('#local-json').value = JSON.stringify(edit.settings.local[key], null, 2);
            $<HTMLTextAreaElement>('#local-rust-json').value = JSON.stringify(edit.settings.urban?.local?.[key], null, 2);
            state.inspectorForms.forEach(form => form.sync());
            syncPending();
          },
        ),
      );
      insertHTML(
        rebuildActions,
        'afterend',
        `<div class="section"><span class="eyebrow">Proceed stage by stage</span><div class="urban-stage-buttons">${[
          ['layout', '1 · Plan & quarters'],
          ['parcels', '2 · Blocks & parcels'],
          ['programme', '3 · Programme'],
          ['buildings', '4 · Houses'],
        ]
          .map(([stage, label]) => `<button class="small" data-town-stage="${stage}">${label}</button>`)
          .join(
            '',
          )}</div><p class="hint">These are actual stopping points in the Rust engine. The map shows only the layers already built.</p></div><details class="section"><summary>Rust settings for this settlement</summary><p class="hint">Current values for this settlement. Plan, parcelling and houses each have their own configuration.</p><textarea id="local-rust-json" spellcheck="false">${esc(JSON.stringify(state.settings.urban?.local?.[key] ?? {}, null, 2))}</textarea><button id="local-rust-apply" class="small">Apply to this settlement</button></details>`,
      );
      document.querySelectorAll<HTMLButtonElement>('[data-town-stage]').forEach(button => (button.onclick = () => void runTown(key, withDraft(key), () => actions.generate('town', key, button.dataset.townStage as V2TownStage))));
      $('#local-rust-apply').onclick = () => {
        try {
          const value = JSON.parse($<HTMLTextAreaElement>('#local-rust-json').value);
          const settings = townDraft(key).settings;
          validateSettings({ ...settings, urban: { ...settings.urban, backend, local: { ...settings.urban?.local, [key]: value } } });
          ((settings.urban ??= { backend }).local ??= {})[key] = value;
          state.inspectorForms.forEach(form => form.sync());
          syncPending();
          actions.toast('Local Rust settings kept as pending changes. Choose the stage to rebuild.');
        } catch (e) {
          actions.toast(String(e), true);
        }
      };
      insertHTML(rebuildActions, 'afterend', '<div class="section" id="local-urban-controls"></div>');
      state.inspectorForms.push(
        mountUrbanControls(
          $('#local-urban-controls'),
          () => townDraft(key).settings,
          () => {
            $<HTMLTextAreaElement>('#local-rust-json').value = JSON.stringify(townDraft(key).settings.urban?.local?.[key] ?? {}, null, 2);
            syncPending();
          },
          { kind: 'settlement', key, defaults: actions.cityControlDefaults(key) },
          { hideReset: true },
        ),
      );
      state.inspectorForms.push(mountCultureScopeActions(rebuildActions, state, actions, { kind: 'settlement', key }, { culture: () => state.settings.local[key]?.culture ?? s.culture }));
      const native = nativeCityRecords(state.world)?.[key];
      insertHTML($('#local-urban-controls'), 'beforebegin', '<div class="section" id="local-programme-counts"></div>');
      state.inspectorForms.push(
        mountProgrammeCounts($('#local-programme-counts'), {
          key,
          getSettings: () => townDraft(key).settings,
          culture: () => townDraft(key).settings.local[key]?.culture ?? s.culture,
          rows: () => programmeCountRows((native?.partitions ?? []).map(partition => partition.programme)),
          changed: () => {
            $<HTMLTextAreaElement>('#local-rust-json').value = JSON.stringify(townDraft(key).settings.urban?.local?.[key] ?? {}, null, 2);
            syncPending();
          },
        }),
      );
      if (native) {
        const refusals = native.stage === 'buildings' ? (native.scene?.refusals ?? []) : [],
          warnings = native.warnings ?? [];
        insertHTML(
          $('#inspector'),
          'beforeend',
          `<details class="section" ${refusals.length || warnings.length ? 'open' : ''}><summary>Engine report · ${refusals.length} refusals</summary><p class="hint">${esc(populationText(s.population, actions.reachedPopulation(key, s.population), populationFormat()))}</p>${populationShortfallText(actions.reachedPopulation(key, s.population), populationFormat()) ? `<p class="warning">${esc(populationShortfallText(actions.reachedPopulation(key, s.population), populationFormat()))}</p>` : ''}<p class="hint">Stage: ${esc(native.stage)} · ${esc(native.backend)}. ${native.lastBuildingRequests ?? 0} house request(s) recomputed in the last run.</p>${warnings.length ? `<pre class="job-log">${esc(warnings.map(warning => translate(warning)).join('\n'))}</pre>` : '<p class="hint">No generation warnings.</p>'}${refusals
            .slice(0, 20)
            .map(refusal => {
              const id = native.sites?.find(r => r.id === refusal.id || r.parcel_id === refusal.parcel_id)?.id ?? refusal.id;
              return `<details class="section"><summary>House ${esc(id)}</summary><p class="warning">${esc(translate(refusal.message))}</p><textarea class="refusal-json" spellcheck="false">${esc(JSON.stringify(state.settings.urban?.buildings?.[`${key}/${id}`] ?? {}, null, 2))}</textarea><button class="small" data-retry-house="${esc(id)}">Retry with these settings</button><p class="hint">Enter {} to restore settlement inheritance. Recipe limits remain enforced by the engine.</p></details>`;
            })
            .join('')}</details>`,
        );
        document.querySelectorAll<HTMLButtonElement>('[data-retry-house]').forEach(
          button =>
            (button.onclick = () => {
              try {
                const value = JSON.parse(button.parentElement!.querySelector('textarea')!.value),
                  id = button.dataset.retryHouse!,
                  next = { ...state.settings, urban: { ...state.settings.urban, backend, buildings: { ...state.settings.urban?.buildings, [`${key}/${id}`]: value } } };
                validateSettings(next);
                state.settings = next;
                actions.touchRecipe();
                void actions.generate('town', key, 'buildings', undefined, undefined, undefined, false, true);
              } catch (e) {
                actions.toast(String(e), true);
              }
            }),
        );
      }
    }
    const colours = document.createElement('div');
    pending.after(colours);
    state.inspectorForms.push(mountPaletteSection(colours, state, actions, paletteTarget(state, key, 'settlement')));
    const localOverrides = state.settings.urban?.local?.[key];
    editRemovedWalls($('#inspector'), state, actions, key);
    const deletedEntries = [
      ...Object.entries(localOverrides?.layout?.overrides?.quarters ?? {})
        .filter(([, v]) => v?.deleted)
        .map(([id]) => ({ kind: 'quarter' as const, id })),
      ...Object.entries(localOverrides?.parcels?.overrides?.parcels ?? {})
        .filter(([, v]) => v?.deleted)
        .map(([id]) => ({ kind: 'parcel' as const, id })),
    ];
    mountDeletedSubdivisions($('#inspector'), getLanguage() === 'fr', deletedEntries, (kind, id) => {
      try {
        const local = { ...state.settings.urban?.local },
          scope = { ...local[key] };
        if (kind === 'quarter') {
          const quarters = { ...scope.layout?.overrides?.quarters },
            value = { ...quarters[id] };
          delete value.deleted;
          quarters[id] = value;
          scope.layout = { ...scope.layout, overrides: { ...scope.layout?.overrides, quarters } };
        } else {
          const parcels = { ...scope.parcels?.overrides?.parcels },
            value = { ...parcels[id] };
          delete value.deleted;
          parcels[id] = value;
          scope.parcels = { ...scope.parcels, overrides: { ...scope.parcels?.overrides, parcels } };
        }
        local[key] = scope;
        const next = { ...state.settings, urban: { ...state.settings.urban, backend: state.settings.urban?.backend ?? state.settings.runtime?.backend ?? ('rust' as const), local } };
        validateSettings(next);
        state.settings = next;
        actions.touchRecipe();
        const stage = state.world?.stats[`v2.urbanStage:${key}`] as V2TownStage | undefined;
        // A restored parcel stays inside the town; a restored quarter can change its outline and the countryside around it.
        void actions.generate('town', key, stage ?? (kind === 'quarter' ? 'layout' : 'parcels'), undefined, undefined, undefined, false, kind === 'parcel');
      } catch (e) {
        actions.toast(String(e), true);
      }
    });
    $('#local-apply').onclick = () => {
      try {
        const patch = JSON.parse($<HTMLTextAreaElement>('#local-json').value);
        const settings = townDraft(key).settings;
        validateSettings({ ...settings, local: { ...settings.local, [key]: patch } });
        settings.local[key] = patch;
        syncPending();
        actions.toast('Local recipe kept as pending changes. Regenerate this settlement to apply it.');
      } catch (e) {
        actions.toast(String(e), true);
      }
    };
    setText($('#local-reset'), 'Use parent settings');
    $('#local-reset').title = translate('Remove local overrides and regenerate using the parent settings.');
    rebuildActions.append($('#local-reset'));
    $('#local-reset').onclick = () => {
      if (state.busy) return;
      const next = structuredClone(state.settings);
      delete next.local[key];
      if (next.urban?.local) delete next.urban.local[key];
      if (next.urban?.buildings) for (const id of Object.keys(next.urban.buildings)) if (id.startsWith(`${key}/`)) delete next.urban.buildings[id];
      void runTown(key, next, () => actions.generate('town', key), false);
    };
    appendRemoveCustomSettlement(state, actions, rebuildActions, key);
    const metadataHost = document.createElement('div');
    $('#building-inspector').before(metadataHost);
    state.inspectorForms.push(mountTownMetadataPanel(metadataHost, state, actions, key));
    organizeInspector($('#inspector'));
    actions.appendLocalFacts($('#inspector'), key);
    // The camera goes to the place's published centre: its built core when the town stands beside its placed centre.
    const seat = s.core ?? s.center;
    if (focus) {
      // A tilted camera stays tilted over the place (a walk or a flight returns to the orbit there).
      const current = state.client.viewer.getView();
      state.client.viewer.setView({ cx: seat.x, cy: seat.y, scale: Math.min(3, Math.min($('#map').clientHeight, $('#map').clientWidth) / Math.max(600, s.radius * 3)), pitch: current.eye === undefined ? current.pitch : 1, yaw: current.yaw });
    }
  }
  return { openInspector, showInspector, rerollTown, editWall: (town: string, index: number) => editWall(state, actions, town, index) };
}
