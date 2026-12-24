import type { World, Vec2 } from '../gen/types';
import type { NameEntry } from '../gen/names/types';
import { nameLevel } from '../render/textLayer';
import type { View } from '../render/view';
import { screenProjection, type ScreenProjection } from '../render/world/camera';
import { screenLabelDistance, screenOf } from './labelPicking';
import type { V2Settings } from './contracts';
import { onLanguageChange, translate, registerMessages, numberLocale } from './i18n';
import { mapPresentation } from './mapPresentation';
import { labelCandidates, settlementKeyOf, type LabelCandidate, type LabelEdit } from './mapLabels';
import { TOPONYM_PROFILES } from '../gen/names/profiles';
import { varyNames } from '../gen/names/policy';
import { nameProfileLabels } from './mapControls';
import { presentName } from '../gen/names/displayNames';
import { renameParts } from '../gen/names/rename';
import type { NamePresentation } from '../gen/names/types';
import { editorButtonIcon, lineIcon } from './editorIcons';
import { drawnLabelIds, onDrawnLabelsChange } from './drawnLabels';
import { mountParameterForm } from './parameterForm';
import { CULTURE_LABELS } from '../gen/options';
import { mountRpgPinEditor } from './rpgPinEditor';
import { labelField, mountCategoryTypography, mountLabelTypography } from './labelStyleEditor';
import { ANNOTATION_MAX_LENGTH } from '../render/mapLabels';
import { roleLabel } from '../render/cityRoles';
import { urbanLabelAddress, type UrbanLabelAddress } from './urbanLabelInspector';
import { hasToponymOverride, nextToponymVisibility, renameToponym, resetToponymAnchor, resetToponymName, setToponymVisibility, toponymVisibility, TOPONYM_MAX_LENGTH, type ToponymTarget, type ToponymVisibility } from './toponymOverrides';
import './mapLabelEditor.css';

const copy = (en: string, fr: string): string => {
  registerMessages({ [en]: { en, fr } });
  return en;
};
const T = {
  towns: copy('Town names', 'Noms des villes'),
  townsHint: copy('Leave empty to keep the generated name.', 'Laisser vide pour garder le nom généré.'),
  noTowns: copy('Generate a map to name its towns.', 'Générez une carte pour nommer ses villes.'),
  idle: copy('Select a name below or click one on the map.', 'Sélectionnez un nom ci-dessous ou cliquez dessus sur la carte.'),
  creating: copy('Click on the map where the new label goes. Esc cancels.', 'Cliquez sur la carte à l’endroit du nouveau label. Échap pour annuler.'),
  moving: copy('Click on the map where this label goes. Esc cancels.', 'Cliquez sur la carte à la nouvelle place du label. Échap pour annuler.'),
  add: copy('+ Add a label', '+ Ajouter un label'),
  newLabel: copy('New label', 'Nouveau label'),
  text: copy('Label text', 'Texte de l’étiquette'),
  objectName: copy('Object name', 'Nom de l’objet'),
  keepGeneric: copy('Rename only the proper name (keep “Street”, “Gate”…)', 'Renommer seulement le nom propre (garder « Rue », « Porte »…)'),
  move: copy('Move label anchor', 'Déplacer l’ancre'),
  cancelMove: copy('Cancel move', 'Annuler le déplacement'),
  hide: copy('Hide', 'Masquer'),
  show: copy('Always show', 'Toujours afficher'),
  other: copy('Other name', 'Autre nom'),
  resetName: copy('Reset name', 'Réinitialiser le nom'),
  resetAnchor: copy('Reset anchor', 'Réinitialiser l’ancre'),
  resetStyle: copy('Reset typography', 'Réinitialiser la typographie'),
  remove: copy('Delete label', 'Supprimer le label'),
  center: copy('Center on label', 'Centrer sur le nom'),
  enableLayer: copy('Enable the text layer', 'Réactiver la couche des textes'),
  description: copy('Description', 'Description'),
  activity: copy('Activity', 'Activité'),
  metadata: copy('Description and activity', 'Description et activité'),
  calculated: copy('Calculated activity: {activity}', 'Activité calculée : {activity}'),
  population: copy('Calculated population: {population}', 'Population calculée : {population}'),
  colour: copy('Colour', 'Couleur'),
  bold: copy('Bold', 'Gras'),
  italic: copy('Italic', 'Italique'),
  profile: copy('Name profile', 'Profil du nom'),
  inherit: copy('Inherit from the district or town', 'Hériter du quartier ou de la ville'),
  list: copy('All names', 'Tous les noms'),
  typeFilter: copy('Filter by object type', 'Filtrer par type d’objet'),
  search: copy('Search names', 'Rechercher un nom'),
  none: copy('No name matches.', 'Aucun nom ne correspond.'),
  nothing: copy('Nothing selected.', 'Aucune sélection.'),
  browse: copy('Browse place names', 'Parcourir les toponymes'),
  browseHint: copy(
    'Edit an object name or a free label in the list. Use the eye to show or hide the name and the selected label’s controls to return to Auto or move its anchor.',
    'Modifiez le nom d’un objet ou le texte d’une étiquette libre dans la liste. L’œil affiche ou masque le nom. La fiche de la sélection permet de revenir à Auto ou de déplacer l’ancre.',
  ),
  // Translations in editingMessages.ts.
  openEditor: 'Select it on the map and open its editor',
  restoreNamed: copy('Restore the generated name ({name})', 'Rétablir le nom généré ({name})'),
  unnamed: copy('Unnamed · type a name', 'Sans nom · saisir un nom'),
  culture: copy('Toponym culture', 'Culture des toponymes'),
  ownCulture: copy('Each place’s own culture', 'Culture propre à chaque lieu'),
  pick: copy('Pick on map', 'Choisir sur la carte'),
  picking: copy('Click a name or a named place on the map. Esc stops.', 'Cliquez sur un nom ou un lieu nommé de la carte. Échap pour arrêter.'),
  select: copy('Select', 'Sélectionner'),
  automatic: copy('Auto', 'Auto'),
  forced: copy('Forced', 'Forcé'),
  hiddenChoice: copy('Hidden', 'Masqué'),
  visibility: copy('Name visibility', 'Visibilité du nom'),
  allStates: copy('All visibility choices', 'Toutes les visibilités'),
  drawn: copy('Drawn in this view', 'Dessiné dans cette vue'),
  undrawn: copy('Not drawn in this view', 'Non dessiné dans cette vue'),
  waiting: copy('Waiting for the map frame', 'En attente du rendu de la carte'),
  offscreen: copy('Anchor outside the view', 'Ancre hors cadre'),
  layerOff: copy('Text layer off', 'Couche des textes désactivée'),
  allPlaces: copy('All places', 'Tous les lieux'),
  previous: copy('Previous', 'Précédent'),
  next: copy('Next', 'Suivant'),
  page: copy('{from}–{to} of {total}', '{from}–{to} sur {total}'),
  applyMatches: copy('Apply to matching names:', 'Appliquer aux noms filtrés :'),
};
const VISIBILITIES: readonly ToponymVisibility[] = ['auto', 'show', 'hide'];
const VISIBILITY_NAME: Record<ToponymVisibility, string> = { auto: T.automatic, show: T.forced, hide: T.hiddenChoice };
const VISIBILITY_ACTION: Record<ToponymVisibility, string> = { auto: T.automatic, show: T.show, hide: T.hide };
const FILTERS: [string, string, (c: LabelCandidate) => boolean][] = [
  ['all', T.list, () => true],
  ['places', copy('Towns and villages', 'Villes et villages'), c => ['town', 'village', 'farm'].includes(c.kind)],
  ['districts', copy('Districts', 'Quartiers'), c => ['quarter', 'district'].includes(c.kind)],
  ['streets', copy('Streets and roads', 'Rues et routes'), c => ['street', 'road', 'bridge'].includes(c.kind)],
  ['landmarks', copy('Buildings, parcels and landmarks', 'Bâtiments, parcelles et monuments'), c => ['gate', 'castle', 'church', 'square', 'building', 'parcel'].includes(c.kind) && !c.id.startsWith('free:')],
  ['nature', copy('Water, nature and fields', 'Eau, nature et champs'), c => ['river', 'lake', 'sea', 'forest', 'hill', 'peak', 'island', 'cove', 'field'].includes(c.kind)],
  ['free', copy('My labels', 'Mes labels'), c => c.id.startsWith('free:')],
  ['unnamed', copy('Unnamed objects', 'Objets sans nom'), c => !c.text],
];
const KIND_NAMES: Record<string, string> = {
  town: copy('Town', 'Ville'),
  village: copy('Village', 'Village'),
  farm: copy('Farm', 'Ferme'),
  street: copy('Street', 'Rue'),
  road: copy('Road', 'Route'),
  bridge: copy('Bridge', 'Pont'),
  quarter: copy('District', 'Quartier'),
  district: copy('District', 'Quartier'),
  gate: copy('Gate', 'Porte'),
  castle: copy('Castle', 'Château'),
  church: copy('Place of worship', 'Lieu de culte'),
  square: copy('Square', 'Place'),
  building: copy('Building', 'Bâtiment'),
  parcel: copy('Parcel', 'Parcelle'),
  river: copy('River', 'Rivière'),
  lake: copy('Lake', 'Lac'),
  sea: copy('Sea', 'Mer'),
  forest: copy('Forest', 'Forêt'),
  hill: copy('Hill', 'Colline'),
  peak: copy('Peak', 'Sommet'),
  island: copy('Island', 'Île'),
  cove: copy('Cove', 'Anse'),
  field: copy('Field', 'Champ'),
  free: copy('Free label', 'Label libre'),
  cavern: copy('Cavern', 'Caverne'),
  tunnel: copy('Tunnel', 'Tunnel'),
};
/** Caverns and tunnels are named as relief ('hill') entries; their role tells them apart. */
const kindName = (c: LabelCandidate, role?: string): string => translate(c.id.startsWith('free:') ? KIND_NAMES.free : role === 'terrain.cavern' ? KIND_NAMES.cavern : role?.startsWith('terrain.tunnel.') ? KIND_NAMES.tunnel : (KIND_NAMES[c.kind] ?? KIND_NAMES.building));
const PICK_PX = 28;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (cls = ''): HTMLButtonElement => {
  const b = el('button', cls);
  b.type = 'button';
  return b;
};

