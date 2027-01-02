import type { Pt } from '../ui/cityShapeEditor';
import type { View } from '../render/view';
import type { QuarterOverride, BlockOverride, ParcelOverride } from '../../../rust/bridge/urbanConfig';
import { setText } from './i18n';

type Edit = QuarterOverride | BlockOverride | ParcelOverride;
/** The next iteration of an area's local draw (its dice): the share code stores its index. */
export const rerolledArea = (edit: Edit | undefined): Edit => ({ ...edit, salt: (edit?.salt ?? 0) + 1 });
type Kind = 'quarter' | 'block' | 'parcel';
const label = (fr: boolean, en: string, french: string): string => (fr ? french : en);
const button = (host: HTMLElement, text: string, action: () => void): void => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'small';
  setText(b, text);
  b.onclick = action;
  host.append(b);
};

/** The dice of a selected area: the next local draw, other fields of its native override kept. Culture, role and street
 * pattern are fields of the area's Edit tab (`urbanControls`), whose role list is the engine's district catalogue. */
export function mountSubdivisionActions(host: HTMLElement, opts: { kind: Kind; french: boolean; get: () => Edit | undefined; apply: (value: Edit) => void; rerollBuildings?: () => void; shape: { outer: Pt[]; holes?: Pt[][] }; map: HTMLElement; getView: () => View }): void {
  const { french, get, apply } = opts;
  host.classList.add('v2-edit-actions');
  const dice = document.createElement('button');
  dice.type = 'button';
  dice.className = 'settlement-reroll subdivision-reroll';
  dice.innerHTML = '<i class="art art-dice" aria-hidden="true"></i>';
  const title = opts.kind === 'quarter' ? label(french, 'Reroll the quarter: new streets, blocks and houses', 'Relancer le quartier : nouvelles rues, îlots et maisons') : label(french, 'New random layout and descendants', 'Nouveau plan aléatoire et descendants');
  dice.title = title;
  dice.setAttribute('aria-label', title);
  dice.onclick = () => apply(rerolledArea(get()));
  host.append(dice);
  if (!opts.rerollBuildings) return;
  // Other houses on the same plan: the buildings of the area take new seeds; its streets, blocks and lots stay.
  const houses = document.createElement('button');
  houses.type = 'button';
  houses.className = 'small subdivision-reroll-houses';
  houses.textContent = label(french, 'Other houses', 'Autres maisons');
  houses.title = label(french, 'New random houses on the same plan', 'Nouvelles maisons aléatoires sur le même plan');
  houses.onclick = opts.rerollBuildings;
  host.append(houses);
}

const kindName = (french: boolean, kind: Kind): string => (kind === 'quarter' ? label(french, 'Quarter', 'Quartier') : kind === 'block' ? label(french, 'Block', 'Îlot') : label(french, 'Parcel', 'Parcelle'));

/** Deleted items cannot be picked from the map, so expose their saved IDs in the place inspector. A deleted piece of a
 * split area names its part. */
export function mountDeletedSubdivisions(host: HTMLElement, french: boolean, entries: { kind: Kind; id: string; part?: number }[], restore: (kind: Kind, id: string, part?: number) => void): void {
  if (!entries.length) return;
  const details = document.createElement('details');
  details.className = 'section';
  details.dataset.deletedAreas = String(entries.length);
  const summary = document.createElement('summary');
  summary.textContent = label(french, 'Restore deleted areas', 'Restaurer les zones supprimées');
  details.append(summary);
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'control-grid';
    const name = document.createElement('span');
    name.textContent = `${kindName(french, entry.kind)} · ${entry.id}${entry.part !== undefined ? ` · ${label(french, 'part', 'partie')} ${entry.part + 1}` : ''}`;
    row.append(name);
    button(row, label(french, 'Restore', 'Restaurer'), () => restore(entry.kind, entry.id, entry.part));
    details.append(row);
  }
  host.append(details);
}

/** One field of the group form: its current value over the selection (mixed or shared). */
export interface GroupFieldView {
  field: string;
  mixed: boolean;
  value?: unknown;
  values: unknown[];
  numeric: boolean;
}
const FIELD_NAMES: Record<string, [string, string]> = {
  culture: ['Culture', 'Culture'],
  buildingCulture: ['Building culture', 'Culture du bâti'],
  tissue: ['Street pattern', 'Trame'],
  role: ['Type', 'Type'],
  zone: ['Zone', 'Zone'],
  density: ['Density', 'Densité'],
  wealth: ['Wealth', 'Richesse'],
  function: ['Use', 'Usage'],
  households: ['Households', 'Ménages'],
  enclosure: ['Fence', 'Clôture'],
};
/** The group form of a multi-selection (E28): one input per field, a shared value shown as is, mixed values as a
 * "Mixed" placeholder; only edited inputs are applied, so the other properties keep their own values. A type filter
 * narrows the areas written, and `describe` says which areas are written and why the others are not. Nothing is
 * written until "Apply to {n}". Empty input = unchanged; "-" = back to the parent's value. */
