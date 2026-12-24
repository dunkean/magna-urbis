/**
 * A film of the map: the camera views that were kept, the time from one to the next, and the hours of its sun.
 *
 * A view says where the camera stands without a window size: the ground point it looks at, how high above that ground,
 * from how far, and in which direction. A walking or flying eye looks from its own place: its distance is 0. Heights are
 * metres as drawn, with the vertical exaggeration of the map.
 *
 * Between the views the camera follows one smooth curve in time, at rest at both ends.
 */
import { MAX_PITCH, createCameraPose, groundHit, isFreeEye, poseCamera, riseAt, wrapYaw, type CameraPose } from '../../../render/world/camera';
import type { WorldRelief } from '../../../render/world/contract';
import type { Rect4, View } from '../../../render/view';
import type { Vec2 } from '../../../gen/core/geom';

export interface FilmView {
  x: number;
  y: number;
  /** Metres from the ground to the point looked at; to the eye when `distance` is 0. */
  up: number;
  distance: number;
  /** Radians from straight down. */
  pitch: number;
  /** Radians clockwise from north. */
  yaw: number;
  /** Time to the next view. */
  seconds: number;
}
export interface Film {
  views: FilmView[];
  /** Solar hours at the start and the end; absent: the light of the map. */
  sun?: { from: number; to: number };
}
/** Where the camera is at one moment. */
export interface FilmPose {
  eye: [number, number, number];
  /** The ground point it looks at, or stands over. */
  over: Vec2;
  /** Height of that ground as the view draws it: a view from above flattens the relief. */
  level: number;
  pitch: number;
  yaw: number;
}
type Ground = (x: number, y: number) => number;

export const FILM_VIEWS = 60,
  SHORTEST_MOVE = 0.5,
  LONGEST_MOVE = 120,
  USUAL_MOVE = 4,
  FIRST_HOUR = 4,
  LAST_HOUR = 22;
const LOOK_MAX = Math.PI / 2 + 1.2;

export function validateFilm(value: unknown): asserts value is Film {
  const film = value as Film,
    within = (n: unknown, low: number, high: number): boolean => typeof n === 'number' && n >= low && n <= high,
    hour = (n: unknown): boolean => within(n, FIRST_HOUR, LAST_HOUR);
  const sound =
    !!film &&
    typeof film === 'object' &&
    Array.isArray(film.views) &&
    film.views.length <= FILM_VIEWS &&
    film.views.every(
      view => view && within(view.x, -1e7, 1e7) && within(view.y, -1e7, 1e7) && within(view.up, -1e5, 1e5) && within(view.distance, 0, 1e7) && within(view.pitch, 0, LOOK_MAX) && within(view.yaw, -Math.PI, Math.PI) && within(view.seconds, SHORTEST_MOVE, LONGEST_MOVE),
    ) &&
    (film.sun === undefined || (!!film.sun && hour(film.sun.from) && hour(film.sun.to)));
  if (!sound) throw new Error('Invalid film.');
}

const scratch = createCameraPose();
/** The view on screen, `height` CSS pixels high, as a view of a film. */
export function keptView(view: View, height: number, relief?: WorldRelief, seconds = USUAL_MOVE): FilmView {
  const pose = poseCamera(scratch, view, height, relief),
    { eye, pitch, yaw } = pose;
  if (isFreeEye(view)) return { x: eye[0], y: eye[1], up: eye[2] - (relief?.heightAt(eye[0], eye[1]) ?? 0), distance: 0, pitch, yaw, seconds };
  return { x: view.cx, y: view.cy, up: 0, distance: pose.focal / view.scale, pitch, yaw, seconds };
}
/** The ground point under the eye. */
export function eyeOver({ x, y, distance, pitch, yaw }: FilmView): Vec2 {
  const back = Math.sin(pitch) * distance;
  return { x: x - Math.sin(yaw) * back, y: y + Math.cos(yaw) * back };
}

