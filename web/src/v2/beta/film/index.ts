/**
 * The film of a map: views kept in a strip over the tools, the way of the camera drawn on the ground, the sun's way over
 * the day, playback, and what leaves the page (video, numbered pictures, a scene for Blender). The film is part of the
 * project (settings.film). Nothing listens to the camera and nothing is drawn while the strip is closed.
 */
import type { Vec2 } from '../../../gen/core/geom';
import { DEFAULT_SCENE } from '../../sceneClock';
import { scheduleAutosave } from '../../autosave';
import { townUrban } from '../../edits';
import type { PageActions, PageState } from '../../page/contract';
import { button, line, make, press, setPlain, setText, setTitle, square, words } from '../dom';
import { cardPart, type CardTarget } from '../slots';
import { createArc } from './arc';
import { FILM_VIEWS, USUAL_MOVE, filmSeconds, flyAlong, hourAt, viewTimes, type Film, type FilmPath, type FilmView, type Flight } from './model';
import type { Made, Making } from './outputs';
import { createStage, type Stage } from './stage';
import { createStrip } from './strip';
import { sunOf } from './sun';
import { createTrail, type Trail } from './trail';
import './film.css';

const USUAL_SUN = { from: 8, to: 19 },
  SIZES = [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
  ],
  RATES = [24, 25, 30],
  PICTURE = [176, 99] as const,
  PAST = 40;
const without = <T>(list: readonly T[], index: number): T[] => list.filter((_, i) => i !== index);
const typing = (target: EventTarget | null): boolean => !!(target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]');

export interface FilmTool {
  /** The strip, and the note shown while a film is made. */
  elements: HTMLElement[];
  /** Opens and closes the strip: for the bar of the tilted camera. */
  opener: HTMLButtonElement;
  close(): void;
  /** Presses `find`, then flies along the street, road or river it opened. */
  alongFound(find: () => void): void;
}

