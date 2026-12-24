import { describe, expect, it } from 'vitest';
import { createCameraPose, poseCamera } from '../../src/render/world/camera';
import { blankSettings, blankSize, isBlank, revive } from '../../src/v2/beta/tracing/blank';
import { parseDistance } from '../../src/v2/beta/tracing/distance';
import { laidOver, measured, onMap, onPicture, pinned, stretched, turned, validTracing, type TracingSheet } from '../../src/v2/beta/tracing/model';
import { sheetTransform } from '../../src/v2/beta/tracing/view';
import { sharedSettings } from '../../src/v2/gameNotes';
import { validateSettings } from '../../src/v2/project';
import { defaultSettings } from '../../src/v2/settings';
import words from '../../src/v2/simple/words.json';
import { startupPlan } from '../../src/v2/startup';

const sheet: TracingSheet = { id: 'sheet-a1', width: 1280, height: 1874, x: 20000, y: 30000, metresPerPixel: 60, turn: 0.4, opacity: 0.6 };
const near = (a: { x: number; y: number }, b: { x: number; y: number }, digits = 3): void => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
};

describe('a length written beside a scale bar', () => {
  it.each([
    ['20 miles', 32186.88],
    ['20miles', 32186.88],
    ['1.5 km', 1500],
    ['1,5 km', 1500],
    ['1,500 m', 1500],
    ['12 000 m', 12000],
    ['1.234,5 m', 1234.5],
    ['3 lieues', 13335],
    ['2 leagues', 9656.064],
    ['100 toises', 194.9036],
    ['300 Fuß', 91.44],
    ['2 1/2 mi', 4023.36],
    ['10 км', 10000],
    ['20 Statute Miles', undefined],
    ['20', undefined],
    ['0 km', undefined],
    ['miles', undefined],
    ['3 apples', undefined],
  ])('%s', (text, metres) => {
    if (metres === undefined) expect(parseDistance(text)).toBeUndefined();
    else expect(parseDistance(text)).toBeCloseTo(metres, 3);
  });
});

it('reads the example it gives in every language', () => {
  for (const example of Object.values(words['20 miles'])) expect(parseDistance(example), example).toBeCloseTo(32186.88);
});

describe('the placement of the sheet', () => {
  it('goes to the map and back', () => near(onPicture(sheet, onMap(sheet, { x: 100, y: 1500 })), { x: 100, y: 1500 }));
  it('keeps the opposite corner when a corner is pulled', () => {
    const still = onMap(sheet, { x: 0, y: 0 }),
      corner = onMap(sheet, { x: 1280, y: 1874 }),
      next = { ...sheet, ...stretched(sheet, still, corner, { x: still.x + 2 * (corner.x - still.x), y: still.y + 2 * (corner.y - still.y) }) };
    expect(next.metresPerPixel).toBeCloseTo(120);
    near(onMap(next, { x: 0, y: 0 }), still);
  });
  it('turns about its middle', () => expect(turned({ ...sheet, turn: 0 }, { x: 20000, y: 0 }, { x: 50000, y: 30000 }).turn).toBeCloseTo(Math.PI / 2));
  it('takes its scale from a ruler', () => {
    const next = { ...sheet, ...measured(sheet, { x: 78, y: 1602 }, { x: 563, y: 1602 }, parseDistance('20 miles')!)! },
      a = onMap(next, { x: 78, y: 1602 }),
      b = onMap(next, { x: 563, y: 1602 });
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(32186.88);
    expect(measured(sheet, { x: 1, y: 1 }, { x: 1, y: 1 }, 10)).toBeUndefined();
  });
  it('lies on two pins', () => {
    const pins = [
        { picture: { x: 200, y: 300 }, map: { x: 1000, y: 9000 } },
        { picture: { x: 900, y: 1500 }, map: { x: 15000, y: 4000 } },
      ] as const,
      next = { ...sheet, ...pinned(sheet, pins)! };
    for (const pin of pins) near(onMap(next, pin.picture), pin.map);
  });
  it('fits an area whole', () => expect(laidOver(sheet, { minX: 0, minY: 0, maxX: 12800, maxY: 12800 }).metresPerPixel).toBeCloseTo(12800 / 1874));
});

