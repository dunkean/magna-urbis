import { describe, expect, it } from 'vitest';
import { crownRooted, waterUnderCrown } from '../../rust/bridge/terrainCrownWater';

// One rule for trees and Underdark mushroom caps over rivers, lakes and the sea shore (terrainCrownWater.ts).
describe('crowns over water', () => {
  it('keeps a land-rooted crown whole over a lake shore and drops one rooted in water', () => {
    // Foot on the bank (dry), crown reaching over open lake water: it stands and hides the water it covers.
    expect(crownRooted(0)).toBe(true);
    expect(waterUnderCrown(1, 1)).toBe(0);
    expect(waterUnderCrown(1, 0.4)).toBeCloseTo(0.6);
    // Open water beside the crown stays water.
    expect(waterUnderCrown(1, 0)).toBe(1);
    // Foot in the lake or the sea: no crown at all.
    expect(crownRooted(1)).toBe(false);
    expect(crownRooted(0.6)).toBe(false);
  });
});
