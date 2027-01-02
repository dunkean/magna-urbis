import { describe, expect, it } from 'vitest';
import table from '../../rust/crates/core/src/urban/forms/house_types.json';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { CITY3D_MATERIALS } from '../src/render/city3d/materials';
import { city3dScene } from '../src/render/city3d/scene';
import { houseRelief, typedHouse } from '../src/render/houseTypeFront';
import { houseLayout, sideLayouts, typeOf, type HouseRecord } from '../src/render/houseTypes';
import { reach } from '../src/render/houseTypeWall';

type Type = { frontage: [number, number]; who: string[]; floors: [number, number][]; ground: [number, number]; storey: [number, number]; unit?: number; roof: { form?: string }; yard?: { set: { size: [number, number][]; shape?: string }[] } };
/** One house of each type and trade of a culture at the narrow and the wide end of its fronts, with what its street wall may carry. */
const houses = Object.entries(table.cultures).flatMap(([culture, { types: own }]) =>
  Object.keys(own).flatMap(id => {
    const t = typeOf(id, culture) as unknown as Type;
    // A round house has no street wall.
    if (t.yard?.set[0].shape) return [];
    // Every width with every height, and every trade once.
    const cases = [0, 0.5, 1].flatMap(size => t.floors.map(([floors], k) => ({ size, floors, k })));
    return Array.from({ length: Math.max(cases.length, t.who.length) }, (_, i) => {
      const { size, floors, k } = cases[i % cases.length],
        who = t.who[i % t.who.length],
        [least, most] = t.yard?.set[0].size[0] ?? [t.frontage[0], Math.min(t.frontage[1], 22)],
        width = least + (most - least) * size,
        walk = id === 'portico-house' ? 2.66 : undefined,
        record: HouseRecord = {
          type: id,
          who,
          edge: [0, 0, width, 0],
          ground: t.ground[0],
          storey: t.storey[0],
          floors,
          means: size,
          shop: k % 2 === 0,
          ...(t.roof.form === 'terrace' ? {} : { attic: [1, 4, 8] as [number, number, number] }),
          falls: [0.1, 1.9 * size],
          sides: [{ edge: [width, 0, width, -9] as [number, number, number, number], rise: 4 }],
          ...(walk ? { walk } : {}),
          ...(t.unit ? { units: Math.max(1, Math.round(width / t.unit)) } : {}),
          ...(width > 8 && !t.unit && !t.yard ? { passage: size === 1 ? (1 as const) : (-1 as const) } : {}),
        };
      return { culture, record, width, name: `${culture} ${id} ${who} ${floors} floors, ${width.toFixed(1)} m` };
    });
  }),
);

