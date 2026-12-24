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

/** Floats per bird: x, y, heading (radians), half wing span (m) | wing opening 0..1, species, height over the ground (m), bank -1..1. */
export const BIRD = 8;
/** `span` is the half wing span (m), twice life size: birds fly nearer to the eye than the ground, and must still show on a map of 200 m. */
interface Species {
  span: number;
  /** Metres a second. */
  speed: number;
  height: number;
  /** Beats a second, and the share of the time spent beating rather than gliding. */
  beat: number;
  beating: number;
  /** How it uses the sky: straight across the map, turning on the spot, or darting around a place. */
  way: 'cross' | 'soar' | 'dart';
  /** Fewest and most birds together, and the distance between them (m). */
  group: readonly [number, number];
  apart: number;
}
/** In the order the shader draws them (BIRD_FS). */
export const SPECIES = {
  swallow: { span: 0.41, speed: 10, height: 5, beat: 6, beating: 0.6, way: 'dart', group: [2, 5], apart: 0 },
  pigeon: { span: 0.68, speed: 13, height: 9, beat: 5.5, beating: 0.9, way: 'cross', group: [2, 7], apart: 1.5 },
  crow: { span: 0.97, speed: 9, height: 12, beat: 3.4, beating: 0.85, way: 'cross', group: [1, 3], apart: 4 },
  gull: { span: 1.28, speed: 8, height: 11, beat: 2.4, beating: 0.35, way: 'soar', group: [1, 3], apart: 0 },
  duck: { span: 0.89, speed: 14, height: 8, beat: 6.5, beating: 1, way: 'cross', group: [2, 3], apart: 1.8 },
  buzzard: { span: 1.28, speed: 8, height: 19, beat: 2, beating: 0.12, way: 'soar', group: [1, 2], apart: 0 },
  stork: { span: 1.89, speed: 9, height: 17, beat: 1.8, beating: 0.45, way: 'cross', group: [1, 2], apart: 5 },
} as const satisfies Record<string, Species>;
export type SpeciesName = keyof typeof SPECIES;
const NAMES = Object.keys(SPECIES) as SpeciesName[];
/** What a place offers the birds. */
export interface Habitat {
  water: boolean;
  houses: boolean;
}

