/** The film strip: small pictures of the views kept, the time between them as lengths of ribbon, and the playhead. */
import { button, line, make, setPlain, setTitle, square, words } from '../dom';
import { LONGEST_MOVE, SHORTEST_MOVE, viewTimes, type Film, type FilmView } from './model';

/** Width of a second of ribbon, and of the shortest ribbon. */
const SECOND = 15,
  LEAST = 34;
const widthOf = (seconds: number): number => Math.max(LEAST, Math.min(240, seconds * SECOND));
const secondsText = (seconds: number): string => words('{n} s', { n: Math.round(seconds * 10) / 10 });

export interface StripActions {
  /** A view was pressed. */
  go(index: number): void;
  keep(): void;
  replace(index: number): void;
  remove(index: number): void;
  reorder(from: number, to: number): void;
  retime(index: number, seconds: number): void;
  seek(time: number, done: boolean): void;
}
export function createStrip(actions: StripActions, pictureOf: (view: FilmView) => string | undefined) {
  const band = make('div', 'bt-film-band'),
    track = make('div', 'bt-film-track'),
    head = make('div', 'bt-film-head'),
    keep = button('', () => actions.keep(), 'bt-film-keep', line('plus')),
    hint = make('p', 'bt-film-hint', 'Frame a view on the map, then press + to keep it.');
  setTitle(keep, 'Keep this view');
  head.setAttribute('role', 'slider');
  head.tabIndex = 0;
  setTitle(head, 'Moment of the film');
  head.append(make('i'));
  band.append(track);
  let film: Film = { views: [] },
    frames: HTMLElement[] = [],
    /** Middle of each picture in the track, pixels. */
    middles: number[] = [],
    times: number[] = [],
    time = 0;

  function place(): void {
    middles = frames.map(frame => frame.offsetLeft + frame.offsetWidth / 2);
    putHead();
  }
  function putHead(): void {
    head.hidden = frames.length < 2;
    if (head.hidden) return;
    let i = 0;
    while (i < times.length - 2 && time >= times[i + 1]) i++;
    const share = Math.max(0, Math.min(1, (time - times[i]) / (times[i + 1] - times[i] || 1)));
    head.style.transform = `translateX(${(middles[i] + (middles[i + 1] - middles[i]) * share).toFixed(1)}px)`;
    head.setAttribute('aria-valuenow', time.toFixed(1));
    head.setAttribute('aria-valuemax', String(times.at(-1)));
    head.setAttribute('aria-valuetext', secondsText(time));
  }
  const timeUnder = (x: number): number => {
    let i = 0;
    while (i < middles.length - 2 && x >= middles[i + 1]) i++;
    const share = Math.max(0, Math.min(1, (x - middles[i]) / (middles[i + 1] - middles[i])));
    return times[i] + (times[i + 1] - times[i]) * share;
  };

  head.onpointerdown = down => {
    if (down.button !== 0) return;
    down.preventDefault();
    head.focus({ preventScroll: true });
    head.setPointerCapture(down.pointerId);
    const follow = (event: PointerEvent, done: boolean): void => {
      time = timeUnder(event.clientX - track.getBoundingClientRect().left);
      putHead();
      actions.seek(time, done);
    };
    head.onpointermove = event => follow(event, false);
    head.onpointerup = head.onpointercancel = event => {
      head.onpointermove = head.onpointerup = head.onpointercancel = null;
      follow(event, true);
    };
  };
  head.onkeydown = event => {
    const step = event.key === 'ArrowRight' ? 0.5 : event.key === 'ArrowLeft' ? -0.5 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    time = Math.max(0, Math.min(times.at(-1)!, time + step));
    putHead();
    actions.seek(time, true);
  };

  function makeFrame(view: FilmView, index: number): HTMLElement {
    const frame = make('div', 'bt-film-frame'),
      open = make('button', 'bt-film-picture'),
      picture = pictureOf(view),
      number = make('b');
    setPlain(number, String(index + 1));
    if (picture) open.style.backgroundImage = `url(${picture})`;
    open.append(number);
    setTitle(open, 'Go to this view; drag it to another place');
    const tool = (icon: Parameters<typeof square>[0], title: string, run: () => void): HTMLButtonElement => {
      const element = square(icon, title, run);
      element.classList.add('bt-film-corner');
      return element;
    };
    frame.append(
      open,
      tool('camera', 'Replace by the view on the map', () => actions.replace(index)),
      tool('close', 'Remove this view', () => actions.remove(index)),
    );
    frame.oncontextmenu = event => {
      event.preventDefault();
      actions.remove(index);
    };
    open.onkeydown = event => {
      if (event.key === 'Delete') actions.remove(index);
      else if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) actions.reorder(index, index + (event.key === 'ArrowLeft' ? -1 : 1));
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    let dragged = false;
    open.onclick = () => {
      if (!dragged) actions.go(index);
      dragged = false;
    };
    open.onpointerdown = down => {
      if (down.button !== 0) return;
      dragged = false;
      let to = index;
      open.onpointermove = event => {
        const by = event.clientX - down.clientX;
        if (!dragged && Math.abs(by) < 6) return;
        if (!dragged) {
          dragged = true;
          open.setPointerCapture(down.pointerId);
          frame.classList.add('moving');
        }
        frame.style.transform = `translate(${by}px, -6px)`;
        const at = middles[index] + by;
        to = 0;
        middles.forEach((middle, i) => i !== index && at > middle && to++);
        frames.forEach((each, i) => each.classList.toggle('gives-way', i !== index && i === (to < index ? to : to > index ? to : -1)));
      };
      open.onpointerup = open.onpointercancel = event => {
        open.onpointermove = open.onpointerup = open.onpointercancel = null;
        if (!dragged) return;
        frame.classList.remove('moving');
        frame.style.transform = '';
        frames.forEach(each => each.classList.remove('gives-way'));
        if (event.type === 'pointerup' && to !== index) actions.reorder(index, to);
      };
    };
    return frame;
  }
  function makeRibbon(view: FilmView, index: number): HTMLElement {
    const ribbon = make('div', 'bt-film-ribbon'),
      text = make('span');
    let seconds = view.seconds;
    ribbon.tabIndex = 0;
    ribbon.setAttribute('role', 'slider');
    setTitle(ribbon, 'Time of this move: drag it longer or shorter');
    ribbon.append(text);
    const write = (): void => {
      ribbon.style.width = `${widthOf(seconds)}px`;
      setPlain(text, secondsText(seconds));
      ribbon.setAttribute('aria-valuenow', String(seconds));
      ribbon.setAttribute('aria-valuetext', secondsText(seconds));
    };
    const set = (next: number): void => {
      seconds = Math.max(SHORTEST_MOVE, Math.min(LONGEST_MOVE, Math.round(next * 2) / 2));
      write();
    };
    ribbon.onpointerdown = down => {
      if (down.button !== 0) return;
      down.preventDefault();
      ribbon.focus({ preventScroll: true });
      ribbon.setPointerCapture(down.pointerId);
      const begin = seconds;
      ribbon.onpointermove = event => {
        const by = event.clientX - down.clientX;
        // Longer moves are drawn at the same length: further out, each pixel counts more.
        set(begin + (by / SECOND) * (begin > 16 ? begin / 16 : 1));
        times = viewTimes({ views: film.views.map((each, i) => (i === index ? { ...each, seconds } : each)) });
        place();
      };
      ribbon.onpointerup = ribbon.onpointercancel = event => {
        ribbon.onpointermove = ribbon.onpointerup = ribbon.onpointercancel = null;
        if (event.type === 'pointercancel') set(begin);
        if (seconds !== begin) actions.retime(index, seconds);
      };
    };
    ribbon.onkeydown = event => {
      const step = event.key === 'ArrowRight' ? 0.5 : event.key === 'ArrowLeft' ? -0.5 : 0;
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      set(seconds + step);
      actions.retime(index, seconds);
    };
    write();
    return ribbon;
  }
  new ResizeObserver(place).observe(track);

  return {
    element: band,
    show(next: Film): void {
      const focus = Array.from(track.children).indexOf(document.activeElement?.closest('.bt-film-track > *') as Element);
      film = next;
      times = viewTimes(next);
      frames = next.views.map(makeFrame);
      track.replaceChildren(...frames.flatMap((frame, i) => (i ? [makeRibbon(next.views[i - 1], i - 1), frame] : [frame])), keep, ...(frames.length ? [] : [hint]), head);
      const again = focus >= 0 ? track.children[focus] : undefined;
      if (again?.matches('.bt-film-ribbon')) (again as HTMLElement).focus({ preventScroll: true });
      place();
    },
    /** The picture of a view was taken. */
    picture(index: number): void {
      const picture = pictureOf(film.views[index]);
      if (picture) frames[index]?.querySelector<HTMLElement>('.bt-film-picture')!.style.setProperty('background-image', `url(${picture})`);
    },
    moment(at: number): void {
      time = at;
      putHead();
    },
    current(index: number, reveal = false): void {
      frames.forEach((frame, i) => frame.classList.toggle('current', i === index));
      if (reveal) frames[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
  };
}
