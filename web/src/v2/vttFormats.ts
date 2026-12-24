import { strToU8, zipSync } from 'fflate';
import type { Point } from '../../../rust/bridge/urban';
import { polygonArea } from '../gen/core/geom';
import { viewRect, worldToScreen } from '../render/view';
import type { MapMetadata } from './exportMetadata';
import { translate } from './i18n';
import type { DistanceUnit } from './units';
import { gridMeasure, uvttDocument, uvttImageData, type SceneLight, type TableScene, type UvttFrame } from './uvtt';
import { inFrame, openRing, pathsInFrame, type BattleLine } from './vttScene';

type SceneExport = 'dd2vtt' | 'foundry' | 'owlbear' | 'roll20';
/** The picture of a battle by itself: one file for a screen, or sheets for a printer. */
export type PictureExport = 'battle-png' | 'battle-pdf';
export type VttExport = SceneExport | PictureExport;
export const isBattlePicture = (format: string): format is PictureExport => format === 'battle-png' || format === 'battle-pdf';
export const isVttExport = (format: string): format is VttExport => format === 'dd2vtt' || format === 'foundry' || format === 'owlbear' || format === 'roll20' || isBattlePicture(format);

export interface SceneLook {
  light: SceneLight;
  unit: DistanceUnit;
}
/** Darkness of a Foundry scene; the light of the sky goes with the night. */
const DARKNESS: Record<SceneLight, number> = { day: 0, dusk: 0.5, night: 0.9 };

/** Restrictions of a Foundry 14 wall (CONST.EDGE_SENSE_TYPES): 0 lets through, 20 stops. */
const SOLID = { move: 20, sight: 20, light: 20, sound: 20, dir: 0 },
  LOW = { move: 20, sight: 0, light: 0, sound: 0, dir: 0 },
  /** What a step and a voice meet at a house: its sight is the business of ROOF. */
  SHELL = { move: 20, sight: 0, light: 0, sound: 20, dir: 0 },
  /**
   * Seen from outside, a look crosses the first wall, runs over the roof and stops at the far one: the roof is in sight, what
   * it hides is not. A wall of direction LEFT (1) stops only the rays that come from the left of its line, going from its
   * first point to its second: the house lies there.
   */
  ROOF = { move: 0, sight: 20, light: 20, sound: 0, dir: 1 };

/** The ring turned so that the house lies on the left of its line, on a map whose y goes down. */
export function houseOnLeft(ring: readonly Point[], court: boolean): Point[] {
  return polygonArea(ring) > 0 !== court ? [...ring].reverse() : [...ring];
}

export function foundryScene(scene: TableScene, frame: UvttFrame, name: string, path: string, { light, unit }: SceneLook = { light: 'day', unit: 'm' }) {
  const { view, width, height, pixelsPerGrid: size, metresPerGrid } = frame,
    { objects, town } = scene,
    bounds = viewRect(view, width, height),
    { distance, units } = gridMeasure(metresPerGrid, unit);
  const pixel = (p: Point): [number, number] => {
    const [x, y] = worldToScreen(view, width, height, p.x, p.y);
    return [Math.round(Math.max(0, Math.min(width, x))), Math.round(Math.max(0, Math.min(height, y)))];
  };
  const edges = (lines: readonly BattleLine[], kind: typeof SOLID, door = 0) =>
    lines
      .flatMap(line => pathsInFrame(line, bounds))
      .flatMap(points => points.slice(1).map((b, i) => ({ c: [...pixel(points[i]), ...pixel(b)], ...kind, door, ds: 0 })))
      .filter(({ c: [x1, y1, x2, y2] }) => x1 !== x2 || y1 !== y2);
  const doors = (gaps: readonly (readonly [Point, Point])[]): BattleLine[] => gaps.filter(([a, b]) => inFrame(a, bounds) && inFrame(b, bounds)).map(([a, b]) => ({ points: [a, b], closed: false }));

  const shells: BattleLine[] = [],
    openings: [Point, Point][] = [],
    roofs: BattleLine[] = [];
  for (const { building, outer, holes } of objects.outlines) {
    const own = objects.doors.filter(door => door.building === building).map(({ a, b, width }) => ({ at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, width }));
    [outer, ...holes].forEach((ring, i) => {
      const { walls, gaps } = openRing(
        ring,
        own.filter(({ at }) => onRing(ring, at)),
      );
      shells.push(...walls);
      openings.push(...gaps);
      roofs.push({ points: houseOnLeft(ring, i > 0), closed: true });
    });
  }
  // Lanterns wait for the dark: they light up alone when the master darkens a scene exported by day.
  const reach = distance / metresPerGrid;
  const lights = objects.lights.map(lamp => {
    const [x, y] = pixel(lamp),
      dim = Number((lamp.radius * reach).toFixed(1));
    return { x, y, config: { dim, bright: dim / 2, color: '#ffb45e', alpha: 0.4, darkness: { min: 0.3, max: 1 }, animation: { type: lamp.kind === 'fire' ? 'flame' : 'torch', speed: 2, intensity: 2 } } };
  });
  return {
    name,
    width,
    height,
    padding: 0,
    tokenVision: true,
    grid: { type: 1, size, distance, units },
    levels: [{ name: 'Ground', background: { src: path } }],
    environment: { darknessLevel: DARKNESS[light], globalLight: { enabled: light !== 'night' } },
    walls: [...edges([...town.walls, ...objects.high], SOLID), ...edges(doors(town.gates), SOLID, 1), ...edges(roofs, ROOF), ...edges(shells, SHELL), ...edges(doors(openings), SHELL, 1), ...edges(objects.low, LOW)],
    lights,
  };
}
/** Whether a point stands on a ring, to the centimetre. */
const onRing = (ring: readonly Point[], p: Point): boolean =>
  ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return Math.abs(Math.hypot(p.x - a.x, p.y - a.y) + Math.hypot(b.x - p.x, b.y - p.y) - Math.hypot(b.x - a.x, b.y - a.y)) < 1e-4;
  });

