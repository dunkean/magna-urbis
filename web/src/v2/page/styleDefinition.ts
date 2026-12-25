/**
 * The "Layers and 2D/3D transitions" card of the Advanced style panel: the effective definition of the style on screen
 * (render/style/definition.ts), for reading. The drawing order of the top view and of the tilted view, the style's
 * resolved passes and material modules, and the rules that hand the flat map over to the 3D objects, each with the
 * values it tests and whether it holds in the last frame. It reads the last presented frame and never requests a draw;
 * "Copy as JSON" gives the same definition to a bug report. The "Layers" button beside the style menu opens it.
 */
import type { V2Settings } from '../contracts';
import type { World } from '../../gen/types';
import type { View } from '../../render/view';
import { styleDefinition, type DefinitionLayer, type DefinitionPlace, type StyleDefinition } from '../../render/style/definition';
import { liveStats } from '../../render/live/liveStats';
import type { LiveLayerName } from '../../render/live/contract';
import { resolveSettingsAppearance } from '../appearance';
import { worldTreesAvailable } from '../display/worldVolumes';
import { bindTree, getLanguage, registerMessages, setText, translate } from '../i18n';
import { icon } from './dom';

const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
const T = {
  title: copy('Layers and 2D/3D transitions', 'Calques et transitions 2D/3D'),
  lead: copy(
    'The effective definition of the style on screen: the order its layers are drawn in, bottom first, in the top view and in the tilted view, and the rules that hand the flat map over to the 3D objects. Read from the renderer and the last frame.',
    'La définition effective du style affiché : l’ordre de dessin de ses calques, du bas vers le haut, en vue de dessus et en vue inclinée, et les règles qui font passer la carte plate aux objets 3D. Lue dans le moteur de rendu et la dernière image.',
  ),
  plan: copy('Top view (plan)', 'Vue de dessus (plan)'),
  orbit: copy('Tilted view (orbit)', 'Vue inclinée (orbite)'),
  passes: copy('Resolved passes', 'Passes résolues'),
  modules: copy('Ground modules', 'Modules du sol'),
  rules: copy('2D/3D transition rules', 'Règles de transition 2D/3D'),
  refresh: copy('Refresh', 'Actualiser'),
  json: copy('Copy as JSON', 'Copier en JSON'),
  copied: copy('Style definition copied.', 'Définition du style copiée.'),
  now: copy('now', 'maintenant'),
  yes: copy('yes', 'oui'),
  no: copy('no', 'non'),
  unknown: copy('not measured', 'non mesuré'),
  drawn: copy('drawn', 'dessiné'),
  idle: copy('not drawn', 'non dessiné'),
  off: copy('off', 'désactivé'),
  noFrame: copy('Draw a map first: the order is read from the renderer.', 'Dessinez d’abord une carte : l’ordre est lu dans le moteur de rendu.'),
  openHelp: copy('Layer order and 2D/3D transition rules of this style', 'Ordre des calques et règles de transition 2D/3D de ce style'),
  camera: copy('Camera', 'Caméra'),
  style: copy('Style', 'Style'),
};
const LAYERS: Record<LiveLayerName, string> = {
  ground: copy('Ground (relief, land, woods)', 'Sol (relief, terres, bois)'),
  water: copy('Water', 'Eau'),
  overlay: copy('Land use, roads and map ink', 'Occupation du sol, routes et encre'),
  stamps: copy('Brush stamps', 'Tampons au pinceau'),
  city: copy('Town plan', 'Plan des villes'),
  buildings: copy('Buildings', 'Bâtiments'),
  open: copy('Houses with their roof off', 'Maisons sans leur toit'),
  trees: copy('3D trees', 'Arbres 3D'),
  banks: copy('Bank plants', 'Plantes des berges'),
  cave: copy('Underdark', 'Outreterre'),
  text: copy('Labels', 'Étiquettes'),
};
const PLACES: Record<DefinitionPlace, string> = { flat: copy('flat', 'à plat'), relief: copy('relief mesh', 'maillage du relief'), drape: copy('in the map drape', 'dans le drapé'), volume: copy('standing 3D', 'debout en 3D'), screen: copy('screen', 'écran') };

export interface StyleDefinitionBindings {
  getSettings(): V2Settings;
  getWorld(): World | undefined;
  view(): View | undefined;
  /** Whether the card is visible: a closed panel skips the refresh. */
  isOpen(): boolean;
  toast(message: string, error?: boolean): void;
}

