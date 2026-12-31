import { indoorCubicle, indoorServiceDoor } from '../../src/v2/atelier/lodgingServices';
import type { PlanStorey } from '../../src/v2/atelier/types';
import { describe, expect, it } from 'vitest';
import modern from '../../../rust/crates/core/src/urban/forms/styles_modern.json';
import { annexKind } from '../../src/v2/atelier/annex';
import { level, part, example, readDesign } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { indoorSanitation } from '../../src/v2/atelier/habitat';
import { siteFamily, yardServices } from '../../src/v2/atelier/siteFamily';
import { civicSite } from '../../src/v2/atelier/civicSites';
import { projectCity } from '../../src/v2/atelier/projection';

describe('Exterior state and services', () => {
  it('keeps state on disk and changes only the condition of a placed envelope', () => {
    const d = example(true, false);
    const original = projectCity(d, { x: 0, y: 0 });
    d.condition = 'ruin';
    const restored = readDesign(JSON.stringify(d));
    expect(restored.condition).toBe('ruin');
    expect(projectCity(restored, { x: 0, y: 0 })).toEqual({ ...original, ruin: true });
    expect(() => readDesign(JSON.stringify({ ...d, condition: 'unknown' }))).toThrow();
  });
  it('moves an outside threshold to a shared interior wall without moving the entrance', () => {
    const s: PlanStorey = {
      rooms: [
        { kind: 'hall', area: 24, body: 0, outline: rectangle({ x: 0, y: 0 }, { x: 6, y: 4 }).outer },
        { kind: 'privy', area: 4, body: 0, outline: rectangle({ x: 6, y: 0 }, { x: 8, y: 2 }).outer },
      ],
      stairs: [],
      windows: [],
      hearths: [],
      doors: [
        { rooms: [0, null], front: true, at: { x: 3, y: 4 }, along: { x: 1, y: 0 }, width: 1 },
        { rooms: [1, null], front: false, at: { x: 7, y: 0 }, along: { x: 1, y: 0 }, width: 0.8 },
      ],
    };
    indoorServiceDoor(s);
    expect(s.rooms[1].kind).toBe('privy');
    expect(s.doors.filter(d => d.rooms[1] === null)).toEqual([expect.objectContaining({ front: true })]);
    expect(s.doors.some(d => d.rooms.includes(0) && d.rooms.includes(1))).toBe(true);
    expect(indoorCubicle(s)).toBeUndefined();
  });
  it('reserves an internal WC on a shared landing without shrinking the route', () => {
    const s: PlanStorey = {
      rooms: [
        { kind: 'passage', area: 18, body: 0, outline: rectangle({ x: 0, y: 0 }, { x: 3, y: 6 }).outer },
        { kind: 'chamber', area: 42, body: 0, outline: rectangle({ x: 3, y: 0 }, { x: 10, y: 6 }).outer },
      ],
      stairs: [],
      windows: [],
      hearths: [],
      doors: [
        { rooms: [0, null], front: true, at: { x: 1.5, y: 6 }, along: { x: 1, y: 0 }, width: 1 },
        { rooms: [0, 1], front: false, at: { x: 3, y: 3 }, along: { x: 0, y: 1 }, width: 0.9 },
      ],
    };
    const split = indoorCubicle(s)!;
    expect(split.rooms[0].outline).toEqual(s.rooms[0].outline);
    expect(split.rooms[2].kind).toBe('privy');
    expect(split.doors.some(d => d.rooms.includes(0) && d.rooms.includes(2))).toBe(true);
    expect(split.doors.some(d => d.rooms.includes(1) && d.rooms.includes(2))).toBe(false);
  });
  it('does not infer an outhouse from a small shed in a modern city', () => {
    const small = part(rectangle({ x: 0, y: 0 }, { x: 2, y: 2 }));
    const large = part(rectangle({ x: 3, y: 0 }, { x: 9, y: 6 }));
    const l = level([small, large], 3);
    expect(annexKind(l, l.parts, small.outer, true)).toBe('store');
    expect(annexKind(l, l.parts, small.outer, false)).toBe('privy');
    small.annexUse = 'workshop';
    expect(annexKind(l, l.parts, small.outer, true)).toBe('workshop');
  });
  it('never draws a WC shed in any modern or futuristic style', () => {
    for (const culture of Object.keys(modern.cultures)) {
      expect(indoorSanitation(culture)).toBe(true);
      for (const role of ['commerce.inn', 'commerce.caravanserai']) {
        const site = siteFamily({ ...example(true, true), culture, role }, 34, 40, 0.6, 631)!;
        const civic = civicSite(role, culture, 34, 40, 0.6, 631);
        const base = level([part(rectangle({ x: -6, y: -6 }, { x: 6, y: 6 }))], 3);
        yardServices([base], 34, 40, role, culture, 0.6, 631);
        for (const floor of [site.levels[0], base, civic?.levels[0]]) {
          expect(floor?.parts.some(p => p.annexUse === 'privy')).not.toBe(true);
        }
      }
    }
    const medieval = siteFamily({ ...example(true, true), culture: 'medina', role: 'commerce.inn' }, 34, 40, 0.6, 631)!;
    expect(medieval.levels[0].parts.some(p => p.annexUse === 'privy')).toBe(true);
  });
});
