/** The still skeleton of the workshop page: its boxes, labels and short messages. Nothing here knows the building. */
import { fr, t } from '../catalogue';
import { el } from '../controls';

export const root = el('main', 'atelier workshop');
document.documentElement.lang = fr ? 'fr' : 'en';
document.title = t('Atelier des bâtiments', 'Building workshop') + ' · Magna Urbis';
document.querySelector('#app')!.append(root);
export const header = el('header'),
  brand = el('strong', 'brand', 'Magna Urbis'),
  name = el('input', 'name'),
  tools = el('div', 'tools'),
  planBox = el('section', 'drawing'),
  viewBox = el('section', 'model'),
  planCanvas = el('canvas'),
  volume = el('canvas'),
  inspector = el('aside'),
  inspectorTabs = el('div', 'inspector-tabs'),
  panel = el('div', 'inspector-panel'),
  floors = el('nav', 'floors'),
  status = el('footer'),
  help = el('span'),
  info = el('span', 'measure'),
  warning = el('div', 'warning'),
  notice = el('div', 'notice'),
  progress = el('span', 'waiting'),
  views = el('div', 'views'),
  paperTools = el('div', 'viewport-tools'),
  modelTools = el('div', 'viewport-tools'),
  file = el('input'),
  library = el('select', 'library');
export const deck = el('div', 'deck');
export const meta = el('span', 'identity');
export const tabs = el('div', 'view-tabs');
export const screenSize = matchMedia('(max-width: 940px)');
deck.append(meta, tabs);
file.type = 'file';
file.accept = '.json,.mub,.muproj';
file.hidden = true;
name.maxLength = 100;
name.setAttribute('aria-label', t('Nom du bâtiment', 'Building name'));
library.setAttribute('aria-label', t('Bibliothèque locale', 'Local library'));
planCanvas.setAttribute('aria-label', t('Plan modifiable', 'Editable plan'));
volume.setAttribute('aria-label', t('Aperçu 3D', '3D preview'));
views.append(planBox, viewBox);
planBox.append(planCanvas, paperTools, info);
viewBox.append(volume, modelTools, progress);
status.append(help);
warning.setAttribute('role', 'status');
notice.setAttribute('role', 'status');
tools.setAttribute('role', 'group');
tools.setAttribute('aria-label', t('Outils de l’atelier', 'Workshop tools'));
inspectorTabs.setAttribute('role', 'group');
inspectorTabs.setAttribute('aria-label', t('Onglets de l’inspecteur', 'Inspector tabs'));
panel.id = 'atelier-inspector';
inspector.append(inspectorTabs, panel);
root.append(header, deck, tools, views, inspector, floors, status, notice);
document.querySelector('#boot-splash')?.remove();

let timer: number | undefined;
export function tell(message: unknown) {
  notice.textContent = message instanceof Error ? message.message : String(message);
  clearTimeout(timer);
  timer = window.setTimeout(() => (notice.textContent = ''), 5500);
}
export function safely(run: () => void) {
  try {
    run();
  } catch (error) {
    tell(error);
  }
}
export function heading(s: string) {
  return el('h2', '', s);
}
