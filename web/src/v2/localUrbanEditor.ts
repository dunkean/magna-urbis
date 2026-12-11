import type { Pt } from '../ui/cityShapeEditor';
import type { View } from '../render/view';
import type { QuarterOverride, BlockOverride, ParcelOverride } from '../../../rust/bridge/urbanConfig';
import { setText } from './i18n';

type Edit = QuarterOverride | BlockOverride | ParcelOverride;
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
export function mountSubdivisionActions(
  host: HTMLElement,
  opts: { kind: Kind; french: boolean; get: () => Edit | undefined; apply: (value: Edit) => void; rerollBuildings?: () => void; shape: { outer: Pt[]; holes?: Pt[][] }; map: HTMLElement; getView: () => View },
): void {
  const { french, get, apply } = opts;
  host.classList.add('v2-edit-actions');
  const act = (patch: Edit): void => apply({ ...get(), ...patch });
  const dice = document.createElement('button');
  dice.type = 'button';
  dice.className = 'settlement-reroll subdivision-reroll';
  dice.innerHTML = '<i class="art art-dice" aria-hidden="true"></i>';
  const title = opts.kind === 'quarter' ? label(french, 'Reroll the quarter: new streets, blocks and houses', 'Relancer le quartier : nouvelles rues, îlots et maisons') : label(french, 'New random layout and descendants', 'Nouveau plan aléatoire et descendants');
  dice.title = title;
  dice.setAttribute('aria-label', title);
  // Every roll is the next iteration of the local draw: the share code stores its index.
  dice.onclick = () => act({ salt: (get()?.salt ?? 0) + 1 });
  host.append(dice);
  if (!opts.rerollBuildings) return;
  // New houses on the same plan: the buildings of the area take new seeds; its streets, blocks and lots stay.
  const houses = document.createElement('button');
  houses.type = 'button';
  houses.className = 'small subdivision-reroll-houses';
  houses.textContent = label(french, 'New houses', 'Nouvelles maisons');
  houses.title = label(french, 'New random houses on the same plan', 'Nouvelles maisons aléatoires sur le même plan');
  houses.onclick = opts.rerollBuildings;
  host.append(houses);
}

/** Deleted items cannot be picked from the map, so expose their saved IDs in the place inspector. */
export function mountDeletedSubdivisions(host: HTMLElement, french: boolean, entries: { kind: Kind; id: string }[], restore: (kind: Kind, id: string) => void): void {
  if (!entries.length) return;
  const details = document.createElement('details');
  details.className = 'section';
  const summary = document.createElement('summary');
  summary.textContent = label(french, 'Restore deleted areas', 'Restaurer les zones supprimées');
  details.append(summary);
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'control-grid';
    const name = document.createElement('span');
    name.textContent = `${entry.kind === 'quarter' ? label(french, 'Quarter', 'Quartier') : label(french, 'Parcel', 'Parcelle')} · ${entry.id}`;
    row.append(name);
    button(row, label(french, 'Restore', 'Restaurer'), () => restore(entry.kind, entry.id));
    details.append(row);
  }
  host.append(details);
}
