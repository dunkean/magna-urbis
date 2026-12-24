/** The players' side: the small panel of the curtain, the brush and the party's token that lift the fog, and the table. */
import type { Vec2 } from '../../../gen/types';
import type { PlayersMap, Reveal } from '../../gameNotes';
import { isTilted } from '../../../render/world/camera';
import { settingsComposition } from '../../appearance';
import { formatDistance, getDistanceUnit } from '../../units';
import { button, line, make, press, setPlain, setText, square, words } from '../dom';
import { splitOf, type Desk } from './desk';
import type { Layer } from './layer';
import { lastSession, nearestRoad, partyAt, radiusRange, thinPath, usualRadius, wayAlong, type OnRoad } from './reveal';

/** Pixels within which the token keeps to a road. */
const ROAD_PX = 18;

export interface Players {
  panel: HTMLElement;
  /** Opens or lifts the curtain. */
  toggle(): void;
  /** Curtain drawn, with the brush in hand. */
  brush(): void;
  /** Curtain drawn, with the party on the map. */
  party(): void;
  /** Puts the brush down. */
  rest(): void;
  brushing(): boolean;
  table(): void;
  leaveTable(): void;
  sync(): void;
}

export function mountPlayers(desk: Desk, layer: Layer, openBook: () => void, clear: () => void): Players {
  const { state, map, showing } = desk,
    { viewer } = state.client,
    panel = make('aside', 'bt-pane bt-players'),
    brushButton = button('Brush', () => (inHand ? rest() : brush()), '', line('brush')),
    partyButton = button('Party token', () => party(), '', line('pin')),
    fogBox = make('input'),
    radius = make('input'),
    radiusText = make('output'),
    session = make('input'),
    sessionText = make('span'),
    nextSession = square('plus', 'New session', () => {
      showing.session = undefined;
      changePlayers(words('New session'), players => ({ ...players, session: lastSession(players) + 1 }));
    });
  panel.hidden = true;
  fogBox.type = 'checkbox';
  radius.type = session.type = 'range';
  radius.min = '0';
  radius.max = '100';
  radius.step = 'any';
  session.min = '1';
  session.step = '1';
  let inHand = false,
    metres = 0,
    mapSize = 0;

  function changePlayers(label: string, next: (players: PlayersMap) => PlayersMap): void {
    desk.change(label, settings => (settings.players = next(settings.players ?? {})));
  }
  function reveal(path: Vec2[], isParty: boolean): void {
    showing.session = undefined;
    changePlayers(words(isParty ? 'The party moves' : 'Country explored'), players => {
      const now = players.session ?? lastSession(players),
        added: Reveal = { path: thinPath(path, metres), radius: Math.round(metres), session: now, ...(isParty ? { party: true } : {}) };
      return { ...players, fog: true, session: now, reveals: [...(players.reveals ?? []), added] };
    });
  }

  // ---- the panel
  const row = (className: string, ...content: Node[]): HTMLElement => {
    const box = make('div', className);
    box.append(...content);
    return box;
  };
  const slider = (label: HTMLElement, input: HTMLInputElement, ...after: Node[]): HTMLElement => {
    const box = make('label', 'bt-slider');
    box.append(label, input, ...after);
    return box;
  };
  const fogLabel = make('label', 'bt-n-check');
  fogLabel.append(fogBox, make('span', '', 'Unexplored country is blank'));
  const heading = make('header');
  heading.append(
    make('h2', '', 'The players’ map'),
    square('close', 'Close', () => toggle()),
  );
  const hint = make('p', 'bt-note', 'Left of the curtain: what the players see.');
  panel.append(
    heading,
    hint,
    row('bt-segments', brushButton, partyButton),
    slider(make('span', '', 'Radius'), radius, radiusText),
    row('bt-n-session', slider(sessionText, session), nextSession),
    fogLabel,
    row(
      'bt-n-actions',
      button('Show to the players', () => table(), 'bt-main-button', line('eye')),
      button('Session book', openBook, 'bt-quiet'),
    ),
  );
  fogBox.onchange = () => {
    changePlayers(words('Fog'), players => ({ ...players, fog: fogBox.checked }));
  };
  const range = (): [number, number] => radiusRange(state.world?.mapSize ?? 10000);
  radius.oninput = () => {
    const [low, high] = range(),
      raw = low * (high / low) ** (radius.valueAsNumber / 100),
      unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
    metres = Math.max(1, Math.round(raw / unit) * unit);
    syncRadius();
  };
  function syncRadius(): void {
    const [low, high] = range(),
      text = formatDistance(metres, getDistanceUnit());
    setPlain(radiusText, text);
    if (!radius.matches(':active')) radius.value = String((100 * Math.log(metres / low)) / Math.log(high / low));
    radius.setAttribute('aria-valuetext', text);
    radius.style.setProperty('--at', `${radius.valueAsNumber}%`);
  }
  session.oninput = () => {
    const last = Number(session.max);
    showing.session = session.valueAsNumber >= last ? undefined : session.valueAsNumber;
    desk.refresh();
  };

  // ---- the brush: the pointer paints, the wheel and the other buttons keep moving the map
  let stroke: Vec2[] | undefined;
  const spot = (event: PointerEvent): { x: number; y: number } => {
    const box = map.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const groundAt = ({ x, y }: { x: number; y: number }): Vec2 | undefined => state.client.groundAt(x, y, map.clientWidth, map.clientHeight);
  const onMap = (event: Event): boolean => event.target === state.canvas || event.target === map;
  map.addEventListener(
    'pointerdown',
    event => {
      if (!inHand || event.button || !onMap(event)) return;
      const ground = groundAt(spot(event));
      if (!ground) return;
      event.stopPropagation();
      event.preventDefault();
      map.setPointerCapture(event.pointerId);
      stroke = [ground];
      layer.live({ path: stroke, radius: metres });
    },
    true,
  );
  map.addEventListener(
    'pointermove',
    event => {
      if (!inHand) return;
      const at = spot(event);
      layer.brushAt({ ...at, radius: metres * viewer.getView().scale });
      if (!stroke) return;
      event.stopPropagation();
      const ground = groundAt(at),
        last = stroke.at(-1)!;
      if (!ground || Math.hypot(ground.x - last.x, ground.y - last.y) < metres * 0.08) return;
      stroke.push(ground);
      layer.live({ path: stroke, radius: metres });
    },
    true,
  );
  const lift = (event: PointerEvent): void => {
    if (!stroke) return;
    event.stopPropagation();
    const path = stroke;
    stroke = undefined;
    layer.live();
    if (event.type === 'pointerup') reveal(path, false);
  };
  map.addEventListener('pointerup', lift, true);
  map.addEventListener('pointercancel', lift, true);
  map.addEventListener('pointerleave', () => layer.brushAt());
  // What the brush or the players' side takes does not select anything under it.
  for (const type of ['click', 'dblclick'] as const)
    map.addEventListener(
      type,
      event => {
        const x = (event as MouseEvent).clientX - map.getBoundingClientRect().left;
        if (onMap(event) && (inHand || (showing.curtain !== undefined && x < splitOf(showing, map.clientWidth)))) event.stopPropagation();
      },
      true,
    );
  viewer.onCamera(view => {
    if (inHand && isTilted(view)) rest();
    else if (inHand) layer.brushAt();
  });

  // ---- the party: its token keeps to the road under it, and shows the country on its way
  let walk: { path: Vec2[]; road?: OnRoad } | undefined;
  layer.token.addEventListener('pointerdown', event => {
    event.stopPropagation();
    if (event.button || showing.session !== undefined) return;
    const from = partyAt(desk.players());
    if (!from) return;
    layer.token.setPointerCapture(event.pointerId);
    walk = { path: [from], road: nearestRoad(state.world?.roads ?? [], from, ROAD_PX / viewer.getView().scale) };
  });
  layer.token.addEventListener('pointermove', event => {
    if (!walk) return;
    const ground = groundAt(spot(event));
    if (!ground) return;
    const roads = state.world?.roads ?? [],
      road = nearestRoad(roads, ground, ROAD_PX / viewer.getView().scale);
    walk.path.push(...(road ? wayAlong(roads, walk.road, road) : [ground]));
    walk.road = road;
    layer.live({ path: walk.path, radius: metres }, walk.path.at(-1));
  });
  const arrive = (event: PointerEvent): void => {
    if (!walk) return;
    const { path } = walk;
    walk = undefined;
    layer.live();
    if (event.type === 'pointerup' && path.length > 1) reveal(path, true);
  };
  layer.token.addEventListener('pointerup', arrive);
  layer.token.addEventListener('pointercancel', arrive);
  layer.token.addEventListener('click', event => event.stopPropagation());

  function draw(): void {
    showing.curtain ??= 0.5;
    if (state.world && mapSize !== state.world.mapSize) {
      mapSize = state.world.mapSize;
      metres = usualRadius(mapSize);
    }
  }
  function fromAbove(): void {
    const { cx, cy, scale } = viewer.getView();
    if (isTilted(viewer.getView())) viewer.setView({ cx, cy, scale });
  }
  function toggle(): void {
    if (!state.world) return;
    if (showing.curtain === undefined) draw();
    else {
      rest();
      showing.curtain = undefined;
    }
    desk.refresh();
  }
  function brush(): void {
    if (!state.world) return;
    draw();
    fromAbove();
    inHand = true;
    showing.session = undefined;
    map.classList.add('bt-n-brushing');
    desk.refresh();
  }
  function rest(): void {
    if (!inHand) return;
    inHand = false;
    stroke = undefined;
    layer.live();
    layer.brushAt();
    map.classList.remove('bt-n-brushing');
    sync();
  }
  /** The party starts from the main town, or from the middle of the view. */
  function party(): void {
    if (!state.world) return;
    draw();
    rest();
    fromAbove();
    showing.session = undefined;
    const there = partyAt(desk.players());
    if (there) {
      viewer.setView({ ...viewer.getView(), cx: there.x, cy: there.y });
      return desk.refresh();
    }
    const view = viewer.getView(),
      halfX = map.clientWidth / 2 / view.scale,
      halfY = map.clientHeight / 2 / view.scale,
      town = state.world.settlements?.find(place => place.main),
      start = town?.core ?? town?.center,
      inView = start && Math.abs(start.x - view.cx) < halfX && Math.abs(start.y - view.cy) < halfY;
    reveal([inView ? { x: start.x, y: start.y } : { x: view.cx, y: view.cy }], true);
  }

  // ---- the table: the whole screen, the players' view, nothing else
  const enlarge = (): void => {
    const composition = settingsComposition(state.settings),
      { text } = composition;
    // Lent to the display alone: the project keeps its own size.
    void state.client.setAppearance({ ...state.settings, appearance: { ...state.settings.appearance!, composition: { ...composition, text: { ...text, size: Math.min(1.8, text.size * 1.6) } } } }).catch(() => {});
  };
  let hung: number | undefined;
  function table(): void {
    if (!state.world || showing.table) return;
    rest();
    clear();
    hung = showing.curtain;
    draw();
    if (desk.players()?.fog) fromAbove();
    showing.table = true;
    showing.curtain = 1;
    document.body.classList.add('bt-table');
    // Nothing of what the master had selected stays outlined.
    press('#beta-card > header > .bt-sq');
    state.selectionOutline.set();
    enlarge();
    void document.documentElement.requestFullscreen?.().catch(() => {});
    desk.refresh();
  }
  function leaveTable(): void {
    if (!showing.table) return;
    showing.table = false;
    showing.curtain = hung;
    document.body.classList.remove('bt-table');
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    void state.client.setAppearance(state.settings).catch(() => {});
    desk.refresh();
  }
  document.addEventListener('fullscreenchange', () => !document.fullscreenElement && leaveTable());

  function sync(): void {
    panel.hidden = showing.curtain === undefined || showing.table;
    if (panel.hidden) return;
    const players = desk.players(),
      last = lastSession(players),
      now = showing.session ?? last;
    brushButton.setAttribute('aria-pressed', String(inHand));
    partyButton.setAttribute('aria-pressed', String(!!partyAt(players)));
    fogBox.checked = !!players?.fog;
    syncRadius();
    session.max = String(last);
    session.value = String(now);
    session.disabled = last < 2;
    session.style.setProperty('--at', `${last < 2 ? 100 : (100 * (now - 1)) / (last - 1)}%`);
    setText(sessionText, last < 2 ? 'Session {n}' : 'Session {n} of {all}', { n: now, all: last });
  }
  return { panel, toggle, brush, party, rest, brushing: () => inHand, table, leaveTable, sync };
}
