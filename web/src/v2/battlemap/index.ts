/** Entry of the battlemaps for the page: mount once with the map, then open the collection from any button. */
import type { BattlemapHost, OpenBattlemaps } from './collection';
import type { Frame } from './scene';
import type { View } from '../../render/view';

export { genAiEnabled, genAiSetting, onGenAi } from './preference';

let host: BattlemapHost | undefined;
export function mountBattlemaps(bindings: BattlemapHost): void {
  host = bindings;
}
export async function openBattlemaps(): Promise<OpenBattlemaps> {
  if (!host) throw new Error('The map is not ready.');
  return (await import('./collection')).openCollection(host);
}

const OUTLINE_MS = 6000;
/** Frames `frame` in the map seen straight down, and outlines it for a few seconds. */
export function frameOnMap(frame: Frame, element: HTMLElement, viewer: { getView(): View; setView(view: View): void }): void {
  const box = document.createElement('div'),
    layer = document.createElement('div'),
    { clientWidth: w, clientHeight: h } = element;
  viewer.setView({ cx: frame.x0 + frame.width / 2, cy: frame.y0 + frame.height / 2, scale: 0.8 * Math.min(w / frame.width, h / frame.height), pitch: 0, yaw: 0 });
  layer.className = 'battlemap-frame-host';
  layer.dataset.illustrationExclude = '';
  box.className = 'battlemap-frame';
  const place = (): void => {
    const { cx, cy, scale, pitch = 0, yaw = 0 } = viewer.getView();
    layer.hidden = !!(pitch || yaw);
    Object.assign(box.style, { left: `${(frame.x0 - cx) * scale + w / 2}px`, top: `${(frame.y0 - cy) * scale + h / 2}px`, width: `${frame.width * scale}px`, height: `${frame.height * scale}px` });
  };
  layer.append(box);
  element.append(layer);
  place();
  element.addEventListener('v2-map-view', place);
  setTimeout(() => {
    element.removeEventListener('v2-map-view', place);
    layer.remove();
  }, OUTLINE_MS);
}
