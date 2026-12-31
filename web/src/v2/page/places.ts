import { ultraTown } from '../../render/ultraPilot';
/**
 * The Places panel: the list of settlements and isolated buildings, the city selection that targets runs, population
 * and warning texts, local facts cards, and `updateWorld`, which resyncs every control after the displayed world changes.
 */
import type { PageActions, PageState } from './contract';
import { setHTML, insertHTML, setText, setDynamicText, translate, numberLocale, nameHTML, numberHTML, registerMessages } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import { localFactsHtml, type LocalFactsInput } from '../localFacts';
import { activitySitesOf } from '../activitySites';
import { isolatedPlacesOf } from '../isolatedPlaces';
import { activityKindLabel, activityResourceLabel, activitySiteLabel, urbanCultureLabel } from '../urbanLabelNames';
import { DEMOGRAPHIC_CLASSES, demographicClass } from '../../../../rust/bridge/settlementDemography';
import { nativeCityRecords, townReachedPopulation } from '../nativeProducts';
import { mountTimelineButton } from './townTimeline';
import { SETTLEMENT_VARIANTS, type SettlementVariant } from '../../../../rust/bridge/urbanConfig';
import { urbanChoiceNames } from '../urbanControlSchema';
import { populationText, populationShortfallText } from '../../render/cityPopulation';
import { emptyTownWarningKeys, isNeighbourWarning, nameNeighbourWarning } from '../townNeighbours';
import { buildingAt, townUrban, sameBody } from '../edits';
import { TownFirstDisplay } from '../townFirstDisplay';
import type { StageFamily } from '../stageRegistry';
import { $, esc } from './dom';
import { dropHousePreview } from './housePreview';
import { shapeToolsOf } from './shapeTools';

registerMessages({
  'Generate all cities': { en: 'Generate all cities', fr: 'Générer toutes les villes' },
  'Generate the selected city': { en: 'Generate the selected city', fr: 'Générer la ville sélectionnée' },
  'Generate the {count} selected cities': { en: 'Generate the {count} selected cities', fr: 'Générer les {count} villes sélectionnées' },
});

/** Number formatting of the population texts, in the current language. */
export const populationFormat = () => ({ t: translate, locale: numberLocale() });

/** A specialised place keeps its generated identity in the Places panel. */
export function placeTypeLabel(world: PageState['world'], key: string, site: string): string {
  const form = nativeCityRecords(world)?.[key]?.layouts[0]?.config?.settlementForm;
  if (SETTLEMENT_VARIANTS.includes(form as SettlementVariant) && form) return translate(urbanChoiceNames[form][0]);
  return site;
}

/** Order of the Places list groups: the identity the placement gave each place, largest first. */
const classRank = (cls: string): number => DEMOGRAPHIC_CLASSES.findIndex(c => c.id === cls);