interface Flock {
  species: SpeciesName;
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
  FLOCK_TAIL = 14;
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
/** The birds of a map: each group of its own species while there are enough of them, chosen for what the place offers. */
export function flocks(frame: Frame, seed: number, loop: number, { water, houses }: Habitat = { water: true, houses: true }): Flock[] {
  const at = NAMES.filter(name => (name === 'gull' || name === 'duck' ? water : name === 'pigeon' || name === 'swallow' ? houses || water : true))
      .map((name, n) => [random(seed, 30 + n), name] as const)
      // Birds that stay come first: the sky of a small map is never empty for long.
      .sort((a, b) => a[0] - b[0])
      .map(entry => entry[1]),
    count = Math.max(3, Math.min(8, Math.round((frame.width * frame.height) / 7000)));
  at.unshift(
    ...at.splice(
      at.findIndex(name => SPECIES[name].way !== 'cross'),
      1,
    ),
  );
  return Array.from({ length: count }, (_, n) => {
    const species = at[n % at.length],
      { speed, way, group } = SPECIES[species],
      size = group[0] + Math.floor(random(seed, 80 + n) * (group[1] - group[0] + 1)),
      heading = TAU * random(seed, 50 + n);
    if (way !== 'cross') {
      const x = frame.x0 + frame.width * (0.15 + 0.7 * random(seed, 60 + n)),
        y = frame.y0 + frame.height * (0.15 + 0.7 * random(seed, 70 + n));
      return { species, x, y, heading, birds: size, loops: 1, wait: 0, line: 0 };
    }
    const side = random(seed, 60 + n) < 0.5 ? -1 : 1,
      reach = Math.hypot(frame.width, frame.height) / 2,
      // In a short loop a long crossing would show a procession of copies: the flock cuts a corner instead.
      most = Math.max(60, 1.2 * speed * loop);
    let offset = reach * 0.3 * random(seed, 70 + n),
      [enter, leave] = crossing(frame, heading, offset * side);
    while (offset < reach * 0.8 && leave - enter > most) [enter, leave] = crossing(frame, heading, (offset += reach / 60) * side);
    const line = leave - enter,
      middle = (enter + leave) / 2;
    return {
      species,
      x: frame.x0 + frame.width / 2 + Math.cos(heading) * middle - Math.sin(heading) * offset * side,
      y: frame.y0 + frame.height / 2 + Math.sin(heading) * middle + Math.cos(heading) * offset * side,
      heading,
      birds: size,
      loops: Math.max(1, Math.ceil(line / (speed * loop))),
      wait: Math.max(0, loop - line / speed) * ((n + 0.25 * random(seed, 90 + n)) / count),
      line,
    };
  });
}
export function birds(list: readonly Flock[], seed: number, time: number, loop: number): Float32Array {
  const out: number[] = [],
    phase = TAU * fract(time / loop),
    t = fract(time / loop) * loop;
  list.forEach((flock, f) => {
    const { span, speed, height, beat, beating, way, apart } = SPECIES[flock.species],
      kind = NAMES.indexOf(flock.species),
      ux = Math.cos(flock.heading),
      uy = Math.sin(flock.heading);
    /** Wings spread in a glide, their span shortened as they rise and fall. `clock` is in radians: of the loop, or of the crossing. */
    const wings = (rest: number, stroke: number): number => {
      const work = Math.max(0, Math.min(1, 0.5 + 2.2 * (Math.sin(rest) + 2 * beating - 1)));
      return 0.97 - 0.42 * work * (0.5 + 0.5 * Math.sin(stroke));
    };
    for (let b = 0; b < flock.birds; b++) {
      const own = random(seed, f * 97 + b * 13 + 200),
        other = random(seed, f * 97 + b * 13 + 205),
        half = span * (0.9 + 0.2 * own);
      if (way === 'cross') {
        // A loose company, each bird keeping its own distance: nobody holds a formation.
        const back = -Math.sqrt(b) * apart * (0.7 + 0.6 * own),
          beside = b ? (other - 0.5) * 2 * Math.sqrt(b) * apart * 1.3 : 0;
        for (let copy = 0; copy < flock.loops; copy++) {
          const age = t + copy * loop - flock.wait - flock.line / (2 * speed),
            along = speed * age + back + 0.6 * Math.sin(age * 0.7 + own * 9),
            across = beside + 5 * Math.sin(age * 0.23 + f) + 0.6 * Math.sin(age * 0.9 + other * 7),
            turn = Math.atan2(1.15 * Math.cos(age * 0.23 + f) + 0.54 * Math.cos(age * 0.9 + other * 7), speed);
          out.push(flock.x + ux * along - uy * across, flock.y + uy * along + ux * across, flock.heading + turn, half, wings(age * 1.1 + own * TAU, TAU * (age * beat * (0.95 + 0.1 * other) + own)), kind, height, -0.5 * Math.sin(age * 0.23 + f));
        }
        continue;
      }
      const side = own < 0.5 ? -1 : 1,
        rest = phase * cycles(0.16, loop) + own * TAU,
        stroke = phase * cycles(beat, loop) + other * TAU;
      let x: number, y: number, dx: number, dy: number, bank: number;
      if (way === 'soar') {
        // Wide rounds that drift a little: whole turns in the loop.
        const wide = 9 + 9 * other,
          turns = side * cycles(speed / (TAU * wide), loop),
          radius = Math.min(26, (speed * loop) / (TAU * Math.abs(turns))) * (0.85 + 0.15 * own),
          a = phase * turns + own * TAU,
          drift = phase + other * TAU;
        x = radius * Math.cos(a) + 4 * Math.cos(drift);
        y = 0.86 * radius * Math.sin(a) + 4 * Math.sin(drift);
        dx = -radius * turns * Math.sin(a) - 4 * Math.sin(drift);
        dy = 0.86 * radius * turns * Math.cos(a) + 4 * Math.cos(drift);
        bank = 0.6 * side;
      } else {
        // Loops around a roof or a pool, never twice the same: two waves of whole cycles on each axis.
        const slow = cycles(0.12, loop),
          quick = slow + cycles(0.12, loop) + 1,
          size = Math.min(17, (speed * loop) / (TAU * Math.hypot(slow, 0.55 * quick))),
          [p, q, r, s] = [own, other, own * 3.7, other * 5.3].map(v => v * TAU);
        x = size * (Math.cos(slow * phase + p) + 0.55 * Math.cos(quick * phase + r));
        y = size * (0.8 * Math.sin(side * slow * phase + q) + 0.5 * Math.sin(quick * phase + s));
        dx = -(slow * Math.sin(slow * phase + p) + 0.55 * quick * Math.sin(quick * phase + r));
        dy = 0.8 * side * slow * Math.cos(side * slow * phase + q) + 0.5 * quick * Math.cos(quick * phase + s);
        bank = 0.7 * Math.sin(quick * phase + s);
      }
      out.push(flock.x + x, flock.y + y, Math.atan2(dy, dx), half, wings(rest, stroke), kind, height, bank);
    }
  });
  return Float32Array.from(out);
}