/** `clear`: puts the card of the selection away. */
export function mountFilm(state: PageState, actions: PageActions, clear: () => void): FilmTool {
  const root = make('section', 'bt-pane bt-film'),
    note = make('div', 'bt-pane bt-film-making'),
    pictures = new Map<string, string>(),
    past: Film[] = [];
  let shown: Film | undefined,
    path: FilmPath | undefined,
    time = 0,
    playing = 0,
    busy = false,
    stage: Stage | undefined,
    trail: Trail | undefined;
  root.hidden = note.hidden = true;
  note.setAttribute('role', 'status');

  const film = (): Film => state.settings.film ?? { views: [] },
    pictureKey = ({ seconds: _, ...view }: FilmView): string => JSON.stringify(view);

  // ---- the strip
  const strip = createStrip(
      {
        go: index => void go(index),
        keep: () => void keep(),
        replace: index => void replace(index),
        remove: index => remove(index),
        reorder: (from, to) => reorder(from, to),
        retime: (index, seconds) => change({ ...film(), views: film().views.map((view, i) => (i === index ? { ...view, seconds } : view)) }),
        seek: at => seek(at),
      },
      view => pictures.get(pictureKey(view)),
    ),
    play = square('play', 'Play (Space)', () => start()),
    length = make('span', 'bt-film-length'),
    sunButton = square('sun', "The sun's way", () => toggleSun()),
    undo = square('undo', 'Undo in the film', () => stepBack()),
    output = button('Make the film', () => openMenu(menu.hidden), 'bt-main-button'),
    shut = square('close', 'Close', () => close()),
    row = make('div', 'bt-film-row'),
    arc = createArc(
      () => state.settings,
      (sun, end, done) => {
        // The hour of the sun that is held.
        time = end === 'from' ? 0 : filmSeconds(film());
        strip.moment(time);
        stage?.light(sun[end], done);
        if (done) change({ ...film(), sun });
      },
    );
  play.classList.add('bt-film-play');
  const menu = make('div', 'bt-film-menu');
  menu.hidden = true;
  row.append(play, length, strip.element, sunButton, undo, output, shut);
  root.append(menu, row, arc.element);
  setTitle(root, 'Film');
  root.removeAttribute('title');

  const opener = button('Film', () => (root.hidden ? open() : close()), 'bt-quiet bt-film-open', line('film'));

  function change(next: Film, remember = true): void {
    if (remember) {
      past.push(film());
      if (past.length > PAST) past.shift();
    }
    if (next.views.length || next.sun) state.settings.film = next;
    else delete state.settings.film;
    scheduleAutosave();
    render();
  }
  function stepBack(): void {
    const before = past.pop();
    if (before) change(before, false);
  }
  function render(): void {
    shown = state.settings.film;
    const now = film();
    path = now.views.length ? stage?.path(now.views) : undefined;
    time = Math.min(time, filmSeconds(now));
    strip.show(now);
    strip.moment(time);
    trail?.show(now, path);
    arc.element.hidden = !now.sun;
    if (now.sun) arc.show(now.sun);
    else stage?.light(undefined);
    sunButton.setAttribute('aria-pressed', String(!!now.sun));
    play.disabled = output.disabled = now.views.length < 2;
    undo.disabled = !past.length;
    const seconds = Math.round(filmSeconds(now));
    setPlain(length, now.views.length > 1 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '');
    if (play.disabled) menu.hidden = true;
  }

  // ---- the views
  async function takePicture(view: FilmView): Promise<void> {
    const picture = await stage?.picture(...PICTURE);
    if (!picture) return;
    pictures.set(pictureKey(view), picture);
    const index = film().views.findIndex(each => pictureKey(each) === pictureKey(view));
    if (index >= 0) strip.picture(index);
  }
  async function keep(): Promise<void> {
    const { views } = film();
    if (!stage || !state.world) return;
    if (views.length >= FILM_VIEWS) return actions.toast(words('A film holds {n} views.', { n: FILM_VIEWS }));
    const view = stage.here(USUAL_MOVE);
    await takePicture(view);
    change({ ...film(), views: [...film().views, view] });
    mark(film().views.length - 1);
  }
  async function replace(index: number): Promise<void> {
    if (!stage) return;
    const view = stage.here(film().views[index].seconds);
    await takePicture(view);
    change({ ...film(), views: film().views.map((each, i) => (i === index ? view : each)) });
    mark(index);
  }
  function remove(index: number): void {
    change({ ...film(), views: without(film().views, index) });
  }
  /** The times belong to the places in the strip: they stay where they are. */
  function reorder(from: number, to: number): void {
    const { views } = film();
    if (to < 0 || to >= views.length) return;
    const moved = without(views, from);
    moved.splice(to, 0, views[from]);
    change({ ...film(), views: moved.map((view, i) => ({ ...view, seconds: views[i].seconds })) });
    mark(to);
  }
  function mark(index: number): void {
    time = viewTimes(film())[index] ?? 0;
    strip.moment(time);
    strip.current(index, true);
    trail?.current(index);
  }
  async function go(index: number): Promise<void> {
    const view = film().views[index];
    if (!stage || !view) return;
    mark(index);
    lightNow();
    await stage.glide(view);
    // The houses and the ground of the new place first.
    await stage.settled();
    const here = stage.here(view.seconds);
    if (Math.hypot(here.x - view.x, here.y - view.y) < 2 && Math.abs(here.yaw - view.yaw) < 0.01) await takePicture(view);
  }

  // ---- the moment shown
  function lightNow(exact = false): void {
    const { sun } = film();
    if (sun && path) stage?.light(hourAt(sun, path.seconds ? time / path.seconds : 0), exact);
  }
  function seek(at: number): void {
    if (!stage || !path) return;
    stage.stopGlide();
    time = at;
    strip.current(-1);
    stage.show(path.at(time), path.free);
    lightNow();
  }
  function toggleSun(): void {
    const { sun, ...rest } = film();
    if (sun) {
      void stage?.dayLook(false);
      change(rest);
    } else {
      change({ ...rest, sun: { ...USUAL_SUN } });
      lightNow(true);
    }
  }

  function start(): void {
    if (!stage || !path || playing || busy || path.seconds <= 0) return;
    const running = stage,
      way = path;
    running.stopGlide();
    menu.hidden = true;
    if (time >= way.seconds - 0.05) time = 0;
    document.body.classList.add('bt-filming');
    const run = (): void => {
      const { views } = film(),
        times = viewTimes(film());
      let begin = performance.now() - time * 1000;
      const step = (now: number): void => {
        // A page left in the background comes back where it was.
        if (now - begin - time * 1000 > 1000) begin = now - time * 1000;
        const before = time;
        time = Math.max(0, Math.min(way.seconds, (now - begin) / 1000));
        // A view without its picture takes it on the way.
        const passed = times.findIndex((at, i) => at <= time && (at > before || !i) && !pictures.has(pictureKey(views[i])));
        if (passed >= 0) void takePicture(views[passed]);
        running.show(way.at(time), way.free);
        lightNow();
        if (time < way.seconds) playing = requestAnimationFrame(step);
        else stop();
      };
      playing = requestAnimationFrame(step);
    };
    playing = -1;
    if (film().sun) void running.dayLook(true).then(() => playing === -1 && run());
    else run();
  }
  function stop(): void {
    if (!playing) return;
    cancelAnimationFrame(playing);
    playing = 0;
    document.body.classList.remove('bt-filming');
    strip.moment(time);
    strip.current(-1);
    lightNow(true);
  }

  // ---- what leaves the page
  let size = SIZES[1],
    rate = 25;
  function choices<T>(label: string, list: readonly T[], text: (value: T) => string, get: () => T, set: (value: T) => void): HTMLElement {
    const host = make('div', 'bt-film-choice'),
      box = make('div', 'bt-segments');
    const buttons = list.map(value => {
      const each = make('button');
      setPlain(each, text(value));
      each.onclick = () => {
        set(value);
        sync();
      };
      return each;
    });
    const sync = (): void => buttons.forEach((each, i) => each.setAttribute('aria-pressed', String(list[i] === get())));
    sync();
    box.append(...buttons);
    host.append(make('span', '', label), box);
    return host;
  }
  const way = (label: string, about: string, run: () => void): HTMLButtonElement => {
    const each = button(label, run, 'bt-film-way');
    each.append(make('small', '', about));
    return each;
  };
  menu.append(
    choices(
      'Size',
      SIZES,
      value => `${value.width} × ${value.height}`,
      () => size,
      value => (size = value),
    ),
    choices(
      'Pictures a second',
      RATES,
      String,
      () => rate,
      value => (rate = value),
    ),
    way('Video', 'Recorded while it plays', () => void makeFile('video')),
    way('Numbered pictures', 'PNG in a zip, each drawn to its end', () => void makeFile('pictures')),
    way('For Blender', 'GLB: the map, its camera and its sun, already moving', () => void makeFile('scene')),
  );
  function openMenu(on: boolean): void {
    menu.hidden = !on;
    output.setAttribute('aria-expanded', String(on));
  }

  let cancelling: AbortController | undefined;
  const noteText = make('span'),
    noteBar = make('progress'),
    cancel = button('Cancel', () => cancelling?.abort(), 'bt-quiet');
  noteBar.max = 1;
  note.append(noteText, noteBar, cancel);
  async function makeFile(kind: 'video' | 'pictures' | 'scene'): Promise<void> {
    if (!stage || !path || busy || playing || state.busy || path.seconds <= 0) return;
    openMenu(false);
    stage.stopGlide();
    busy = true;
    cancelling = new AbortController();
    note.hidden = false;
    const back = state.client.viewer.getView(),
      making: Making = {
        size,
        rate,
        signal: cancelling.signal,
        progress(share, label) {
          setText(noteText, label);
          noteBar.value = share;
        },
      };
    making.progress(0, 'Preparing the film…');
    cancel.hidden = kind === 'scene';
    document.body.classList.toggle('bt-filming', kind !== 'scene');
    document.body.classList.toggle('bt-film-output', kind !== 'scene');
    const name = `magna-urbis-${state.settings.options.seed.replace(/[^\w-]/g, '_').slice(0, 45)}.film`;
    try {
      let made: Made | null;
      if (kind === 'scene') made = await sceneFile(name);
      else {
        const outputs = await import('./outputs');
        made = await (kind === 'video' ? outputs.makeVideo : outputs.makePictures)(stage, film(), making);
      }
      if (!made) return;
      actions.download(made.blob, `${name}.${made.extension}`);
      actions.toast(words(made.extension === 'webm' ? 'This browser saves videos as WebM, not MP4.' : 'Film downloaded.'));
    } catch (error) {
      if (making.signal.aborted) actions.toast(words('The film was not made.'));
      else {
        console.error('Film:', error);
        actions.toast(error instanceof Error ? words(error.message) : String(error), true);
      }
    } finally {
      busy = false;
      note.hidden = true;
      document.body.classList.remove('bt-filming', 'bt-film-output');
      if (kind !== 'scene') {
        // The window has its own size again before the camera comes back.
        await stage.nextDrawn();
        state.client.viewer.setView(back);
      }
      lightNow(true);
    }
  }
  async function sceneFile(name: string): Promise<Made | null> {
    const [{ createExportsActions }, { glbFilm }] = await Promise.all([import('../../page/exports'), import('./glbFilm')]),
      relief = stage!.relief(),
      exaggeration = (relief as { exaggeration?: number } | undefined)?.exaggeration || 1,
      { sun } = film(),
      [hours, minutes] = (state.settings.scene ?? DEFAULT_SCENE).time.split(':').map(Number),
      still = hours + minutes / 60,
      along = path!;
    return createExportsActions(state, actions).meshMapExport('glb', name, 4096, false, origin =>
      glbFilm(
        along,
        origin,
        (x, y) => (relief?.heightAt(x, y) ?? 0) / exaggeration,
        hour => sunOf(state.settings, hour),
        sun ?? { from: still, to: still },
      ),
    );
  }

  // ---- along a street, a road, a river
  let found = 0;
  function pathOf({ chain: [entity], town }: CardTarget): { path: readonly Vec2[]; kind: Flight } | undefined {
    const { world } = state,
      kind = entity?.kind;
    if (!world || !entity) return undefined;
    const source = kind === 'road' ? world.roads?.[entity.index] : kind === 'river' ? world.terrain.rivers[entity.index] : kind === 'street' && town ? townUrban(world, town)?.streets[entity.index] : undefined;
    return source && source.path.length > 1 ? { path: source.path, kind: kind as Flight } : undefined;
  }
  async function along(target: CardTarget): Promise<void> {
    const way = pathOf(target);
    if (!way) return;
    let points = way.path.map(({ x, y }) => ({ x, y }));
    if (way.kind !== 'river') {
      // From the end nearest to the camera.
      const { cx, cy } = state.client.viewer.getView(),
        far = (p: Vec2): number => Math.hypot(p.x - cx, p.y - cy);
      if (far(points.at(-1)!) < far(points[0])) points = points.reverse();
    }
    const { views } = film(),
      flight = flyAlong(points, way.kind).slice(0, FILM_VIEWS - views.length);
    if (flight.length < 2) return actions.toast(words('A film holds {n} views.', { n: FILM_VIEWS }));
    clear();
    open();
    change({ ...film(), views: [...views, ...flight] });
    await go(views.length);
  }
  for (const kind of ['street', 'road', 'river'] as const)
    cardPart(kind, (host, target) => {
      if (!pathOf(target)) return;
      host.classList.add('bt-film-along');
      host.append(button('Fly along', () => void along(target), 'bt-quiet', line('film')));
      if (!found) return;
      clearTimeout(found);
      found = 0;
      setTimeout(() => void along(target));
    });

  // ---- open and closed
  function follow(): void {
    if (!state.world) return close();
    if (state.settings.film === shown) return;
    if (JSON.stringify(state.settings.film) !== JSON.stringify(shown)) {
      past.length = 0;
      time = 0;
    }
    render();
  }
  const away = (event: PointerEvent): void => {
    if (!menu.hidden && !menu.contains(event.target as Node) && !output.contains(event.target as Node)) openMenu(false);
    if (playing) {
      event.preventDefault();
      event.stopPropagation();
      stop();
    }
  };
  /** Before the page's own keys: Space also climbs in a free flight. */
  const keys = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || document.querySelector('dialog[open]')) return;
    if (busy) {
      if (event.key === 'Escape') cancelling?.abort();
      if (note.contains(event.target as Node)) return;
    } else if (event.code === 'Space') {
      if (!event.repeat) playing ? stop() : start();
    } else if (event.key === 'Escape' && playing) stop();
    else if (event.key === 'Escape' && !menu.hidden) openMenu(false);
    else if (!playing) return;
    event.preventDefault();
    event.stopPropagation();
  };
  function open(): void {
    if (!root.hidden) return;
    if (!state.world) return actions.toast('Create a map first.');
    // A look at the film leaves the tool that was in hand.
    press('[data-beta-tool="select"]');
    stage ??= createStage(state);
    trail ??= createTrail(
      state,
      stage.map,
      (next, done) => {
        if (done) {
          next.views.forEach((view, i) => {
            const before = film().views[i],
              picture = before && pictures.get(pictureKey(before));
            if (picture && !pictures.has(pictureKey(view))) pictures.set(pictureKey(view), picture);
          });
          change(next);
        } else trail!.show(next, stage!.path(next.views));
      },
      index => void go(index),
    );
    root.hidden = false;
    document.body.classList.add('bt-film-shown');
    opener.setAttribute('aria-pressed', 'true');
    window.addEventListener('v2-recipe-change', follow);
    window.addEventListener('keydown', keys, true);
    window.addEventListener('pointerdown', away, true);
    render();
  }
  function close(): void {
    if (root.hidden) return;
    stop();
    cancelling?.abort();
    root.hidden = menu.hidden = true;
    document.body.classList.remove('bt-film-shown');
    opener.setAttribute('aria-pressed', 'false');
    window.removeEventListener('v2-recipe-change', follow);
    window.removeEventListener('keydown', keys, true);
    window.removeEventListener('pointerdown', away, true);
    trail?.show(undefined);
    stage?.stopGlide();
    stage?.light(undefined);
    void stage?.dayLook(false);
  }

  return {
    elements: [root, note],
    opener,
    close,
    alongFound(find) {
      clearTimeout(found);
      found = window.setTimeout(() => {
        found = 0;
        actions.toast(words('Nothing to fly along here.'));
      }, 2500);
      find();
    },
  };
}
