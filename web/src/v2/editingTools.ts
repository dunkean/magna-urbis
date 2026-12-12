import { registerMessages, setText, onLanguageChange, translate } from './i18n';
import { handheldDevice } from '../../../rust/bridge/deviceClass';

registerMessages({
  Appearance: { en: 'Appearance', fr: 'Apparence' },
  'Edit map': { en: 'Edit map', fr: 'Modifier la carte' },
  Navigate: { en: 'Navigate', fr: 'Explorer' },
  Buildings: { en: 'Buildings', fr: 'Bâtiments' },
  'Network editing': { en: 'Road editing', fr: 'Édition des routes' },
  Rivers: { en: 'Rivers', fr: 'Rivières' },
  'Return to the 2D view to edit roads or rivers.': { en: 'Return to the 2D view to edit roads or rivers.', fr: 'Revenez à la vue 2D pour modifier les routes ou les rivières.' },
  'Open the editable map and leave the terrain preview.': { en: 'Open the editable map and leave the terrain preview.', fr: 'Ouvrir la carte modifiable et quitter l’aperçu du relief.' },
  'Finish editing': { en: 'Finish editing', fr: 'Terminer l’édition' },
  Cancel: { en: 'Cancel', fr: 'Annuler' },
  'Preferences & documentation': { en: 'Preferences & documentation', fr: 'Préférences et documentation' },
  'Select a town, district or building on the map to edit its properties. Shift+click adds an area of the same level.': {
    en: 'Select a town, district or building on the map to edit its properties. Shift+click adds an area of the same level.',
    fr: 'Sélectionnez une ville, un quartier ou un bâtiment sur la carte pour modifier ses propriétés. Maj+clic ajoute une zone du même niveau.',
  },
  'City content': { en: 'City content', fr: 'Contenu des villes' },
  Paths: { en: 'Paths', fr: 'Tracés' },
  Names: { en: 'Names', fr: 'Noms' },
  'Selection level': { en: 'Selection level', fr: 'Niveau de sélection' },
  'Choose the engine for each process. Available hardware and the last execution are shown separately.': {
    en: 'Choose the engine for each process. Available hardware and the last execution are shown separately.',
    fr: 'Choisissez le moteur de chaque traitement. Le matériel disponible et la dernière exécution sont présentés séparément.',
  },
});

/** The three sections of the Edit tab. City content holds the place inspector; Paths the road (`#edit-roads`) and
 * river (`#edit-rivers`) editors; Names the label editor (`#edit-labels`). */
export type EditorSection = 'city' | 'paths' | 'names';
/** Section of the Edit tab a map tool token opens (`paths`: the section without an active tool). */
export function editorSection(token: string): EditorSection | undefined {
  if (token === 'buildings' || token === 'selection') return 'city';
  if (token === 'paths' || token.startsWith('network:')) return 'paths';
  if (token === 'labels') return 'names';
}
/** Where the place inspector sits: in the Edit tab's City content while that tab is open (the selected city stays
 * there across tab switches), else in the Cities tab. */
export function inspectorHost(editTabOpen: boolean): string {
  return editTabOpen ? '#edit-buildings' : '#city-inspector';
}

/** Mode tokens that leave an active map selection untouched (it stays on until the user ends it). */
export function stickySelection(token: string, selecting: boolean): boolean {
  return selecting && (token === 'busy' || token === 'family' || token === 'selection');
}