describe('documented houses', () => {
  it('keeps the openings of every street wall inside it, apart from each other, with a floor behind each', () => {
    for (const { culture, record, width, name } of houses) {
      const h = houseLayout(record, culture, name)!;
      expect(
        h.openings.some(o => o.kind === 'door' || o.kind === 'portal'),
        name,
      ).toBe(true);
      for (const o of h.openings) {
        expect(Math.abs(o.x) + o.width / 2, name).toBeLessThanOrEqual(width / 2 + 0.01);
        expect(o.top, name).toBeGreaterThan(o.bottom);
        if (o.floor < record.floors) expect(o.top, `${name} ${o.kind}`).toBeLessThanOrEqual(h.levels[o.floor + 1] + 0.01);
        else expect(h.attic?.levels, name).toBeGreaterThan(o.floor - record.floors);
        for (const p of h.openings) if (p !== o && p.floor === o.floor && p.bottom < o.top && o.bottom < p.top) expect(Math.abs(p.x - o.x), `${name}: ${o.kind} and ${p.kind} on floor ${o.floor}`).toBeGreaterThanOrEqual((p.width + o.width) / 2 - 0.01);
      }
    }
  });

  it('gives a second street the storeys and windows of the front, without its door, and turns the shop round the corner', () => {
    let turned = 0;
    for (const { culture, record, width, name } of houses) {
      const main = houseLayout({ ...record, sides: [{ edge: [width, 0, width, -9], rise: 4 }, { edge: [0, -9, width, -9] }] }, culture, name)!,
        sides = sideLayouts(main, culture, name);
      expect(sides, name).toHaveLength(2);
      expect(main.joined, name).toEqual([false, true]);
      expect(sides[0].side!.corner, name).toBe(-1);
      expect(sides[1].side!.corner, name).toBe(0);
      for (const h of sides) {
        expect(h.levels, name).toEqual(main.levels);
        expect(
          h.openings.some(o => o.kind === 'door' || o.kind === 'portal' || o.kind === 'passage'),
          name,
        ).toBe(false);
        for (const o of h.openings) {
          const [from, to] = o.floor < record.floors ? reach(h, o.floor) : [-h.width / 2, h.width / 2];
          expect(o.x - o.width / 2, `${name} ${o.kind} on floor ${o.floor}`).toBeGreaterThanOrEqual(from - 0.01);
          expect(o.x + o.width / 2, `${name} ${o.kind} on floor ${o.floor}`).toBeLessThanOrEqual(to + 0.01);
        }
      }
      turned += Number(sides[0].openings.some(o => o.kind === 'shop'));
      expect(
        sides[1].openings.some(o => o.kind === 'shop'),
        name,
      ).toBe(false);
    }
    expect(turned).toBeGreaterThan(0);
  });

  it('draws them in known materials, their steps down to the street', () => {
    const ids = new Set(CITY3D_MATERIALS.map(m => m.id)),
      // A painted part names itself and carries its own colour.
      known = (id: string) => ids.has(id.split('@')[0]) || /^city3d:detail:[a-z-]+@[0-9a-f]{6}$/.test(id);
    // Each type once, its widest and highest.
    const drawn = new Map(houses.map(house => [house.record.type, house]));
    for (const { culture, record, width, name } of drawn.values()) {
      const h = houseLayout(record, culture, name)!,
        eave = h.levels[record.floors],
        ring = (inset: number) => [
          [0, -inset],
          [width, -inset],
          [width, -9],
          [0, -9],
        ],
        volumes = h.insets.map((inset, k) => ({
          ring: ring(inset),
          eave_m: h.levels[k + 1],
          base_m: h.levels[k] || undefined,
          floors: 1,
          rise_m: k === record.floors - 1 ? 4 : 0,
          roof: k === record.floors - 1 ? 'gable' : 'flat',
          ridges: k === record.floors - 1 ? [[0, -4.5, width, -4.5]] : [],
          cover: 'tile',
          wall: 'timber',
          tone: 0.5,
        })),
        footprint = [{ outer: ring(0).map(([x, y]) => ({ x, y })), holes: [] }],
        source = {
          id: name,
          footprint,
          roof_footprint: footprint,
          ground_z_m: 0,
          height_m: eave + 4,
          culture: { culture },
          volumes: [],
          programme: { role: 'dwelling.row', massing: [{ floors: record.floors, eave_m: eave, rise_m: 4, roof: 'gable', ridges: [[0, -4.5, width, -4.5]], cover: 'tile', wall: 'timber', tone: 0.5, front: record, volumes }] },
        } as unknown as PlacedBuilding,
        house = city3dScene({ schema_version: '1', generator_version: '', buildings: [source], refusals: [], open_spaces: [] }).buildings[0],
        relief = houseRelief(house, 2);
      expect(relief, name).toBeTruthy();
      const meshes = [relief!.near, relief!.fine, ...typedHouse(house, 3).volumes.map(v => v.roof_mesh)];
      for (const mesh of meshes) for (const face of mesh.faces) expect(known(face.material ?? 'city3d:wall:plaster'), `${name}: ${face.material}`).toBe(true);
      // From afar too, its open windows are painted on the street wall, and on the walls no neighbour hides.
      const painted = typedHouse(house, 0).volumes.flatMap(v => v.roof_mesh.faces.filter(f => /:(opening|lit)(@|$)/.test(f.material ?? '')).map(f => f.normal));
      expect(painted.filter(n => n[1] > 0.9).length, `${name}: street`).toBeGreaterThanOrEqual(h.openings.filter(o => (o.kind === 'window' || o.kind === 'door') && o.floor < record.floors && o.behind === undefined && !o.out && !o.closed && !o.boards && !o.garage).length);
      if (width > 4 && record.ground > 2) expect(painted.filter(n => n[1] < -0.9).length, `${name}: rear`).toBeGreaterThan(0);
      const low = relief!.near.vertices.reduce((least, v) => Math.min(least, v.z), Infinity),
        doors = h.openings.filter(o => o.kind === 'door' || o.kind === 'portal');
      // Every door has its step; the lowest one reaches the street under it.
      const fall = Math.max(...doors.map(o => record.falls![0] + (record.falls![1] - record.falls![0]) * (o.x / width + 0.5)));
      expect(low - house.ground_z_m, name).toBeLessThanOrEqual(-fall);
    }
  });
});
