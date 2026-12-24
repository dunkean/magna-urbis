/**
 * A film for a 3D program: the camera and the sun of the exported map (glTF 2.0: X east, Y up, Z south, metres; a camera
 * looks along its own -Z). The GLB keeps natural heights, so the camera stands as high over the ground it looks at as on
 * the page, whatever the vertical exaggeration there.
 */
import { FIELD_OF_VIEW } from '../../../render/world/camera';
import { hourAt, type FilmPath } from './model';

export interface GlbFilm {
  times: Float32Array;
  /** x, y, z per time. */
  places: Float32Array;
  /** Quaternions x, y, z, w per time. */
  turns: Float32Array;
  /** Of the sun: one quaternion per time, or a single one when it stays. */
  sun?: Float32Array;
}
/** Keys a second: Blender's own frame rate, so that each falls on a frame. */
const KEYS_A_SECOND = 24;
/** Watts to lumens in Blender's glTF importer: a sun of strength 3 there. */
const SUN_LUX = 3 * 683;

type Three = readonly [number, number, number];
/** The rotation whose axes are the columns `x`, `y`, `z`. */
export function quaternion(x: Three, y: Three, z: Three): [number, number, number, number] {
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
export function cameraTurn(pitch: number, yaw: number): [number, number, number, number] {
  const sy = Math.sin(yaw),
    cy = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch);
  return quaternion([cy, 0, sy], [sy * cp, sp, -cy * cp], [-sy * sp, cp, cy * sp]);
}
/** A light that shines from the sun's place: azimuth clockwise from north, degrees. */
export function sunTurn(azimuth: number, altitude: number): [number, number, number, number] {
  const a = (azimuth * Math.PI) / 180,
    h = (altitude * Math.PI) / 180,
    z: Three = [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)],
    x: Three = [-Math.cos(a), 0, -Math.sin(a)];
  // y = z x x
  return quaternion(x, [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], z);
}

/** `natural`: the exported ground. `sunAt`: where the sun stands at an hour. `still`: the hour of a sun that does not move. */
export function glbFilm(path: FilmPath, origin: { x: number; y: number }, natural: (x: number, y: number) => number, sunAt: (hour: number) => { azimuth: number; altitude: number }, sun: { from: number; to: number }): GlbFilm {
  const count = Math.round(path.seconds * KEYS_A_SECOND) + 1,
    times = new Float32Array(count),
    places = new Float32Array(count * 3),
    turns = new Float32Array(count * 4),
    moving = sun.from !== sun.to,
    lights = new Float32Array(moving ? count * 4 : 4);
  const put = (into: Float32Array, i: number, q: readonly number[]): void => {
    // The same turn has two signs: the one nearest to the key before.
    const near = i ? q.reduce((sum, v, k) => sum + v * into[i * 4 - 4 + k], 0) : 1;
    into.set(near < 0 ? q.map(v => -v) : q, i * 4);
  };
  for (let i = 0; i < count; i++) {
    const time = Math.min(path.seconds, i / KEYS_A_SECOND),
      { eye, over, level, pitch, yaw } = path.at(time);
    times[i] = i / KEYS_A_SECOND;
    const height = Math.max(eye[2] - level + natural(over.x, over.y), natural(eye[0], eye[1]) + 1);
    places.set([eye[0] - origin.x, height, eye[1] - origin.y], i * 3);
    put(turns, i, cameraTurn(pitch, yaw));
    if (moving || !i) {
      const { azimuth, altitude } = sunAt(hourAt(sun, path.seconds ? time / path.seconds : 0));
      put(lights, i, sunTurn(azimuth, altitude));
    }
  }
  return { times, places, turns, sun: lights };
}

interface Written {
  nodes: object[];
  roots: number[];
  accessor(array: Float32Array, type: 'SCALAR' | 'VEC3' | 'VEC4', bounds: boolean): number;
}
/** Adds the camera, the sun and their movement to a glTF document; returns its further parts. */
export function writeFilm({ times, places, turns, sun }: GlbFilm, { nodes, roots, accessor }: Written): object {
  const input = accessor(times, 'SCALAR', true),
    samplers: object[] = [],
    channels: object[] = [];
  const follow = (node: number, path: 'translation' | 'rotation', values: Float32Array): void => {
    samplers.push({ input, output: accessor(values, path === 'rotation' ? 'VEC4' : 'VEC3', false), interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node, path } });
  };
  const camera = nodes.push({ name: 'Film camera', camera: 0, translation: [...places.subarray(0, 3)], rotation: [...turns.subarray(0, 4)] }) - 1;
  roots.push(camera);
  follow(camera, 'translation', places);
  follow(camera, 'rotation', turns);
  if (sun) {
    const light = nodes.push({ name: 'Sun', rotation: [...sun.subarray(0, 4)], extensions: { KHR_lights_punctual: { light: 0 } } }) - 1;
    roots.push(light);
    if (sun.length > 4) follow(light, 'rotation', sun);
  }
  return {
    cameras: [{ name: 'Film camera', type: 'perspective', perspective: { yfov: FIELD_OF_VIEW, aspectRatio: 16 / 9, znear: 0.5, zfar: 100000 } }],
    animations: [{ name: 'Film', samplers, channels }],
    ...(sun ? { extensionsUsed: ['KHR_lights_punctual'], extensions: { KHR_lights_punctual: { lights: [{ name: 'Sun', type: 'directional', color: [1, 0.96, 0.9], intensity: SUN_LUX }] } } } : {}),
  };
}
