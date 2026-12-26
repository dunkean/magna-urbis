import { cityPaletteLook } from '../render/style/cityPalette';
import type { V2Settings } from './contracts';
import type { World } from '../gen/types';
import { CULTURE_GROUPS, cultureGroup, installCultureBrowser } from './cultureBrowser';
import { advancedPanel } from './advancedPanel';
import { advancedPanelShown, mountRenderPassControls } from './renderPassControls';
import { mountSectionIndex } from './sectionIndex';
import { editorButtonIcon } from './editorIcons';
import { mountSettlementPopulationPanel } from './settlementPopulationPanel';
import { automaticCulture, cultureEnvironment, plausibleCultures, randomCulture } from './environmentCultures';
import { contributorCultureBase } from '../gen/contributorCultures';
import { bindTree, registerMessages, setText, translate, onLanguageChange } from './i18n';
import { currentComposition, writeAppearanceControl } from './renderControls';
import { mountQualityControl } from './page/qualityControl';
import { mountStyleStudio } from './page/styleStudio';
import { mountStyleDefinition, styleDefinitionButton } from './page/styleDefinition';
import type { View } from '../render/view';
import { icon } from './page/dom';
import './workbenchLayout.css';

registerMessages({
  'In addition to the main settlement': { en: 'In addition to the main settlement', fr: 'En plus du lieu principal' },
  'Select on map': { en: 'Select on map', fr: 'Sélection' },
  Editor: { en: 'Editor', fr: 'Éditeur' },
  'Global density': { en: 'Global density', fr: 'Densité globale' },
  'Follow the environment': { en: 'Follow the environment', fr: 'Suivre le milieu naturel' },
  'Random culture suited to this environment': { en: 'Random culture suited to this environment', fr: 'Culture aléatoire adaptée à ce milieu' },
  'Random pre-modern culture': { en: 'Random pre-modern culture', fr: 'Culture pré-moderne aléatoire' },
  'City rendering': { en: 'City rendering', fr: 'Rendu des villes' },
  Footprints: { en: 'Footprints', fr: 'Empreintes' },
  Simple: { en: 'Simple', fr: 'Simple' },
  Complex: { en: 'Complex', fr: 'Complexe' },
  'Black and white': { en: 'Black and white', fr: 'Noir et blanc' },
  Coloured: { en: 'Coloured', fr: 'Coloré' },
  Textured: { en: 'Textured', fr: 'Texturé' },
  'Town layers': { en: 'Town layers', fr: 'Couches de la ville' },
  'Advanced style options': { en: 'Advanced style options', fr: 'Options avancées du style' },
  'View options of this style': { en: 'View options of this style', fr: 'Options d’affichage de ce style' },
});

onLanguageChange(() => document.querySelectorAll<HTMLOptGroupElement>('optgroup[data-culture-group]').forEach(group => (group.label = translate(group.dataset.cultureGroup!))));

export function groupCultureSelector(select: HTMLSelectElement): void {
  const selected = select.value,
    groups = new Map<string, HTMLOptGroupElement>(),
    ungrouped: HTMLOptionElement[] = [];
  for (const option of Array.from(select.options)) {
    const group = cultureGroup(option.value);
    if (!group) {
      ungrouped.push(option);
      continue;
    }
    if (!groups.has(group)) {
      const node = document.createElement('optgroup');
      node.dataset.cultureGroup = group;
      node.label = translate(group);
      groups.set(group, node);
    }
    groups.get(group)!.append(option);
  }
  select.replaceChildren(...ungrouped, ...CULTURE_GROUPS.flatMap(group => groups.get(group) ?? []));
  select.value = selected;
}

