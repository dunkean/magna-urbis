import { describe, expect, it } from 'vitest';
import type { World } from '../src/gen/types';
import { city3dScene } from '../src/render/city3d/scene';
import { farmPlacedBuildings } from '../src/render/farmRoofs';
import { buildMapLabels, estimateWidth, placeMapLabels } from '../src/render/mapLabels';
import { PALETTES } from '../src/render/styles';
import { placedMapLabelsSvg } from '../src/render/svgLabels';
import { CASTLE, castlePlan } from '../src/v2/standaloneCastle';
import { standaloneFarmstead, checkStandalonePlacement, validateStandaloneBuilding } from '../src/v2/standaloneBuildings';
import { applyRpgPins } from '../src/v2/mapLabels';
import { clampRoadPoint, roadBorderPoint } from '../src/v2/roadControlModel';
import { clampTownPosition } from '../src/v2/townMove';
import { parseProject, serializeProject } from '../src/v2/project';
import { defaultSettings } from '../src/v2/settings';

const lot: [number, number] = [52, 64];
const castle = { id: 'standalone-1', center: { x: 1000, y: 1000 }, angle: 30, culture: 'medieval', role: CASTLE, seed: 'test', lot, ...castlePlan(lot, 'test'), ruin: false };
describe('Standalone castle and map limits', () => {
  it('uses the same rotated footprints when toggling ruins, with variable broken walls and no roofs', () => {
    const model = (ruin: boolean) => {
      const farm = standaloneFarmstead(validateStandaloneBuilding(JSON.parse(JSON.stringify({ ...castle, ruin }))));
      const buildings = farmPlacedBuildings([farm], () => 0);
      return city3dScene({ schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] }).buildings;
    };
    const intact = model(false),
      ruins = model(true);
    expect(intact.length).toBe(castle.rings.length);
    expect(intact.map(b => b.footprint)).toEqual(ruins.map(b => b.footprint));
    expect(intact.some(b => b.volumes.some(v => v.roof_height_m > 0))).toBe(true);
    const broken = ruins.flatMap(b => b.volumes);
    expect(broken.every(v => !v.roof_height_m)).toBe(true);
    expect(new Set(broken.map(v => v.wall_height_m)).size).toBeGreaterThan(5);
  });
  it('uses the shorter edge for rotated lots, towns, control points and road exits', () => {
    const world = { mapSize: 2000, options: { mapDimensions: { width: 1000, height: 2000 } }, landuse: { farmsteads: [] } } as unknown as World;
    expect(checkStandalonePlacement(world, [], castle).ok).toBe(true);
    expect(checkStandalonePlacement(world, [], { ...castle, center: { x: 512, y: 1000 } }).conflicts).toContain('outside');
    expect(clampTownPosition({ x: 400, y: 123 }, world).x).toBe(500);
    expect(roadBorderPoint({ x: 1450, y: 900 }, world).x).toBe(1500);
    expect(clampRoadPoint({ x: 1600, y: 900 }, world).x).toBe(1500);
  });
});

describe('Regional labels', () => {
  it('places each emblem and population under its own name, fading out at close zoom', () => {
    const settlements = [50, 350, 8000].map((population, i) => ({ population, key: String(i), center: { x: i * 1200, y: 800 }, name: 'Place ' + i }));
    const world = { settlements, names: { entries: settlements.map(p => ({ id: 'settlement:' + p.key, sub: 'settlement:' + p.key, kind: 'village', text: p.name, anchor: p.center })) } } as unknown as World;
    applyRpgPins(world, undefined);
    const placed = (scale: number) => placeMapLabels(buildMapLabels(world, 'parchment', PALETTES.parchment), { cx: 1200, cy: 800, scale }, 1200, 500, estimateWidth);
    const visible = placed(0.12);
    const marks = visible.filter(p => p.label.kind === 'population');
    expect(marks.map(p => p.label.st.symbol)).toEqual(['hamlet', 'village', 'city']);
    for (const mark of marks) {
      const name = visible.find(p => p.label.id === mark.label.nameId)!;
      expect(mark.cy).toBeGreaterThan(name.cy);
      expect((mark.symbol!.x - mark.symbol!.r + mark.cx + mark.width / 2) / 2).toBeCloseTo(name.cx);
    }
    expect(placedMapLabelsSvg(marks, PALETTES.parchment)).toContain('<path');
    expect(placed(0.2).some(p => (p.opacity ?? 1) < 1)).toBe(true);
    expect(placed(0.5).some(p => p.label.kind === 'population')).toBe(false);
    applyRpgPins(world, { populationMarkers: { enabled: false } });
    expect(placed(0.12).some(p => p.label.kind === 'population')).toBe(false);
  });
  it('keeps individual RPG pin typography through project loading and label layout', () => {
    const settings = defaultSettings();
    settings.naming = { rpgLabels: true, rpgPins: [{ id: 'a', kind: 'quest', x: 100, y: 150, text: 'Meet here', typography: { italic: true, color: '#563820' } }] };
    const world = {} as World;
    applyRpgPins(world, parseProject(serializeProject(settings)).settings.naming);
    expect(buildMapLabels(world, 'parchment', PALETTES.parchment)[0].st).toMatchObject({ italic: true, color: '#563820' });
  });
});
