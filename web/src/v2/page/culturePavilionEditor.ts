import { validPavilion, type CulturePavilion } from '../culturePavilion';
import { registerMessages, setText } from '../i18n';
import './culturePavilionEditor.css';

const words = {
  'Design a roof pavilion': 'Dessiner un pavillon de toiture',
  'No compatible house roof could support the pavilion.': 'Aucune maison ne peut accueillir ce pavillon sur son toit.',
  'Replaces the roof on simple, unedited homes with a terrace and a raised volume.': 'Remplace le toit des maisons simples non retouchées par une terrasse et un volume surélevé.',
  'Clear the outline, then select 3 to 12 corners in order. Select a corner again to remove it.': 'Effacez le contour puis placez 3 à 12 sommets dans l’ordre. Recliquez sur un sommet pour le retirer.',
  'Pavilion outline': 'Contour du pavillon',
  'Clear outline': 'Effacer le contour',
  'Example outline': 'Exemple de contour',
  'Wall height (m)': 'Hauteur des murs (m)',
  'Roof rise (m, 0 for flat)': 'Hauteur du toit (m, 0 pour un toit plat)',
  'Use a convex outline of at least six squares, without crossing or aligned corners.': 'Tracez un contour convexe d’au moins six cases, sans croisement ni sommets alignés.',
};
registerMessages(Object.fromEntries(Object.entries(words).map(([en, fr]) => [en, { en, fr }])));

const example = (): CulturePavilion['contour'] => [
  [2, 2],
  [7, 2],
  [9, 5],
  [7, 8],
  [2, 8],
];
const directions = new Map([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
]);

export function culturePavilionEditor(parent: HTMLElement, changed: () => void) {
  const enabled = document.createElement('input');
  enabled.type = 'checkbox';
  const toggle = document.createElement('label');
  toggle.className = 'checkline';
  const title = document.createElement('span');
  setText(title, 'Design a roof pavilion');
  toggle.append(enabled, title);
  const body = document.createElement('div');
  body.className = 'culture-pavilion';
  body.hidden = true;
  parent.append(toggle, body);
  for (const text of ['Replaces the roof on simple, unedited homes with a terrace and a raised volume.', 'Clear the outline, then select 3 to 12 corners in order. Select a corner again to remove it.']) {
    const help = document.createElement('p');
    help.className = 'hint';
    setText(help, text);
    body.append(help);
  }
  const grid = document.createElement('div');
  grid.className = 'culture-pavilion-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Pavilion outline');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  const outline = document.createElementNS(svg.namespaceURI!, 'polygon');
  svg.append(outline);
  grid.append(svg);
  body.append(grid);
  let contour = example();
  const dots: HTMLButtonElement[] = [];
  for (let y = 1; y <= 9; y++)
    for (let x = 1; x <= 9; x++) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', x + ', ' + y);
      dot.style.left = x * 10 + '%';
      dot.style.top = y * 10 + '%';
      dot.tabIndex = dots.length ? -1 : 0;
      dot.onfocus = () => dots.forEach(other => (other.tabIndex = other === dot ? 0 : -1));
      dot.onkeydown = event => {
        const step = directions.get(event.key);
        if (!step) return;
        event.preventDefault();
        event.stopPropagation();
        const a = x + step[0],
          b = y + step[1];
        if (a >= 1 && a <= 9 && b >= 1 && b <= 9) dots[(b - 1) * 9 + a - 1].focus();
      };
      dot.onclick = () => {
        const index = contour.findIndex(([a, b]) => a === x && b === y);
        if (index >= 0) contour.splice(index, 1);
        else if (contour.length < 12) contour.push([x, y]);
        update();
      };
      grid.append(dot);
      dots.push(dot);
    }
  const warning = document.createElement('small');
  warning.setAttribute('role', 'alert');
  setText(warning, 'Use a convex outline of at least six squares, without crossing or aligned corners.');
  body.append(warning);
  for (const label of ['Clear outline', 'Example outline']) {
    const button = document.createElement('button');
    button.className = 'quiet small';
    button.type = 'button';
    setText(button, label);
    button.onclick = () => {
      contour = label === 'Clear outline' ? [] : example();
      update();
    };
    body.append(button);
  }
  const dimension = (label: string, value: number, min: number, max: number) => {
    const row = document.createElement('label'),
      caption = document.createElement('span'),
      input = document.createElement('input');
    row.className = 'label';
    setText(caption, label);
    Object.assign(input, { type: 'number', min, max, step: 'any', value, required: true });
    input.oninput = update;
    row.append(caption, input);
    body.append(row);
    return input;
  };
  const height = dimension('Wall height (m)', 2.8, 1, 6),
    rise = dimension('Roof rise (m, 0 for flat)', 1.6, 0, 4);
  const read = (): CulturePavilion | undefined => (enabled.checked ? { contour, height: height.valueAsNumber, rise: rise.valueAsNumber } : undefined);
  function draw() {
    body.hidden = !enabled.checked;
    if (body.hidden) return;
    outline.setAttribute('points', contour.map(p => p.join(',')).join(' '));
    const picked = new Set(contour.map(([x, y]) => (y - 1) * 9 + x - 1));
    dots.forEach((dot, i) => dot.setAttribute('aria-pressed', String(picked.has(i))));
    warning.hidden = !!validPavilion({ contour, height: 2, rise: 1 });
    grid.classList.toggle('invalid', !warning.hidden);
  }
  function update() {
    draw();
    changed();
  }
  enabled.onchange = update;
  return {
    read,
    set(recipe?: CulturePavilion) {
      enabled.checked = !!recipe;
      if (recipe) {
        contour = structuredClone(recipe.contour);
        height.valueAsNumber = recipe.height;
        rise.valueAsNumber = recipe.rise;
      }
      draw();
    },
  };
}