const archive = (files: Record<string, Uint8Array>): Blob => new Blob([zipSync(files, { level: 1 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
const steps = (title: string, lines: readonly string[], values: Record<string, string>): Uint8Array =>
  strToU8(`${title}\n\n${lines.map((text, i) => `${i + 1}. ${Object.entries(values).reduce((out, [key, value]) => out.replace(`{${key}}`, value), translate(text))}`).join('\n')}\n`);

/** Letters and figures only: the name goes into an address in Foundry and on every disk. */
export const fileName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export async function encodeVttMap(format: SceneExport, scene: TableScene, frame: UvttFrame, png: Blob, name: string, look: SceneLook, metadata?: MapMetadata, title = name): Promise<{ blob: Blob; extension: string }> {
  const companion: Record<string, Uint8Array> = metadata ? { 'map-metadata.json': strToU8(JSON.stringify(metadata)) } : {},
    picture = `${name}.png`;
  if (format === 'foundry') {
    const json = `${name}.json`;
    const readme = steps(
      'Foundry VTT 14',
      ['Unzip this file.', 'In Foundry, open the file picker and upload {picture} to the top folder of User Data.', 'Create an empty scene, right-click its name and choose Import Data. Pick {scene}.', 'Open the scene. Walls, doors and lights are in place.'],
      { picture, scene: json },
    );
    return { blob: archive({ [picture]: new Uint8Array(await png.arrayBuffer()), [json]: strToU8(JSON.stringify(foundryScene(scene, frame, title, picture, look), null, 2)), 'README.txt': readme, ...companion }), extension: 'foundry.zip' };
  }
  const map = uvttDocument(scene, frame, await uvttImageData(png), { light: look.light, fences: format === 'roll20' }),
    uvtt = JSON.stringify(metadata ? { ...map, magna_urbis: metadata } : map);
  if (format === 'owlbear') {
    const { distance, units } = gridMeasure(frame.metresPerGrid, look.unit);
    const readme = steps('Owlbear Rodeo 2', ['Unzip this file.', 'For the map with its walls: add the Smoke & Spectre! extension, then import {scene} in its settings.', 'For the picture alone: add {picture} in the Scenes tab. One square is {pixels} pixels and {distance}.'], {
      scene: `${name}.uvtt`,
      picture,
      pixels: String(frame.pixelsPerGrid),
      distance: `${distance} ${units}`,
    });
    return { blob: archive({ [picture]: new Uint8Array(await png.arrayBuffer()), [`${name}.uvtt`]: strToU8(uvtt), 'README.txt': readme, ...companion }), extension: 'owlbear.zip' };
  }
  return { blob: new Blob([uvtt], { type: 'application/json' }), extension: format === 'roll20' ? 'roll20.uvtt' : 'dd2vtt' };
}
