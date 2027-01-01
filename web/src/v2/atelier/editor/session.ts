/** The open building: where it comes from, its journal, its draft in this tab and the plot it must stay inside. */
import { fr, t } from '../catalogue';
import { Journal, draftKey, example, readDesign, transferKey, type Snapshot } from '../document';
import { validateDesign } from '../geometry';
import { designInside, fitOrigin, localPlot, plotKey, type Plot } from '../plotLimit';
import type { Design, Point, Shape } from '../types';
import { safely, tell } from './page';
import { state } from './state';

export type WorkshopSnapshot = Snapshot & { shift?: Point };
const targetKey = sessionStorage.getItem('mu-atelier:target');
export const channel = targetKey && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(targetKey) : undefined;
export const boundary: Plot | undefined = channel ? JSON.parse(sessionStorage.getItem(plotKey) ?? 'null') : undefined;
export function plotOf(s: WorkshopSnapshot) {
  return boundary && (s.shift ? localPlot(boundary, s.shift) : boundary);
}
export function requireFit(design: Design, plot?: Shape) {
  if (plot && !designInside(design, plot)) throw Error(t('Le bâtiment dépasse la limite en pointillés. Réduisez ou déplacez le volume.', 'Building outside the dashed plot boundary. Reduce or move the volume.'));
}
export function placeReplacement(s: WorkshopSnapshot) {
  if (!boundary) return;
  s.shift = fitOrigin(s.design, boundary);
  requireFit(s.design, plotOf(s));
}
export function snapshot(design: Design, index = design.basements ?? 0): WorkshopSnapshot {
  return { design, level: index, selected: design.levels[index].parts[0]?.id };
}
/** The building sent by the map, or the draft of this tab. */
function opened(): (WorkshopSnapshot & { edited?: boolean }) | undefined {
  try {
    const transfer = sessionStorage.getItem(transferKey);
    if (transfer) {
      sessionStorage.removeItem(transferKey);
      return snapshot(readDesign(transfer));
    }
    const saved = sessionStorage.getItem(draftKey);
    if (!saved) return;
    const { design, shift, edited } = JSON.parse(saved);
    return { ...snapshot(validateDesign(design)), ...(boundary && Number.isFinite(shift?.x) && Number.isFinite(shift?.y) ? { shift } : {}), edited: edited === true };
  } catch (e) {
    tell(e);
  }
}
const { edited: unsaved = false, ...first }: WorkshopSnapshot & { edited?: boolean } = opened() ?? snapshot(example(fr, true));
export const journal = new Journal(first);
state.savedDesign = unsaved ? undefined : doc();
export function persistDraft() {
  safely(() => sessionStorage.setItem(draftKey, JSON.stringify({ design: doc(), shift: current().shift, edited: doc() !== state.savedDesign })));
}
export function markSaved(design: Design) {
  state.savedDesign = design;
  persistDraft();
}
export function current(): WorkshopSnapshot {
  return journal.now;
}
export function doc() {
  return current().design;
}
export const floor = () => doc().levels[current().level],
  chosen = () => floor().parts.find(p => p.id === current().selected);
export const ground = () => doc().basements ?? 0;
export const below = () => current().level < ground();
export function title(index: number) {
  const i = index - ground();
  return i < 0 ? t('Cave ', 'Cellar ') + -i : i === 0 ? t('RDC', 'Ground') : t('Étage ', 'Floor ') + i;
}
