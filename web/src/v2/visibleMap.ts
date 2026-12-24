/** The part of the map a window docked beside it leaves in sight. */
import type { View } from '../render/view';
import { isTilted } from '../render/world/camera';

export function visibleMap(map: HTMLElement, view: View, groundAt?: (x: number, y: number, width: number, height: number) => { x: number; y: number } | null | undefined): { view: View; width: number; height: number } {
  const docked = document.querySelector('dialog.bt-window[open]')?.getBoundingClientRect().left ?? Infinity,
    width = Math.max(200, Math.min(map.clientWidth, docked - map.getBoundingClientRect().left)),
    height = map.clientHeight;
  if (width >= map.clientWidth) return { view, width, height };
  const middle = isTilted(view) ? groundAt?.(width / 2, height / 2, map.clientWidth, height) : { x: view.cx + (width - map.clientWidth) / 2 / view.scale, y: view.cy };
  return { view: middle ? { ...view, cx: middle.x, cy: middle.y } : view, width, height };
}
