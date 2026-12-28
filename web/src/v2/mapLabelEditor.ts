import type { World, Vec2 } from '../gen/types';
import type { NameEntry } from '../gen/names/types';
import { nameLevel } from '../render/textLayer';
import type { View } from '../render/view';
import { screenProjection, type ScreenProjection } from '../render/world/camera';
import { screenBoxDistance, screenLabelDistance, screenOf } from './labelPicking';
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
import { drawnLabelIds, onDrawnLabelsChange, writtenBoxes } from './drawnLabels';
import { mountNameOriginControls } from './nameOriginControls';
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
  idle: copy('Click a name on the map or choose one from the list to edit it.', 'Cliquez sur un nom de la carte ou choisissez-le dans la liste pour le modifier.'),
  global: copy('Settings for all names', 'Réglages de tous les noms'),
  options: copy('More filters and bulk actions', 'Autres filtres et actions groupées'),
  change: copy('Select another name', 'Choisir un autre nom'),
  rename: copy('Rename', 'Renommer'),
  origin: copy('Name origin', 'Origine du nom'),
  originHelp: copy('The map-wide culture sets the origin of all names.', 'La culture de la carte détermine l’origine de tous les noms.'),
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
  other: copy('New name', 'Nouveau nom'),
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
  inherit: copy('Inherit from the district or town', 'Hériter du quartier ou de la ville'),
  list: copy('All names', 'Tous les noms'),
  inView: copy('Names in this view', 'Noms de cette vue'),
  typeFilter: copy('Filter by object type', 'Filtrer par type d’objet'),
  search: copy('Search names', 'Rechercher un nom'),
  none: copy('No name matches.', 'Aucun nom ne correspond.'),
  openEditor: copy('Edit this object', 'Modifier cet objet'),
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
  ['view', T.inView, c => drawnLabelIds()?.has(c.id) ?? true],
  ['all', T.list, () => true],
  ['places', copy('Towns and villages', 'Villes et villages'), c => ['town', 'village', 'farm'].includes(c.kind)],
  ['districts', copy('Districts', 'Quartiers'), c => ['quarter', 'district'].includes(c.kind)],
  ['streets', copy('Streets and roads', 'Rues et routes'), c => ['street', 'road', 'bridge'].includes(c.kind)],
  ['water', copy('Waters', 'Eaux'), c => ['river', 'lake', 'sea', 'cove'].includes(c.kind)],
  ['relief', copy('Landforms', 'Reliefs'), c => ['hill', 'peak', 'island'].includes(c.kind)],
  ['nature', copy('Woods and fields', 'Bois et champs'), c => ['forest', 'field'].includes(c.kind)],
  ['landmarks', copy('Buildings, parcels and landmarks', 'Bâtiments, parcelles et monuments'), c => ['gate', 'castle', 'church', 'square', 'building', 'parcel'].includes(c.kind) && !c.id.startsWith('free:')],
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
const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export function labelGroups(candidates: readonly LabelCandidate[], filter: string, term: string, kind: (c: LabelCandidate) => string, accepts: (c: LabelCandidate) => boolean) {
  const test = FILTERS.find(f => f[0] === filter)?.[2] ?? FILTERS[0][2];
  const wanted = folded(term.trim());
  const groups = new Map<string, LabelCandidate[]>();
  for (const [id] of FILTERS) groups.set(id, []);
  for (const c of candidates) {
    if (!test(c) || !accepts(c) || (wanted && !folded(`${c.text || c.id} ${kind(c)}`).includes(wanted))) continue;
    const group = !c.text ? 'unnamed' : (FILTERS.find(([id, , matches]) => id !== 'all' && id !== 'view' && matches(c))?.[0] ?? 'landmarks');
    groups.get(group)!.push(c);
  }
  for (const group of groups.values()) group.sort((a, b) => a.text.localeCompare(b.text));
  return groups;
}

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

