import { expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import type { V2Settings } from '../../src/v2/contracts';
import { lostLotEdits } from '../../src/v2/townEditLoss';

const world = (compositionKey: string, lots: string[]) => ({ debug: { v2RustCities: { main: { compositionKey, partitions: [{ parcels: lots.map(id => ({ id })) }] } } } }) as unknown as World;
const settings = { urban: { local: { main: { parcels: { overrides: { parcels: { a: { role: 'commerce.inn' }, b: { deleted: true } } } } } }, buildings: { 'main/a/building': {}, 'main/c/building': { seed: '1' }, 'other/z/building': { seed: '1' } } } } as unknown as V2Settings;

it('counts the edited lots a new plan no longer has, once', () => {
  expect(lostLotEdits(settings, undefined, world('1', ['a', 'c']))).toBe(0);
  expect(lostLotEdits(settings, world('1', ['a', 'c']), world('2', ['a']))).toBe(1);
  expect(lostLotEdits(settings, undefined, world('2', ['d']))).toBe(2);
  expect(lostLotEdits(settings, world('2', ['d']), world('3', ['d']))).toBe(0);
  expect(lostLotEdits(settings, world('1', ['a']), world('1', ['d']))).toBe(0);
});
