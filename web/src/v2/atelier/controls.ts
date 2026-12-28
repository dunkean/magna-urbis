import { t, type Choices } from './catalogue';
import type { Tool } from './tools';
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
export function row(...children: HTMLElement[]) {
  const node = el('div', 'row');
  node.append(...children);
  return node;
}
export function button(text: string, run: () => void, active = false, hint = text) {
  const node = el('button', '', text);
  node.type = 'button';
  node.title = hint;
  node.onclick = run;
  if (active) node.setAttribute('aria-pressed', 'true');
  return node;
}
export function field(text: string, control: HTMLElement) {
  const node = el('label');
  node.append(el('span', '', text), control);
  return node;
}
export function select<T extends string>(label: string, values: Choices, value: T, change: (value: T) => void) {
  const node = el('select');
  const choices = Object.hasOwn(values, value) ? values : { [value]: value, ...values };
  for (const [id, title] of Object.entries(choices)) node.add(new Option(title, id));
  node.value = value;
  node.onchange = () => change(node.value as T);
  return field(label, node);
}
export function number(label: string, value: number, min: number, max: number, step: number, change: (value: number) => void) {
  const node = el('input');
  Object.assign(node, { type: 'number', min, max, step, value });
  node.onchange = () => {
    const v = node.valueAsNumber;
    if (Number.isFinite(v) && v >= min && v <= max) change(v);
    else node.value = String(value);
  };
  return field(label, node);
}
const glyphs = {
  select: 'M5 3l14 10-7 1-3 7z',
  rectangle: 'M3 5h18v14H3z',
  circle: 'M12 3a9 9 0 1 0 .01 0z',
  polygon: 'M12 2l10 8-4 11H6L2 10z',
  entrance: 'M12 20h8V4h-8M2 12h13m-4-4 4 4-4 4',
  pickRoom: 'M3 3h18v18H3z M9 8l9 6-4 1-2 4z',
  drawWall: 'M3 20V6h10v8h8 M6 20V9h4v8h11',
  room: 'M3 3h18v18H3zM3 13h8m4 0h6M9 3v10',
  split: 'M3 4h18v16H3zM12 4v16',
  merge: 'M2 4h20v16H2zM3 12h6l-3-3m3 3-3 3m15-3h-6l3-3m-3 3 3 3',
  wall: 'M11 3h2v18h-2zM3 12h5m-3-3-3 3 3 3m11-3h5m-2-3 3 3-3 3',
  door: 'M2 20h4V5m0 0a15 15 0 0 1 15 15h1',
  window: 'M3 4h18v16H3zM12 4v16M3 12h18',
  furniture: 'M4 13V5h16v8M4 17v4m16-4v4M2 11h3v3h14v-3h3v6H2z',
  stairs: 'M2 20h5v-5h5v-5h5V5h5',
  erase: 'M2 14 13 3l8 8-10 10H9zM8 8l8 8m-6 5h12',
  move: 'M2 12h20m-3-3 3 3-3 3M5 9l-3 3 3 3m9-13v20M9 5l3-3 3 3m-6 14 3 3 3-3',
  undo: 'M9 5l-6 6 6 6M4 11h10q7 0 7 9',
  redo: 'M15 5l6 6-6 6M20 11H10q-7 0-7 9',
  fit: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  save: 'M12 2v13m-5-5 5 5 5-5M4 16v5h16v-5',
};
export function icon(name: keyof typeof glyphs, title: string, run: () => void, active = false) {
  const b = button('', run, active, title);
  b.className = 'icon';
  b.setAttribute('aria-label', title);
  b.dataset.action = name;
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + glyphs[name] + '"/></svg>';
  return b;
}
export const commands: Record<Tool, [string, string]> = {
  select: [t('Sélection', 'Select'), t('Déplacez un contour ou ses sommets. Molette pour zoomer.', 'Drag an outline or a vertex. Scroll to zoom.')],
  rectangle: [t('Rectangle', 'Rectangle'), t('Glissez entre deux coins opposés.', 'Drag between opposite corners.')],
  circle: [t('Cercle', 'Circle'), t('Tirez du centre vers le bord.', 'Drag from the centre to the edge.')],
  polygon: [t('Polygone', 'Polygon'), t('Cliquez les sommets puis appuyez sur Entrée.', 'Click the vertices, then press Enter.')],
  entrance: [t('Entrée', 'Entrance'), t('Indiquez le côté de la porte principale au rez-de-chaussée.', 'Mark the front door side on the ground floor.')],
  pickRoom: [t('Sélection', 'Select'), t('Cliquez dans une pièce pour modifier sa fonction et son sol.', 'Select a room to change its use and flooring.')],
  drawWall: [t('Tracer un mur', 'Draw wall'), t('Tracez des segments. Entrée termine le mur, Échap quitte le tracé.', 'Draw segments. Enter finishes the wall, Escape exits drawing.')],
  room: [t('Affecter', 'Assign'), t('Choisissez une fonction puis cliquez dans la pièce.', 'Choose a use and click in the room.')],
  split: [t('Cloison', 'Divide'), t('Tracez une ligne à travers la pièce.', 'Draw a line across a room.')],
  merge: [t('Réunir', 'Merge'), t('Glissez d’une pièce à une pièce voisine.', 'Drag from one room into its neighbour.')],
  wall: [t('Déplacer mur', 'Move wall'), t('Tirez la cloison vers sa nouvelle position.', 'Drag a partition to its new position.')],
  door: [t('Porte', 'Door'), t('Cliquez sur le mur à percer.', 'Click a wall for the doorway.')],
  window: [t('Fenêtre', 'Window'), t('Cliquez sur une façade.', 'Click an exterior wall.')],
  furniture: [t('Meuble', 'Furnish'), t('Cliquez dans une pièce pour placer le meuble.', 'Click inside a room to place furniture.')],
  stairs: [t('Escalier', 'Stairs'), t('Placez la volée vers le niveau supérieur.', 'Place the stairs to the next floor.')],
  erase: [t('Effacer', 'Erase'), t('Cliquez sur une ouverture, un escalier ou un meuble.', 'Click an opening, stair or furnishing.')],
  move: [t('Déplacer', 'Move'), t('Glissez un meuble, un escalier ou une ouverture.', 'Drag furniture, stairs or an opening.')],
};
