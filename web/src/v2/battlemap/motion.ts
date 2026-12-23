/**
 * Everything that moves, as a function of a seed and a time: smoke, birds, and the whole numbers of cycles that close a loop.
 * State at `t + loop` is the state at `t`, which is what makes an exported loop seamless. Pure.
 */
import type { Frame } from './scene';

const TAU = 2 * Math.PI;
export interface Wind {
  /** Where it blows to, radians clockwise from east on the map. */
  angle: number;
  /** 0 calm .. 1 breeze .. 2 strong. */
  speed: number;
}
/** Whole cycles of a motion of `hz` in a loop. */
export const cycles = (hz: number, loop: number): number => Math.max(1, Math.round(hz * loop));
export const fract = (x: number): number => x - Math.floor(x);
export function random(seed: number, n: number): number {
  let h = Math.imul(seed ^ Math.imul(n + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Floats per smoke puff: x, y, radius (m), opacity, texture seed. */
export const PUFF = 5;
const PUFFS = 11,
  PUFF_LIFE = 5.5;
/** Two hearths in three are lit. */
export const smoking = (chimneys: readonly [number, number][], seed: number): [number, number][] => chimneys.filter((_, i) => random(seed, i * 7 + 3) < 0.66);
export function smokePuffs(chimneys: readonly [number, number][], wind: Wind, seed: number, time: number, loop: number): Float32Array {
  const out = new Float32Array(chimneys.length * PUFFS * PUFF),
    turns = cycles(1 / PUFF_LIFE, loop),
    ux = Math.cos(wind.angle),
    uy = Math.sin(wind.angle),
    drift = 2 + 8 * wind.speed;
  chimneys.forEach(([x, y], c) => {
    for (let i = 0; i < PUFFS; i++) {
      const age = fract((turns * time) / loop + i / PUFFS + random(seed, c)),
        own = random(seed, c * PUFFS + i + 900),
        along = drift * age ** 1.4,
        across = (Math.sin(TAU * (age * 0.8 + random(seed, c + 400))) * 0.5 + (own - 0.5) * 1.2) * age * 1.6;
      out.set([x + ux * along - uy * across, y + uy * along + ux * across, 0.4 + (1.9 + own) * age, Math.min(1, age / 0.04) * (1 - age) ** 1.6, own], (c * PUFFS + i) * PUFF);
    }
  });
  return out;
}

/** Floats per bird: x, y, heading (radians), half wing span (m), wing opening 0..1. */
export const BIRD = 5;
const BIRD_SPEED = 9;
interface Flock {
  x: number;
  y: number;
  heading: number;
  birds: number;
  /** Loops the crossing lasts: as many staggered copies fly at once, each taking the place of the next. */
  loops: number;
  /** Seconds before the flock enters the frame, for a crossing shorter than the loop. */
  wait: number;
  /** Metres from the entry to the exit. */
  line: number;
}
/** Half the width a flock takes beside its line, its slow weaving included (m), and how far its last bird trails. */
const FLOCK_HALF = 15,
  FLOCK_TAIL = 9;
/** Where a flock flying along `heading`, `offset` metres beside the middle of the frame, enters and leaves it (m along its line). */
function crossing(frame: Frame, heading: number, offset: number): [number, number] {
  const ux = Math.cos(heading),
    uy = Math.sin(heading);
  // The part of the frame inside the flock's band, by its corners: clip the frame between the two sides of the band.
  let points = [-1, -1, 1, -1, 1, 1, -1, 1].map((v, i) => (v * (i & 1 ? frame.height : frame.width)) / 2);
  for (const side of [1, -1]) {
    const depth = (x: number, y: number): number => FLOCK_HALF - side * (-x * uy + y * ux - offset),
      out: number[] = [];
    for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
      const from = depth(points[j], points[j + 1]),
        to = depth(points[i], points[i + 1]);
      if (from < 0 !== to < 0) {
        const t = from / (from - to);
        out.push(points[j] + (points[i] - points[j]) * t, points[j + 1] + (points[i + 1] - points[j + 1]) * t);
      }
      if (to >= 0) out.push(points[i], points[i + 1]);
    }
    points = out;
  }
  let first = Infinity,
    last = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const along = points[i] * ux + points[i + 1] * uy;
    first = Math.min(first, along);
    last = Math.max(last, along);
  }
  return first <= last ? [first - 2, last + FLOCK_TAIL] : [0, 0];
}
export function flocks(frame: Frame, seed: number, loop: number): Flock[] {
  const count = Math.max(1, Math.min(4, Math.round((frame.width * frame.height) / 24000)));
  return Array.from({ length: count }, (_, n) => {
    const heading = TAU * random(seed, 50 + n),
      side = random(seed, 60 + n) < 0.5 ? -1 : 1,
      reach = Math.hypot(frame.width, frame.height) / 2;
    // In a short loop a long crossing would show a procession of copies: the flock cuts a corner instead.
    const most = Math.max(60, 1.2 * BIRD_SPEED * loop);
    let offset = reach * 0.3 * random(seed, 70 + n),
      [enter, leave] = crossing(frame, heading, offset * side);
    while (offset < reach * 0.8 && leave - enter > most) [enter, leave] = crossing(frame, heading, (offset += reach / 60) * side);
    const line = leave - enter,
      middle = (enter + leave) / 2;
    return {
      x: frame.x0 + frame.width / 2 + Math.cos(heading) * middle - Math.sin(heading) * offset * side,
      y: frame.y0 + frame.height / 2 + Math.sin(heading) * middle + Math.cos(heading) * offset * side,
      heading,
      birds: 3 + Math.floor(random(seed, 80 + n) * 4),
      loops: Math.max(1, Math.ceil(line / (BIRD_SPEED * loop))),
      wait: Math.max(0, loop - line / BIRD_SPEED) * ((n + 0.25 * random(seed, 90 + n)) / count),
      line,
    };
  });
}
export function birds(list: readonly Flock[], seed: number, time: number, loop: number): Float32Array {
  const out: number[] = [],
    t = fract(time / loop) * loop;
  list.forEach((flock, f) => {
    const ux = Math.cos(flock.heading),
      uy = Math.sin(flock.heading);
    for (let copy = 0; copy < flock.loops; copy++) {
      const age = t + copy * loop - flock.wait - flock.line / (2 * BIRD_SPEED);
      for (let b = 0; b < flock.birds; b++) {
        const own = random(seed, f * 97 + b * 13 + 200),
          rank = Math.ceil(b / 2) * (b & 1 ? 1 : -1),
          along = BIRD_SPEED * age - Math.abs(rank) * (2.6 + own) + 0.7 * Math.sin(age * 0.9 + own * 9),
          across = rank * (2.2 + own * 1.4) + 6 * Math.sin(age * 0.16 + f) + 0.5 * Math.sin(age * 1.1 + own * 7),
          turn = Math.atan2(0.96 * Math.cos(age * 0.16 + f), BIRD_SPEED);
        // A few beats, then a glide.
        const beating = Math.max(0, Math.min(1, 1.6 * Math.sin(age * 1.3 + own * 5) + 0.7)),
          open = 0.82 - 0.4 * beating * (0.5 + 0.5 * Math.sin(age * 17 + own * TAU));
        out.push(flock.x + ux * along - uy * across, flock.y + uy * along + ux * across, flock.heading + turn, 1.45 + 0.35 * own, open);
      }
    }
  });
  return Float32Array.from(out);
}
