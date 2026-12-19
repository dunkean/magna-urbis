/** RPG pins in the Names and labels panel: a switch, a pin type and its text, "Place on map", and the
 * list of placed pins (rename, frame, delete). Pins are `settings.naming.rpgPins`; the map label layer draws them
 * (v2/mapLabels.ts applyRpgPins, render/mapLabels.ts buildMapLabels). */
import type { Vec2 } from '../gen/types';
import type { V2Settings } from './contracts';
import { ANNOTATION_MAX_LENGTH, RPG_PIN_KINDS, type RpgPin, type RpgPinKind } from '../render/mapLabels';
import { onLanguageChange, registerMessages, translate } from './i18n';
import { labelField, mountLabelZoom, mountLabelTypography } from './labelStyleEditor';
import { pinPosition } from './mapLabels';

const copy = (en: string, fr: string): string => {
  registerMessages({ [en]: { en, fr } });
  return en;
};
const T = {
  enabled: copy('RPG pins and labels', 'Épingles et étiquettes JDR'),
  enabledHelp: copy('Shows the RPG pins on the map, in 2D, 3D and exports.', 'Affiche les épingles JDR sur la carte, en 2D, en 3D et dans les exports.'),
  kind: copy('Pin type', 'Type de repère'),
  text: copy('Pin label', 'Étiquette du repère'),
  placeholder: copy('Place name…', 'Nom du lieu…'),
  place: copy('Place on map', 'Placer sur la carte'),
  placing: copy('Click on the map where the pin goes. Esc cancels.', 'Cliquez sur la carte pour poser le repère. Échap pour annuler.'),
  placed: copy('Pin placed.', 'Repère posé.'),
  frame: copy('Frame', 'Cadrer'),
  remove: copy('Delete pin', 'Supprimer le repère'),
  move: copy('Move pin', 'Déplacer le repère'),
  moving: copy('Click the new position. Esc cancels.', 'Cliquez sur le nouvel emplacement. Échap pour annuler.'),
  attach: copy('Attach to selected place', 'Rattacher au lieu sélectionné'),
  linked: copy('Attached to {name}', 'Rattaché à {name}'),
  details: copy('Pin details', 'Détails du repère'),
  description: copy('Pin description', 'Description du repère'),
};
const KIND_FR: Record<RpgPinKind, string> = { stable: 'Écuries', cave: 'Entrée de grotte', inn: 'Auberge', quest: 'Quête', label: 'Étiquette', bench: 'Banc', fountain: 'Fontaine', lamp: 'Lampadaire' };
for (const [kind, en] of Object.entries(RPG_PIN_KINDS)) copy(en, KIND_FR[kind as RpgPinKind]);

type PinPlace = { id: string; text: string; anchor: Vec2 };

