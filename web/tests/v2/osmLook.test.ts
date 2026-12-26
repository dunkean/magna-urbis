import { describe, expect, it } from 'vitest';
import { importOsm, type OsmImportInput } from '../../src/v2/osm/osmImport';
import { AS_TODAY, lookToday, monumentCulture, tagColour } from '../../src/v2/osm/osmLook';

const M = 1 / 111320;
/** A rectangle of `w` by `h` metres, `x` and `y` metres from the centre. */
const block = (id: number, x: number, y: number, w: number, h: number, tags: Record<string, string>) => {
  const at = (dx: number, dy: number) => ({ lat: 40.7 + (y + dy) * M, lon: -74 + ((x + dx) * M) / Math.cos((40.7 * Math.PI) / 180) });
  return { type: 'way' as const, id, tags, geometry: [at(0, 0), at(w, 0), at(w, h), at(0, h), at(0, 0)] };
};

describe('look of imported buildings as they stand today', () => {
  it('goes from the house to the tower with the size, and reads the tags', () => {
    const look = (storeys: number, area: number, tags: Record<string, string> = {}) => lookToday({ tags, storeys, height: storeys * 3.1 + 1, area, draw: 0.4, americas: true });
    expect([look(2, 120).culture, look(5, 500).culture, look(30, 900).culture]).toEqual(['american-suburbia', 'american-grid', 'global-high-rise']);
    expect(look(30, 900).roof).toBe('flat');
    expect(look(5, 500, { 'building:material': 'brick', 'building:colour': '#a45' })).toMatchObject({ wall: 'brick', tint: '#aa4455' });
    expect(tagColour('Light Grey')).toBe('#bdbdb8');
  });
  it('keeps a church a church among the towers', () => {
    const osm = { elements: [block(1, 0, 0, 40, 40, { building: 'yes', 'building:levels': '30' }), block(2, 80, 0, 18, 40, { building: 'church', amenity: 'place_of_worship', religion: 'christian' }), block(3, -80, 0, 9, 12, { building: 'house', 'building:levels': '2' })] };
    const { world } = importOsm({ osm, elevations: new Float32Array(64 * 64).fill(20), options: { lat: 40.7, lon: -74, size: 1000, grid: 64, zoom: 14, name: 'x', culture: AS_TODAY } } as unknown as OsmImportInput);
    const { buildings } = (world.debug as unknown as { v2RustCities: { main: { scene: { buildings: { culture: { culture: string } }[] } } } }).v2RustCities.main.scene;
    const cultures = buildings.map(b => b.culture.culture);
    expect(new Set(cultures)).toEqual(new Set(['global-high-rise', 'european-organic', 'american-suburbia']));
    expect(monumentCulture({ religion: 'muslim' })).toBe('ottoman');
  });
});
