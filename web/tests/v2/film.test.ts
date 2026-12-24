import { strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createCameraPose, poseCamera } from '../../src/render/world/camera';
import type { WorldRelief } from '../../src/render/world/contract';
import { cameraTurn, glbFilm, sunTurn } from '../../src/v2/beta/film/glbFilm';
import { eyeOver, filmPath, filmSeconds, flyAlong, keptView, poseView, validateFilm, viewTimes, type FilmView } from '../../src/v2/beta/film/model';
import { mapGlb } from '../../src/v2/meshFormats';

const hills = (x: number, y: number): number => 40 + 30 * Math.sin(x / 90) + 20 * Math.cos(y / 70);
const relief: WorldRelief = { width: 2000, low: -10, high: 90, heightAt: hills };
const bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 2000 };
const view = (x: number, y: number, more: Partial<FilmView> = {}): FilmView => ({ x, y, up: 0, distance: 300, pitch: 1, yaw: 0, seconds: 4, ...more });
const turned = ([x, y, z, w]: readonly number[], [a, b, c]: readonly number[]): number[] => {
  const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)];
  return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]];
};
const close = (a: ArrayLike<number>, b: readonly number[], digits = 4): void => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, digits));

describe('film of a map', () => {
  it('passes through each view at its time, at rest at both ends', () => {
    const views = [view(500, 500), view(700, 520, { seconds: 2 }), view(900, 800, { yaw: 1 })],
      path = filmPath({ views }, hills);
    expect(viewTimes({ views })).toEqual([0, 4, 6]);
    expect(path.seconds).toBe(6);
    views.forEach((each, i) => {
      const { over, pitch, yaw } = path.at([0, 4, 6][i]);
      close([over.x, over.y, pitch, yaw], [each.x, each.y, each.pitch, each.yaw]);
    });
    expect(Math.hypot(path.at(0.05).over.x - 500, path.at(0.05).over.y - 500)).toBeLessThan(0.2);
  });
  it('gives the same picture back in a window of any height', () => {
    const kept = { cx: 800, cy: 900, scale: 2.4, pitch: 1.05, yaw: 0.7 },
      film = keptView(kept, 900, relief),
      again = poseView(filmPath({ views: [film] }, hills).at(0), 1600, 900, bounds, relief);
    close([again.cx, again.cy, again.scale], [800, 900, 2.4], 1);
    expect(poseView(filmPath({ views: [film] }, hills).at(0), 1920, 1080, bounds, relief).scale).toBeCloseTo(2.4 * 1.2, 1);
  });
  it('turns by the shorter way round', () => {
    const path = filmPath({ views: [view(500, 500, { yaw: 3 }), view(500, 500, { yaw: -3 })] }, hills);
    expect(Math.abs(path.at(2).yaw)).toBeGreaterThan(3);
  });
  it('never goes under the ground', () => {
    const wall = (x: number): number => (x > 600 && x < 700 ? 400 : 0),
      path = filmPath({ views: [view(300, 500, { distance: 0, up: 5, pitch: 1.4, yaw: Math.PI / 2 }), view(1000, 500, { distance: 0, up: 5, pitch: 1.4, yaw: Math.PI / 2 })] }, wall);
    for (let t = 0; t <= 4; t += 0.05) expect(path.at(t).eye[2]).toBeGreaterThan(wall(path.at(t).eye[0]) + 0.9);
  });
  it('follows a street, looking along it', () => {
    const flight = flyAlong(
      [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
        { x: 400, y: 500 },
      ],
      'street',
    );
    expect(flight.length).toBeGreaterThan(4);
    close([flight[0].x, flight[0].y, flight[0].yaw], [100, 100, Math.PI / 2]);
    expect(Math.abs(flight.at(-1)!.yaw)).toBeCloseTo(Math.PI, 1);
    expect(() => validateFilm({ views: flight, sun: { from: 6, to: 21 } })).not.toThrow();
    expect(filmSeconds({ views: flight })).toBeGreaterThan(20);
    expect(eyeOver(flight[0])).toEqual({ x: 100, y: 100 });
  });
  it('refuses a film that is not one', () => {
    for (const bad of [null, {}, { views: [{ x: 1 }] }, { views: [view(1, 1, { seconds: 0 })] }, { views: [], sun: { from: 1, to: 9 } }]) expect(() => validateFilm(bad)).toThrow('Invalid film.');
  });
});

describe('film in a GLB', () => {
  it('turns the camera and the sun as the map does', () => {
    const pose = poseCamera(createCameraPose(), { cx: 800, cy: 900, scale: 2, pitch: 1.1, yaw: 0.6 }, 900, relief),
      q = cameraTurn(1.1, 0.6),
      axes = ([x, y, z]: Float64Array): number[] => [x, z, y];
    close(turned(q, [0, 0, -1]), axes(pose.forward));
    close(turned(q, [1, 0, 0]), axes(pose.right));
    close(turned(q, [0, 1, 0]), axes(pose.up));
    // Morning: the light comes from the east and goes west.
    close(turned(sunTurn(90, 30), [0, 0, -1]), [-Math.cos(Math.PI / 6), -0.5, 0]);
  });
  it('writes an animated camera node and an animated sun', () => {
    const path = filmPath({ views: [view(500, 500), view(700, 520)] }, (x, y) => 2 * hills(x, y)),
      film = glbFilm(path, { x: 100, y: 50 }, hills, hour => ({ azimuth: hour * 15, altitude: 30 }), { from: 8, to: 18 }),
      glb = mapGlb({ parts: [], origin: { x: 100, y: 50 }, width: 1, depth: 1, lowestPoint: 0, highestPoint: 1 }, undefined, { film }),
      json = JSON.parse(strFromU8(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))));
    expect(film.times.length).toBe(4 * 24 + 1);
    const eye = eyeOver(view(500, 500));
    close(film.places, [eye.x - 100, hills(500, 500) + 300 * Math.cos(1), eye.y - 50], 1);
    expect(json.nodes.map((node: { name: string }) => node.name)).toEqual(['Film camera', 'Sun']);
    expect(json.scenes[0].nodes).toEqual([0, 1]);
    expect(json.animations[0].channels.map(({ target }: { target: object }) => target)).toEqual([
      { node: 0, path: 'translation' },
      { node: 0, path: 'rotation' },
      { node: 1, path: 'rotation' },
    ]);
    expect(json.accessors.map(({ type }: { type: string }) => type)).toEqual(['SCALAR', 'VEC3', 'VEC4', 'VEC4']);
    expect(json.accessors[0].max).toEqual([4]);
    expect(json.bufferViews.every((each: { target?: number }) => each.target === undefined)).toBe(true);
  });
});
