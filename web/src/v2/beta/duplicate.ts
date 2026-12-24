/** A copy of a house follows the pointer until a click puts it down; Escape, or another tool, drops it. */
import type { PageActions, PageState } from '../page/contract';
import type { TownHit } from '../entityPick';
import { previewBuildingPlacement, townUrban } from '../edits';
import { transformBuilding } from '../buildingPlacement';
import { duplicateHouse } from '../page/houseEditTools';
import { make, query, setText } from './dom';
import './duplicate.css';

const SLOP = 4;
let ending = (): void => {};

/** One copy is held at a time. */
export function placeCopy(state: PageState, actions: PageActions, hit: TownHit): void {
  ending();
  const map = query('#map')!,
    { poly } = hit.building,
    centre = { x: poly.reduce((sum, p) => sum + p.x, 0) / poly.length, y: poly.reduce((sum, p) => sum + p.y, 0) / poly.length },
    shape = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    path = document.createElementNS('http://www.w3.org/2000/svg', 'path'),
    hint = make('p', 'bt-copy-hint'),
    watch = new AbortController();
  shape.setAttribute('class', 'bt-copy');
  shape.append(path);
  map.append(shape, hint);
  let frame = 0,
    pointer = [0, 0],
    down = [0, 0];
  const at = () => {
    const box = map.getBoundingClientRect(),
      p = state.client.groundAt(pointer[0] - box.left, pointer[1] - box.top, box.width, box.height);
    if (!p || !state.world) return undefined;
    const by = { dx: p.x - centre.x, dy: p.y - centre.y, angle: 0 },
      copy = transformBuilding(hit.building, by);
    return { by, copy, taken: !!previewBuildingPlacement(state.world, hit.settlement, undefined, copy, hit.building)?.collisions.length };
  };
  /** Another map, or a town drawn again: there is nothing left to copy. */
  const gone = (): boolean => !state.world || townUrban(state.world, hit.settlement)?.buildings[hit.index] !== hit.building;
  function draw(): void {
    frame = 0;
    if (gone()) return stop();
    const held = at(),
      projection = state.client.viewer.projection(),
      screen: [number, number] = [0, 0];
    path.setAttribute('d', held && held.copy.poly.every(p => projection.project(p.x, p.y, screen)) ? `M${held.copy.poly.map(p => (projection.project(p.x, p.y, screen), screen.map(v => v.toFixed(1)).join(','))).join('L')}Z` : '');
    shape.classList.toggle('bt-taken', !!held?.taken);
    setText(hint, held?.taken ? 'There is already a building here' : 'Click where the copy goes');
  }
  function stop(): void {
    cancelAnimationFrame(frame);
    watch.abort();
    shape.remove();
    hint.remove();
    map.classList.remove('bt-placing-copy');
    ending = () => {};
  }
  ending = stop;
  map.classList.add('bt-placing-copy');
  const options = { capture: true, signal: watch.signal };
  window.addEventListener('pointerdown', event => (down = [event.clientX, event.clientY]), options);
  window.addEventListener(
    'pointermove',
    event => {
      pointer = [event.clientX, event.clientY];
      frame ||= requestAnimationFrame(draw);
    },
    options,
  );
  window.addEventListener(
    'click',
    event => {
      if (event.target !== state.canvas) return void ((event.target as Element).closest('.bt-dock') && stop());
      event.stopImmediatePropagation();
      if (state.busy || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > SLOP) return;
      pointer = [event.clientX, event.clientY];
      const held = at();
      if (!held || held.taken) return draw();
      stop();
      void duplicateHouse(state, actions, hit, held.by);
    },
    options,
  );
  window.addEventListener(
    'keydown',
    event => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      stop();
    },
    options,
  );
  // The selection comes back by itself when the card closes.
  window.addEventListener('v2-edit-mode', event => !['buildings', 'selection'].includes((event as CustomEvent<string>).detail) && stop(), { signal: watch.signal });
  window.addEventListener('v2-recipe-change', () => gone() && stop(), { signal: watch.signal });
  setText(hint, 'Click where the copy goes');
}