/** When each view is reached, in seconds. */
export function viewTimes({ views }: Film): number[] {
  let at = 0;
  return views.map((_, i) => (i ? (at += views[i - 1].seconds) : 0));
}
export const filmSeconds = (film: Film): number => viewTimes(film).at(-1) ?? 0;

/** Values of the film's channels at the views: the target (x, y, z), the log of the distance, the pitch, the yaw. */
function channels(film: Film, ground: Ground): number[][] {
  let turned = 0;
  return film.views.map(({ x, y, up, distance, pitch, yaw }, i) => {
    // Each turn goes by the shorter way round from the view before.
    turned = i ? turned + wrapYaw(yaw - film.views[i - 1].yaw) : yaw;
    return [x, y, ground(x, y) * (distance ? riseAt(pitch) : 1) + up, Math.log(distance + 1), pitch, turned];
  });
}
/** Channels that never pass beyond the views they join: the height, the distance and the pitch. */
const HELD = [false, false, true, true, true, false];

export interface FilmPath {
  seconds: number;
  /** Any eye of the film stands free (walk, flight). */
  free: boolean;
  at(time: number): FilmPose;
}
/** The camera's path over `ground` (metres as drawn). */
export function filmPath(film: Film, ground: Ground): FilmPath {
  const times = viewTimes(film),
    keys = channels(film, ground),
    last = keys.length - 1;
  const slopes = keys.map((key, i) =>
    key.map((value, c) => {
      if (i === 0 || i === last) return 0;
      const before = (value - keys[i - 1][c]) / (times[i] - times[i - 1]),
        after = (keys[i + 1][c] - value) / (times[i + 1] - times[i]),
        a = times[i] - times[i - 1],
        b = times[i + 1] - times[i];
      if (!before || !after || (HELD[c] && before * after < 0)) return 0;
      const slope = (before * b + after * a) / (a + b);
      return HELD[c] ? Math.sign(slope) * Math.min(Math.abs(slope), 3 * Math.abs(before), 3 * Math.abs(after)) : slope;
    }),
  );
  const value = [0, 0, 0, 0, 0, 0];
  return {
    seconds: times[last] ?? 0,
    free: film.views.some(view => !view.distance),
    at(time) {
      let i = 0;
      while (i < last - 1 && time >= times[i + 1]) i++;
      const next = Math.min(last, i + 1),
        span = times[next] - times[i] || 1,
        t = Math.max(0, Math.min(1, (time - times[i]) / span)),
        t2 = t * t,
        t3 = t2 * t;
      for (let c = 0; c < 6; c++) value[c] = (2 * t3 - 3 * t2 + 1) * keys[i][c] + (t3 - 2 * t2 + t) * span * slopes[i][c] + (3 * t2 - 2 * t3) * keys[next][c] + (t3 - t2) * span * slopes[next][c];
      const [x, y, z, reach, pitch, yaw] = value,
        distance = Math.exp(reach) - 1,
        back = Math.sin(pitch) * distance,
        ex = x - Math.sin(yaw) * back,
        ey = y + Math.cos(yaw) * back,
        // Lifted over the ground, softly.
        above = z + Math.cos(pitch) * distance - ground(ex, ey) - LOWEST;
      return { eye: [ex, ey, ground(ex, ey) + LOWEST + (above + Math.hypot(above, 0.6)) / 2], over: { x, y }, level: ground(x, y) * (distance > 0.5 ? riseAt(pitch) : 1), pitch, yaw: wrapYaw(yaw) };
    },
  };
}
/** Metres from the ground to the lowest eye. */
const LOWEST = 1;

