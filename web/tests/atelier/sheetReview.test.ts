import { describe, it, expect } from 'vitest';
import { sheetSeeds, cellKey, sheetRoles, type Decision } from '../../src/v2/atelier/sheetReview';
import { uses, cultures } from '../../src/v2/atelier/catalogue';
import { recommendedLot } from '../../src/v2/atelier/variants';

describe('Workshop review sheets', () => {
  const keys = ['commerce.inn', 'defence.castle.european'];
  const labels = { [keys[0]]: 'Auberge', [keys[1]]: 'Château européen' };
  const reviews = new Map<string, Decision>();
  const filter = (scope: string, q = '') => sheetRoles(keys, labels, new Set([keys[0]]), q, scope, reviews);
  it('shares five distinct exact draws across the entire catalogue', () => {
    expect(new Set(sheetSeeds).size).toBe(5);
    expect(Object.keys(cultures).length).toBeGreaterThanOrEqual(115);
    const roles = Object.keys(uses);
    expect(roles.length).toBeGreaterThanOrEqual(694);
    expect(roles).toContain('defence.castle.european');
    console.log('Sheet matrix', roles.length, Object.keys(cultures).length, roles.length * Object.keys(cultures).length * sheetSeeds.length);
    for (const c of Object.keys(cultures)) {
      const failed = roles.filter(r => !recommendedLot(r, c, 'auto').every(n => Number.isFinite(n) && n > 0));
      expect(failed, c).toEqual([]);
    }
  });
  it('includes imported uses and searches by localized name or identifier', () => {
    expect(filter('local')).toEqual(keys.slice(0, 1));
    expect(filter('all', 'chateau')).toEqual(keys.slice(1));
    expect(filter('all', 'castle.')).toEqual(keys.slice(1));
  });
  it('retains a row until all five cases are reviewed, including a rejected one', () => {
    for (const seed of sheetSeeds) reviews.set(cellKey(keys[0], seed), { culture: 'medina', wealth: 55, role: keys[0], seed, status: seed === sheetSeeds[1] ? 'fix' : 'ok', comment: '', at: '' });
    expect(filter('fix')).toEqual(keys.slice(0, 1));
    expect(filter('todo')).toEqual(keys.slice(1));
    expect(filter('all')).toEqual(keys);
  });
});