export function createPlacesActions(state: PageState, actions: PageActions) {
  const placeName = (key: string): string => (state.world && settlementDisplayName(state.world, key, state.settings)) || key;
  const firstDisplay = new TownFirstDisplay();
  let waitingForDisplay = false;
  const syncFirstDisplay = (): void => {
    document.querySelectorAll<HTMLElement>('[data-town-render-loading]').forEach(spinner => {
      const pending = firstDisplay.pending(state.world, spinner.dataset.townRenderLoading!);
      spinner.hidden = !pending;
      spinner.setAttribute('aria-busy', String(pending));
    });
  };
  /** Generation can finish before the first exact town paint. Await the displayed request, including its Canvas,
   * while keeping the rest of the app usable. A newer world replaces the wait without clearing its own spinner. */
  const waitForFirstDisplay = async (): Promise<void> => {
    if (waitingForDisplay) return;
    waitingForDisplay = true;
    try {
      while (state.world && state.world.settlements?.some(town => firstDisplay.pending(state.world, town.key))) {
        const world = state.world;
        await state.client.displaySettled();
        if (world !== state.world) continue;
        firstDisplay.notePresented(world);
        syncFirstDisplay();
      }
    } catch (error) {
      actions.reportAppearanceError(error);
    } finally {
      waitingForDisplay = false;
    }
  };

  function cityTargets(): string[] | undefined {
    return state.cityScope === 'all' ? undefined : [...state.selectedCities];
  }

  /** The Cities run, named after the one scope choice of the Cities tab: all cities or the selected one(s). */
  function cityRunLabel(): string {
    const count = state.selectedCities.size;
    if (state.cityScope === 'all') return translate('Generate all cities');
    return count === 1 ? translate('Generate the selected city') : translate('Generate the {count} selected cities').replace('{count}', String(count));
  }

  function syncCitySelection(): void {
    // A local edit leaves these panels alone until it ends (setBusy), and they are read once.
    if (state.busy && $('#app').dataset.work === 'edit') return;
    const valid = new Set(state.world?.settlements?.map(place => place.key) ?? []);
    for (const key of state.selectedCities) if (!valid.has(key)) state.selectedCities.delete(key);
    if (state.cityScope === 'selection' && !state.selectedCities.size) state.cityScope = 'all';
    document.querySelectorAll<HTMLInputElement>('[data-city-select]').forEach(input => {
      input.checked = state.cityScope === 'selection' && state.selectedCities.has(input.dataset.citySelect!);
      input.disabled = state.busy;
    });
    $<HTMLButtonElement>('#towns-only').disabled = state.busy || !valid.size || (state.cityScope === 'selection' && !state.selectedCities.size);
    $('#cities-select-all').setAttribute('aria-pressed', String(state.cityScope === 'all'));
    setDynamicText($('#cities-selected-count'), () => translate('{count} selected').replace('{count}', String(state.cityScope === 'all' ? valid.size : state.selectedCities.size)));
    setDynamicText($('#towns-only'), cityRunLabel);
    if (state.chain.family() === 'cities') setDynamicText($('#generate-label'), cityRunLabel);
    state.urbanControls.sync();
    state.chain.sync();
  }

  /** Population reached by a built town (undefined before its houses exist: the target stays displayed). */
  function reachedPopulation(key: string, target: number) {
    return townReachedPopulation(state.world ?? undefined, key, target);
  }

  /** The engine's warnings about neighbouring towns, with site keys. */
  function neighbourWarnings(key: string): string[] {
    const native = nativeCityRecords(state.world ?? undefined)?.[key];
    // The layout keeps the engine's text (site keys); the snapshot's copy may already carry other names.
    const raw = (native?.layouts ?? []).flatMap(layout => layout.warnings ?? []);
    return [...new Set(raw.length ? raw : (native?.warnings ?? []))].filter(isNeighbourWarning);
  }

  /** A place with no room is listed as absorbed by the neighbours that claim the land. */
  function absorbedBy(key: string): string | undefined {
    const empty = actions.neighbourWarnings(key).map(emptyTownWarningKeys).find(Boolean);
    return empty?.map(placeName).join(', ');
  }

  /** The Places list ⚠: the capacity shortfall, else the neighbours' warnings (a place they leave short or empty). */
  function placeWarningText(key: string, target: number): string {
    const reached = actions.reachedPopulation(key, target);
    if (reached?.shortfallHouseholds) return populationShortfallText(reached, populationFormat());
    return actions
      .neighbourWarnings(key)
      .map(w => translate(nameNeighbourWarning(w, placeName)))
      .join('\n');
  }

  function populationMarkup(key: string, target: number): string {
    const absorbed = actions.absorbedBy(key);
    if (absorbed) return esc(translate('Absorbed by {name}').replace('{name}', absorbed));
    const reached = actions.reachedPopulation(key, target);
    return reached ? esc(populationText(target, reached, populationFormat())) : `${numberHTML(target)} hab.`;
  }

  function cityStageLabel(key: string): string {
    if (!state.world || !townUrban(state.world, key)) return 'Placed · no urban plan';
    const stage = state.world.stats[`v2.urbanStage:${key}`];
    return stage === 'layout' ? 'Stage: roads & quarters' : stage === 'parcels' ? 'Stage: parcels' : stage === 'programme' ? 'Stage: programme' : 'Stage: houses';
  }

  function syncPlacesPanel(family: StageFamily = state.chain.family()): void {
    document.body.dataset.workbenchFamily = family;
    $('#places-panel').hidden = !['settlements', 'cities'].includes(family);
  }

  function disposeInspectorForms(): void {
    state.inspectorForms.forEach(form => form.dispose());
    state.inspectorForms = [];
  }

  /** Closes the inspector and drops its selection (forms, house or area, outline): the one way every entry closes it. */
  function closeInspector(): void {
    disposeInspectorForms();
    $('#inspector').hidden = true;
    state.selectedBuilding = null;
    dropHousePreview();
    state.selectedSubdivision = undefined;
    state.selectionOutline.set();
    shapeToolsOf(state)?.select();
  }

  /** The open selection, found again on the new world (a run, an undo, a rename): same town, same level, same place,
   * without changing the tab or the tool. False when it no longer exists: the caller closes the inspector. */
  function reopenSelection(): boolean {
    const world = state.world,
      inspector = $('#inspector'),
      key = state.selectedTown,
      scope = inspector.dataset.scope;
    if (inspector.hidden || !world || !key || !world.settlements?.some(place => place.key === key)) return false;
    const area = state.selectedSubdivision,
      house = state.selectedBuilding;
    state.restoringSelection = true;
    try {
      if (scope === 'settlement') {
        actions.showInspector(key);
        return true;
      }
      if (area && area.key === key && scope === area.kind) return actions.inspectSubdivision(area.kind, area.point, key, area.id) || actions.inspectSubdivision(area.kind, area.point, key);
      if (house && house.settlement === key && scope === 'house') {
        const ring = house.building.poly,
          id = (house.building as { nativeId?: string }).nativeId,
          buildings = townUrban(world, key)?.buildings ?? [],
          // The house itself, wherever it now stands; without an identity, what stands there.
          index = id ? sameBody(buildings, house.building, building => (building as { nativeId?: string }).nativeId === id) : -1,
          hit = index >= 0 ? { settlement: key, index, building: buildings[index] } : buildingAt(world, { x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length, y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length });
        if (hit?.settlement !== key) return false;
        actions.showBuilding(hit);
        return true;
      }
      return false;
    } catch (error) {
      actions.reportAppearanceError(error);
      return false;
    } finally {
      state.restoringSelection = false;
    }
  }

  /** `keepInspector`: a background place arrived; the user's open inspector stays as it is. */
  function updateWorld(keepInspector = false): void {
    if (ultraTown && new URLSearchParams(location.search).get('villeUltra') === '1') void import('./ultraTour').then(({ mountUltraTour }) => mountUltraTour(state, actions));
    const world = state.world;
    $('#preview-close').hidden = !state.previewBase || !world?.stats['v2.previewStage'];
    $('#map-attribution').hidden = !world?.stats['osm.attribution'];
    state.labelEditor.sync();
    state.riverEditor.sync();
    state.roadEditor.sync();
    state.contourEditor.sync();
    state.wallShapeEditor.sync();
    state.townMover.sync();
    state.editingTools.sync();
    state.mapControls.sync();
    if (!keepInspector) actions.disposeInspectorForms();
    // During an edit, setBusy reads them again when it ends.
    if (!keepInspector || !state.busy) {
      state.regionControls.sync();
      state.terrainControls.sync();
    }
    const towns =
      world?.settlements?.map(place => ({
        ...place,
        // Placement identity stays intact. A built local population can have
        // outgrown the regional group the place was originally filed under.
        cls: state.settings.local[place.key]?.population === place.population ? demographicClass(place.population) : place.cls,
        name: settlementDisplayName(world, place.key, state.settings),
      })) ?? [];
    setText($('#map-metrics'), world ? `${world.terrain.rivers.length} watercourses\n${towns.length} settlements` : '');
    setText($('#towns-count'), String(towns.length));
    setHTML(
      $('#settlement-list'),
      towns.length
        ? [...towns]
            .sort((a, b) => classRank(b.cls) - classRank(a.cls) || b.population - a.population)
            .map(
              (s, index, list) =>
                `${index === 0 || list[index - 1].cls !== s.cls ? `<h3 class="settlement-group">${esc(translate(s.cls))}</h3>` : ''}<div class="settlement-choice"><input type="checkbox" data-city-select="${esc(s.key)}" aria-label="${esc(translate('Select {name} for generation').replace('{name}', s.name ?? s.key))}" ${state.selectedCities.has(s.key) ? 'checked' : ''}><button class="settlement-item" data-town="${esc(s.key)}" aria-pressed="${state.selectedTown === s.key}"><span class="settlement-dot ${(s.main ? state.world?.urban : s.urban) ? 'ready' : ''}"></span><span class="grow"><span class="settlement-name"><strong>${nameHTML(s.name, s.main ? 'Main settlement' : s.key)}</strong><span class="view-loading town-render-loading" data-town-render-loading="${esc(s.key)}" role="status" aria-busy="${firstDisplay.pending(state.world, s.key)}" aria-label="Loading textures and view…" title="Loading textures and view…"${firstDisplay.pending(state.world, s.key) ? '' : ' hidden'}></span>${((warning: string) => (warning ? `<span class="settlement-warning" role="img" title="${esc(warning)}" aria-label="${esc(warning)}">⚠</span>` : ''))(actions.placeWarningText(s.key, s.population))}</span><small>${actions.populationMarkup(s.key, s.population)} · <span>${esc(placeTypeLabel(state.world, s.key, s.archetype))}</span></small><small class="settlement-stage">${actions.cityStageLabel(s.key)}</small></span><span class="count-badge">${(s.main ? state.world?.urban : s.urban) ? '↗' : '＋'}</span></button></div>`,
            )
            .join('')
        : '<p class="hint">Create settlement sites to select a place.</p>',
    );
    const activities = activitySitesOf(state.world);
    if (activities.length)
      insertHTML(
        $('#settlement-list'),
        'beforeend',
        `<h3 class="settlement-group">Isolated buildings · ${activities.length}</h3>${[...activities]
          .sort((a, b) => b.buildings.length - a.buildings.length)
          .map(site => `<button class="activity-place" data-activity="${esc(site.id)}"><strong>${esc(translate(activitySiteLabel(site.template)))}</strong><small>${esc(translate(activityKindLabel(site.kind)))} · ${site.buildings.length}</small></button>`)
          .join('')}`,
      );
    // Inhabited farms outside every listed place (land use): listed as farmsteads and hamlets of their nearest place.
    const isolated = isolatedPlacesOf(state.world);
    if (isolated.length)
      insertHTML(
        $('#settlement-list'),
        'beforeend',
        `<h3 class="settlement-group">${esc(translate('Isolated farmsteads'))} · ${isolated.length}</h3>${isolated
          .map(
            place =>
              `<button class="activity-place" data-isolated="${esc(place.key)}"><strong>${esc(translate(place.category === 'hamlet' ? 'Farm hamlet' : 'Isolated farmstead'))}</strong><small>${esc(translate('{farms} households').replace('{farms}', String(place.farms)))}${place.near ? ` · ${esc(translate('near {place}').replace('{place}', settlementDisplayName(state.world!, place.near, state.settings) ?? place.near))}` : ''}${place.connected ? '' : ` · ${esc(translate('no track'))}`}</small></button>`,
          )
          .join('')}`,
      );
    document.querySelectorAll<HTMLButtonElement>('[data-isolated]').forEach(
      button =>
        (button.onclick = () => {
          const place = isolated.find(place => place.key === button.dataset.isolated);
          if (!place) return;
          state.client.viewer.setView({ cx: place.center.x, cy: place.center.y, scale: 2 });
          if (place.near) actions.showInspector(place.near);
        }),
    );
    document.querySelectorAll<HTMLButtonElement>('[data-activity]').forEach(
      button =>
        (button.onclick = () => {
          const site = activities.find(site => site.id === button.dataset.activity);
          if (!site) return;
          state.client.viewer.setView({ cx: site.x, cy: site.y, scale: 2 });
          actions.showInspector(site.parent);
          const resource = activityResourceLabel(site.resource);
          setHTML(
            $('#building-inspector'),
            `<div class="edit-building"><h3>${esc(translate(activitySiteLabel(site.template)))}</h3><p>${esc(translate(activityKindLabel(site.kind)))} · ${site.buildings.length} buildings · ${site.residents} inhabitants</p><p class="hint">${resource ? `<span>${esc(resource)}</span> · ` : ''}<span>${esc(urbanCultureLabel(site.culture))}</span></p></div>`,
          );
        }),
    );
    document.querySelectorAll<HTMLButtonElement>('[data-town]').forEach(b => {
      // The name opens the place in the inspector; the ticked generation scope stays as it is.
      const key = b.dataset.town!;
      b.onclick = () => actions.showInspector(key, true);
      if (world && nativeCityRecords(world)?.[key]?.growthSource) {
        mountTimelineButton(b.parentElement!, state, actions, world, key, settlementDisplayName(world, key, state.settings) || translate('Settlement history'));
      }
    });
    // The boxes are the generation scope only: each one adds or removes its place, the inspector stays on its selection.
    document.querySelectorAll<HTMLInputElement>('[data-city-select]').forEach(
      input =>
        (input.onchange = () => {
          const key = input.dataset.citySelect!;
          if (state.cityScope === 'all') state.selectedCities.clear();
          if (input.checked) {
            state.selectedCities.add(key);
            state.smallPlaces?.prioritize(key);
          } else state.selectedCities.delete(key);
          state.cityScope = 'selection';
          actions.syncCitySelection();
        }),
    );
    if (!keepInspector && !reopenSelection()) closeInspector();
    actions.syncPlacesPanel();
    actions.syncCitySelection();
    actions.syncLocalFacts();
    actions.refreshEntitySheet();
    state.historyDock?.sync();
    state.cityCodeSharing?.worldUpdated();
    syncFirstDisplay();
    void waitForFirstDisplay();
  }

  function syncLocalFacts(): void {
    if (!state.world) return;
    document.querySelectorAll<HTMLElement>('[data-local-facts]').forEach(card => {
      const key = card.dataset.localFacts!,
        settlement = state.world!.settlements?.find(place => place.key === key);
      if (!settlement) return;
      const kind = card.dataset.factsKind as NonNullable<LocalFactsInput['selection']>['kind'] | undefined;
      setHTML(card, localFactsHtml({ settlement, urban: townUrban(state.world!, key), native: nativeCityRecords(state.world!)?.[key], selection: kind ? { kind, index: Number(card.dataset.factsIndex) } : undefined }));
    });
  }

  function appendLocalFacts(host: HTMLElement, key: string, selection?: LocalFactsInput['selection']): void {
    const card = document.createElement('section');
    card.className = 'local-facts';
    card.dataset.localFacts = key;
    if (selection) {
      card.dataset.factsKind = selection.kind;
      card.dataset.factsIndex = String(selection.index);
    }
    host.append(card);
    actions.syncLocalFacts();
  }
  return { cityTargets, syncCitySelection, reachedPopulation, neighbourWarnings, absorbedBy, placeWarningText, populationMarkup, cityStageLabel, syncPlacesPanel, disposeInspectorForms, closeInspector, updateWorld, syncLocalFacts, appendLocalFacts };
}

/** The selection buttons and the collapse toggle of the Places panel. */
export function mountPlaces(state: PageState, actions: PageActions): void {
  // The generation scope only: the inspected selection stays open.
  $('#cities-select-all').onclick = () => {
    state.selectedCities.clear();
    state.cityScope = 'all';
    actions.syncCitySelection();
  };

  $('#cities-select-none').onclick = () => {
    state.selectedCities.clear();
    state.cityScope = 'selection';
    actions.syncCitySelection();
  };

  $('#places-collapse').onclick = () => {
    const panel = $('#places-panel'),
      collapsed = panel.dataset.collapsed !== 'true';
    panel.dataset.collapsed = String(collapsed);
    $('#places-collapse').setAttribute('aria-expanded', String(!collapsed));
    setText($('#places-collapse'), collapsed ? '+' : '–');
  };
}
