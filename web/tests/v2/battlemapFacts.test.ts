import { describe, expect, it } from 'vitest';
import { ambienceOf } from '../../src/v2/battlemap/ambience';
import { placeFacts } from '../../src/v2/battlemap/facts';
import { layerWords } from '../../src/v2/battlemap/layerColours';
import type { Place } from '../../src/v2/battlemap/place';
import type { InteriorPlan, PlanRoom, RoomUse } from '../../src/v2/interiors/contract';

const box = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const empty: Place = { frame: { x0: 0, y0: 0, width: 100, height: 60 }, family: 'european', walls: [], towers: [], gates: [], ditches: [], bridges: [], streets: [], rivers: [], waters: [], houses: [], crowns: [], fences: [] };
const west = { x: -1, y: 0 };
/** A walled gate: the country on the left, a street through the gate and over a dry ditch. */
const gate: Place = {
  ...empty,
  walls: [
    {
      path: [
        { x: 40, y: -10 },
        { x: 40, y: 70 },
      ],
      outside: west,
      material: 'stone',
      style: 'curtain',
      toothed: true,
      height: 9,
      width: 3,
    },
  ],
  towers: [{ shape: { outer: box(38, 10, 6, 6), holes: [] }, at: { x: 40, y: 12 }, round: true, roofed: true, height: 13 }],
  gates: [{ shape: { outer: box(36, 26, 8, 8), holes: [] }, at: { x: 40, y: 30 }, kind: 'twin-tower', height: 12, passage: 4 }],
  ditches: [{ shapes: [{ outer: box(20, -10, 12, 80), holes: [] }], wet: false, width: 12, depth: 4, outside: west }],
  bridges: [
    {
      path: [
        { x: 18, y: 30 },
        { x: 34, y: 30 },
      ],
      width: 5,
      rank: 0,
    },
  ],
  streets: [
    {
      path: [
        { x: -20, y: 30 },
        { x: 120, y: 30 },
      ],
      width: 6,
      rank: 0,
    },
  ],
};
const room = (kind: RoomUse, x: number, w: number): PlanRoom => ({ kind, body: 0, outline: box(x, 5, w, 6), area: w * 6 });
const plan = (recipe: InteriorPlan['recipe'], rooms: PlanRoom[]): InteriorPlan => ({
  storeys: [{ rooms, doors: [{ at: { x: rooms[0].outline[0].x + 2, y: 11 }, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true }], windows: [], stairs: [], hearths: [] }],
  recipe,
  attic: false,
  fallback: 0,
  faults: [],
});
const house = (id: string, name: string, role: string, x: number, kinds: RoomUse[]) => ({
  id,
  name,
  role,
  shapes: [],
  floors: 1,
  eave: 3,
  ridge: 6,
  plan: plan(
    role === 'craft.smithy' ? 'craft' : 'house',
    kinds.map((kind, i) => room(kind, x + 6 * i, 6)),
  ),
});

describe('what the prompt of a battlemap says of the place', () => {
  it('derives the wall, its moat and its gate from the data', () => {
    const [text] = placeFacts(gate);
    expect(text).toMatch(/TOWN WALL: a stone rampart 9 m high and 3 m thick\. It runs from the top edge \(40%, [01]%\)/);
    expect(text).toContain('The country is on its left side');
    expect(text).toContain('crenellated parapet');
    expect(text).toMatch(/DRY MOAT: a sunken ditch without water, 12 m wide and 4 m deep, outside the wall, on its left side/);
    expect(text).toContain('GATE at (40%, 50%): a gatehouse between two towers 12 m high');
    expect(text).toMatch(/ROUND WALL TOWER at \(40%, 20%\): 13 m high, part of the wall, under a conical roof/);
    expect(text).toMatch(/STREET 6 m wide.*from the left edge \(0%, 50%\).*to the right edge \(100%, 50%\)/);
    expect(layerWords(part => part === 'dry' || part === 'wall')).toBe('Purple = town wall. Light blue = dry moat, a sunken ditch');
  });
  it('tells the rooms of the open houses, and their furniture once per use', () => {
    const place: Place = { ...empty, houses: [house('a', 'Smithy', 'craft.smithy', 5, ['workshop', 'hall']), house('b', 'House', 'dwelling.house', 30, ['hall', 'chamber']), house('c', 'House', 'dwelling.house', 60, ['hall', 'passage'])] },
      text = placeFacts(place).join('\n');
    expect(text).toMatch(/- SMITHY at \(11%, 13%\), front door at .*: workshop \(8%, 13%\) 36 m²; hall/);
    expect(text).toMatch(/Smithy, workshop: .*anvil.*water trough/);
    expect(text.match(/a large table with benches/g)).toHaveLength(1);
    expect(text).not.toMatch(/hallway: /);
    expect(placeFacts({ ...place, family: 'japanese' }).join('\n')).toMatch(/hall: tatami mats/);
  });
  it('never puts medieval things in a town of the future or of the underdark', () => {
    const furnished = (culture: string, family: string): string => placeFacts({ ...empty, culture, family, houses: [house('a', 'Bar', 'commerce.tavern', 5, ['hall', 'kitchen', 'store']), house('b', 'House', 'dwelling.house', 50, ['hall', 'chamber', 'workshop'])] }).join('\n');
    const cyberpunk = furnished('cyberpunk', 'futuristic');
    expect(cyberpunk).toMatch(/noodle bar/);
    expect(cyberpunk).not.toMatch(/tankards|barrels behind|spit at the hearth|candle/);
    expect(furnished('drow-enclave', 'fantasy')).toMatch(/obsidian[^]*spider silk[^]*violet faerie fire/);
    expect(furnished('gulf-contemporary', 'contemporary')).toMatch(/refrigerator/);
  });
  it('takes the hour from the map, and only the colour of the lamps from the culture', () => {
    expect(ambienceOf('cyberpunk', 'futuristic', { underdark: false, night: false })).toMatchObject({
      sky: true,
      lamps: [
        [1, 0.2, 0.75],
        [0.2, 0.85, 1],
        [1, 0.62, 0.22],
        [1, 0.2, 0.75],
        [0.2, 0.85, 1],
      ],
    });
    expect(ambienceOf('drow-enclave', 'fantasy', { underdark: false, night: false })).toMatchObject({ sky: true });
    expect(ambienceOf('european-organic', 'european', { underdark: false, night: true })).toMatchObject({ sky: true, night: true });
    expect(ambienceOf('european-organic', 'european', { underdark: true, night: true })).not.toHaveProperty('night');
  });
  it('keeps every block short enough for the prompt, the largest houses first', () => {
    const many = Array.from({ length: 90 }, (_, i) => house(`h${i}`, 'House', 'dwelling.house', (i * 7) % 80, i % 9 ? ['hall'] : ['hall', 'chamber', 'store'])),
      blocks = placeFacts({ ...empty, houses: many });
    for (const block of blocks) expect(block.length).toBeLessThan(3000);
    expect(blocks.join('\n')).toMatch(/And \d+ more \(house\)/);
  });
});
