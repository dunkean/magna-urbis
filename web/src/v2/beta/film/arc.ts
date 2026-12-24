/** The way of the sun over the map's day, from dawn to night, with the sun of the start of the film and that of its end. */
import type { V2Settings } from '../../contracts';
import { make, setTitle, words } from '../dom';
import { FIRST_HOUR, LAST_HOUR } from './model';
import { clockTime, sunOf, tintAt } from './sun';

const NS = 'http://www.w3.org/2000/svg',
  HEIGHT = 74,
  /** Pixels left over the highest sun and under the deepest night. */
  MARGIN = 13,
  LOWEST = -14,
  STEPS = 72;
type Hours = { from: number; to: number };
const along = (hour: number): number => (hour - FIRST_HOUR) / (LAST_HOUR - FIRST_HOUR);

export function createArc(settings: () => V2Settings, changed: (sun: Hours, end: keyof Hours, done: boolean) => void) {
  const element = make('div', 'bt-film-arc'),
    sky = document.createElementNS(NS, 'svg'),
    ground = document.createElementNS(NS, 'path'),
    way = document.createElementNS(NS, 'path'),
    lit = document.createElementNS(NS, 'path');
  sky.setAttribute('viewBox', `0 0 1000 ${HEIGHT}`);
  sky.setAttribute('preserveAspectRatio', 'none');
  sky.setAttribute('aria-hidden', 'true');
  ground.setAttribute('class', 'horizon');
  way.setAttribute('class', 'way');
  lit.setAttribute('class', 'lit');
  sky.append(ground, way, lit);
  element.append(sky);
  let sun: Hours = { from: 8, to: 19 },
    highest = 60,
    day = '';
  const level = (altitude: number): number => MARGIN + ((highest - Math.max(LOWEST, altitude)) / (highest - LOWEST)) * (HEIGHT - 2 * MARGIN);
  const curve = (from: number, to: number): string =>
    Array.from({ length: STEPS + 1 }, (_, i) => {
      const hour = from + ((to - from) * i) / STEPS;
      return `${i ? 'L' : 'M'}${(along(hour) * 1000).toFixed(1)} ${level(sunOf(settings(), hour).altitude).toFixed(1)}`;
    }).join('');

  const suns = (['from', 'to'] as const).map(end => {
    const knob = make('button', `bt-film-sun ${end}`),
      time = make('small');
    knob.append(make('i'), time);
    knob.setAttribute('role', 'slider');
    knob.setAttribute('aria-valuemin', String(FIRST_HOUR));
    knob.setAttribute('aria-valuemax', String(LAST_HOUR));
    setTitle(knob, end === 'from' ? 'Sun at the start of the film' : 'Sun at the end of the film');
    const move = (hour: number, done: boolean): void => {
      sun = { ...sun, [end]: Math.max(FIRST_HOUR, Math.min(LAST_HOUR, Math.round(hour * 12) / 12)) };
      draw();
      changed(sun, end, done);
    };
    knob.onpointerdown = down => {
      if (down.button !== 0) return;
      knob.setPointerCapture(down.pointerId);
      const box = element.getBoundingClientRect(),
        begin = sun,
        at = (event: PointerEvent): number => FIRST_HOUR + ((event.clientX - box.left) / box.width) * (LAST_HOUR - FIRST_HOUR);
      knob.onpointermove = event => move(at(event), false);
      knob.onpointerup = knob.onpointercancel = event => {
        knob.onpointermove = knob.onpointerup = knob.onpointercancel = null;
        if (event.type === 'pointercancel') sun = begin;
        draw();
        changed(sun, end, true);
      };
    };
    knob.onkeydown = event => {
      const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.25 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.25 : 0;
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      move(sun[end] + step, true);
    };
    element.append(knob);
    return { end, knob, time };
  });

  function draw(): void {
    const { date, latitude } = settings().scene ?? {},
      key = `${date}/${latitude}`;
    if (key !== day) {
      day = key;
      highest = Math.max(12, sunOf(settings(), 12).altitude);
      way.setAttribute('d', curve(FIRST_HOUR, LAST_HOUR));
      ground.setAttribute('d', `M0 ${level(0)}H1000`);
      const colours = Array.from({ length: 19 }, (_, i) => tintAt(sunOf(settings(), FIRST_HOUR + i).altitude) ?? 'rgb(255 250 232)');
      element.style.backgroundImage = `linear-gradient(90deg, ${colours.join(', ')})`;
    }
    lit.setAttribute('d', curve(sun.from, sun.to));
    for (const { end, knob, time } of suns) {
      const hour = sun[end],
        { altitude } = sunOf(settings(), hour);
      knob.style.left = `${along(hour) * 100}%`;
      knob.style.top = `${level(altitude)}px`;
      knob.classList.toggle('down', altitude <= 0);
      knob.setAttribute('aria-valuenow', String(hour));
      knob.setAttribute('aria-valuetext', clockTime(hour));
      time.textContent = clockTime(hour);
      time.dataset.l10nKeep = '';
    }
    element.setAttribute('aria-label', words("The sun's way"));
  }
  return {
    element,
    show(next: Hours): void {
      sun = next;
      draw();
    },
  };
}
