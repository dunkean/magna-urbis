import { describe, expect, it } from 'vitest';
import { obviousTown, townRecipe, type LinkedTown } from '../../src/v2/linkedTowns';

const town = (id: string, source: string): LinkedTown => ({ id, seed: '10001', source, savedAt: 0, project: new Blob() });

describe('towns opened from an Azgaar link', () => {
  it('reopens the edited town without asking only when nothing else can be meant', () => {
    const edited = town('a', '{"population":2500}');
    expect(obviousTown([edited], '{"population":2500}')).toBe(edited);
    expect(obviousTown([edited], '{"population":3000}')).toBeUndefined();
    expect(obviousTown([edited, town('b', '{"population":2500}')], '{"population":2500}')).toBeUndefined();
    expect(obviousTown([], '')).toBeUndefined();
  });

  it('tells an edit from a change of look or engine', () => {
    const settings = { options: { seed: '10001' }, appearance: { style: 'atlas' }, runtime: { backend: 'rust' } };
    const recipe = townRecipe(settings, []);
    expect(townRecipe({ ...settings, appearance: { style: 'parchment' }, runtime: { backend: 'native' }, scene: { hour: 3 } }, [])).toBe(recipe);
    expect(townRecipe({ ...settings, naming: { places: { main: 'Vel' } } }, [])).not.toBe(recipe);
    expect(townRecipe(settings, [{ kind: 'move' }])).not.toBe(recipe);
  });
});