export function mountStyleDefinition(bindings: StyleDefinitionBindings): { card: HTMLElement; heading: HTMLElement; sync(): void } {
  registerMessages(messages);
  const card = document.createElement('section');
  card.className = 'advanced-card style-definition-card';
  card.id = 'style-definition';
  const heading = document.createElement('h3');
  heading.id = 'style-definition-title';
  card.setAttribute('aria-labelledby', heading.id);
  setText(heading, T.title);
  const lead = document.createElement('p');
  lead.className = 'hint';
  lead.textContent = T.lead;
  const actions = document.createElement('div');
  actions.className = 'style-studio-row';
  const refresh = document.createElement('button'),
    json = document.createElement('button');
  for (const [b, label] of [
    [refresh, T.refresh],
    [json, T.json],
  ] as const) {
    b.type = 'button';
    b.className = 'small';
    b.textContent = label;
    actions.append(b);
  }
  const body = document.createElement('div');
  body.className = 'style-definition-body';
  card.append(heading, lead, actions, body);
  bindTree(card);

  let last: StyleDefinition | undefined;
  const read = (): StyleDefinition | undefined => {
    const settings = bindings.getSettings(),
      world = bindings.getWorld();
    return styleDefinition({ plan: resolveSettingsAppearance(settings, world, 'view2d'), orbit: resolveSettingsAppearance(settings, world, 'view3d'), stats: liveStats(), view: bindings.view(), treesOffered: worldTreesAvailable(world, settings) });
  };
  const fr = () => getLanguage() === 'fr';
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  /** A value of the renderer (an identifier or a number): never translated. */
  const keep = (text: string, className?: string) => {
    const node = el('code', text, className);
    node.dataset.l10nKeep = '';
    return node;
  };
  const layerList = (rows: DefinitionLayer[]) => {
    const list = el('ol', undefined, 'style-definition-layers');
    for (const row of rows) {
      const item = el('li');
      if (row.configured === false) item.classList.add('style-definition-off');
      const state = row.configured === false ? T.off : row.drawn === undefined ? '' : row.drawn ? T.drawn : T.idle;
      item.append(el('strong', translate(LAYERS[row.id])), document.createTextNode(` · ${translate(PLACES[row.place])}`), state ? el('span', ` · ${translate(state)}`, 'hint') : '', el('br'), keep(row.program, 'hint'));
      list.append(item);
    }
    return list;
  };
  const render = (d: StyleDefinition | undefined): void => {
    body.replaceChildren();
    if (!d) return;
    const facts = el('p', undefined, 'style-definition-facts');
    facts.append(
      el('span', `${translate(T.style)} : `),
      keep(`${d.style.preset} · ${d.style.effectiveVariant} · ${d.style.material ?? '—'} · ${d.style.quality}`),
      ...(d.camera ? [el('br'), el('span', `${translate(T.camera)} : `), keep(`${d.camera.tilted ? 'tilted' : 'top'} · pitch ${d.camera.pitchDeg}° · yaw ${d.camera.yawDeg}°`)] : []),
    );
    body.append(facts);
    if (d.plan.every(row => row.configured === undefined)) body.append(el('p', translate(T.noFrame), 'hint'));
    const columns = el('div', undefined, 'style-definition-columns');
    const planColumn = el('div'),
      orbitColumn = el('div');
    planColumn.append(el('h4', translate(T.plan)), layerList(d.plan));
    orbitColumn.append(el('h4', translate(T.orbit)), layerList(d.orbit));
    columns.append(planColumn, orbitColumn);
    body.append(columns);
    const passes = el('p', undefined, 'style-definition-passes');
    passes.append(el('strong', `${translate(T.passes)} : `), keep(d.passes.map(p => (p.enabled === false ? `(${p.id})` : p.id)).join(' → ')), el('br'), el('strong', `${translate(T.modules)} : `), keep(d.style.modules.join(', ') || '—'));
    body.append(passes);
    body.append(el('h4', translate(T.rules)));
    const rules = el('dl', undefined, 'style-definition-rules');
    for (const rule of d.rules) {
      const title = el('dt');
      title.dataset.rule = rule.id;
      title.dataset.l10nKeep = '';
      title.textContent = rule.title[fr() ? 1 : 0];
      if (rule.now !== undefined) title.append(el('span', ` · ${translate(T.now)} : ${translate(rule.now ? T.yes : T.no)}`, rule.now ? 'style-definition-now' : 'hint'));
      const detail = el('dd');
      const condition = el('span', rule.condition[fr() ? 1 : 0]);
      condition.dataset.l10nKeep = '';
      detail.append(
        condition,
        el('br'),
        keep(
          Object.entries(rule.values)
            .map(([k, v]) => `${k}=${v}`)
            .join(' · '),
          'hint',
        ),
      );
      rules.append(title, detail);
    }
    body.append(rules);
  };
  const sync = (): void => {
    if (!bindings.isOpen()) return;
    last = read();
    render(last);
  };
  refresh.onclick = sync;
  json.onclick = () => {
    last = read();
    render(last);
    void navigator.clipboard?.writeText(JSON.stringify(last, null, 2)).then(
      () => bindings.toast(translate(T.copied)),
      error => bindings.toast(String(error), true),
    );
  };
  return { card, heading, sync };
}

/** The "Layers" button beside the style menu: opens the Advanced style panel at the definition card. */
export function styleDefinitionButton(open: () => void): HTMLButtonElement {
  registerMessages(messages);
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'style-definition-open';
  button.className = 'style-definition-open';
  button.innerHTML = icon('display-layers', 16);
  button.title = T.openHelp;
  button.setAttribute('aria-label', T.openHelp);
  button.onclick = open;
  bindTree(button);
  return button;
}
