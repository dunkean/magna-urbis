/** RPG pins in the Names and labels panel (the City Bench RPG labels): a switch, a pin type and its text, "Place on map", and the
 * list of placed pins (rename, frame, delete). Pins are `settings.naming.rpgPins`; the map label layer draws them
 * (v2/mapLabels.ts applyRpgPins, render/mapLabels.ts buildMapLabels). */
import type { Vec2 } from '../gen/types';
import type { V2Settings } from './contracts';
import { RPG_PIN_KINDS, type RpgPin, type RpgPinKind } from '../render/mapLabels';
import { onLanguageChange, registerMessages, translate } from './i18n';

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
};
const KIND_FR: Record<RpgPinKind, string> = { stable: 'Écuries', cave: 'Entrée de grotte', inn: 'Auberge', quest: 'Quête', label: 'Étiquette' };
for (const [kind, en] of Object.entries(RPG_PIN_KINDS)) copy(en, KIND_FR[kind as RpgPinKind]);

export function mountRpgPinEditor(
  host: HTMLElement,
  api: { getSettings(): V2Settings; onChange(): void; focus?(point: Vec2): void; map?: HTMLElement },
): { pick(point: Vec2): boolean; cancel(): void; sync(): void } {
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
  const place = document.createElement('button');
  place.type = 'button';
  place.setAttribute('aria-pressed', 'false');
  const list = document.createElement('ol'),
    status = document.createElement('small');
  status.className = 'hint';
  status.setAttribute('role', 'status');
  editor.append(kindField, textField, place, list);
  box.append(toggleRow, editor, status);
  host.append(box);

  let placing = false;
  const naming = () => (api.getSettings().naming ??= {});
  const pins = (): RpgPin[] => (naming().rpgPins ??= []);
  const changed = (): void => {
    if (!pins().length) delete naming().rpgPins;
    api.onChange();
  };
  function setPlacing(on: boolean): void {
    placing = on;
    place.setAttribute('aria-pressed', String(on));
    if (api.map) api.map.style.cursor = on ? 'crosshair' : '';
    status.textContent = on ? translate(T.placing) : '';
  }
  function rows(): void {
    list.replaceChildren(
      ...(api.getSettings().naming?.rpgPins ?? []).map(pin => {
        const li = document.createElement('li'),
          name = document.createElement('input'),
          frame = document.createElement('button'),
          remove = document.createElement('button');
        name.value = pin.text;
        name.maxLength = 120;
        name.setAttribute('aria-label', `${translate(T.text)} · ${translate(RPG_PIN_KINDS[pin.kind])}`);
        name.onchange = () => {
          pin.text = name.value.trim() || translate(RPG_PIN_KINDS[pin.kind]);
          changed();
        };
        frame.type = remove.type = 'button';
        frame.textContent = '◎';
        frame.title = `${translate(T.frame)} · ${translate(RPG_PIN_KINDS[pin.kind])}`;
        remove.textContent = '×';
        remove.title = translate(T.remove);
        frame.onclick = () => api.focus?.({ x: pin.x, y: pin.y });
        remove.onclick = () => {
          pins().splice(pins().indexOf(pin), 1);
          rows();
          changed();
        };
        li.append(name, frame, remove);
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
    if (placing) status.textContent = translate(T.placing);
    rows();
  }
  function sync(): void {
    toggle.checked = !!api.getSettings().naming?.rpgLabels;
    editor.hidden = !toggle.checked;
    if (!toggle.checked) setPlacing(false);
    rows();
  }
  toggle.onchange = () => {
    if (toggle.checked) naming().rpgLabels = true;
    else delete naming().rpgLabels;
    sync();
    api.onChange();
  };
  place.onclick = () => setPlacing(!placing);
  document.addEventListener('keydown', e => {
    if (placing && e.key === 'Escape') setPlacing(false);
  });
  onLanguageChange(locale);
  locale();
  sync();
  return {
    sync,
    cancel: () => setPlacing(false),
    pick(point) {
      if (!placing || !api.getSettings().naming?.rpgLabels) return false;
      const k = kind.value as RpgPinKind;
      pins().push({ id: crypto.randomUUID(), kind: k, text: text.value.trim() || translate(RPG_PIN_KINDS[k]), x: point.x, y: point.y });
      setPlacing(false);
      status.textContent = translate(T.placed);
      rows();
      changed();
      return true;
    },
  };
}
