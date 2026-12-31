import { button, el } from './controls';
import { t, roofs } from './catalogue';
import type { Drawing } from './surfaces';
import type { Roof } from './types';

const operations: Record<Drawing, [string, string, string]> = {
  add: [t('Ajouter', 'Add'), 'M3 3h12v6h6v12H9v-6H3z M6 9h6m-3-3v6', t('Ajoute un corps sur la surface libre.', 'Add a body in the unoccupied area.')],
  overlay: [t('Superposer', 'Overlay'), 'M3 3h12v6H9v6H3z M9 9h12v12H9z', t('Garde le nouveau corps entier et découpe ceux qu’il recouvre.', 'Keep the new body whole and cut the bodies it overlaps.')],
  union: ['Union', 'M3 3h12v6h6v12H9v-6H3z', t('Réunit les formes touchées.', 'Unite touched shapes.')],
  difference: [t('Retrait', 'Subtract'), 'M3 3h12v6H9v6H3z M13 16h8', t('Creuse le volume ou découpe une cour.', 'Cut a courtyard or recess.')],
  intersection: ['Intersection', 'M3 3h12v12H3z M9 9h12v12H9z M9 12l3-3m-2 6 5-5m-2 5 2-2', t('Conserve la partie commune.', 'Keep the common area.')],
};
const profiles: Record<Roof, string> = {
  auto: 'M2 17l10-9 10 9M6 14v6h12v-6 M17 3v6m-3-3h6',
  gable: 'M2 15l8-8h8l5 8H2 M10 7l6 8M4 15v5h17v-5',
  hip: 'M2 15l6-8h8l6 8zM8 7l3 8M16 7l-3 8 M4 15v5h16v-5',
  cone: 'M3 16L12 3l9 13Q12 21 3 16z M3 16v3q9 5 18 0v-3',
  pyramid: 'M2 16L12 4l10 12zM12 4l-3 12 M4 16v4h16v-4',
  shed: 'M2 15l19-9v9zM4 15v5h16v-5',
  dome: 'M3 16a9 9 0 0 1 18 0zM12 7q-6 5-4 9 M4 16v4h16v-4',
  barrel: 'M2 15q5-16 12 0H2 M8 7h8q5 0 6 8h-8 M3 15v5h18v-5',
  ring: 'M2 15l4-7h12l4 7zM6 8l3 7m9-7-3 7M9 10h6M4 15v5h16v-5',
  tent: 'M2 16Q11 12 12 4q1 8 10 12zM12 4v12 M4 16v4h16v-4',
  flat: 'M2 11h20v4H2zM4 15v5h16v-5',
  none: 'M3 12v8h18v-8M2 16l10-9 10 9 M5 21L19 3',
};
function toolButton(name: string, path: string, action: () => void, active: boolean, hint = name) {
  const b = button('', action, active, hint);
  b.className = 'icon';
  b.setAttribute('aria-label', name);
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  b.append(el('span', '', name));
  return b;
}
export function drawingButtons(selection: Drawing, onChoose: (key: Drawing) => void) {
  return (Object.keys(operations) as Drawing[]).map(k => {
    const [name, path, hint] = operations[k];
    const b = toolButton(name, path, () => onChoose(k), k === selection, name + ' · ' + hint);
    b.dataset.operation = k;
    return b;
  });
}
export function annexButton(action: () => void) {
  return toolButton(
    t('Dépendance', 'Outbuilding'),
    'M2 10l6-5 6 5M3 9v10h9V9M14 14l4-4 4 4M15 13v6h6v-6 M7 19v-5h2v5',
    action,
    false,
    t('Tracer un bâtiment séparé avec sa propre porte au rez-de-chaussée.', 'Draw a separate building with its own outside door on the ground floor.'),
  );
}
export function repeatLevelsButton(action: () => void, disabled: boolean) {
  const name = t('Répéter les niveaux', 'Repeat floors');
  const b = toolButton(name, 'M3 16h18v5H3z M3 9h18v5H3z M6 6V3h12v3', action, false);
  b.disabled = disabled;
  b.dataset.action = 'repeat-floors';
  return b;
}
export function profileButtons(selected: Roof | undefined, onChoose: (key: Roof) => void) {
  return (Object.keys(profiles) as Roof[]).map(k => {
    const b = toolButton(roofs[k], profiles[k], () => onChoose(k), k === selected);
    b.dataset.roof = k;
    return b;
  });
}