export function mountGroupEditor(
  host: HTMLElement,
  opts: {
    french: boolean;
    fields: GroupFieldView[];
    filters: { value: string; label: string }[];
    describe: (filter: string, pending: Record<string, string>) => { eligible: number; excluded: { id: string; reason: string }[]; pending: string[] };
    apply: (filter: string, pending: Record<string, string>) => void;
  },
): { pending(): Record<string, string> } {
  const { french } = opts;
  const box = document.createElement('details');
  box.className = 'section subdivision-group';
  box.open = true;
  const summary = document.createElement('summary');
  summary.textContent = label(french, 'Edit selected areas together', 'Modifier les zones sélectionnées ensemble');
  box.append(summary);
  const pending: Record<string, string> = {};
  const filter = document.createElement('select');
  filter.dataset.groupFilter = '';
  filter.setAttribute('aria-label', label(french, 'Type filter', 'Filtre de type'));
  for (const option of [{ value: '', label: label(french, 'All types', 'Tous les types') }, ...opts.filters]) {
    const o = document.createElement('option');
    o.value = option.value;
    o.textContent = option.label;
    filter.append(o);
  }
  const grid = document.createElement('div');
  grid.className = 'control-grid';
  for (const view of opts.fields) {
    const name = document.createElement('label');
    name.textContent = label(french, ...(FIELD_NAMES[view.field] ?? [view.field, view.field]));
    const input = document.createElement('input');
    input.dataset.groupField = view.field;
    input.type = 'text';
    input.inputMode = view.numeric ? 'decimal' : 'text';
    input.value = '';
    input.placeholder = view.mixed ? label(french, 'Mixed', 'Mixte') + ` (${view.values.map(v => (v === undefined ? '—' : String(v))).join(', ')})` : view.value === undefined ? label(french, 'Inherited', 'Hérité') : String(view.value);
    if (view.mixed) input.dataset.mixed = '';
    input.oninput = () => {
      if (input.value.trim()) pending[view.field] = input.value;
      else delete pending[view.field];
      refresh();
    };
    name.append(input);
    grid.append(name);
  }
  const status = document.createElement('p');
  status.className = 'hint';
  status.dataset.groupStatus = '';
  status.setAttribute('role', 'status');
  const excluded = document.createElement('ul');
  excluded.className = 'hint group-excluded';
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'small';
  go.dataset.groupApply = '';
  const refresh = () => {
    const d = opts.describe(filter.value, pending);
    go.textContent = label(french, `Apply to ${d.eligible}`, `Appliquer à ${d.eligible}`);
    go.disabled = !d.eligible || !d.pending.length;
    status.textContent = d.pending.length
      ? label(french, `Pending: ${d.pending.join(', ')}. Nothing changes until you apply.`, `En attente : ${d.pending.join(', ')}. Rien ne change avant application.`)
      : label(french, 'Type a value to change it on every area; "-" returns to the parent value. Other properties stay as they are.', 'Saisissez une valeur pour la changer sur chaque zone ; « - » rétablit la valeur parente. Les autres propriétés restent inchangées.');
    excluded.replaceChildren(
      ...d.excluded.map(x => {
        const li = document.createElement('li');
        li.dataset.groupExcluded = x.id;
        li.textContent = `${x.id}: ${x.reason}`;
        return li;
      }),
    );
  };
  filter.onchange = refresh;
  go.onclick = () => opts.apply(filter.value, { ...pending });
  box.append(filter, grid, go, status, excluded);
  host.append(box);
  refresh();
  return { pending: () => ({ ...pending }) };
}

/** A one-shot rectangle (drag) or lasso (Alt/second button: freehand) over the map; resolves with the world ring,
 * or undefined when cancelled (Esc, a tap, or another tool). The overlay is removed in every case. */
export function pickMapRegion(map: HTMLElement, toWorld: (clientX: number, clientY: number) => Pt, mode: 'rectangle' | 'lasso'): Promise<Pt[] | undefined> {
  return new Promise(resolve => {
    const layer = document.createElement('div');
    layer.className = 'v2-region-pick';
    layer.dataset.regionPick = mode;
    layer.style.cssText = 'position:absolute;inset:0;z-index:8;cursor:crosshair;touch-action:none';
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none');
    const shape = document.createElementNS(NS, 'polygon');
    shape.setAttribute('fill', '#e3b65b33');
    shape.setAttribute('stroke', '#e7b950');
    shape.setAttribute('stroke-width', '2');
    svg.append(shape);
    layer.append(svg);
    map.append(layer);
    let screen: { x: number; y: number }[] = [],
      world: Pt[] = [],
      pointer: number | undefined;
    const done = (ring: Pt[] | undefined) => {
      window.removeEventListener('keydown', key, true);
      layer.remove();
      resolve(ring);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      done(undefined);
    };
    const local = (e: PointerEvent) => {
      const r = map.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const draw = () => shape.setAttribute('points', screen.map(p => `${p.x},${p.y}`).join(' '));
    layer.onpointerdown = e => {
      e.stopPropagation();
      e.preventDefault();
      pointer = e.pointerId;
      screen = [local(e)];
      world = [toWorld(e.clientX, e.clientY)];
      try {
        layer.setPointerCapture(e.pointerId);
      } catch {}
    };
    layer.onpointermove = e => {
      if (pointer !== e.pointerId || !screen.length) return;
      e.stopPropagation();
      const p = local(e),
        w = toWorld(e.clientX, e.clientY);
      if (mode === 'rectangle') {
        const a = screen[0],
          wa = world[0];
        screen = [a, { x: p.x, y: a.y }, p, { x: a.x, y: p.y }];
        world = [wa, toWorld(e.clientX, e.clientY - (p.y - a.y)), w, toWorld(e.clientX - (p.x - a.x), e.clientY)];
      } else if (Math.hypot(p.x - screen.at(-1)!.x, p.y - screen.at(-1)!.y) > 4) {
        screen.push(p);
        world.push(w);
      }
      draw();
    };
    const up = (e: PointerEvent) => {
      if (pointer !== e.pointerId) return;
      e.stopPropagation();
      if (e.type === 'pointerup') return done(world.length >= 3 ? world : undefined);
      // A second finger moves the map: the shape is drawn again from the next press.
      pointer = undefined;
      screen = [];
      world = [];
      draw();
    };
    layer.onpointerup = up;
    layer.onpointercancel = up;
    window.addEventListener('keydown', key, true);
  });
}
