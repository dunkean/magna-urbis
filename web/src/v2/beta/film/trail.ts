/**
 * The way of the camera on the ground, while the strip is open: a dashed line, a handle under each view that can be pulled
 * along the ground, and a needle that turns it. Drawn in screen pixels through the page's projection.
 */
import type { Vec2 } from '../../../gen/core/geom';
import type { PageState } from '../../page/contract';
import { wrapYaw } from '../../../render/world/camera';
import { eyeOver, type Film, type FilmPath } from './model';

const NS = 'http://www.w3.org/2000/svg',
  /** Points of the line for one move. */
  SAMPLES = 20,
  /** Pixels from a handle to the end of its needle. */
  NEEDLE = 34;
interface Mark {
  group: SVGGElement;
  needle: SVGLineElement;
  tip: SVGCircleElement;
  dot: SVGCircleElement;
  number: SVGTextElement;
}
export interface Trail {
  show(film: Film | undefined, path?: FilmPath): void;
  /** The view whose handle is marked. */
  current(index: number): void;
}

export function createTrail(state: PageState, map: HTMLElement, changed: (film: Film, done: boolean) => void, pressed: (index: number) => void): Trail {
  const layer = document.createElementNS(NS, 'svg'),
    under = document.createElementNS(NS, 'path'),
    dashes = document.createElementNS(NS, 'path'),
    marks: Mark[] = [];
  layer.setAttribute('class', 'bt-film-trail');
  layer.dataset.illustrationExclude = '';
  under.setAttribute('class', 'under');
  dashes.setAttribute('class', 'dashes');
  layer.append(under, dashes);
  let film: Film | undefined,
    line: Vec2[] = [],
    marked = -1;
  const out: [number, number] = [0, 0];

  function draw(): void {
    if (!film) return;
    const { project } = state.client.viewer.projection(),
      reach = Math.max(map.clientWidth, map.clientHeight) * 3;
    const seen = (p: Vec2): boolean => project(p.x, p.y, out) && Math.abs(out[0]) < reach && Math.abs(out[1]) < reach;
    let d = '',
      pen = false;
    for (const p of line) {
      const on = seen(p);
      if (on) d += `${pen ? 'L' : 'M'}${out[0].toFixed(1)} ${out[1].toFixed(1)}`;
      pen = on;
    }
    under.setAttribute('d', d);
    dashes.setAttribute('d', d);
    film.views.forEach((view, i) => {
      const mark = marks[i],
        at = eyeOver(view);
      if (!seen(at)) {
        mark.group.style.display = 'none';
        return;
      }
      const [x, y] = out,
        step = Math.max(2, view.distance * 0.05);
      mark.group.style.display = '';
      // The needle points where the camera looks, whatever the tilt on screen.
      let nx = 0,
        ny = -NEEDLE;
      if (project(at.x + Math.sin(view.yaw) * step, at.y - Math.cos(view.yaw) * step, out)) {
        const length = Math.hypot(out[0] - x, out[1] - y) || 1;
        nx = ((out[0] - x) / length) * NEEDLE;
        ny = ((out[1] - y) / length) * NEEDLE;
      }
      mark.group.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
      for (const [name, value] of [
        ['x2', nx],
        ['y2', ny],
      ] as const)
        mark.needle.setAttribute(name, value.toFixed(1));
      mark.tip.setAttribute('cx', nx.toFixed(1));
      mark.tip.setAttribute('cy', ny.toFixed(1));
    });
  }

  function pull(element: SVGElement, index: () => number, move: (film: Film, index: number, at: Vec2) => Film): void {
    element.addEventListener('pointerdown', down => {
      if (down.button !== 0 || !film) return;
      down.preventDefault();
      down.stopPropagation();
      element.setPointerCapture(down.pointerId);
      const start = film,
        i = index();
      let next = start,
        moved = false;
      const drag = (event: PointerEvent): void => {
          if (!moved && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 4) return;
          moved = true;
          const box = map.getBoundingClientRect(),
            at = state.client.groundAt(event.clientX - box.left, event.clientY - box.top, map.clientWidth, map.clientHeight);
          if (at) changed((next = move(start, i, at)), false);
        },
        end = (event: PointerEvent): void => {
          element.removeEventListener('pointermove', drag);
          element.removeEventListener('pointerup', end);
          element.removeEventListener('pointercancel', end);
          if (!moved) pressed(i);
          else changed(event.type === 'pointercancel' ? start : next, true);
        };
      element.addEventListener('pointermove', drag);
      element.addEventListener('pointerup', end);
      element.addEventListener('pointercancel', end);
    });
  }
  const withView = (from: Film, index: number, change: (view: Film['views'][number]) => Partial<Film['views'][number]>): Film => ({ ...from, views: from.views.map((view, i) => (i === index ? { ...view, ...change(view) } : view)) });

  function makeMark(index: number): Mark {
    const make = <K extends keyof SVGElementTagNameMap>(tag: K, className: string, values: Record<string, string> = {}): SVGElementTagNameMap[K] => {
      const element = document.createElementNS(NS, tag);
      element.setAttribute('class', className);
      for (const [name, value] of Object.entries(values)) element.setAttribute(name, value);
      return element;
    };
    const mark: Mark = { group: make('g', 'view'), needle: make('line', 'needle'), tip: make('circle', 'tip', { r: '5' }), dot: make('circle', 'dot', { r: '10' }), number: make('text', 'number', { dy: '.35em' }) };
    mark.number.textContent = String(index + 1);
    mark.group.append(mark.needle, mark.tip, mark.dot, mark.number);
    pull(
      mark.dot,
      () => index,
      (from, i, at) =>
        withView(from, i, view => {
          const eye = eyeOver(view);
          return { x: view.x + at.x - eye.x, y: view.y + at.y - eye.y };
        }),
    );
    pull(
      mark.tip,
      () => index,
      (from, i, at) =>
        withView(from, i, view => {
          const eye = eyeOver(view),
            yaw = wrapYaw(Math.atan2(at.x - eye.x, eye.y - at.y)),
            reach = Math.sin(view.pitch) * view.distance;
          return { yaw, x: eye.x + Math.sin(yaw) * reach, y: eye.y - Math.cos(yaw) * reach };
        }),
    );
    layer.append(mark.group);
    return mark;
  }

  return {
    show(next, path) {
      if (!next) {
        if (film) map.removeEventListener('v2-map-view', draw);
        film = undefined;
        layer.remove();
        return;
      }
      if (!film) map.addEventListener('v2-map-view', draw);
      film = next;
      while (marks.length < next.views.length) marks.push(makeMark(marks.length));
      for (const mark of marks.splice(next.views.length)) mark.group.remove();
      line = [];
      if (path && next.views.length > 1) {
        const count = Math.min(600, (next.views.length - 1) * SAMPLES);
        for (let i = 0; i <= count; i++) {
          const { eye } = path.at((path.seconds * i) / count);
          line.push({ x: eye[0], y: eye[1] });
        }
      }
      if (!layer.isConnected) map.append(layer);
      this.current(marked);
      draw();
    },
    current(index) {
      marked = index;
      marks.forEach((mark, i) => mark.group.classList.toggle('current', i === index));
    },
  };
}
