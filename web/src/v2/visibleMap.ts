/** The part of the map a window docked beside it leaves in sight. */
import type { View } from '../render/view';
import { isTilted } from '../render/world/camera';
import { mapBounds } from './mapDimensions';

/** Clip a flat capture and its world coordinates together. Perspective views have no rectangular ground footprint. */
export function illustrationFrame({ view, width, height }: ReturnType<typeof visibleMap>, world: Parameters<typeof mapBounds>[0]) {
  if (isTilted(view)) return { view, width, height, left: 0, top: 0 };
  const { minX, minY, maxX, maxY } = mapBounds(world);
  const left = Math.max(0, width / 2 + (minX - view.cx) * view.scale),
    top = Math.max(0, height / 2 + (minY - view.cy) * view.scale),
    right = Math.min(width, width / 2 + (maxX - view.cx) * view.scale),
    bottom = Math.min(height, height / 2 + (maxY - view.cy) * view.scale);
  if (right - left < 1 || bottom - top < 1) return;
  return { left, top, width: right - left, height: bottom - top, view: { ...view, cx: view.cx + (left + right - width) / (2 * view.scale), cy: view.cy + (top + bottom - height) / (2 * view.scale) } };
}

export function visibleMap(map: HTMLElement, view: View, groundAt?: (x: number, y: number, width: number, height: number) => { x: number; y: number } | null | undefined): { view: View; width: number; height: number } {
  const docked = document.querySelector('dialog.bt-window[open]')?.getBoundingClientRect().left ?? Infinity,
    width = Math.max(200, Math.min(map.clientWidth, docked - map.getBoundingClientRect().left)),
    height = map.clientHeight;
  if (width >= map.clientWidth) return { view, width, height };
  const middle = isTilted(view) ? groundAt?.(width / 2, height / 2, map.clientWidth, height) : { x: view.cx + (width - map.clientWidth) / 2 / view.scale, y: view.cy };
  return { view: middle ? { ...view, cx: middle.x, cy: middle.y } : view, width, height };
}
