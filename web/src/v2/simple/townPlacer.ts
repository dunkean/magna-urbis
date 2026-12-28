/**
 * Placing a town by hand: its outline follows the pointer, a click sets it down, dragging it adjusts it, and a click
 * inside it (or Enter) builds the town. The outline is the ground the placement gives that population.
 */
import type { Vec2, World } from '../../gen/types';
import type { ScreenProjection } from '../../render/world/camera';
import { extentRadius } from '../../gen/settlements/planner';
import { pointInRing } from '../zoneLayers';

export type PlacementIssue = 'outside' | 'water' | 'town';
export interface TownPlacerApi {
  map: HTMLElement;
  canvas: HTMLCanvasElement;
  groundAt(sx: number, sy: number): Vec2 | undefined;
  projection(): ScreenProjection;
  getWorld(): World | undefined;
  busy(): boolean;
  population(): number;
  build(point: Vec2): void;
  changed(): void;
}
const NS = 'http://www.w3.org/2000/svg';
const RING_POINTS = 48;
const CLICK_SLOP_PX = 5;

export function placementIssue(world: World, at: Vec2): PlacementIssue | undefined {
  const { height, water } = world.terrain,
    x = Math.floor(at.x / height.cell),
    y = Math.floor(at.y / height.cell);
  if (x < 0 || y < 0 || x >= height.w || y >= height.h) return 'outside';
  if (water[y * height.w + x]) return 'water';
  if (world.settlements?.some(town => pointInRing(at, town.extent))) return 'town';
}

export interface TownPlacer {
  start(): void;
  stop(): void;
  redraw(): void;
  issue(): PlacementIssue | undefined;
  /** The outline is set down and can be built. */
  ready(): boolean;
  build(): void;
}

export function mountTownPlacer(api: TownPlacerApi): TownPlacer {
  const svg = document.createElementNS(NS, 'svg'),
    ring = document.createElementNS(NS, 'path');
  svg.classList.add('simple-town-outline');
  svg.append(ring);
  svg.toggleAttribute('hidden', true);
  api.map.append(svg);
  let active = false,
    placed = false,
    at: Vec2 | undefined,
    press: { id: number; x: number; y: number; inside: boolean; from: Vec2; origin: Vec2 } | undefined,
    drawnProjection: ScreenProjection | undefined,
    frame = 0;

  const pointOf = (e: PointerEvent): Vec2 | undefined => {
    const r = api.map.getBoundingClientRect();
    return api.groundAt(e.clientX - r.left, e.clientY - r.top);
  };
  const issue = (): PlacementIssue | undefined => {
    const world = api.getWorld();
    return world && at ? placementIssue(world, at) : undefined;
  };
  function redraw(): void {
    if (!active) return;
    const projection = (drawnProjection = api.projection()),
      screen: [number, number] = [0, 0];
    let d = '';
    if (at) {
      const radius = extentRadius(api.population());
      for (let k = 0; k < RING_POINTS; k++) {
        const a = (k / RING_POINTS) * Math.PI * 2;
        if (!projection.project(at.x + Math.cos(a) * radius, at.y + Math.sin(a) * radius, screen)) {
          d = '';
          break;
        }
        d += `${k ? 'L' : 'M'}${screen[0].toFixed(1)} ${screen[1].toFixed(1)}`;
      }
      if (d) d += 'Z';
    }
    ring.setAttribute('d', d);
    svg.dataset.state = issue() ? 'refused' : placed ? 'placed' : 'free';
  }
  /** The outline stays on its ground while the view moves. */
  function follow(): void {
    if (api.projection() !== drawnProjection) redraw();
    frame = active ? requestAnimationFrame(follow) : 0;
  }
  function start(): void {
    if (active || api.busy()) return;
    active = true;
    placed = false;
    at = undefined;
    svg.toggleAttribute('hidden', false);
    frame = requestAnimationFrame(follow);
  }
  function stop(): void {
    active = placed = false;
    press = undefined;
    at = undefined;
    cancelAnimationFrame(frame);
    svg.toggleAttribute('hidden', true);
  }
  function build(): void {
    if (!active || !placed || !at || api.busy() || issue()) return;
    const point = at;
    stop();
    api.build(point);
    api.changed();
  }

  api.map.addEventListener(
    'pointerdown',
    e => {
      if (!active || api.busy() || e.target !== api.canvas || e.button !== 0) return;
      const from = pointOf(e);
      if (!from) return;
      const inside = placed && !!at && Math.hypot(from.x - at.x, from.y - at.y) <= extentRadius(api.population());
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, inside, from, origin: at ?? from };
      // Dragging the outline moves the town; dragging elsewhere still moves the map.
      if (!inside) return;
      e.stopPropagation();
      e.preventDefault();
      api.canvas.setPointerCapture(e.pointerId);
    },
    true,
  );
  api.map.addEventListener(
    'pointermove',
    e => {
      if (!active || api.busy() || e.target !== api.canvas) return;
      const point = pointOf(e);
      if (!point) return;
      if (press?.inside) {
        e.stopPropagation();
        at = { x: press.origin.x + point.x - press.from.x, y: press.origin.y + point.y - press.from.y };
      } else if (!placed) at = point;
      else return;
      redraw();
      api.changed();
    },
    true,
  );
  api.map.addEventListener(
    'pointerup',
    e => {
      if (!active || !press || press.id !== e.pointerId) return;
      if (api.busy()) return stop();
      const { inside, x, y } = press,
        click = Math.hypot(e.clientX - x, e.clientY - y) <= CLICK_SLOP_PX;
      press = undefined;
      if (inside) {
        e.stopPropagation();
        if (click) build();
        return;
      }
      if (!click) return;
      at = pointOf(e);
      placed = !!at && !issue();
      redraw();
      api.changed();
    },
    true,
  );
  api.map.addEventListener('pointercancel', () => (press = undefined));
  api.canvas.addEventListener('pointerleave', () => {
    if (!active || placed || press) return;
    at = undefined;
    redraw();
  });
  return { start, stop, redraw, issue, ready: () => active && placed && !api.busy() && !issue(), build };
}
