import { describe, expect, it } from 'vitest';
import { example } from '../src/v2/atelier/document';
import { area } from '../src/v2/atelier/geometry';
import { importBuildings } from '../src/v2/atelier/importBuilding';
import type { InteriorCard, InteriorPlan } from '../src/v2/interiors/contract';
import { serializeProject } from '../src/v2/project';
import { serializeProjectBinary } from '../src/v2/projectBinary';
import { defaultSettings } from '../src/v2/settings';
import { putStandaloneBuilding, type StandaloneBuilding } from '../src/v2/standaloneBuildings';

const ring = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const file = (name: string, value: BlobPart): File => Object.assign(new Blob([value]), { name, lastModified: 0, webkitRelativePath: '' });

const standalone: StandaloneBuilding = {
  id: 'standalone-1',
  culture: 'european-organic',
  role: 'dwelling.house',
  ruin: false,
  seed: 'court',
  lot: [12, 12],
  center: { x: 450, y: 200 },
  angle: 90,
  rings: [ring(-5, -4, 5, 4)],
  entrance: { x: 0, y: 4 },
  pieces: [{ label: 'main', holes: [ring(-2, -1, 2, 1)], massing: { floors: 2, eave_m: 6, rise_m: 2, roof: 'ring', ridges: [], wall: 'stone', cover: 'tile' } }],
};

describe('Atelier building import', () => {
  it('opens a saved Atelier design as an independent copy', async () => {
    const source = example(false);
    const [option] = await importBuildings(file('inn.mub.json', JSON.stringify(source)));
    expect(option.name).toBe(source.name);
    const editable = option.load();
    editable.levels[0].parts[0].outer[0].x += 1;
    expect(option.load()).toEqual(source);
  });

  it('uses the interior import to keep the rooms of a saved plan', async () => {
    const outline = ring(700, 500, 708, 506);
    const card: InteriorCard = { id: 'main', role: 'dwelling.house', culture: 'european-organic', bodies: [{ outline, floors: 1, eave: 3 }], entrance: { x: 704, y: 506 }, neighbours: [] };
    const plan: InteriorPlan = { recipe: 'house', storeys: [{ rooms: [{ kind: 'hall', body: 0, outline, area: 48 }], doors: [], windows: [], stairs: [], hearths: [] }], attic: false, fallback: 0, faults: [] };
    const [option] = await importBuildings(file('house.json', JSON.stringify({ card, plan })));
    const design = option.load();
    expect(design.levels[0].fixed?.rooms[0].outline).toEqual(ring(0, 0, 8, 6));
    expect(design.entrance).toEqual({ x: 4, y: 6 });
  });

  it.each(['json', 'binary'])('preserves imported courtyard geometry and roof settings from a %s project', async kind => {
    const settings = defaultSettings();
    putStandaloneBuilding(settings, standalone);
    const source = kind === 'binary' ? await serializeProjectBinary(settings) : serializeProject(settings);
    const imports = await importBuildings(file(kind === 'binary' ? 'city.muproj' : 'city.project.json', source));
    expect(imports).toHaveLength(1);
    const design = imports[0].load();
    expect(design).toMatchObject({ role: 'dwelling.house', entrance: { x: -4, y: 0 } });
    expect(design.levels).toHaveLength(2);
    for (const { parts } of design.levels) {
      expect(parts).toHaveLength(1);
      expect(parts[0]).toMatchObject({ roof: 'ring' });
      expect(parts[0].holes).toHaveLength(1);
      expect(area(parts[0])).toBeCloseTo(72);
    }
  });

  it.each([true, false])('honours the last map ruin toggle (%s) without altering the workshop source', async ruin => {
    const design = example(false);
    design.condition = ruin ? 'maintained' : 'ruin';
    const settings = defaultSettings();
    putStandaloneBuilding(settings, { ...standalone, ruin, atelier: { name: design.name, source: JSON.stringify(design) } });
    const [option] = await importBuildings(file('city.project.json', serializeProject(settings)));
    const copy = option.load();
    expect(copy.condition === 'ruin').toBe(ruin);
    expect(copy.levels).toEqual(design.levels);
  });

  it('rejects unsupported JSON and malformed single building records', async () => {
    await expect(importBuildings(file('other.json', '{}'))).rejects.toThrow();
    await expect(importBuildings(file('broken.json', JSON.stringify({ ...standalone, rings: [[{ x: 0, y: 0 }]] })))).rejects.toThrow();
  });
});