/** The result list and a map click select the same card. */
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
  const editObject = button(),
    chooseAnother = button('map-label-choose'),
    selectedName = el('strong', 'map-label-selected'),
    originHelp = el('small', 'hint');
  selectedName.setAttribute('aria-live', 'polite');
  actions.append(other, move, resetName, resetAnchor, remove);
  viewActions.append(editObject);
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
  styleBox.append(resetStyle);
  const metadata = el('details', 'map-label-metadata'),
    metadataTitle = el('summary'),
    description = el('textarea'),
    activity = el('input');
  description.rows = 3;
  description.maxLength = activity.maxLength = ANNOTATION_MAX_LENGTH;
  const calculatedActivity = el('small', 'hint'),
    calculatedPopulation = el('small', 'hint');
  metadata.append(metadataTitle, labelField(T.description, description), labelField(T.activity, activity), calculatedActivity, calculatedPopulation);
  card.append(chooseAnother, cardHead, selectedName, nameField, genericRow, actions, visibility, profileField, originHelp, viewActions, styleBox, metadata);
  // Full list.
  const listBox = el('section', 'map-label-list'),
    extra = el('details'),
    extraTitle = el('summary'),
    global = el('details', 'map-label-global'),
    globalTitle = el('summary'),
    origins = el('div'),
    groups = el('div', 'name-category-choices');
  const filter = el('select'),
    placeFilter = el('select'),
    visibilityFilter = el('select'),
    search = el('input'),
    list = el('div', 'map-label-results'),
    count = el('small', 'hint');
  search.type = 'search';
  const filters = el('div', 'map-label-filters');
  filters.append(placeFilter, visibilityFilter);
  const bulk = el('div', 'map-label-bulk'),
    bulkCaption = el('span');
  bulk.append(bulkCaption);
  const bulkButtons = [button(), button(), button()];
  bulk.append(...bulkButtons);
  const pager = el('div', 'map-label-pager'),
    previous = button(),
    next = button();
  pager.append(previous, count, next);
  extra.append(extraTitle, filters, bulk);
  listBox.append(search, filter, list, pager, extra);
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
  groups.id = 'label-categories';
  global.append(globalTitle, groups, cultureHost, origins);
  const tools = el('div', 'map-label-actions');
  tools.append(add);
  extra.append(pickButton);
  box.append(status, card, listBox, tools, global, towns);
  const applyNames = document.getElementById('map-names-apply');
  // The page marks the editor inert during world edits and the stage button busy during a name redraw.
  const redraw = queueNameRedraw(() => box.inert || applyNames?.getAttribute('aria-busy') === 'true');
  const observer = new MutationObserver(redraw.flush);
  observer.observe(box, { attributes: true, attributeFilter: ['inert'] });
  if (applyNames) observer.observe(applyNames, { attributes: true, attributeFilter: ['aria-busy'] });
  const changed = (): void => redraw.request(api.onChange);
  const renamed = (): void => redraw.request(api.onNames ?? api.onChange);
  const categoryHost = el('div');
  groups.after(categoryHost);
  let originForm: ReturnType<typeof mountNameOriginControls> | undefined;
  global.ontoggle = () => {
    if (!global.open) return;
    originForm ??= mountNameOriginControls(origins, 'labels-map', { getSettings: api.getSettings, busy: () => box.inert, changed: renamed });
    originForm.sync();
  };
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
  const rows: { candidate: LabelCandidate; eye: HTMLButtonElement }[] = [];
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
    profileText.textContent = translate(T.origin);
    originHelp.textContent = translate(T.originHelp);
    editObject.textContent = translate(T.openEditor);
    chooseAnother.textContent = translate(T.change);
    extraTitle.textContent = translate(T.options);
    globalTitle.textContent = translate(T.global);
    const profileValue = profile.value;
    profile.replaceChildren(new Option(translate(T.inherit), ''), ...TOPONYM_PROFILES.map(p => new Option(translate(nameProfileLabels[p.id] ?? p.id.replaceAll('-', ' ')), p.id)));
    profile.value = profileValue;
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
    const filterValue = filter.value || 'view';
    filter.replaceChildren(...FILTERS.map(([id, text]) => new Option(translate(text), id)));
    filter.value = filterValue;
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
          if (entry) {
            selected = entry.id;
            fields();
          }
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
    list.replaceChildren();
    rows.length = 0;
    // What is typed is looked for on the whole map.
    const shown = filter.value === 'view' && search.value.trim() ? 'all' : filter.value;
    const groups = labelGroups(candidates, shown, search.value, kindOf, c => (!placeFilter.value || candidatePlace(c) === placeFilter.value) && (visibilityFilter.value === 'all' || visibilityFilter.value === toponymVisibility(settings(), c.id)));
    matches = [...groups.values()].flat();
    page = Math.min(page, Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1));
    let offset = 0;
    for (const [id, title] of FILTERS) {
      const group = groups.get(id)!;
      const visible = group.slice(Math.max(0, page * PAGE_SIZE - offset), Math.max(0, (page + 1) * PAGE_SIZE - offset));
      offset += group.length;
      if (!visible.length) continue;
      list.append(el('h4', 'map-label-group', translate(title)));
      for (const c of visible) list.append(resultRow(c, kindOf(c)));
    }
    count.textContent = matches.length
      ? translate(T.page)
          .replace('{from}', String(page * PAGE_SIZE + 1))
          .replace('{to}', String(Math.min(matches.length, (page + 1) * PAGE_SIZE)))
          .replace('{total}', String(matches.length))
      : translate(T.none);
    previous.hidden = next.hidden = matches.length <= PAGE_SIZE;
    previous.disabled = page === 0;
    next.disabled = (page + 1) * PAGE_SIZE >= matches.length;
    bulk.hidden = !matches.length;
  }

  function resultRow(c: LabelCandidate, kind: string): HTMLElement {
    const row = el('div', 'map-label-result');
    row.dataset.labelId = c.id;
    const field = button('map-label-name');
    const town = candidatePlace(c);
    const place = town && !targetOf(c).town ? places.get(town) : undefined;
    field.append(el('span', '', c.text || translate(T.unnamed)), el('small', 'hint', [kind, place].filter(Boolean).join(' · ')));
    field.onclick = () => select(c.id);
    const eye = button('map-label-icon map-label-eye');
    eye.dataset.labelAction = 'visibility';
    paintRow({ candidate: c, eye });
    eye.onclick = () => {
      setToponymVisibility(settings(), targetOf(c), eyeAction(c));
      if (visibilityFilter.value !== 'all') populate();
      else paintRow({ candidate: c, eye });
      changed();
    };
    row.append(field, eye);
    rows.push({ candidate: c, eye });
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
  function paintRow({ candidate: c, eye }: (typeof rows)[number]): void {
    const drawn = drawnLabelIds()?.has(c.id);
    const preference = toponymVisibility(settings(), c.id);
    const icon = preference === 'hide' ? 'hidden' : drawn ? 'shown' : 'undrawn';
    if (eye.dataset.eye !== icon) {
      eye.dataset.eye = icon;
      eye.replaceChildren(lineIcon(preference === 'hide' ? 'eye-off' : 'eye'));
    }
    eye.hidden = !c.text.trim();
    const description = [VISIBILITY_NAME[preference], c.text.trim() ? (drawn === undefined ? T.waiting : drawn ? T.drawn : T.undrawn) : T.unnamed].map(key => translate(key)).join(' · ');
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
    viewActions.hidden = centerLabel.hidden && enableLayer.hidden && editObject.hidden;
  }
  onDrawnLabelsChange(() => {
    if (!open) return;
    const c = current();
    if (c) paintViewState(c);
    else if (filter.value === 'view' && !search.value.trim()) populate();
    else rows.forEach(paintRow);
  });
  const places = new Map<string, string>();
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
      edit = settings().naming?.labels?.[selected],
      entry = entries.get(selected);
    card.hidden = !c;
    listBox.hidden = !!c;
    rpg.selectionChanged();
    track();
    if (!c) return;
    const town = entry ? settlementKeyOf(entry) : undefined;
    const place = !town ? places.get(candidatePlace(c)) : undefined;
    kind.textContent = [kindOf(c), place].filter(Boolean).join(' · ');
    selectedName.textContent = c.text || translate(T.unnamed);
    const openEditor = editorOf(c);
    editObject.hidden = !openEditor;
    editObject.onclick = openEditor ?? null;
    const free = c.id.startsWith('free:');
    const caption = translate(free ? T.text : T.objectName);
    nameText.textContent = translate(T.rename);
    input.placeholder = c.text ? caption : translate(T.unnamed);
    if (document.activeElement !== input || input.value === input.defaultValue) {
      input.value = town ? (settings().naming?.places?.[town] ?? entry?.text ?? '') : (edit?.text ?? c.text);
      input.defaultValue = input.value;
    }
    const originalParts = generatedParts(c.id) ?? entry?.parts;
    const canKeepGeneric = !town && !!originalParts && !originalParts.opaque && entry?.kind !== 'town' && entry?.kind !== 'village';
    genericRow.hidden = !canKeepGeneric;
    generic.checked = edit?.mode === 'proper';
    const generated = !free && !!entry?.parts && (!entry.reference || !!town) && !c.id.startsWith('osm:');
    other.hidden = !generated;
    profileField.hidden = !generated || !!settings().naming?.toponymCulture;
    originHelp.hidden = !generated || !settings().naming?.toponymCulture;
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
    resetName.hidden = free || !hasToponymOverride(settings(), targetOf(c));
    const original = settings().naming?.features?.[c.id] || settings().naming?.variations?.[`feature:${c.id}`] ? undefined : generatedName(c.id);
    resetName.title = original ? translate(T.restoreNamed).replace('{name}', original) : translate(T.resetName);
    resetAnchor.hidden = free || !edit?.anchor;
    resetStyle.hidden = !edit?.style;
    remove.hidden = !free;
    const preference = toponymVisibility(settings(), c.id);
    visibility.hidden = !c.text.trim();
    visibilityButtons.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(preference === VISIBILITIES[i]));
    });
    paintViewState(c);
  }

  function select(id: string, focus = false): void {
    selected = id;
    setPicking('select');
    fields();
    if (!selected) populate();
    else {
      card.scrollIntoView({ block: 'start' });
      if (focus) {
        input.focus();
        input.select();
      } else selectedName.focus({ preventScroll: true });
    }
  }
  selectedName.tabIndex = -1;
  chooseAnother.onclick = () => {
    select('');
    search.focus();
  };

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
      click = projection ? screenOf(projection, point) : undefined,
      written = writtenBoxes();
    let best: LabelCandidate | undefined,
      distance = click ? PICK_PX : limit;
    for (const c of candidates) {
      if (!c.text) continue;
      const edit = edits()[c.id];
      // Picking reads what the map shows: a label counts only where it is drawn.
      if (edit?.hidden || (drawn && !drawn.has(c.id))) continue;
      const anchor = edit?.anchor ?? c.anchor;
      const box = written.get(c.id);
      const d =
        click && projection
          ? Math.min(screenLabelDistance(projection, click, anchor, edit?.anchor ? undefined : c.path), box ? screenBoxDistance(projection, click, anchor, box) : Infinity)
          : Math.min(Math.hypot(anchor.x - point.x, anchor.y - point.y), edit?.anchor ? Infinity : pathDistance(c.path, point));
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
    select(id, true);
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
        fields();
        changed();
      }),
  );
  function clearTypedName(c: LabelCandidate): void {
    const s = settings();
    const target = targetOf(c);
    if (target.town && s.naming?.places) delete s.naming.places[target.town];
    const edit = s.naming?.labels?.[selected];
    if (edit) {
      delete edit.text;
      delete edit.mode;
    }
  }
  other.onclick = () => {
    const c = current();
    if (!c) return;
    clearTypedName(c);
    varyNames((settings().naming ??= {}), `feature:${selected}`);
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
    const c = current();
    if (!c) return;
    clearTypedName(c);
    const s = settings();
    s.naming ??= {};
    s.naming.features ??= {};
    if (profile.value) s.naming.features[selected] = { ...s.naming.features[selected], profile: profile.value };
    else {
      const feature = s.naming.features[selected];
      if (feature) {
        delete feature.profile;
        if (!Object.keys(feature).length) delete s.naming.features[selected];
      }
    }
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
    places.clear();
    for (const p of world?.settlements ?? []) places.set(p.key, p.name || p.key);
    placeFilter.replaceChildren(new Option(translate(T.allPlaces), ''), ...Array.from(places, ([key, label]) => new Option(label, key)));
    if (Array.from(placeFilter.options).some(o => o.value === place)) placeFilter.value = place;
    // Free labels without text are still selectable until the user types one.
    for (const [id, edit] of Object.entries(settings().naming?.labels ?? {})) if (id.startsWith('free:') && !candidates.some(c => c.id === id) && edit.anchor) candidates.push({ id, kind: 'free', text: edit.text ?? '', anchor: edit.anchor });
    if (selected && !candidates.some(c => c.id === selected)) selected = '';
    cultureForm.sync();
    if (global.open) originForm?.sync();
    categoryTypography.sync();
    rpg.sync();
    syncTowns();
    if (!selected) populate();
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
      const hit = nearest(point, pickOn);
      select(hit?.id ?? '');
      if (!hit || !pickOn) return;
      const entry = entries.get(hit.id),
        town = entry ? settlementKeyOf(entry) : undefined;
      if (town) api.onPlace?.(town);
    },
  };
}