export function mountWorkbenchLayout(api: { getSettings(): V2Settings; getWorld(): World | undefined; view(): View | undefined; changed(): void; onLabels?(): void; appearance(): void; syncForms(): void; toast(message: string, error?: boolean): void }) {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const settlements = $('#family-settlements'),
    cities = $('#family-cities'),
    editor = $('#family-map');
  const general = settlements.querySelector<HTMLElement>('.family-general')!;
  settlements.querySelectorAll<HTMLElement>('[data-field-path^="placement.counts."],[data-control="main:population"]').forEach(node => node.remove());
  const culture = $<HTMLSelectElement>('[data-option="culture"]');
  groupCultureSelector(culture);
  const allCultureOptions = Array.from(culture.options);
  let cultureChoices = '';
  const cultureHost = culture.closest<HTMLElement>('[data-control]')!;
  cultureHost.classList.add('culture-picker');
  const automatic = document.createElement('label');
  automatic.className = 'checkline';
  const auto = document.createElement('input');
  auto.type = 'checkbox';
  auto.id = 'culture-environment';
  const autoText = document.createElement('span');
  setText(autoText, 'Follow the environment');
  automatic.append(auto, autoText);
  const cultureActions = document.createElement('div');
  cultureActions.className = 'culture-actions';
  const dice = document.createElement('button');
  dice.type = 'button';
  dice.id = 'culture-random';
  const diceIcon = document.createElement('i');
  diceIcon.className = 'art art-dice';
  diceIcon.setAttribute('aria-hidden', 'true');
  dice.append(diceIcon);
  cultureActions.append(automatic, dice);
  cultureHost.append(cultureActions);
  general.prepend(cultureHost);
  const demographics = mountSettlementPopulationPanel(general, api);
  const farmingIntensity = settlements.querySelector<HTMLElement>('[data-field-path="farmingIntensity"]');
  if (farmingIntensity) general.append(farmingIntensity);
  // Keep the roads stage's composite request control visible in the Settlements sidebar.
  const exitsPanel = settlements.querySelector<HTMLElement>('#row-settle-roads .regional-exits');
  if (exitsPanel) general.append(exitsPanel);
  const previousEnvironments = new WeakMap<V2Settings, string>();
  // The existing option binding writes the chosen culture before this listener runs.
  culture.addEventListener('change', () => followEnvironment(false));
  const followEnvironment = (enabled: boolean) => {
    const s = api.getSettings();
    s.region ??= {};
    s.region.demography ??= {};
    s.region.demography.followCulture = enabled;
    sync(true);
    api.changed();
    api.syncForms();
  };
  auto.onchange = () => followEnvironment(auto.checked);
  installCultureBrowser(document.body, { source: culture, get: () => auto.checked, set: followEnvironment });
  function rollCulture(avoidCurrent = false): void {
    const s = api.getSettings(),
      autoCulture = s.region?.demography?.followCulture ?? true;
    s.options.culture = randomCulture(s, autoCulture, Math.random, avoidCurrent ? s.options.culture : undefined);
    sync();
    api.syncForms();
    api.changed();
  }
  dice.onclick = () => rollCulture(true);

  for (const family of [settlements, cities]) {
    const advanced = advancedPanel(family, 'Advanced');
    const primary = family.querySelector<HTMLElement>('.family-general')!;
    for (const row of Array.from(family.querySelectorAll<HTMLElement>('.stage-row'))) {
      const body = row.querySelector<HTMLElement>(':scope > .stage-body');
      if (!body) continue;
      // Only the main generation fields stay in the sidebar; all stage actions live in Advanced.
      for (const main of Array.from(body.querySelectorAll<HTMLElement>('.urban-primary'))) {
        if (main.children.length) {
          const group = document.createElement('section');
          group.className = 'generation-primary-group';
          const title = document.createElement('h4');
          title.textContent = row.querySelector('.stage-title')?.textContent ?? '';
          group.append(title, main);
          primary.append(group);
        }
      }
      for (const nested of Array.from(body.querySelectorAll<HTMLElement>('.workbench-advanced'))) {
        const parent = nested.parentElement!;
        parent.querySelector(':scope > .advanced-open')?.remove();
        parent.append(...Array.from(nested.querySelector('.advanced-grid')!.children));
        nested.remove();
      }
      body.hidden = false;
      advanced.grid.append(row);
      const toggle = row.querySelector<HTMLButtonElement>('.stage-title');
      if (toggle) {
        toggle.setAttribute('aria-expanded', 'true');
        toggle.onclick = () => {
          body.hidden = false;
        };
      }
    }
    family.querySelector('.chain-spine')?.remove();
    family.querySelector('.family-head')?.remove();
    // One page: stage cards flow down columns in chain order, all open; the header index jumps to a stage.
    advanced.grid.classList.add('stage-columns');
    const header = advanced.panel.querySelector<HTMLElement>(':scope > header')!;
    const index = mountSectionIndex(
      advanced.panel,
      () => Array.from(advanced.grid.querySelectorAll<HTMLElement>(':scope > .stage-row')).map(section => ({ section, heading: section.querySelector<HTMLElement>('.stage-name')! })),
      () => header.offsetHeight,
    );
    header.append(index.nav);
    advanced.panel.addEventListener('toggle', index.sync);
  }
  // The Cities tab keeps its one scope choice (All cities / Selected city); the place itself is picked in the list on the right.
  cities.querySelector('.family-place')?.remove();
  // Editing tools and contextual inspectors share the left column; Add settlement leads it, usable before any placement.
  const moveTools = document.createElement('div');
  moveTools.className = 'settlement-position-tools';
  general.prepend(moveTools);
  for (const id of ['add-settlement', 'move-towns', 'town-positions-apply', 'town-positions-cancel']) moveTools.append($('#' + id));
  const countLegacy = $('#town-count').closest<HTMLElement>('[data-control]');
  countLegacy?.remove();
  const selection = $('.inspector-mode');
  for (const node of Array.from(selection.childNodes)) if (node.nodeType === Node.TEXT_NODE) node.textContent = '';
  const places = $('#places-panel');
  $('.map-area').append(places);
  places.querySelector('header')!.after(selection);
  editor.querySelector('.family-head')!.after($('#header-menu'), $('#editor-dock'));
  const namesIntro = document.createElement('p');
  namesIntro.className = 'hint editor-names-intro';
  registerMessages({ 'Browse all names to rename them or choose which ones appear on the map.': { en: 'Browse all names to rename them or choose which ones appear on the map.', fr: 'Parcourez tous les toponymes pour les renommer et choisir ceux à afficher sur la carte.' } });
  setText(namesIntro, 'Browse all names to rename them or choose which ones appear on the map.');
  $('#header-menu').after(namesIntro);
  editorButtonIcon($<HTMLButtonElement>('#edit-navigate'), 'display-2d');
  editorButtonIcon($<HTMLButtonElement>('#labels-open'), 'display-labels');
  editorButtonIcon($<HTMLButtonElement>('#edit-done'), 'display-2d', '✓');
  // The inspector has one home, the Editor's selection section (editingTools.ts): the Cities tab only sets the generation scope.

  editor.querySelector('.family-run')?.remove();
  // The style's advanced options, behind the gear beside the style menu: always on screen, in 2D and tilted (it once sat
  // at the far end of the scrolling toolbar and was hidden while tilted, so it went missing).
  const mapAdvanced = advancedPanel($('.view-strip'), 'Advanced style options');
  mapAdvanced.button.id = 'map-advanced-open';
  mapAdvanced.button.classList.add('style-advanced-open');
  mapAdvanced.button.innerHTML = icon('settings-gear', 16);
  mapAdvanced.button.title = 'Advanced style options';
  mapAdvanced.button.setAttribute('aria-label', 'Advanced style options');
  $('#map-style').after(mapAdvanced.button);
  // View options of the style, saved with it (renderControls.ts choosePreset keeps each preset's changes): contours,
  // text and the town plan layers moved here from the toolbar.
  const viewCard = document.createElement('section');
  viewCard.className = 'advanced-card style-view-options';
  const viewTitle = document.createElement('h3');
  setText(viewTitle, 'View options of this style');
  viewCard.append(viewTitle);
  for (const row of Array.from(editor.querySelectorAll<HTMLElement>('.stage-row'))) {
    const quick = row.querySelector<HTMLElement>('.stage-quick');
    if (quick) {
      for (const field of Array.from(quick.querySelectorAll<HTMLElement>('.parameter-field'))) {
        const path = field.querySelector<HTMLElement>('[data-setting-path]')?.dataset.settingPath;
        if (['appearance.composition.ground.contours', 'appearance.composition.text.visible'].includes(path ?? '')) viewCard.append(field);
        else row.querySelector('.stage-body')!.prepend(field);
      }
      quick.remove();
    }
    mapAdvanced.grid.append(row);
  }
  // Town layers: roads and houses stay in the toolbar; quarters, blocks and parcels are view options of the style.
  const fieldAt = (path: string) => $<HTMLElement>(`[data-setting-path="appearance.composition.${path}"]`).closest<HTMLElement>('.parameter-field')!;
  const townLayers = document.createElement('div');
  townLayers.className = 'town-layers';
  townLayers.setAttribute('role', 'group');
  townLayers.dataset.i18nAriaLabel = 'Town layers';
  townLayers.setAttribute('aria-label', translate('Town layers'));
  townLayers.append(...['networks.roads.visible', 'buildings.visible'].map(fieldAt));
  viewCard.append(...['buildings.districts', 'buildings.blocks', 'buildings.parcels'].map(fieldAt));
  // Quality replaces the building detail box: one control for the Light display and the 3D objects' detail.
  const quality = mountQualityControl();
  const sharedBuildings = document.createElement('div');
  sharedBuildings.className = 'stage-quick';
  sharedBuildings.append(townLayers, quality.element);
  $('.view-strip').append(sharedBuildings);
  const studio = mountStyleStudio({ getSettings: api.getSettings, getWorld: api.getWorld, appearance: api.appearance, toast: api.toast, isOpen: () => advancedPanelShown(mapAdvanced.panel) });
  // A closed panel skips its syncs (they resolve the appearance): it catches up when it opens. The new interface shows
  // the panel without its popover, and sends the same event (beta/settings.ts).
  mapAdvanced.panel.addEventListener('toggle', () => studio.sync());
  // The layer order and 2D/3D transition rules of the style on screen, read from the renderer (style/definition.ts);
  // the "Layers" button beside the gear opens the panel at that card.
  const definition = mountStyleDefinition({ getSettings: api.getSettings, getWorld: api.getWorld, view: api.view, toast: api.toast, isOpen: () => advancedPanelShown(mapAdvanced.panel) });
  mapAdvanced.panel.addEventListener('toggle', () => definition.sync());
  mapAdvanced.button.after(
    styleDefinitionButton(() => {
      if (!mapAdvanced.panel.matches(':popover-open')) mapAdvanced.panel.showPopover();
      definition.sync();
      // Below the panel's sticky header (its title and section index), as the index itself scrolls.
      const panel = mapAdvanced.panel,
        header = panel.querySelector<HTMLElement>(':scope > header');
      panel.scrollTo({ top: Math.max(0, definition.card.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - (header?.offsetHeight ?? 0) - 8) });
    }),
  );
  // The diagnostic overlays join the Satellite data channels in one Dataviz card.
  const diagnostics = mapAdvanced.grid.querySelector<HTMLElement>('.stage-render-section[data-render-section="diagnostics"]');
  if (diagnostics) studio.dataviz.append(diagnostics);
  const texture = $<HTMLElement>('[data-setting-path="appearance.textured"]').closest<HTMLElement>('.parameter-field')!;
  mapAdvanced.grid.prepend(texture);
  const display = document.createElement('div');
  display.className = 'city-display-options';
  const specs = [
    ['Footprints', 'footprints'],
    ['Simple', 'simple-volumes'],
    ['Complex', 'detailed-volumes'],
    ['Black and white', 'ink', 'ink'],
    ['Coloured', 'color', 'atlas'],
    ['Textured', 'texture', 'atlas'],
  ];
  specs.forEach(([label, value, palette], i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.dataset.cityDisplay = value;
    const image = document.createElement('i');
    image.className = 'city-display-icon';
    image.style.backgroundPosition = `${i * 20}% center`;
    button.append(image);
    button.onclick = () => {
      const s = api.getSettings();
      if (i < 3) writeAppearanceControl(s, 'appearance.composition.buildings.look', value);
      else {
        writeAppearanceControl(s, 'appearance.textured', value === 'texture');
        writeAppearanceControl(s, 'appearance.city.palette', palette);
      }
      api.appearance();
      sync();
    };
    display.append(button);
  });
  const cityRendering = document.createElement('section');
  cityRendering.className = 'advanced-card city-rendering-settings';
  const cityRenderingTitle = document.createElement('h3');
  setText(cityRenderingTitle, 'City rendering');
  cityRendering.append(cityRenderingTitle, display);
  mapAdvanced.grid.prepend(cityRendering);
  mapAdvanced.grid.prepend(...studio.cards, viewCard, definition.card, studio.dataviz);
  const editorTab = $('#family-tab-map .chain-family-label');
  setText(editorTab, 'Editor');
  setText($('#family-map h3'), 'Editor');
  const strip = $('.view-strip'),
    toolbar = document.createElement('div');
  toolbar.className = 'toolbar-row';
  toolbar.append($('.style-control'), $('#scene-controls'));
  for (const child of Array.from(strip.children)) if (child !== mapAdvanced.panel) toolbar.append(child);
  // The bar of the tilted map, mounted beside the 3D button, ends the row.
  const world = toolbar.querySelector('#world-bar');
  if (world) toolbar.append(world);
  // The PNG of the current view stays available without widening the single settings row (the tilted view's bar takes
  // it while tilted: worldNavigation.ts).
  const capture = toolbar.querySelector<HTMLElement>('#capture-view');
  if (capture) {
    const header = mapAdvanced.panel.querySelector(':scope > header')!;
    header.insertBefore(capture, header.lastElementChild);
  }
  strip.prepend(toolbar);
  const passes = mountRenderPassControls(mapAdvanced.panel, { getSettings: api.getSettings, onLabels: api.onLabels, onChange: api.appearance, sections: () => [{ section: definition.card, heading: definition.heading }] });
  bindTree(document.body);
  function sync(force = false): void {
    const s = api.getSettings(),
      autoCulture = s.region?.demography?.followCulture ?? true,
      cultureEnvironmentKey = JSON.stringify(cultureEnvironment(s)),
      previousEnvironment = previousEnvironments.get(s) ?? cultureEnvironmentKey,
      plausible = plausibleCultures(s);
    previousEnvironments.set(s, cultureEnvironmentKey);
    // A loaded code, recipe or project keeps its culture (a new settings object starts from its own environment).
    // "Follow the environment" re-picks only after an environment change (or ticking it) that rules the current culture out.
    if (autoCulture && (cultureEnvironmentKey !== previousEnvironment || force) && !plausible.includes(contributorCultureBase(s.options.culture))) {
      s.options.culture = automaticCulture(s);
      api.syncForms();
    }
    // A stored culture outside the environment's list stays selectable (and shown) until the environment changes.
    const allowed = autoCulture ? allCultureOptions.map(option => option.value).filter(id => plausible.includes(contributorCultureBase(id)) || id === s.options.culture) : allCultureOptions.map(option => option.value);
    const choicesKey = allowed.join('|');
    if (choicesKey !== cultureChoices) {
      culture.replaceChildren(...allCultureOptions.filter(option => allowed.includes(option.value)));
      groupCultureSelector(culture);
      bindTree(culture);
      cultureChoices = choicesKey;
    }
    culture.value = s.options.culture;
    const diceLabel = autoCulture ? 'Random culture suited to this environment' : 'Random pre-modern culture';
    for (const attr of ['title', 'aria-label']) {
      dice.setAttribute(`data-i18n-${attr}`, diceLabel);
      dice.setAttribute(attr, translate(diceLabel));
    }
    passes.sync();
    studio.sync();
    quality.sync();
    auto.checked = autoCulture;
    demographics.sync();
    display
      .querySelectorAll<HTMLButtonElement>('button')
      .forEach((button, i) =>
        button.setAttribute(
          'aria-pressed',
          String(
            i < 3 ? currentComposition(s).buildings.look === button.dataset.cityDisplay : i === 5 ? !!s.appearance?.textured : !s.appearance?.textured && (i === 3 ? !!cityPaletteLook(s.appearance?.city?.palette).flatInk : !cityPaletteLook(s.appearance?.city?.palette).flatInk),
          ),
        ),
      );
  }
  // A run never redraws the culture: the same recipe gives the same map (the dice draws a new one on request).
  sync();
  return {
    sync,
    prepareGeneration: () => {
      sync();
    },
  };
}