describe('the sheet on screen', () => {
  const at = (text: string, x: number, y: number): { x: number; y: number } => {
    const n = text
      .slice(text.indexOf('(') + 1, -1)
      .split(',')
      .map(Number);
    if (n.length === 6) return { x: n[0] * x + n[2] * y + n[4], y: n[1] * x + n[3] * y + n[5] };
    const w = n[3] * x + n[7] * y + n[15];
    return { x: (n[0] * x + n[4] * y + n[12]) / w, y: (n[1] * x + n[5] * y + n[13]) / w };
  };
  it('follows the map from above', () => {
    const p = onMap(sheet, { x: 640, y: 400 });
    near(at(sheetTransform(sheet, { cx: 19000, cy: 29000, scale: 0.01 }, 1600, 900)!, 640, 400), { x: (p.x - 19000) * 0.01 + 800, y: (p.y - 29000) * 0.01 + 450 });
  });
  it('lies on the ground of a tilted map', () => {
    const view = { cx: 19000, cy: 29000, scale: 0.01, pitch: 0.8, yaw: 0.5 },
      transform = sheetTransform(sheet, view, 1600, 900)!,
      pose = poseCamera(createCameraPose(), view, 900);
    expect(transform).toMatch(/^matrix3d/);
    for (const [px, py] of [
      [0, 0],
      [1280, 900],
      [500, 1874],
    ]) {
      const p = onMap(sheet, { x: px, y: py }),
        d = [p.x - pose.eye[0], p.y - pose.eye[1], pose.plane - pose.eye[2]],
        along = (axis: Float64Array): number => axis[0] * d[0] + axis[1] * d[1] + axis[2] * d[2];
      near(at(transform, px, py), { x: 800 + (pose.focal * along(pose.right)) / along(pose.forward), y: 450 - (pose.focal * along(pose.up)) / along(pose.forward) }, 2);
    }
  });
  it('is put aside for a walk', () => expect(sheetTransform(sheet, { cx: 0, cy: 0, scale: 1, pitch: 1.5, eye: 2 }, 1600, 900)).toBeUndefined());
});

describe('the sheet in a project', () => {
  it('takes a picture written in the file, never an address', () => {
    expect(validTracing(sheet)).toBe(true);
    expect(validTracing({ ...sheet, picture: 'data:image/webp;base64,AAAA' })).toBe(true);
    for (const wrong of [{ picture: 'https://example.org/a.png' }, { picture: 'data:image/svg+xml;base64,AAAA' }, { x: NaN }, { metresPerPixel: 0 }, { width: 99999 }, { id: '../a' }, { opacity: '1' }]) expect(validTracing({ ...sheet, ...wrong })).toBe(false);
  });
  it('is refused with its project when it is wrong', () => {
    const settings = defaultSettings();
    settings.tracing = { ...sheet };
    expect(() => validateSettings(settings)).not.toThrow();
    settings.tracing = { ...sheet, picture: 'https://example.org/a.png' };
    expect(() => validateSettings(settings)).toThrow();
  });
  it('stays out of what is shared', () => expect(sharedSettings({ ...defaultSettings(), tracing: sheet })).not.toHaveProperty('tracing'));
});

describe('a blank sheet', () => {
  it('has the size of a scaled picture, else of the page', () => {
    const settings = { ...defaultSettings(), extent: 30000 };
    expect(blankSize(settings)).toEqual({ width: 30000, height: 30000 });
    expect(blankSize({ ...settings, tracing: { ...sheet, scaled: true } })).toEqual({ width: 76800, height: 112440 });
  });
  it.each([
    [40000, 30000],
    [76800, 112440],
  ])('is a valid recipe without water, town or road (%i × %i)', (width, height) => {
    const blank = blankSettings(defaultSettings(), { width, height });
    expect(() => validateSettings(blank)).not.toThrow();
    expect(blank.options).toMatchObject({ relief: 'flat', coast: 'none', river: 'none', mapDimensions: { width, height } });
    expect(blank.terrain?.hydrology).toMatchObject({ main: 'none', density: 0, lakes: 'none' });
    expect(blank.terrain?.forest).toEqual({ enabled: false, density: 0 });
    expect(blank.region?.roads).toBeNull();
    expect(Object.values(blank.region?.demography?.counts ?? {}).every(count => count === 0)).toBe(true);
  });
  it('leaves nothing of itself in the next land', () => {
    const blank = blankSettings(defaultSettings(), { width: 76800, height: 112440 });
    expect(isBlank(blank)).toBe(true);
    revive(blank);
    expect(isBlank(blank)).toBe(false);
    expect(blank.extent).toBe(100000);
    expect(blank.terrain).not.toHaveProperty('sketch');
    expect(blank.terrain?.hydrology?.density).toBeUndefined();
    expect(blank.region).toEqual({ demography: {} });
    expect(() => validateSettings(blank)).not.toThrow();
  });
  it('stays behind with its sheet when the page starts again', () => {
    const settings = { ...blankSettings(defaultSettings(), { width: 40000, height: 30000 }), tracing: sheet },
      start = (world?: object) => startupPlan(defaultSettings(), { settings, mods: [], world } as never, { explicit: false, restore: undefined }) as { settings: typeof settings };
    expect(isBlank(start({}).settings)).toBe(false);
    expect(start({}).settings.tracing).toBeUndefined();
    expect(start().settings.tracing).toEqual(sheet);
  });
});
