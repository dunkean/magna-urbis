/**
 * What the notes and the players' map draw over the map: the numbered seals, the thread of the open sheet, the party's
 * token, the curtain and the fog. One layer above the page's own, moved with the camera and never rebuilt by it.
 */
import type { Vec2 } from '../../../gen/types';
import type { MapPin } from '../../contracts';
import { playersPin, type Reveal } from '../../gameNotes';
import { styleTypographySample } from '../../labelStyleEditor';
import { isTilted } from '../../../render/world/camera';
import { make, setPlain, setTitle, words } from '../dom';
import { pinPlace, splitOf, type Desk } from './desk';
import { fogShape, paintFog } from './fog';
import { isRevealed, partyAt, revealsUpTo, traceReveal } from './reveal';
import { sealOf, sealSvg } from './seal';

const NS = 'http://www.w3.org/2000/svg';
/** How much of the unexplored country the master still sees through the paper. */
const VEIL = 0.34;
const DRAG_PX = 4;

export interface Layer {
  show(on: boolean): void;
  /** The notes, the players' map or how they are shown changed. */
  rebuild(): void;
  draw(): void;
  /** A reveal being drawn, before it joins the map's; nothing: it is over. */
  live(reveal?: Pick<Reveal, 'path' | 'radius'>, party?: Vec2): void;
  /** The circle of the brush, at a pixel of the map. */
  brushAt(at?: { x: number; y: number; radius: number }): void;
  token: HTMLElement;
}