export function mountRpgPinEditor(host: HTMLElement, api: { getSettings(): V2Settings; onChange(): void; focus?(point: Vec2): void; map?: HTMLElement; selectedPlace(): PinPlace | undefined; placeById(id: string): PinPlace | undefined; onStart?(): void }) {
  const box = document.createElement('section');
  box.className = 'map-label-rpg';
  const toggleRow = document.createElement('label'),
    toggle = document.createElement('input'),
    toggleText = document.createElement('span');
  toggleRow.className = 'map-label-check';
  toggle.type = 'checkbox';
  toggleRow.append(toggle, toggleText);
  const editor = document.createElement('div');
  const field = (control: HTMLElement): [HTMLLabelElement, HTMLSpanElement] => {
    const l = document.createElement('label'),
      s = document.createElement('span');
    l.className = 'map-label-field';
    l.append(s, control);
    return [l, s];
  };
  const kind = document.createElement('select'),
    text = document.createElement('input');
  text.type = 'text';
  text.maxLength = 120;
  const [kindField, kindText] = field(kind),
    [textField, textText] = field(text);
  const place = document.createElement('button'),
    attach = document.createElement('input');
  attach.type = 'checkbox';
  const attachField = labelField(T.attach, attach);
  place.type = 'button';
  place.setAttribute('aria-pressed', 'false');
  const list = document.createElement('ol'),
    status = document.createElement('small');
  status.className = 'hint';
  status.setAttribute('role', 'status');
  editor.append(kindField, textField, attachField, place, list);
  box.append(toggleRow, editor, status);
  host.append(box);

  let placing: { pinId?: string } | undefined;
  const openDetails = new Set<string>();
  const naming = () => (api.getSettings().naming ??= {});
  const pins = (): RpgPin[] => (naming().rpgPins ??= []);
  const changed = (): void => {
    if (!pins().length) delete naming().rpgPins;
    api.onChange();
  };
  const livePin = (id: string): RpgPin | undefined => api.getSettings().naming?.rpgPins?.find(pin => pin.id === id);
  function setPlacing(next?: { pinId?: string }): void {
    if (next) api.onStart?.();
    if (api.map && (next || placing)) api.map.style.cursor = next ? 'crosshair' : '';
    placing = next;
    place.setAttribute('aria-pressed', String(!!next && !next.pinId));
    status.textContent = next ? translate(next.pinId ? T.moving : T.placing) : '';
  }
  function selectionChanged(): void {
    const selected = api.selectedPlace();
    attach.disabled = !selected;
    attachField.title = selected?.text ?? '';
  }
  const disposers: (() => void)[] = [];
  function rows(): void {
    for (const dispose of disposers.splice(0)) dispose();
    list.replaceChildren(
      ...(api.getSettings().naming?.rpgPins ?? []).map(pin => {
        const li = document.createElement('li'),
          name = document.createElement('input'),
          frame = document.createElement('button'),
          move = document.createElement('button'),
          remove = document.createElement('button');
        name.value = pin.text;
        name.maxLength = 120;
        name.setAttribute('aria-label', `${translate(T.text)} · ${translate(RPG_PIN_KINDS[pin.kind])}`);
        name.onchange = () => {
          const current = livePin(pin.id);
          if (!current) return;
          current.text = name.value.trim() || translate(RPG_PIN_KINDS[pin.kind]);
          changed();
        };
        frame.type = move.type = remove.type = 'button';
        frame.textContent = '◎';
        frame.title = `${translate(T.frame)} · ${translate(RPG_PIN_KINDS[pin.kind])}`;
        frame.setAttribute('aria-label', frame.title);
        move.textContent = translate(T.move);
        move.onclick = () => setPlacing(placing?.pinId === pin.id ? undefined : { pinId: pin.id });
        remove.textContent = '×';
        remove.title = translate(T.remove);
        remove.setAttribute('aria-label', remove.title);
        const owner = (): PinPlace | undefined => (pin.place ? api.placeById(pin.place.id) : undefined);
        frame.onclick = () => {
          const current = livePin(pin.id);
          if (current) api.focus?.(pinPosition(current, owner()?.anchor));
        };
        remove.onclick = () => {
          const index = pins().findIndex(current => current.id === pin.id);
          if (index < 0) return;
          if (placing?.pinId === pin.id) setPlacing();
          pins().splice(index, 1);
          openDetails.delete(pin.id);
          rows();
          changed();
        };
        const details = document.createElement('details'),
          summary = document.createElement('summary'),
          description = document.createElement('textarea');
        details.open = openDetails.has(pin.id);
        details.ontoggle = () => {
          if (details.open) openDetails.add(pin.id);
          else openDetails.delete(pin.id);
        };
        summary.textContent = translate(T.details);
        description.value = pin.description ?? '';
        description.maxLength = ANNOTATION_MAX_LENGTH;
        description.rows = 2;
        description.onchange = () => {
          const current = livePin(pin.id);
          if (!current) return;
          if (description.value.trim()) current.description = description.value.trim();
          else delete current.description;
          changed();
        };
        details.append(summary, labelField(T.description, description));
        if (pin.place) {
          const link = document.createElement('small');
          link.textContent = translate(T.linked).replace('{name}', owner()?.text || pin.place.id);
          details.append(link);
        }
        const typography = mountLabelTypography(details, updated => {
          const current = livePin(pin.id);
          if (!current) return;
          if (updated) current.typography = updated;
          else delete current.typography;
          changed();
        });
        typography.sync(pin.typography, pin.text, api.getSettings().naming?.labelTypography?.pins);
        disposers.push(typography.dispose);
        const zoom = mountLabelZoom(details, range => {
          const current = livePin(pin.id);
          if (!current) return;
          if (range.minScale !== undefined || range.maxScale !== undefined) current.zoom = range;
          else delete current.zoom;
          changed();
        });
        zoom.sync(pin.zoom);
        li.append(name, frame, move, remove, details);
        return li;
      }),
    );
  }
  function locale(): void {
    toggleText.textContent = translate(T.enabled);
    toggleRow.title = translate(T.enabledHelp);
    kindText.textContent = translate(T.kind);
    textText.textContent = translate(T.text);
    text.placeholder = translate(T.placeholder);
    place.textContent = translate(T.place);
    const chosen = kind.value;
    kind.replaceChildren(...Object.entries(RPG_PIN_KINDS).map(([value, label]) => new Option(translate(label), value)));
    if (chosen) kind.value = chosen;
    if (placing) status.textContent = translate(placing.pinId ? T.moving : T.placing);
    rows();
  }
  function sync(): void {
    toggle.checked = !!api.getSettings().naming?.rpgLabels;
    editor.hidden = !toggle.checked;
    if (!toggle.checked || (placing?.pinId && !livePin(placing.pinId))) setPlacing();
    selectionChanged();
    rows();
  }
  toggle.onchange = () => {
    if (toggle.checked) naming().rpgLabels = true;
    else delete naming().rpgLabels;
    sync();
    api.onChange();
  };
  place.onclick = () => setPlacing(placing && !placing.pinId ? undefined : {});
  document.addEventListener('keydown', e => {
    if (placing && e.key === 'Escape') setPlacing();
  });
  onLanguageChange(locale);
  locale();
  sync();
  return {
    sync,
    selectionChanged,
    cancel: () => setPlacing(),
    pick(point: Vec2) {
      if (!placing || !api.getSettings().naming?.rpgLabels) return false;
      const k = kind.value as RpgPinKind;
      const creating = !placing.pinId;
      const pin: RpgPin | undefined = placing.pinId ? livePin(placing.pinId) : { id: crypto.randomUUID(), kind: k, text: text.value.trim() || translate(RPG_PIN_KINDS[k]), x: point.x, y: point.y };
      if (!pin) {
        setPlacing();
        return true;
      }
      const owner = creating && attach.checked ? api.selectedPlace() : pin.place ? api.placeById(pin.place.id) : undefined;
      pin.x = point.x;
      pin.y = point.y;
      if (owner) pin.place = { id: owner.id, dx: point.x - owner.anchor.x, dy: point.y - owner.anchor.y };
      else delete pin.place;
      if (creating) pins().push(pin);
      setPlacing();
      status.textContent = translate(T.placed);
      rows();
      changed();
      return true;
    },
  };
}
