import { describe, it, expect } from 'vitest';
import { example, part } from '../src/v2/atelier/document';
import { exposedIds, roofLevel, setProfile } from '../src/v2/atelier/roofTarget';
import { copyKey, instantiate, localModels, removeModel, saveModel } from '../src/v2/atelier/modelLibrary';
function memory(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    getItem: k => m.get(k) ?? null,
    key: i => Array.from(m.keys())[i] ?? null,
    removeItem: k => m.delete(k),
    setItem: (k, v) => m.set(k, v),
    clear: () => m.clear(),
  };
}
describe('Workshop profiles and personal models', () => {
  it('changes the actual roof even with the ground floor active, without modifying a concealed storey', () => {
    const d = example(true);
    expect(exposedIds(d, 0)).toEqual([]);
    const i = roofLevel(d, 0);
    expect(i).toBe(1);
    const target = d.levels[i].parts[0];
    setProfile(target, 'flat');
    expect(target.pitch).toBe(0);
    setProfile(target, 'dome');
    expect(target.pitch).toBeGreaterThan(0);
    expect(d.levels[0].parts[0].roof).toBe('auto');
    expect(exposedIds(d, i)).toEqual([target.id]);
  });
  it('keeps setbacks on the chosen floor, without selecting covered neighbours', () => {
    const d = example(true),
      wing = part({
        outer: [
          { x: 8, y: 0 },
          { x: 12, y: 0 },
          { x: 12, y: 4 },
          { x: 8, y: 4 },
        ],
        holes: [],
      });
    d.levels[0].parts.push(wing);
    expect(roofLevel(d, 0)).toBe(0);
    expect(exposedIds(d, 0)).toEqual([wing.id]);
  });
  it('limits model scope, reuses saved copies, and never edits the original', () => {
    const d = example(true),
      storage = memory(),
      id = copyKey + d.name;
    saveModel(storage, d, 'culture');
    expect(localModels(storage, d.culture).map(m => m.id)).toEqual([id]);
    expect(localModels(storage, 'medina')).toEqual([]);
    expect(() => instantiate(storage, id, d.role, 'medina', 1)).toThrow();
    saveModel(storage, d, 'all');
    const copy = instantiate(storage, id, d.role, 'medina', 2);
    expect(copy.culture).toBe('medina');
    expect(copy.levels).toEqual(d.levels);
    copy.levels.pop();
    expect(() => instantiate(storage, id, 'worship.parish', d.culture, 4)).toThrow();
    removeModel(storage, d.name);
    expect(localModels(storage, d.culture)).toEqual([]);
    expect(JSON.parse(storage.getItem(id)!)).toEqual(d);
  });
});
