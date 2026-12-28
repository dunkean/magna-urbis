import { expect, it } from 'vitest';
import type { UrbanBuilding, World } from '../../src/gen/types';
import { houseAt } from '../../src/v2/interiors/card';
import { parseProject, serializeProject } from '../../src/v2/project';
import { parseProjectBinary, serializeProjectBinary } from '../../src/v2/projectBinary';
import { defaultSettings } from '../../src/v2/settings';

const house = (x: number): UrbanBuilding => ({
  kind: 'house',
  poly: [
    { x, y: 0 },
    { x: x + 10, y: 0 },
    { x: x + 10, y: 8 },
    { x, y: 8 },
  ],
});

function cardId(buildings: UrbanBuilding[], index: number, settlement = 'main'): string {
  return houseAt({ urban: { buildings } } as World, { settlement, index, building: buildings[index] })!.card.id;
}

it('keeps the saved layout on its footprint when town buildings are reordered or replaced', async () => {
  const a = house(0),
    b = house(20),
    settings = defaultSettings();
  settings.interiors = { [cardId([a, b], 0)]: 3, 'main:0': 9 };
  const json = parseProject(serializeProject(settings));
  const binary = await parseProjectBinary(await (await serializeProjectBinary(settings)).arrayBuffer());
  for (const { settings: saved } of [json, binary]) {
    const rebuilt = [house(20), house(0)];
    expect(saved.interiors?.[cardId(rebuilt, 1)]).toBe(3);
    expect(saved.interiors?.[cardId(rebuilt, 0)]).toBeUndefined();
    expect(saved.interiors?.[cardId([house(50)], 0)]).toBeUndefined();
  }
});

it('distinguishes towns, uses and courtyards while tolerating a different first corner or winding', () => {
  const a = house(0),
    id = cardId([a], 0);
  const [p, q, r, s] = a.poly;
  expect(cardId([{ ...a, poly: [r, q, p, s, r] }], 0)).toBe(id);
  expect(cardId([a], 0, 'other')).not.toBe(id);
  expect(cardId([{ ...a, kind: 'workshop' }], 0)).not.toBe(id);
  expect(
    cardId(
      [
        {
          ...a,
          courtyards: [
            [
              { x: 2, y: 2 },
              { x: 4, y: 2 },
              { x: 3, y: 4 },
            ],
          ],
        },
      ],
      0,
    ),
  ).not.toBe(id);
});