/** One place for activation, one contextual dock. Existing tools keep ownership of their edits. */
export function mountEditingTools(api: {
  canEditLabels(): boolean;
  canSelect(): boolean;
  canEditNetwork(): boolean;
  networkHint(): string;
  roadSession?(): boolean;
  finishRoads?(): Promise<boolean>;
  cancelRoads?(): Promise<boolean>;
  /** An open wall shape session: Finish validates it (wallShapeEditor.ts). */
  wallSession?(): boolean;
  finishWalls?(): Promise<boolean>;
}): { sync(): void; openTab(): void } {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const dock = $('#editor-dock'),
    inspect = $<HTMLInputElement>('#inspect-mode'),
    selectTool = $<HTMLButtonElement>('#select-tool'),
    toolbar = $('#header-menu');
  $('#edit-buildings').append($('#inspector'));
  // The selection level of City content mirrors the one beside "Select on map" (which the Edit tab hides).
  const target = $<HTMLSelectElement>('#inspect-target'),
    level = target.cloneNode(true) as HTMLSelectElement;
  level.id = 'edit-city-level';
  level.removeAttribute('style');
  level.setAttribute('aria-label', 'Selection level');
  level.onchange = () => {
    target.value = level.value;
    target.dispatchEvent(new Event('change'));
  };
  $('#edit-buildings').prepend(level);
  let section: EditorSection = 'city';
  const placeInspector = () => {
    const inspector = $('#inspector'),
      host = document.querySelector(inspectorHost(!!document.querySelector('#family-map:not([hidden]) #editor-dock')));
    if (host && inspector.parentElement !== host) host.append(inspector);
  };
  const river = $<HTMLButtonElement>('#edit-rivers [data-network-tool="rivers"]');
  $('#rivers-open').replaceWith(river);
  river.id = 'rivers-open';
  let mode = 'navigate';
  // A placement waits for a tap on the map, and Escape ends it. On a phone, Finish editing sits in the closed Workshop
  // sheet: the map carries a Cancel that ends it the same way.
  const cancelPlacement = document.createElement('button');
  cancelPlacement.type = 'button';
  cancelPlacement.id = 'placement-cancel';
  cancelPlacement.className = 'glass';
  cancelPlacement.hidden = true;
  setText(cancelPlacement, 'Cancel');
  if (handheldDevice()) document.querySelector('.map-area')?.append(cancelPlacement);
  function sync(): void {
    const selectable = api.canSelect();
    $<HTMLButtonElement>('#labels-open').disabled = !api.canEditLabels();
    $<HTMLButtonElement>('#add-settlement').disabled = !selectable;
    document.querySelectorAll<HTMLButtonElement>('#rivers-open, [data-network-quick]').forEach(control => {
      control.disabled = !api.canEditNetwork();
      control.title = translate(api.networkHint());
    });
    inspect.disabled = selectTool.disabled = !selectable;
    selectTool.setAttribute('aria-pressed', String(inspect.checked));
    target.disabled = !selectable || !inspect.checked;
    level.value = target.value;
    level.disabled = !selectable;
    setText($('#edit-done'), api.roadSession?.() ? 'Validate road edits' : api.wallSession?.() ? 'Validate wall edits' : 'Finish editing');
  }
  function show(next: string): void {
    mode = next;
    const open = editorSection(next);
    if (open) section = open;
    // The three sections stay listed; the active one is expanded (Paths shows the road or river editor of its tool).
    dock.hidden = false;
    for (const key of ['city', 'paths', 'names'] as const) $(`[data-editor-open="${key}"]`).setAttribute('aria-expanded', String(key === open));
    $('#edit-buildings').hidden = open !== 'city';
    $('#edit-roads').hidden = open !== 'paths' || next === 'network:rivers';
    $('#edit-rivers').hidden = open !== 'paths' || next.startsWith('network:roads');
    $('#edit-labels').hidden = open !== 'names';
    const label =
      next === 'contours'
        ? 'Edit outline'
        : next === 'walls'
          ? 'Edit wall shape and gates'
          : open === 'city'
            ? 'City content'
            : next.startsWith('network:roads')
              ? 'Network editing'
              : next === 'network:rivers'
                ? 'Rivers'
                : open === 'paths'
                  ? 'Paths'
                  : open === 'names'
                    ? 'Names & labels'
                    : next === 'town-move'
                      ? 'Move towns'
                      : next === 'placement'
                        ? 'Choose a position on the map'
                        : 'Navigate';
    setText($('#editor-title'), label);
    setText($('#active-tool'), label);
    const closeLabel = next.startsWith('network:roads') ? 'Cancel road edits' : 'Close';
    $('#editor-close').setAttribute('aria-label', translate(closeLabel));
    $('#editor-close').title = translate(closeLabel);
    $('#edit-navigate').setAttribute('aria-pressed', String(next === 'navigate'));
    $('#labels-open').setAttribute('aria-pressed', String(next === 'labels'));
    $('#edit-done').hidden = next === 'navigate';
    cancelPlacement.hidden = next !== 'placement';
    if (next !== 'buildings' && next !== 'selection') inspect.checked = false;
    document.body.classList.toggle('editing-map', !!open);
    sync();
  }
  /** Opens a section of the Edit tab: City content turns map selection on, Names the label editor, Paths lists the
   * road and river editors (their tools start an edit). */
  function openSection(key: EditorSection): void {
    if (key === 'city') {
      if (!api.canSelect()) {
        window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'family' }));
        return;
      }
      inspect.checked = true;
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'buildings' }));
    } else if (key === 'names') {
      if (api.canEditLabels()) window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'labels' }));
    } else window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'paths' }));
  }
  for (const key of ['city', 'paths', 'names'] as const) $(`[data-editor-open="${key}"]`).onclick = () => openSection(key);
  const finish = () => window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
  $('#edit-navigate').onclick = cancelPlacement.onclick = finish;
  $('#edit-done').onclick = async () => {
    if (api.roadSession?.() && api.finishRoads && !(await api.finishRoads())) return;
    if (api.wallSession?.() && api.finishWalls) await api.finishWalls();
    finish();
  };
  $('#editor-close').onclick = async () => {
    if (api.roadSession?.() && api.cancelRoads && !(await api.cancelRoads())) return;
    finish();
  };
  inspect.onchange = () => {
    if (inspect.checked && !api.canSelect()) {
      inspect.checked = false;
      return;
    }
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: inspect.checked ? 'buildings' : 'navigate' }));
  };
  selectTool.onclick = () => inspect.click();
  $('#labels-open').onclick = () => {
    if (!api.canEditLabels()) return;
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: mode === 'labels' ? 'navigate' : 'labels' }));
  };
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    placeInspector();
    // "Select on map" is sticky: a pick (which opens the Cities tab), a tab change or the regeneration it
    // triggers keep it on. Only Escape, a second click on the button or another tool end it.
    if (stickySelection(token, inspect.checked)) return;
    show(['busy', 'family', '3d'].includes(token) ? 'navigate' : token);
  });
  // Tools also stop themselves (second click, Escape). Reflect that in the shared state.
  const observer = new MutationObserver(() => {
    const network = toolbar.querySelector('[data-network-quick][aria-pressed="true"]');
    if ((mode.startsWith('network:roads') && !network) || (mode === 'network:rivers' && river.getAttribute('aria-pressed') !== 'true') || (mode === 'town-move' && $('#move-towns').getAttribute('aria-pressed') !== 'true')) show('navigate');
  });
  observer.observe(toolbar, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  toolbar.addEventListener('click', event => {
    if ((event.target as Element).closest('[data-network-quick]'))
      requestAnimationFrame(() => {
        if (mode.startsWith('network:roads')) show(mode);
      });
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) finish();
  });
  onLanguageChange(() => show(mode));
  show('navigate');
  // Entering the Edit tab reopens its last section.
  return { sync, openTab: () => openSection(section) };
}