function pathDistance(path: Vec2[] | undefined, p: Vec2): number {
  if (!path || path.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      dx = b.x - a.x,
      dy = b.y - a.y,
      l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y));
  }
  return best;
}

/** A busy page can take arbitrarily long to finish. Keep the latest redraw until it signals idle. */
export function queueNameRedraw(isBusy: () => boolean) {
  let pending: (() => void) | undefined,
    scheduled = false;
  function flush(): void {
    if (!pending || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (isBusy()) return;
      const redraw = pending;
      pending = undefined;
      redraw?.();
    });
  }
  return {
    request(redraw: () => void) {
      pending = redraw;
      flush();
    },
    flush,
  };
}

/** Names panel: towns first, then the name picked on the map; the full list stays one click away. */
export function mountMapLabelEditor(
  host: HTMLElement,
  api: {
    getWorld(): World | undefined;
    getSettings(): V2Settings;
    onChange(): void;
    onNames?(): void;
    /** A settlement picked on the map: shared with the Places selection. */
    onPlace?(key: string): void;
    /** Open the editor of the object a name belongs to: a settlement's inspector, the road or river tool (`key`: the
     * feature's name key), the inspector of a city object. */
    editPlace?(key: string): void;
    editNetwork?(kind: 'road' | 'river', key: string): void;
    editUrban?(address: UrbanLabelAddress): void;
    map?: HTMLElement;
    getView?(): View;
    projection?(): ScreenProjection;
    focus?(point: Vec2): void;
    textLayerOn?(): boolean;
    enableTextLayer?(): void;
  },
): { sync(): void; active(): boolean; stop(): void; pick(point: Vec2): void; start(): void; selectPlace(key: string): void } {
  const box = el('section', 'map-label-editor');
  host.append(box);
  const status = el('p', 'hint map-label-status');
  status.setAttribute('aria-live', 'polite');
  const add = button('primary map-label-add');
  // Towns.
  const towns = el('details', 'map-label-towns');
  const townsTitle = el('summary'),
    townsHint = el('p', 'hint'),
    townRows = el('div', 'map-label-town-rows');
  towns.append(townsTitle, townsHint, townRows);
  // Selected label.
  const card = el('div', 'map-label-card');
  const cardHead = el('div', 'map-label-card-head'),
    kind = el('span', 'map-label-kind'),
    state = el('span', 'map-label-state');
  state.setAttribute('role', 'status');
  cardHead.append(kind, state);
  const input = el('input');
  input.type = 'text';
  input.maxLength = TOPONYM_MAX_LENGTH;
  const [nameField, nameText] = field(input);
  const genericRow = el('label', 'map-label-check'),
    generic = el('input'),
    genericText = el('span');
  generic.type = 'checkbox';
  genericRow.append(generic, genericText);
  const visibility = el('div', 'map-label-actions map-label-visibility');
  visibility.setAttribute('role', 'group');
  const visibilityButtons = VISIBILITIES.map(() => button());
  visibility.append(...visibilityButtons);
  const actions = el('div', 'map-label-actions');
  const centerLabel = button(),
    enableLayer = button();
  const viewActions = el('div', 'map-label-actions map-label-view-actions');
  viewActions.append(centerLabel, enableLayer);
  const move = button(),
    other = button(),
    resetName = button(),
    resetAnchor = button(),
    remove = button();
  actions.append(resetName, move, resetAnchor, other, remove);
  const styleBox = el('details', 'map-label-style'),
    styleTitle = el('summary');
  const profile = el('select');
  profile.id = 'map-label-profile';
  function field(control: HTMLElement): [HTMLLabelElement, HTMLSpanElement] {
    const l = el('label', 'map-label-field'),
      s = el('span');
    l.append(s, control);
    return [l, s];
  }
  const [profileField, profileText] = field(profile);
  const resetStyle = button();
  styleBox.append(styleTitle);
  const typography = mountLabelTypography(styleBox, style => write({ style }));
  styleBox.append(resetStyle, profileField);
  const metadata = el('details', 'map-label-metadata'),
    metadataTitle = el('summary'),
    description = el('textarea'),
    activity = el('input');
  description.rows = 3;
  description.maxLength = activity.maxLength = ANNOTATION_MAX_LENGTH;
  const calculatedActivity = el('small', 'hint'),
    calculatedPopulation = el('small', 'hint');
  metadata.append(metadataTitle, labelField(T.description, description), labelField(T.activity, activity), calculatedActivity, calculatedPopulation);
  const empty = el('p', 'hint');
  card.append(cardHead, nameField, genericRow, visibility, viewActions, actions, styleBox, metadata);
  // Full list.
  const listBox = el('section', 'map-label-list'),
    listTitle = el('h3'),
    browseHint = el('p', 'hint');
  const filter = el('select'),
    placeFilter = el('select'),
    visibilityFilter = el('select'),
    search = el('input'),
    list = el('div', 'map-label-results'),
    count = el('small', 'hint');
  search.type = 'search';
  const filters = el('div', 'map-label-filters');
  filters.append(filter, placeFilter, visibilityFilter);
  const bulk = el('div', 'map-label-bulk'),
    bulkCaption = el('span');
  bulk.append(bulkCaption);
  const bulkButtons = [button(), button(), button()];
  bulk.append(...bulkButtons);
  const pager = el('div', 'map-label-pager'),
    previous = button(),
    next = button();
  pager.append(previous, count, next);
  listBox.append(listTitle, browseHint, search, filters, bulk, list, pager);
  // Map-wide toponym culture (same setting as the map naming stage): names-only, applied at once.
  const cultureHost = el('div', 'map-label-culture');
  const cultureForm = mountParameterForm(cultureHost, [{ path: 'toponymCulture', id: 'labels-toponym-culture', type: 'select', label: T.culture, optional: true, emptyLabel: T.ownCulture, options: CULTURE_LABELS.map(([value, label]) => ({ value, label })) }], {
    getValue: () => api.getSettings().naming?.toponymCulture,
    setValue: (_path, value) => {
      const s = api.getSettings();
      s.naming ??= {};
      if (value) s.naming.toponymCulture = String(value);
      else delete s.naming.toponymCulture;
      renamed();
    },
  });
  // Pick on map: the panel's click-to-select, extended from labels to the named features under them.
  const pickButton = button('map-label-pick'),
    pickText = el('span');
  pickButton.append(lineIcon('crosshair'), pickText);
  pickButton.id = 'map-label-pick';
  box.append(cultureHost, pickButton, status, listBox, empty, card, add, towns);
  const applyNames = document.getElementById('map-names-apply');
  // The page marks the editor inert during world edits and the stage button busy during a name redraw.
  const redraw = queueNameRedraw(() => box.inert || applyNames?.getAttribute('aria-busy') === 'true');
  const observer = new MutationObserver(redraw.flush);
  observer.observe(box, { attributes: true, attributeFilter: ['inert'] });
  if (applyNames) observer.observe(applyNames, { attributes: true, attributeFilter: ['aria-busy'] });
  const changed = (): void => redraw.request(api.onChange);
  const renamed = (): void => redraw.request(api.onNames ?? api.onChange);
  const categoryHost = el('div');
  cultureHost.after(categoryHost);
  const categoryTypography = mountCategoryTypography(categoryHost, { getSettings: api.getSettings, onChange: changed });
  const marker = el('div', 'map-label-marker');
  marker.hidden = true;
  document.body.append(marker);

  let candidates: LabelCandidate[] = [],
    entries = new Map<string, NameEntry>(),
    selected = '';
  let open = false,
    picking: 'select' | 'create' | 'place' = 'select',
    frame = 0,
    townKeys = '',
    pickOn = false;
  const selectTool = button();
  selectTool.id = 'edit-select';
  selectTool.setAttribute('aria-pressed', 'false');
  document.getElementById('labels-open')?.before(selectTool);
  editorButtonIcon(selectTool, 'display-layers');
  let townInputs: { key: string; input: HTMLInputElement }[] = [];
  let page = 0,
    matches: LabelCandidate[] = [];
  const rows: { candidate: LabelCandidate; eye: HTMLButtonElement; state: HTMLElement }[] = [];
  const PAGE_SIZE = 100;
  const settings = api.getSettings;
  const edits = (): Record<string, LabelEdit> => {
    const s = settings();
    s.naming ??= {};
    return (s.naming.labels ??= {});
  };
  const current = (): LabelCandidate | undefined => candidates.find(c => c.id === selected);
  const rpg = mountRpgPinEditor(box, {
    getSettings: api.getSettings,
    onChange: changed,
    focus: api.focus,
    map: api.map,
    selectedPlace: current,
    placeById: id => candidates.find(c => c.id === id),
    onStart: () => {
      setPick(false);
      setPicking('select');
    },
  });
  const anchorOf = (c: LabelCandidate): Vec2 => settings().naming?.labels?.[c.id]?.anchor ?? c.anchor;
  const textLayerOn = (): boolean => api.textLayerOn?.() !== false;
  const projectedAnchor: [number, number] = [0, 0];
  let anchorInView: boolean | undefined;
  const kindOf = (c: LabelCandidate): string => kindName(c, entries.get(c.id)?.parts?.role);
  let presentation: NamePresentation | undefined;
  const targetOf = (c: LabelCandidate): ToponymTarget => {
    const entry = entries.get(c.id);
    return { id: c.id, town: entry ? settlementKeyOf(entry) : undefined, kind: c.id.startsWith('free:') ? 'free' : c.kind };
  };
  const generatedParts = (id: string) => api.getWorld()?.names?.bank?.[id]?.parts;
  /** The name the generator gives for the current culture and language, when the names bank retains it. */
  const generatedName = (id: string): string | undefined => {
    const parts = generatedParts(id);
    return parts ? presentName(parts, presentation) : undefined;
  };
  function paintPicking(): void {
    status.textContent = translate(picking === 'create' ? T.creating : picking === 'place' ? T.moving : pickOn ? T.picking : T.idle);
    move.textContent = translate(picking === 'place' ? T.cancelMove : T.move);
  }

  function locale(): void {
    townsTitle.textContent = translate(T.towns);
    townsHint.textContent = translate(T.townsHint);
    add.textContent = translate(T.add);
    paintPicking();
    pickText.textContent = translate(T.pick);
    selectTool.textContent = translate(T.select);
    genericText.textContent = translate(T.keepGeneric);
    visibility.setAttribute('aria-label', translate(T.visibility));
    visibilityButtons.forEach((b, i) => (b.textContent = translate(VISIBILITY_ACTION[VISIBILITIES[i]])));
    other.textContent = translate(T.other);
    resetName.textContent = translate(T.resetName);
    resetAnchor.textContent = translate(T.resetAnchor);
    resetStyle.textContent = translate(T.resetStyle);
    remove.textContent = translate(T.remove);
    centerLabel.textContent = translate(T.center);
    enableLayer.textContent = translate(T.enableLayer);
    styleTitle.textContent = translate('Label typography');
    metadataTitle.textContent = translate(T.metadata);
    profileText.textContent = translate(T.profile);
    const profileValue = profile.value;
    profile.replaceChildren(new Option(translate(T.inherit), ''), ...TOPONYM_PROFILES.map(p => new Option(translate(nameProfileLabels[p.id] ?? p.id.replaceAll('-', ' ')), p.id)));
    profile.value = profileValue;
    listTitle.textContent = translate(T.browse);
    browseHint.textContent = translate(T.browseHint);
    search.placeholder = translate(T.search);
    search.setAttribute('aria-label', search.placeholder);
    filter.setAttribute('aria-label', translate(T.typeFilter));
    placeFilter.setAttribute('aria-label', translate(T.allPlaces));
    visibilityFilter.setAttribute('aria-label', translate(T.visibility));
    const visibilityValue = visibilityFilter.value || 'all';
    visibilityFilter.replaceChildren(new Option(translate(T.allStates), 'all'), ...VISIBILITIES.map(id => new Option(translate(VISIBILITY_NAME[id]), id)));
    visibilityFilter.value = visibilityValue;
    previous.textContent = translate(T.previous);
    next.textContent = translate(T.next);
    bulkCaption.textContent = translate(T.applyMatches);
    bulkButtons.forEach((b, i) => (b.textContent = translate(VISIBILITY_ACTION[VISIBILITIES[i]])));
    const filterValue = filter.value || 'all';
    filter.replaceChildren(...FILTERS.map(([id, text]) => new Option(translate(text), id)));
    filter.value = filterValue;
    empty.textContent = translate(T.nothing);
  }

  function syncTowns(): void {
    const world = api.getWorld();
    // A map with a single town has no settlement list: its town label still names it.
    const named = [...entries.values()].map(settlementKeyOf).filter((key): key is string => !!key);
    const places = world?.settlements?.length ? world.settlements.map(p => ({ key: p.key })) : [...new Set(named)].map(key => ({ key }));
    const keys = JSON.stringify(places.map(p => p.key));
    if (keys !== townKeys) {
      townKeys = keys;
      townRows.replaceChildren();
      townInputs = [];
      if (!places.length) townRows.append(el('p', 'hint', translate(T.noTowns)));
      for (const place of places) {
        const town = el('input');
        town.type = 'text';
        town.maxLength = 200;
        town.dataset.placeName = place.key;
        town.onchange = () => {
          const entry = [...entries.values()].find(e => settlementKeyOf(e) === place.key);
          const target = { id: entry?.id ?? `settlement:${place.key}`, town: place.key };
          if (!renameToponym(settings(), target, town.value, generatedName(target.id))) resetToponymName(settings(), target);
          renamed();
        };
        town.onfocus = () => {
          const entry = [...entries.values()].find(e => settlementKeyOf(e) === place.key);
          if (entry) select(entry.id, false);
        };
        townRows.append(town);
        townInputs.push({ key: place.key, input: town });
      }
    }
    for (const { key, input: town } of townInputs) {
      const generated = world ? ([...entries.values()].find(e => settlementKeyOf(e) === key && !settings().naming?.places?.[key])?.text ?? world.settlements?.find(p => p.key === key)?.name) : undefined;
      if (document.activeElement !== town) town.value = settings().naming?.places?.[key] ?? '';
      town.placeholder = generated ?? key;
      town.setAttribute('aria-label', generated ?? key);
    }
  }

  function populate(): void {
    const term = search.value.trim().toLocaleLowerCase(),
      test = FILTERS.find(f => f[0] === filter.value)?.[2] ?? FILTERS[0][2];
    const active = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement : undefined;
    const activeId = active?.closest<HTMLElement>('[data-label-id]')?.dataset.labelId;
    const typing = active instanceof HTMLInputElement && active.value !== active.defaultValue ? { value: active.value, start: active.selectionStart, end: active.selectionEnd } : undefined;
    list.replaceChildren();
    rows.length = 0;
    matches = [];
    // What has a name first: the unnamed houses of a town would fill the first pages.
    const sorted = candidates.filter(test).sort((a, b) => Number(!a.text) - Number(!b.text) || kindOf(a).localeCompare(kindOf(b)) || a.text.localeCompare(b.text));
    for (const c of sorted) {
      const caption = `${c.text || c.id} — ${kindOf(c)}`;
      if (term && !caption.toLocaleLowerCase().includes(term)) continue;
      if (placeFilter.value && candidatePlace(c) !== placeFilter.value) continue;
      if (visibilityFilter.value !== 'all' && visibilityFilter.value !== toponymVisibility(settings(), c.id)) continue;
      matches.push(c);
    }
    page = Math.min(page, Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1));
    let group = '';
    for (const c of matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
      const name = kindOf(c);
      if (name !== group) {
        group = name;
        list.append(el('h4', 'map-label-group', name));
      }
      list.append(resultRow(c, name));
    }
    if (activeId && active?.dataset.labelAction) {
      const replacement = list.querySelector<HTMLElement>(`[data-label-id="${CSS.escape(activeId)}"] [data-label-action="${active.dataset.labelAction}"]`);
      if (replacement instanceof HTMLInputElement) {
        replacement.focus({ preventScroll: true });
        if (typing) {
          replacement.value = typing.value;
          replacement.setSelectionRange(typing.start, typing.end);
        }
      } else if (replacement instanceof HTMLButtonElement && !replacement.disabled) replacement.focus({ preventScroll: true });
      else if (visibilityFilter.value !== 'all') visibilityFilter.focus({ preventScroll: true });
    }
    count.textContent = matches.length
      ? translate(T.page)
          .replace('{from}', String(page * PAGE_SIZE + 1))
          .replace('{to}', String(Math.min(matches.length, (page + 1) * PAGE_SIZE)))
          .replace('{total}', String(matches.length))
      : translate(T.none);
    previous.disabled = page === 0;
    next.disabled = (page + 1) * PAGE_SIZE >= matches.length;
    bulkButtons.forEach(b => (b.disabled = !matches.length));
  }

  function resultRow(c: LabelCandidate, kind: string): HTMLElement {
    const row = el('div', 'map-label-result');
    row.dataset.labelId = c.id;
    row.classList.toggle('is-selected', selected === c.id);
    const target = targetOf(c);
    const field = el('input', 'map-label-name');
    field.dataset.labelAction = 'text';
    field.type = 'text';
    field.maxLength = TOPONYM_MAX_LENGTH;
    field.defaultValue = c.text;
    field.spellcheck = false;
    if (!c.text) field.placeholder = translate(T.unnamed);
    field.title = `${c.text || translate(T.unnamed)} · ${kind}`;
    field.setAttribute('aria-label', `${translate(target.kind === 'free' ? T.text : T.objectName)} · ${c.text || kind}`);
    field.onfocus = () => {
      if (selected !== c.id) highlight(c.id);
    };
    field.onchange = () => {
      if (field.value.trim() !== c.text) commitName(c, field.value);
      field.value = c.text;
      field.defaultValue = c.text;
    };
    field.onkeydown = e => {
      if (e.key === 'Enter') field.blur();
      else if (e.key === 'Escape') {
        field.value = c.text;
        field.blur();
        e.stopPropagation();
      }
    };
    const eye = button('map-label-icon map-label-eye');
    eye.dataset.labelAction = 'visibility';
    const rowState = el('span', 'map-label-row-state hint');
    paintRow({ candidate: c, eye, state: rowState });
    eye.onclick = () => {
      setToponymVisibility(settings(), target, eyeAction(c));
      highlight(c.id);
      if (visibilityFilter.value !== 'all') populate();
      changed();
    };
    const restore = button('map-label-icon map-label-reset');
    restore.dataset.labelAction = 'reset-name';
    restore.append(lineIcon('reset'));
    restore.disabled = !hasToponymOverride(settings(), target);
    const generated = settings().naming?.features?.[c.id] || settings().naming?.variations?.[`feature:${c.id}`] ? undefined : generatedName(c.id);
    restore.title = generated && !restore.disabled ? translate(T.restoreNamed).replace('{name}', generated) : translate(T.resetName);
    restore.setAttribute('aria-label', restore.title);
    restore.onclick = () => {
      highlight(c.id);
      resetToponymName(settings(), target);
      fields();
      if (restore === document.activeElement) field.focus();
      restore.disabled = true;
      renamed();
    };
    const center = button('map-label-icon');
    center.dataset.labelAction = 'center';
    center.append(lineIcon('crosshair'));
    center.title = translate(T.center);
    center.setAttribute('aria-label', `${center.title} · ${c.text || kind}`);
    center.disabled = !api.focus;
    center.onclick = () => {
      highlight(c.id);
      api.focus?.(anchorOf(c));
    };
    row.append(field, eye, restore, center);
    const open = editorOf(c);
    if (open) {
      const edit = button('map-label-icon map-label-edit');
      edit.dataset.labelAction = 'open-editor';
      edit.append(lineIcon('pencil'));
      edit.title = translate(T.openEditor);
      edit.setAttribute('aria-label', edit.title);
      edit.onclick = () => {
        highlight(c.id);
        open();
      };
      row.append(edit);
    }
    row.append(rowState);
    rows.push({ candidate: c, eye, state: rowState });
    return row;
  }
  /** The editor of the object a name belongs to, found by the object's identity (its label may stand elsewhere). */
  function editorOf(c: LabelCandidate): (() => void) | undefined {
    const entry = entries.get(c.id),
      town = entry && settlementKeyOf(entry);
    if (town) return api.editPlace && (() => api.editPlace!(town));
    if (c.kind === 'road' || c.kind === 'river') {
      // A generated name carries its feature's key; an unnamed feature's candidate is that key.
      const kind = c.kind,
        key = entry ? entry.entityKey : c.id;
      return key && api.editNetwork ? () => api.editNetwork!(kind, key) : undefined;
    }
    const address = urbanLabelAddress(c.id);
    return address && api.editUrban && (() => api.editUrban!(address));
  }
  function eyeAction(c: LabelCandidate): 'show' | 'hide' {
    return nextToponymVisibility(toponymVisibility(settings(), c.id), drawnLabelIds()?.has(c.id));
  }
  function paintRow({ candidate: c, eye, state }: (typeof rows)[number]): void {
    const drawn = drawnLabelIds()?.has(c.id);
    const preference = toponymVisibility(settings(), c.id);
    const icon = preference === 'hide' ? 'hidden' : drawn ? 'shown' : 'undrawn';
    if (eye.dataset.eye !== icon) {
      eye.dataset.eye = icon;
      eye.replaceChildren(lineIcon(preference === 'hide' ? 'eye-off' : 'eye'));
    }
    eye.disabled = !c.text.trim();
    const description = [VISIBILITY_NAME[preference], c.text.trim() ? (drawn === undefined ? T.waiting : drawn ? T.drawn : T.undrawn) : T.unnamed].map(key => translate(key)).join(' · ');
    if (state.textContent !== description) state.textContent = description;
    const title = `${translate(VISIBILITY_ACTION[eyeAction(c)])} · ${description}`;
    if (eye.title !== title) {
      eye.title = title;
      eye.setAttribute('aria-label', `${title} · ${c.text || kindOf(c)}`);
    }
  }
  function paintViewState(c: LabelCandidate): void {
    const drawn = drawnLabelIds()?.has(c.id);
    const layerOn = textLayerOn();
    const info = !c.text.trim() ? T.unnamed : drawn === undefined ? T.waiting : drawn ? T.drawn : T.undrawn;
    const reasons = [info, c.text.trim() && !layerOn ? T.layerOff : undefined, !drawn && anchorInView === false ? T.offscreen : undefined];
    const next = reasons
      .filter((key): key is string => !!key)
      .map(key => translate(key))
      .join(' · ');
    if (state.textContent !== next) state.textContent = next;
    centerLabel.hidden = !api.focus;
    enableLayer.hidden = !api.enableTextLayer || layerOn;
    viewActions.hidden = centerLabel.hidden && enableLayer.hidden;
  }
  onDrawnLabelsChange(() => {
    if (!open) return;
    const c = current();
    if (c) paintViewState(c);
    rows.forEach(paintRow);
  });
  /** Select without rebuilding the list, so the field the user clicked keeps its focus and caret. */
  function highlight(id: string): void {
    selected = id;
    if (picking === 'place') setPicking('select');
    for (const row of Array.from(list.querySelectorAll<HTMLElement>('.map-label-result'))) row.classList.toggle('is-selected', row.dataset.labelId === id);
    fields();
  }

  function candidatePlace(c: LabelCandidate): string {
    const entry = entries.get(c.id);
    const parts = c.id.split(':');
    return (
      c.cityKey ??
      (entry && settlementKeyOf(entry)) ??
      (parts[0] === 'urban'
        ? decodeURIComponent(parts[1])
        : parts[0] === 'classic'
          ? ['quarter', 'parcel', 'building'].includes(parts[1])
            ? 'main'
            : decodeURIComponent(parts[1])
          : ['street', 'quarter', 'district', 'gate', 'castle', 'church', 'square', 'building', 'parcel'].includes(c.kind) && !c.id.startsWith('free:')
            ? 'main'
            : '')
    );
  }
  function fields(): void {
    const c = current(),
      edit = edits()[selected],
      entry = entries.get(selected);
    card.hidden = !c;
    empty.hidden = !!c;
    rpg.selectionChanged();
    track();
    if (!c) {
      return;
    }
    const town = entry ? settlementKeyOf(entry) : undefined;
    kind.textContent = kindOf(c);
    const free = c.id.startsWith('free:');
    const caption = translate(free ? T.text : T.objectName);
    nameText.textContent = caption;
    input.placeholder = c.text ? caption : translate(T.unnamed);
    if (document.activeElement !== input || input.value === input.defaultValue) {
      input.value = town ? (settings().naming?.places?.[town] ?? entry?.text ?? '') : (edit?.text ?? c.text);
      input.defaultValue = input.value;
    }
    const originalParts = generatedParts(c.id) ?? entry?.parts;
    const canKeepGeneric = !town && !!originalParts && !originalParts.opaque && entry?.kind !== 'town' && entry?.kind !== 'village';
    genericRow.hidden = !canKeepGeneric;
    generic.checked = edit?.mode === 'proper';
    other.hidden = !entry?.parts || !!entry.manual || !!town;
    profileField.hidden = !entry?.parts || !!town;
    profile.value = settings().naming?.features?.[selected]?.profile ?? '';
    typography.sync(edit?.style, input.value, settings().naming?.labelTypography?.[nameLevel(free ? 'free' : c.kind)] ?? {});
    if (document.activeElement !== description) description.value = edit?.description ?? '';
    if (document.activeElement !== activity) activity.value = edit?.activity ?? '';
    const role = entry?.parts?.role;
    calculatedActivity.hidden = !role;
    if (role) calculatedActivity.textContent = translate(T.calculated).replace('{activity}', roleLabel(role));
    const population = town ? api.getWorld()?.settlements?.find(place => place.key === town)?.population : undefined;
    calculatedPopulation.hidden = population === undefined;
    if (population !== undefined) calculatedPopulation.textContent = translate(T.population).replace('{population}', population.toLocaleString(numberLocale()));
    resetName.hidden = free;
    resetName.disabled = !hasToponymOverride(settings(), targetOf(c));
    resetAnchor.hidden = free;
    resetAnchor.disabled = !edit?.anchor;
    resetStyle.disabled = !edit?.style;
    remove.hidden = !free;
    const preference = toponymVisibility(settings(), c.id);
    visibilityButtons.forEach((b, i) => {
      b.disabled = !c.text.trim();
      b.setAttribute('aria-pressed', String(preference === VISIBILITIES[i]));
    });
    paintViewState(c);
    rows.forEach(paintRow);
  }

  function select(id: string, focus = true): void {
    selected = id;
    if (picking === 'place') setPicking('select');
    populate();
    fields();
    if (focus) {
      input.focus();
      input.select();
    }
  }

  function write(patch: Partial<LabelEdit>): void {
    const c = current();
    if (!c) return;
    const next: LabelEdit = { ...edits()[selected], ...patch };
    if (c.id.startsWith('free:')) next.kind = 'free';
    else if (c.kind === 'quarter' || c.kind === 'parcel' || c.kind === 'building') next.kind ??= c.kind;
    edits()[selected] = next;
    fields();
    changed();
  }

  function commitName(c: LabelCandidate, value: string, mode: LabelEdit['mode'] = 'label'): void {
    const target = targetOf(c);
    const generated = generatedName(c.id);
    const hadName = !!c.text.trim();
    if (!renameToponym(settings(), target, value, mode === 'label' ? generated : undefined, mode)) return;
    const edit = settings().naming?.labels?.[c.id];
    const parts = generatedParts(c.id) ?? entries.get(c.id)?.parts;
    c.text = target.town ? (settings().naming?.places?.[target.town] ?? generated ?? c.text) : edit?.text ? (mode === 'proper' && parts ? presentName(renameParts(parts, edit.text), presentation) : edit.text) : (generated ?? c.text);
    if (!hadName && toponymVisibility(settings(), c.id) === 'auto') setToponymVisibility(settings(), target, 'show');
    fields();
    renamed();
  }

  function setPicking(next: typeof picking): void {
    if (next !== 'select') rpg.cancel();
    picking = next;
    if (api.map) api.map.style.cursor = next === 'select' && !pickOn ? '' : 'crosshair';
    paintPicking();
  }
  function setPick(on: boolean): void {
    if (on) rpg.cancel();
    pickOn = on;
    pickButton.setAttribute('aria-pressed', String(on));
    selectTool.setAttribute('aria-pressed', String(on && open));
    setPicking(picking);
  }
  /** Show a name's row whatever the current filters or page, with its field focused for editing. */
  function reveal(id: string): void {
    filter.value = 'all';
    placeFilter.value = '';
    visibilityFilter.value = 'all';
    search.value = '';
    selected = id;
    page = 0;
    populate();
    const index = matches.findIndex(c => c.id === id);
    if (index >= PAGE_SIZE) {
      page = Math.floor(index / PAGE_SIZE);
      populate();
    }
    fields();
    const field = list.querySelector<HTMLInputElement>(`[data-label-id="${CSS.escape(id)}"] .map-label-name`);
    if (field) {
      field.scrollIntoView({ block: 'center' });
      field.focus({ preventScroll: true });
      field.select();
    }
  }

  // Name, camera, layout and recipe changes share at most one marker refresh per frame.
  function track(): void {
    if (!open || !current()) {
      anchorInView = undefined;
      marker.hidden = true;
      return;
    }
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const c = current(),
        view = api.getView?.(),
        map = api.map;
      if (!open || !c || !view || !map) {
        marker.hidden = true;
        return;
      }
      const anchor = anchorOf(c),
        rect = map.getBoundingClientRect();
      const projected = (api.projection?.() ?? screenProjection(view, rect.width, rect.height)).project(anchor.x, anchor.y, projectedAnchor);
      const [x, y] = projectedAnchor;
      const inside = projected && x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
      marker.hidden = !inside;
      if (inside) marker.style.transform = `translate(${rect.left + x}px, ${rect.top + y}px)`;
      anchorInView = inside;
      paintViewState(c);
    });
  }
  api.map?.addEventListener('v2-map-view', track);
  window.addEventListener('v2-recipe-change', track);

  function nearest(point: Vec2, feature = false): LabelCandidate | undefined {
    const view = api.getView?.(),
      limit = view ? PICK_PX / view.scale : (api.getWorld()?.mapSize ?? 0) * 0.03,
      drawn = drawnLabelIds();
    // Names are measured where they are drawn: projected anchors and paths in CSS pixels, in the top and tilted views
    // (a ground distance would be wrong in perspective). Without a projection the top-view ground distance stands.
    const rect = api.map && view ? api.map.getBoundingClientRect() : undefined,
      projection = view && rect ? (api.projection?.() ?? screenProjection(view, rect.width, rect.height)) : undefined,
      click = projection ? screenOf(projection, point) : undefined;
    let best: LabelCandidate | undefined,
      distance = click ? PICK_PX : limit;
    for (const c of candidates) {
      if (!c.text) continue;
      const edit = edits()[c.id];
      // Picking reads what the map shows: a label counts only where it is drawn.
      if (edit?.hidden || (drawn && !drawn.has(c.id))) continue;
      const anchor = edit?.anchor ?? c.anchor;
      const d = click && projection ? screenLabelDistance(projection, click, anchor, edit?.anchor ? undefined : c.path) : Math.min(Math.hypot(anchor.x - point.x, anchor.y - point.y), edit?.anchor ? Infinity : pathDistance(c.path, point));
      // Author labels win ties: they are what the user just placed.
      const score = d * (c.id.startsWith('free:') ? 0.7 : 1);
      if (score < distance) {
        distance = score;
        best = c;
      }
    }
    if (best || !feature) return best;
    // No drawn label under the click: the settlement around it, else the nearest named feature (river course, relief, water…).
    const world = api.getWorld();
    const place = world?.settlements?.map(s => ({ s, d: Math.hypot((s.core ?? s.center).x - point.x, (s.core ?? s.center).y - point.y) })).sort((a, b) => a.d - b.d)[0];
    if (place && place.d < Math.max(limit * 6, Math.sqrt(place.s.population) * 3))
      best = candidates.find(c => {
        const e = entries.get(c.id);
        return !!e && settlementKeyOf(e) === place.s.key;
      });
    if (best) return best;
    let reach = limit * 4;
    for (const c of candidates) {
      if (c.id.startsWith('free:')) continue;
      const d = Math.min(Math.hypot(c.anchor.x - point.x, c.anchor.y - point.y), pathDistance(c.path, point));
      if (d < reach) {
        reach = d;
        best = c;
      }
    }
    return best;
  }

  function create(point: Vec2): void {
    const id = `free:${crypto.randomUUID()}`,
      text = translate(T.newLabel);
    edits()[id] = { kind: 'free', text, anchor: { ...point } };
    candidates.push({ id, kind: 'free', text, anchor: { ...point } });
    setPicking('select');
    filter.value = 'all';
    search.value = '';
    select(id);
    changed();
  }

  input.addEventListener('input', () => typography.sync(edits()[selected]?.style, input.value));
  input.addEventListener('change', () => {
    const c = current();
    if (!c) return;
    commitName(c, input.value, generic.checked ? 'proper' : 'label');
    input.value = edits()[c.id]?.text ?? c.text;
    input.defaultValue = input.value;
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') input.blur();
    else if (e.key === 'Escape') {
      input.value = input.defaultValue;
      input.blur();
      e.stopPropagation();
    }
  });
  generic.onchange = () => {
    if (edits()[selected]?.text) write({ mode: generic.checked ? 'proper' : 'label' });
  };
  description.onchange = () => write({ description: description.value.trim() || undefined });
  activity.onchange = () => write({ activity: activity.value.trim() || undefined });
  move.onclick = () => setPicking(picking === 'place' ? 'select' : 'place');
  centerLabel.onclick = () => {
    const c = current();
    if (c) api.focus?.(anchorOf(c));
  };
  enableLayer.onclick = () => {
    api.enableTextLayer?.();
    const c = current();
    if (c) paintViewState(c);
  };
  visibilityButtons.forEach(
    (b, i) =>
      (b.onclick = () => {
        const c = current();
        if (!c || toponymVisibility(settings(), c.id) === VISIBILITIES[i]) return;
        setToponymVisibility(settings(), targetOf(c), VISIBILITIES[i]);
        if (visibilityFilter.value !== 'all') populate();
        fields();
        changed();
      }),
  );
  other.onclick = () => {
    const s = settings();
    s.naming ??= {};
    varyNames(s.naming, `feature:${selected}`);
    renamed();
  };
  resetName.onclick = () => {
    const c = current();
    if (!c) return;
    resetToponymName(settings(), targetOf(c));
    input.focus();
    fields();
    renamed();
  };
  resetAnchor.onclick = () => {
    resetToponymAnchor(settings(), selected);
    setPicking('select');
    move.focus();
    fields();
    changed();
  };
  resetStyle.onclick = () => write({ style: undefined });
  remove.onclick = () => {
    delete edits()[selected];
    candidates = candidates.filter(c => c.id !== selected);
    selected = '';
    populate();
    fields();
    add.focus();
    changed();
  };
  profile.onchange = () => {
    const s = settings();
    s.naming ??= {};
    s.naming.features ??= {};
    if (profile.value) s.naming.features[selected] = { ...s.naming.features[selected], profile: profile.value };
    else delete s.naming.features[selected];
    renamed();
  };
  add.onclick = () => {
    if (!api.getWorld()) return;
    setPicking(picking === 'create' ? 'select' : 'create');
  };
  for (const control of [search, filter, placeFilter, visibilityFilter])
    control.addEventListener(control === search ? 'input' : 'change', () => {
      page = 0;
      populate();
    });
  previous.onclick = () => {
    page--;
    populate();
    list.scrollTop = 0;
  };
  next.onclick = () => {
    page++;
    populate();
    list.scrollTop = 0;
  };
  bulkButtons.forEach(
    (b, i) =>
      (b.onclick = () => {
        for (const c of matches) {
          if (c.text.trim() || VISIBILITIES[i] === 'auto') setToponymVisibility(settings(), targetOf(c), VISIBILITIES[i]);
        }
        populate();
        fields();
        changed();
      }),
  );
  document.addEventListener('keydown', e => {
    if (!open || e.key !== 'Escape') return;
    if (picking !== 'select') setPicking('select');
    else if (pickOn) setPick(false);
  });
  window.addEventListener('v2-edit-mode', e => {
    const mode = (e as CustomEvent<string>).detail;
    if (mode === '3d') return;
    open = mode === 'labels';
    if (!open) {
      rpg.cancel();
      pickOn = false;
      setPick(false);
      setPicking('select');
      marker.hidden = true;
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      sync();
      selectTool.setAttribute('aria-pressed', String(pickOn));
    }
  });
  pickButton.onclick = () => setPick(!pickOn);
  // The Editor tab's Select tool: the names panel in pick mode.
  selectTool.onclick = () => {
    if (!api.getWorld()) return;
    if (open && pickOn) {
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
      return;
    }
    if (!open) window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'labels' }));
    setPick(true);
  };

  function sync(): void {
    if (!open) return;
    const world = api.getWorld();
    add.disabled = !world;
    const shown = world ? mapPresentation(world, settings()) : undefined;
    presentation = shown?.names?.presentation;
    entries = new Map((shown?.names?.entries ?? []).map(e => [e.id, e]));
    candidates = shown ? labelCandidates(shown) : [];
    const place = placeFilter.value;
    placeFilter.replaceChildren(new Option(translate(T.allPlaces), ''), ...(world?.settlements ?? []).map(p => new Option(p.name || p.key, p.key)));
    if (Array.from(placeFilter.options).some(o => o.value === place)) placeFilter.value = place;
    // Free labels without text are still selectable until the user types one.
    for (const [id, edit] of Object.entries(settings().naming?.labels ?? {})) if (id.startsWith('free:') && !candidates.some(c => c.id === id) && edit.anchor) candidates.push({ id, kind: 'free', text: edit.text ?? '', anchor: edit.anchor });
    if (selected && !candidates.some(c => c.id === selected)) selected = '';
    cultureForm.sync();
    categoryTypography.sync();
    rpg.sync();
    syncTowns();
    populate();
    fields();
  }
  onLanguageChange(() => {
    townKeys = '';
    locale();
    sync();
  });
  locale();
  fields();
  return {
    sync,
    active: () => open,
    stop: () => setPicking('select'),
    start: () => {
      if (selected) setPicking('place');
    },
    selectPlace(key) {
      if (!open && api.getWorld()) window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'labels' }));
      const entry = [...entries.values()].find(e => settlementKeyOf(e) === key);
      if (entry) {
        filter.value = 'all';
        placeFilter.value = '';
        visibilityFilter.value = 'all';
        search.value = '';
        select(entry.id);
        card.scrollIntoView({ block: 'nearest' });
      }
    },
    pick(point) {
      if (!open || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
      if (rpg.pick(point)) return;
      if (picking === 'create') {
        create(point);
        return;
      }
      if (picking === 'place') {
        setPicking('select');
        write({ anchor: { x: point.x, y: point.y } });
        return;
      }
      if (!pickOn) {
        const hit = nearest(point);
        if (hit) select(hit.id);
        else {
          selected = '';
          populate();
          fields();
        }
        return;
      }
      const hit = nearest(point, true);
      if (!hit) {
        selected = '';
        populate();
        fields();
        return;
      }
      reveal(hit.id);
      const entry = entries.get(hit.id),
        town = entry ? settlementKeyOf(entry) : undefined;
      if (town) api.onPlace?.(town);
    },
  };
}
