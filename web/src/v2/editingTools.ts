import { registerMessages, setText, onLanguageChange, translate } from './i18n';
import { handheldDevice } from '../../../rust/bridge/deviceClass';
import { editorButtonIcon } from './editorIcons';
import type { IconId } from './stageIcons';

registerMessages(
  Object.fromEntries(
    Object.entries({
      Appearance: 'Apparence',
      'Edit map': 'Modifier la carte',
      Navigate: 'Explorer',
      Buildings: 'Bâtiments',
      Rivers: 'Rivières',
      Selection: 'Sélection',
      'Built environment': 'Bâti',
      'Streets and roads': 'Rues et routes',
      Water: 'Eau',
      Defences: 'Enceintes',
      'Terrain and areas': 'Terrain et zones',
      'Names and pins': 'Noms et repères',
      'Editing categories': 'Catégories d’édition',
      'Editing controls': 'Commandes d’édition',
      'Network shortcuts': 'Raccourcis des réseaux',
      'Network tools': 'Outils des réseaux',
      'Select a place, building or area on the map to edit it.': 'Sélectionnez un lieu, un bâtiment ou une zone sur la carte pour le modifier.',
      'Create or open a map to edit roads and rivers.': 'Créez ou ouvrez une carte pour modifier les routes et les rivières.',
      'Wait for the current operation before editing roads or rivers.': 'Attendez la fin de l’opération en cours pour modifier les routes ou les rivières.',
      'Close the terrain preview to edit roads or rivers.': 'Quittez l’aperçu du relief pour modifier les routes ou les rivières.',
      'Finish editing': 'Terminer l’édition',
      Cancel: 'Annuler',
      'Preferences & documentation': 'Préférences et documentation',
      'City content': 'Contenu des villes',
      Paths: 'Tracés',
      Names: 'Noms',
      'Selection level': 'Niveau de sélection',
      'Choose the engine for each process. Available hardware and the last execution are shown separately.': 'Choisissez le moteur de chaque traitement. Le matériel disponible et la dernière exécution sont présentés séparément.',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

/** The inspector and network hosts retained by the existing tools. */
export type EditorSection = 'city' | 'paths' | 'names';
export function editorSection(token: string): EditorSection | undefined {
  if (token === 'buildings' || token === 'selection') return 'city';
  if (token === 'paths' || token.startsWith('network:')) return 'paths';
  if (token === 'labels') return 'names';
}

/** The single home of the inspector and of the selection level: the Editor's selection section, whatever tab is open. */
export const INSPECTOR_HOST = '#edit-buildings';

/** Temporary mode changes leave map selection on. */
export function stickySelection(token: string, selecting: boolean): boolean {
  return selecting && (token === 'busy' || token === 'family' || token === 'selection');
}

/** Whether the road and river tools can start. A tilted view does not stop them: they bring the camera down first. */
export type NetworkAccess = 'empty' | 'busy' | 'preview' | 'ready';

export function networkAccess({ world, busy, preview }: { world: boolean; busy: boolean; preview: boolean }): NetworkAccess {
  if (busy) return 'busy';
  if (preview) return 'preview';
  return world ? 'ready' : 'empty';
}

const NETWORK_HINTS: Record<NetworkAccess, string> = { empty: 'Create or open a map to edit roads and rivers.', busy: 'Wait for the current operation before editing roads or rivers.', preview: 'Close the terrain preview to edit roads or rivers.', ready: '' };

const CATEGORIES = {
  selection: { label: 'Selection', icon: 'display-layers' },
  city: { label: 'Built environment', icon: 'display-buildings' },
  paths: { label: 'Streets and roads', icon: 'display-roads' },
  water: { label: 'Water', icon: 'family-water' },
  walls: { label: 'Defences', icon: 'family-city' },
  zones: { label: 'Terrain and areas', icon: 'display-ground' },
  names: { label: 'Names and pins', icon: 'display-labels' },
} satisfies Record<string, { label: string; icon: IconId }>;
type Category = keyof typeof CATEGORIES;

function activeCategory(mode: string, lastCategory: Category): Category | undefined {
  if (mode === 'paths') return lastCategory;
  if (mode === 'selection') return 'selection';
  if (mode === 'network:rivers') return 'water';
  if (mode === 'walls') return 'walls';
  if (mode === 'contours') return 'zones';
  return editorSection(mode);
}

/** One place for activation and feedback. The existing tools own their edits. */
export function mountEditingTools(api: {
  canEditLabels(): boolean;
  canSelect(): boolean;
  networkAccess(): NetworkAccess;
  leavePreview(): Promise<boolean>;
  roadSession?(): boolean;
  finishRoads?(): Promise<boolean>;
  cancelRoads?(): Promise<boolean>;
  wallSession?(): boolean;
  finishWalls?(): Promise<boolean>;
  /** The wall in hand has changes not yet applied. */
  wallDraft?(): boolean;
}): { sync(): void; openTab(): void } {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const dock = $('#editor-dock'),
    inspect = $<HTMLInputElement>('#inspect-mode'),
    selectTool = $<HTMLButtonElement>('#select-tool'),
    toolbar = $('#header-menu'),
    done = $<HTMLButtonElement>('#edit-done'),
    close = $<HTMLButtonElement>('#editor-close'),
    access = $('#editor-network-access'),
    accessHint = $('#editor-network-hint'),
    recover = $<HTMLButtonElement>('#editor-network-recover'),
    shortcuts = $<HTMLFieldSetElement>('#editor-network-shortcuts'),
    networkPanel = $<HTMLFieldSetElement>('#editor-paths'),
    roadTools = $('#edit-roads'),
    waterTools = $('#edit-rivers'),
    wallTools = $('#edit-walls'),
    zoneTools = $('#edit-zones'),
    names = $<HTMLButtonElement>('#labels-open');
  const categories = (Object.keys(CATEGORIES) as Category[]).map(key => {
    const button = $<HTMLButtonElement>(`[data-editor-open="${key}"]`);
    editorButtonIcon(button, CATEGORIES[key].icon);
    button.onclick = () => openSection(key);
    return { key, button };
  });
  wallTools.append($('[data-wall-tool]'));
  zoneTools.append($('#contour-tool-slot'));
  // The permanent road shortcuts expose the same actions. The water panel still exposes its two creation tools.
  roadTools.querySelector<HTMLElement>('.v2-network-tools')!.hidden = true;
  const river = $<HTMLButtonElement>('#edit-rivers [data-network-tool="rivers"]');
  $('#rivers-open').replaceWith(river);
  river.id = 'rivers-open';

  // One inspector and one level selector, moved once into the selection section and never moved again: every entry
  // (map click, Places list, names, entity sheet, share links) fills the same panel at the same level.
  const home = $(INSPECTOR_HOST),
    target = $<HTMLSelectElement>('#inspect-target');
  home.append($('#inspector'));
  target.removeAttribute('style');
  target.setAttribute('aria-label', translate('Selection level'));
  target.dataset.i18nAriaLabel = 'Selection level';
  home.prepend(target);
  // Choosing a level means selecting at that level: it turns map selection on.
  target.addEventListener('change', () => {
    if (!inspect.checked && api.canSelect()) openSection('city');
  });

  let section: Category = 'city',
    mode = 'navigate',
    recovering = false;
  const cancelPlacement = document.createElement('button');
  cancelPlacement.type = 'button';
  cancelPlacement.id = 'placement-cancel';
  cancelPlacement.className = 'glass';
  cancelPlacement.hidden = true;
  setText(cancelPlacement, 'Cancel');
  if (handheldDevice()) document.querySelector('.map-area')?.append(cancelPlacement);
  const finishRiver = $<HTMLButtonElement>('#editor-network-exit');

  function sync(): void {
    const selectable = api.canSelect();
    names.disabled = !api.canEditLabels();
    $<HTMLButtonElement>('#add-settlement').disabled = !selectable;
    const availability = api.networkAccess();
    const blocked = availability !== 'ready' || recovering;
    shortcuts.disabled = networkPanel.disabled = blocked;
    access.hidden = availability === 'ready';
    setText(accessHint, NETWORK_HINTS[availability]);
    recover.hidden = availability !== 'preview';
    recover.disabled = recovering;
    if (!recover.hidden) setText(recover, 'Close preview');
    inspect.disabled = selectTool.disabled = !selectable;
    selectTool.setAttribute('aria-pressed', String(inspect.checked));
    showSelecting();
    target.disabled = !selectable;
    const road = !!api.roadSession?.(),
      roadsInContext = mode.startsWith('network:roads') || mode === 'navigate';
    setText(done, road && roadsInContext ? 'Validate road edits' : api.wallSession?.() ? 'Validate wall edits' : 'Finish editing');
    done.hidden = mode === 'navigate' ? !road : mode === 'paths';
    done.disabled = availability === 'busy' || (road && roadsInContext && blocked);
    finishRiver.hidden = mode !== 'network:rivers';
  }

  /** Without the selection tool no outline is shown (editing.css). */
  function showSelecting(): void {
    document.body.classList.toggle('v2-not-selecting', !inspect.checked);
  }
  const changeMode = (next: string) => window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: next }));
  function show(next: string): void {
    mode = next;
    const open = activeCategory(next, section);
    if (open) section = open;
    dock.hidden = false;
    for (const { key, button } of categories) button.setAttribute('aria-expanded', String(key === open));
    $('#edit-buildings').hidden = open !== 'city' && open !== 'selection';
    roadTools.hidden = open !== 'paths';
    waterTools.hidden = open !== 'water';
    networkPanel.hidden = roadTools.hidden && waterTools.hidden;
    wallTools.hidden = open !== 'walls';
    zoneTools.hidden = open !== 'zones';
    $('#edit-labels').hidden = open !== 'names';
    const label =
      next === 'contours' ? 'Edit outline' : next === 'walls' ? 'Edit wall shape and gates' : open === 'names' ? 'Names & labels' : open ? CATEGORIES[open].label : next === 'town-move' ? 'Move towns' : next === 'placement' ? 'Choose a position on the map' : 'Navigate';
    setText($('#active-tool'), label);
    const closeLabel = next.startsWith('network:roads') ? 'Cancel road edits' : 'Close';
    close.setAttribute('aria-label', translate(closeLabel));
    close.title = translate(closeLabel);
    $('#edit-navigate').setAttribute('aria-pressed', String(next === 'navigate'));
    names.setAttribute('aria-pressed', String(next === 'labels'));
    cancelPlacement.hidden = next !== 'placement';
    if (next !== 'buildings' && next !== 'selection') inspect.checked = false;
    document.body.classList.toggle('editing-map', !!open);
    sync();
  }

  function openSection(key: Category): void {
    section = key;
    if (key === 'city' || key === 'selection') {
      if (!api.canSelect()) {
        changeMode('family');
        return;
      }
      inspect.checked = true;
      if (key === 'selection') show('selection');
      changeMode(key === 'city' ? 'buildings' : 'selection');
    } else if (key === 'names') {
      if (api.canEditLabels()) changeMode(mode === 'labels' ? 'navigate' : 'labels');
    } else changeMode('paths');
  }

  recover.onclick = async () => {
    if (api.networkAccess() === 'preview' && !recovering) {
      recovering = true;
      sync();
      try {
        await api.leavePreview();
      } finally {
        recovering = false;
        sync();
      }
    }
  };
  const finish = () => changeMode('navigate');
  $('#edit-navigate').onclick = cancelPlacement.onclick = finishRiver.onclick = finish;
  done.onclick = async () => {
    if ((mode.startsWith('network:roads') || mode === 'navigate') && api.roadSession?.() && api.finishRoads && !(await api.finishRoads())) return;
    if (api.wallSession?.() && api.finishWalls) {
      await api.finishWalls();
      // Refused, or the review says to go on: the drawing stays open.
      if (api.wallDraft?.()) return;
    }
    finish();
  };
  close.onclick = async () => {
    if (mode.startsWith('network:roads') && api.roadSession?.() && api.cancelRoads && !(await api.cancelRoads())) return;
    finish();
  };
  const setSelecting = (on: boolean): void => {
    inspect.checked = on && api.canSelect();
    changeMode(inspect.checked ? 'buildings' : 'navigate');
  };
  inspect.onchange = () => setSelecting(inspect.checked);
  selectTool.onclick = () => setSelecting(!inspect.checked);
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    showSelecting();
    if (stickySelection(token, inspect.checked)) return;
    if (token === '3d' && (mode === 'labels' || activeCategory(mode, section) === 'zones')) return;
    // Keep the category open when the view changes. The view status supplies the next action.
    if (token === '3d' && (mode.startsWith('network:') || mode === 'paths')) show('paths');
    else show(['busy', 'family', '3d'].includes(token) ? 'navigate' : token);
  });
  // Tools also stop themselves (second click, Escape). Reflect that in the shared state after the tool updates.
  const observer = new MutationObserver(changes => {
    if (!changes.some(change => (change.target as Element).matches('[data-network-quick], [data-network-tool], #move-towns'))) return;
    const roadActive = toolbar.querySelector('[data-network-quick][aria-pressed="true"]');
    if ((mode.startsWith('network:roads') && !roadActive) || (mode === 'network:rivers' && river.getAttribute('aria-pressed') !== 'true')) show('paths');
    else if (mode === 'town-move' && $('#move-towns').getAttribute('aria-pressed') !== 'true') show('navigate');
    else sync();
  });
  const observeOptions: MutationObserverInit = { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] };
  observer.observe(toolbar, observeOptions);
  observer.observe(dock, observeOptions);
  observer.observe($('#move-towns'), observeOptions);
  window.addEventListener('keydown', event => {
    const field = (event.target as Element | null)?.closest?.('input, select, textarea, [contenteditable]:not([contenteditable="false"])');
    if (event.key === 'Escape' && !event.defaultPrevented && !field && !document.querySelector('dialog[open]')) finish();
  });
  onLanguageChange(() => show(mode));
  show('navigate');
  return {
    sync,
    // Back on the Editor tab: the open category (and its selection) stays as it was; otherwise the last one reopens.
    openTab: () => {
      if (mode === 'navigate' || !activeCategory(mode, section)) openSection(section);
    },
  };
}
