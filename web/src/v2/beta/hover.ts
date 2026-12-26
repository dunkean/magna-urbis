/**
 * What a click would take, outlined under the pointer: with the selection tool the smallest object of the map, with the
 * land tool the field, wood or marsh. Looked up once the pointer rests, so a moving pointer or map costs nothing.
 * Woods, moors and shores with thousands of points are left alone: their outline slows the map and shows nothing.
 */
import type { PageState } from '../page/contract';
import type { Vec2 } from '../../gen/types';
import { entitiesAt } from '../entityPick';
import { landAt } from '../landShapes';
import { createSelectionOverlay } from '../selectionOverlay';
import { query } from './dom';

const REST_MS = 50;
/** Pixels round the pointer within which a line is taken, as the click does (page/entitySheet.ts). */
const PICK_PX = 6;
/** Pixels between two points of an outline, and the points it may have. */
const STEP_PX = 3,
  MAX_POINTS = 300;

/** The rings at the detail of the screen; undefined when they stay too intricate to be drawn. */
function plain(rings: readonly (readonly Vec2[])[], step: number): readonly (readonly Vec2[])[] | undefined {
  const out: Vec2[][] = [];
  let count = 0;
  for (const ring of rings) {
    const kept: Vec2[] = [];
    for (const p of ring) {
      const last = kept.at(-1);
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < step) continue;
      if (++count > MAX_POINTS) return;
      kept.push(p);
    }
    out.push(kept.length < 3 ? [...ring] : kept);
  }
  return out;
}

export function mountHover(state: PageState, wanted: () => 'all' | 'land' | undefined): { clear(): void } {
  const map = query('#map')!,
    { viewer } = state.client,
    outline = createSelectionOverlay(
      map,
      () => viewer.getView(),
      () => viewer.projection(),
      () => {},
    ),
    drawing = map.querySelector<SVGElement>(':scope > [data-urban-selection]:last-of-type');
  if (drawing) {
    delete drawing.dataset.urbanSelection;
    drawing.dataset.betaHover = '';
    drawing.dataset.illustrationExclude = '';
  }
  let timer = 0,
    shown: unknown;
  function clear(): void {
    clearTimeout(timer);
    timer = 0;
    if (shown === undefined) return;
    shown = undefined;
    outline.set();
  }
  function look(sx: number, sy: number): void {
    timer = 0;
    const kind = wanted(),
      { world } = state;
    if (!kind || !world || state.busy) return clear();
    const point = state.client.groundAt(sx, sy, map.clientWidth, map.clientHeight);
    if (!point) return clear();
    let key: unknown, rings: readonly (readonly Vec2[])[];
    const [found] = kind === 'all' ? entitiesAt(world, point, PICK_PX / viewer.getView().scale) : [];
    if (found) {
      key = `${found.kind}/${found.town}/${found.index}`;
      rings = found.rings;
    } else {
      const area = kind === 'land' ? landAt(world, point) : undefined;
      if (!area) return clear();
      key = area;
      rings = [area.poly];
    }
    if (key === shown) return;
    shown = key;
    outline.set(plain(rings, STEP_PX / viewer.getView().scale));
  }
  map.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || event.buttons || event.target !== state.canvas || !wanted()) return clear();
    const box = map.getBoundingClientRect(),
      sx = event.clientX - box.left,
      sy = event.clientY - box.top;
    clearTimeout(timer);
    timer = window.setTimeout(() => look(sx, sy), REST_MS);
  });
  map.addEventListener('pointerleave', clear);
  map.addEventListener('pointerdown', clear, true);
  // Every move of the view, a zoom under a still pointer included (page/mapClient.ts).
  map.addEventListener('v2-map-view', clear);
  return { clear };
}