const out: [number, number] = [0, 0];
/** Fills a camera pose with a moment of the film. */
function aim(pose: CameraPose, { eye, pitch, yaw }: FilmPose, height: number, relief?: WorldRelief): CameraPose {
  poseCamera(pose, { cx: eye[0], cy: eye[1], scale: 1, pitch, yaw, eye: eye[2] }, height, relief);
  pose.eye[2] = eye[2];
  pose.rise = riseAt(pitch);
  return pose;
}
/** The view of the page's camera that shows a moment of the film in a window of `width` x `height` CSS pixels. `free`: a
 * free eye as long as it stands on the map, so that a film with a walk or a flight keeps one kind of camera. */
export function poseView(moment: FilmPose, width: number, height: number, bounds: Rect4, relief?: WorldRelief, free = false): View {
  const { eye, pitch, yaw } = moment,
    inside = (x: number, y: number): boolean => x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY,
    flies = pitch >= 0.25 && inside(eye[0], eye[1]);
  if (pitch <= MAX_PITCH && !(free && flies)) {
    const pose = aim(scratch, moment, height, relief),
      depth = groundHit(pose, width / 2, height / 2, width, height, relief, out);
    if (depth < Infinity && depth > 0 && inside(out[0], out[1])) return { cx: out[0], cy: out[1], scale: pose.focal / depth, pitch, yaw };
  }
  // A scale at which the map is wider than the window: the viewer leaves the eye where it stands.
  const scale = Math.max(width / (bounds.maxX - bounds.minX), height / (bounds.maxY - bounds.minY), height / 500);
  return { cx: eye[0], cy: eye[1], scale, pitch, yaw, eye: eye[2] };
}

/** Metres above the ground, look, and pace of a flight along a street or a river. */
export const FLIGHTS = { street: { up: 14, pitch: 1.32, pace: 14 }, road: { up: 32, pitch: 1.24, pace: 34 }, river: { up: 38, pitch: 1.2, pace: 34 } } as const;
export type Flight = keyof typeof FLIGHTS;

/** `count` + 1 points at equal distances along a path. */
function evenly(path: readonly Vec2[], count: number): Vec2[] {
  const at = [0];
  for (let i = 1; i < path.length; i++) at.push(at[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const total = at.at(-1)!;
  let i = 1;
  return Array.from({ length: count + 1 }, (_, k) => {
    const want = (total * k) / count;
    while (i < path.length - 1 && at[i] < want) i++;
    const share = at[i] > at[i - 1] ? (want - at[i - 1]) / (at[i] - at[i - 1]) : 0;
    return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * share, y: path[i - 1].y + (path[i].y - path[i - 1].y) * share };
  });
}
const lengthOf = (path: readonly Vec2[]): number => path.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0), 0);

/** A few views that follow a path at a low height, each looking along the way ahead. */
export function flyAlong(path: readonly Vec2[], kind: Flight): FilmView[] {
  const length = lengthOf(path);
  if (!(length > 1)) return [];
  const { up, pitch, pace } = FLIGHTS[kind],
    moves = Math.max(1, Math.min(9, Math.round(length / (pace * 4)))),
    fine = moves * 8,
    seconds = Math.max(2, Math.min(12, length / moves / pace));
  let line = evenly(path, fine);
  // The bends are cut wide: the camera does not follow each corner.
  for (let pass = 0; pass < 6; pass++) line = line.map((p, i) => (i && i < fine ? { x: (line[i - 1].x + 2 * p.x + line[i + 1].x) / 4, y: (line[i - 1].y + 2 * p.y + line[i + 1].y) / 4 } : p));
  return Array.from({ length: moves + 1 }, (_, k) => {
    const here = line[k * 8],
      from = k < moves ? here : line[fine - 8],
      to = k < moves ? line[k * 8 + 8] : line[fine];
    return { x: here.x, y: here.y, up, distance: 0, pitch, yaw: wrapYaw(Math.atan2(to.x - from.x, from.y - to.y)), seconds };
  });
}

/** Solar hour of a moment of the film. */
export const hourAt = ({ from, to }: { from: number; to: number }, share: number): number => from + (to - from) * Math.max(0, Math.min(1, share));