export function mountLayer(desk: Desk, open: (index: number) => void): Layer {
  const { map, showing, state } = desk,
    { viewer } = state.client,
    host = make('div', 'bt-n-layer'),
    fog = make('canvas', 'bt-n-fog'),
    threads = document.createElementNS(NS, 'svg'),
    thread = document.createElementNS(NS, 'path'),
    marks = make('div', 'bt-n-marks'),
    token = make('button', 'bt-n-token'),
    ring = make('i', 'bt-n-ring'),
    curtain = make('div', 'bt-n-curtain'),
    grip = make('button', 'bt-n-grip'),
    sideways = make('p', 'bt-n-sideways', 'The players look straight down on their map.');
  host.dataset.illustrationExclude = '';
  threads.setAttribute('class', 'bt-n-thread');
  threads.append(thread);
  token.innerHTML = '<svg viewBox="0 0 40 48" aria-hidden="true"><path class="cloth" d="M9 5h23l-6 7 6 7H9z"/><path class="pole" d="M9 3v40"/><ellipse cx="9" cy="44" rx="7" ry="2.500"/></svg>';
  setTitle(token, 'Party token: drag it along a road');
  setTitle(grip, 'Curtain: what the players see is on its left');
  grip.setAttribute('role', 'slider');
  grip.setAttribute('aria-valuemin', '0');
  grip.setAttribute('aria-valuemax', '100');
  curtain.append(make('span', '', 'Players'), grip, make('span', '', 'Master'));
  host.append(fog, threads, marks, token, ring, sideways, curtain);

  let on = false,
    width = 0,
    height = 0,
    shape: Path2D | undefined,
    reveals: Reveal[] = [],
    fogKey: unknown,
    fogSession: number | undefined,
    live: Path2D | undefined,
    liveParty: Vec2 | undefined,
    /** A seal being dragged, where the pointer holds it. */
    held: { index: number; at: Vec2 } | undefined,
    built = '';
  interface Mark {
    element: HTMLButtonElement;
    pin: MapPin;
    explored: boolean;
    side: string;
  }
  let shown: Mark[] = [];
  const at: [number, number] = [0, 0];
  /** The first stroke of the brush already shows the fog it lifts. */
  const fogged = (): boolean => !!desk.players()?.fog || !!live;

  function buildMark(pin: MapPin, index: number): Mark {
    const element = make('button', 'bt-n-mark'),
      seal = sealOf(pin),
      number = String(index + 1),
      open = playersPin(pin);
    // Two faces: the master's, and the one left of the curtain.
    element.append(sealSvg(seal, number));
    if (seal.wax && open) element.append(sealSvg({ wax: false, hidden: false }, number));
    if (pin.text && pin.showText) {
      const title = make('span', 'bt-n-title');
      setPlain(title, pin.text);
      styleTypographySample(title, pin.typography);
      element.append(title);
    }
    element.dataset.l10nKeep = '';
    element.title = `${number}. ${pin.text || words('Note')}`;
    element.setAttribute('aria-label', element.title);
    grab(element, index);
    return { element, pin, explored: true, side: '' };
  }
  function grab(element: HTMLElement, index: number): void {
    let from: { x: number; y: number; id: number } | undefined;
    element.addEventListener('pointerdown', event => {
      event.stopPropagation();
      if (event.button) return;
      from = { x: event.clientX, y: event.clientY, id: event.pointerId };
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', event => {
      if (!from || showing.table || shown[index]?.side === 'players') return;
      if (!held && Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_PX) return;
      const box = map.getBoundingClientRect(),
        ground = state.client.groundAt(event.clientX - box.left, event.clientY - box.top, width, height);
      if (!ground) return;
      held = { index, at: ground };
      draw();
    });
    const drop = (event: PointerEvent): void => {
      if (!from || from.id !== event.pointerId) return;
      from = undefined;
      const moved = held;
      held = undefined;
      if (event.type === 'pointercancel') return draw();
      if (!moved) return open(index);
      // The click that ends a drag is not a click on the map.
      const swallow = (click: Event): void => click.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
      desk.change(words('Note moved'), settings => (settings.pins = settings.pins!.map((pin, i) => (i === index ? { ...pin, ...pinPlace(desk, moved.at) } : pin))));
    };
    element.addEventListener('pointerup', drop);
    element.addEventListener('pointercancel', drop);
    // A keyboard press has no pointer.
    element.addEventListener('click', event => {
      event.stopPropagation();
      if (!event.detail) open(index);
    });
  }

  function rebuild(): void {
    const players = desk.players();
    if (players !== fogKey || showing.session !== fogSession) {
      fogKey = players;
      fogSession = showing.session;
      reveals = revealsUpTo(players, showing.session);
      shape = fogShape(reveals);
    }
    const key = JSON.stringify(desk.pins());
    if (key !== built) {
      built = key;
      shown = desk.pins().map(buildMark);
      marks.replaceChildren(...shown.map(mark => mark.element));
    }
    for (const mark of shown) mark.explored = !fogged() || isRevealed(reveals, mark.pin);
    draw();
  }

  function drawFog(split: number, tilted: boolean): void {
    const used = fogged() && showing.curtain !== undefined;
    fog.hidden = !used;
    sideways.hidden = !used || !tilted || split < 340;
    if (!used) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1),
      w = Math.round(width * dpr),
      h = Math.round(height * dpr);
    if (fog.width !== w || fog.height !== h) [fog.width, fog.height] = [w, h];
    const view = viewer.getView();
    // Tilted, a hidden hill could stand in front of explored ground: the whole side stays blank.
    paintFog(fog.getContext('2d')!, { width: w, height: h, cx: view.cx, cy: view.cy, scale: view.scale * dpr, dpr }, tilted ? [] : [shape, live].filter(path => !!path), split * dpr, tilted ? 0 : VEIL);
  }
  const place = (element: HTMLElement | SVGElement, x: number, y: number): void => {
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };
  function draw(): void {
    if (!on) return;
    const wanted = shown.length > 0 || showing.curtain !== undefined || showing.table;
    if (host.isConnected !== wanted) {
      if (wanted) map.append(host);
      else host.remove();
    }
    if (!wanted) return;
    if (!width) [width, height] = [map.clientWidth, map.clientHeight];
    const projection = viewer.projection(),
      tilted = isTilted(viewer.getView()),
      split = splitOf(showing, width);
    drawFog(split, tilted);
    thread.removeAttribute('d');
    shown.forEach((mark, index) => {
      const { element, pin } = mark,
        spot = held?.index === index ? held.at : pin,
        seen = projection.project(spot.x, spot.y, at) && at[0] > -30 && at[1] > -30 && at[0] < width + 30 && at[1] < height + 30,
        side = at[0] < split ? 'players' : 'master',
        visible = seen && (side === 'master' || (!pin.hidden && mark.explored && !(tilted && fogged())));
      element.style.display = visible ? '' : 'none';
      if (!visible) return;
      if (side !== mark.side) element.dataset.side = mark.side = side;
      place(element, at[0], at[1]);
      if (showing.selected === index && showing.sheet) tie(at[0], at[1], showing.sheet);
    });
    const party = liveParty ?? partyAt(desk.players(), showing.session);
    token.hidden = !party || showing.curtain === undefined || (tilted && fogged());
    if (party && !token.hidden && projection.project(party.x, party.y, at)) place(token, at[0], at[1]);
    curtain.hidden = showing.table || showing.curtain === undefined;
    if (!curtain.hidden) {
      curtain.classList.toggle('is-far', split > width - 90);
      place(curtain, Math.min(split, width - 12), 0);
      grip.setAttribute('aria-valuenow', String(Math.round((100 * split) / width)));
    }
  }
  /** A slack thread from the seal to the nearest side of the sheet. */
  function tie(x: number, y: number, sheet: NonNullable<Desk['showing']['sheet']>): void {
    const right = x > sheet.left + sheet.width / 2,
      ex = sheet.left + (right ? sheet.width - 6 : 6),
      ey = sheet.top + Math.min(44, sheet.height / 2);
    thread.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}Q${((x + ex) / 2).toFixed(1)} ${(Math.max(y, ey) + 26).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`);
  }

  // ---- the curtain
  const hang = (share: number): void => {
    // It holds at both ends: all for the master, all for the players.
    showing.curtain = share < 0.015 ? 0 : share > 0.97 ? 1 : share;
    draw();
  };
  curtain.addEventListener('pointerdown', event => {
    if (event.button) return;
    event.stopPropagation();
    event.preventDefault();
    grip.focus();
    curtain.setPointerCapture(event.pointerId);
  });
  curtain.addEventListener('pointermove', event => {
    if (curtain.hasPointerCapture(event.pointerId)) hang((event.clientX - map.getBoundingClientRect().left) / width);
  });
  grip.addEventListener('keydown', event => {
    const step = { ArrowLeft: -0.05, ArrowRight: 0.05, Home: -1, End: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    hang(Math.max(0, Math.min(1, (showing.curtain ?? 0.5) + step)));
  });
  // The wheel zooms the map through whatever lies on it.
  host.addEventListener(
    'wheel',
    event => {
      event.preventDefault();
      state.canvas.dispatchEvent(new WheelEvent('wheel', event));
    },
    { passive: false },
  );
  map.addEventListener('v2-map-view', draw);
  new ResizeObserver(() => {
    [width, height] = [map.clientWidth, map.clientHeight];
    draw();
  }).observe(map);

  return {
    token,
    show(next) {
      on = next;
      if (on) rebuild();
      else host.remove();
    },
    rebuild,
    draw,
    live(reveal, party) {
      liveParty = party;
      live = undefined;
      if (reveal) traceReveal((live = new Path2D()), reveal);
      draw();
    },
    brushAt(spot) {
      ring.style.display = spot ? 'block' : 'none';
      if (!spot) return;
      ring.style.width = ring.style.height = `${2 * spot.radius}px`;
      place(ring, spot.x, spot.y);
    },
  };
}
