import { writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

// The reference follows buildingWindow's free plot -> standalonePreview
// -> world close mesh, independently of the workshop level conversion.
export async function auditCity(server, load, urban, dir) {
  const { townDesign } = await load('massing');
  const { recommendedLot, variantsFor, cityRole } = await load('variants');
  const { example, readDesign } = await load('document');
  const { footprint } = await load('planFootprint');
  const { readPlacement } = await load('placement');
  const { atelierModel } = await load('scene');
  const { sheetSeeds } = await load('sheetReview');
  const { cultures, uses } = await load('catalogue');
  const get = name => server.ssrLoadModule('/src/' + name + '.ts');
  const { standaloneVolume, validateStandaloneBuilding, standaloneFarmstead } = await get('v2/standaloneBuildings');
  const { farmPlacedBuildings } = await get('render/farmRoofs');
  const { city3dScene } = await get('render/city3d/scene');
  const { eachBuildingTriangle } = await get('render/urbanBuildingGeometry');
  const { STRIDE } = await get('v2/interiors/model');
  const report = [];
  const all = Object.keys(cultures);
  const city = ['european-organic', 'medina', 'elven'];
  const cases = all.flatMap(c => sheetSeeds.map(seed => [c, 'dwelling', seed]));
  const landmarks = ['defence.castle', 'elite.palace', 'commerce.caravanserai', 'commerce.inn', 'commerce.market.hall', 'worship.cathedral', 'worship.temple.major', 'civic.giant-hall'];
  for (const c of all)
    for (const role of city.includes(c) ? Object.keys(uses) : landmarks) {
      if (role !== 'dwelling' && cityRole(role, c) === role && variantsFor(role, c).some(v => v.id === 'mu.city')) cases.push([c, role, 631]);
    }
  for (const [culture, role, seed] of cases) {
    if (process.env.MU_FOCUS && ![culture, role].join('/').includes(process.env.MU_FOCUS)) continue;
    const [width, depth] = recommendedLot(role, culture, 'mu.city');
    const entry = { culture, role, seed, width, depth };
    report.push(entry);
    try {
      const request = { role, culture, width, depth, wealth: 0.55, seed: String(seed) };
      const raw = JSON.parse(urban.urban_free_plot(JSON.stringify(request)));
      entry.raw = true;
      const expected = validateStandaloneBuilding({ id: 'standalone-preview', center: { x: 0, y: 0 }, angle: 0, lot: [width, depth], role, culture, ruin: false, seed: String(seed), ...standaloneVolume(raw) });
      const source = await townDesign({ ...example(true, true), culture, role, seed: seed - 1 }, width, depth, 'mu.city', 0.55, { catalogue: true });
      const json = JSON.stringify(source);
      const d = readDesign(json);
      d.levels.forEach(footprint);
      const placed = readPlacement(json, { x: 0, y: 0 });
      // Match the saved representation (-0 becomes 0), but compare the
      // resulting triangles against the original unmodified engine data.
      assert.deepEqual(placed.pieces, JSON.parse(JSON.stringify(expected.pieces)));
      assert.deepEqual(placed.rings, JSON.parse(JSON.stringify(expected.rings)));
      const ranges = [];
      const model = atelierModel(d, { culture, recipe: 'house', storeys: [], attic: false, fallback: 0, faults: [] }, -1, undefined, ranges);
      let offset = ranges[0].end;
      const buildings = farmPlacedBuildings([standaloneFarmstead(expected)], () => 0);
      const scene = city3dScene({ schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] });
      let faces = 0;
      for (const b of scene.buildings)
        eachBuildingTriangle(
          b,
          face => {
            faces++;
            for (const [x, y, z] of face.points) {
              if (model.data[offset] !== Math.fround(x - model.centre.x) || model.data[offset + 1] !== Math.fround(z) || model.data[offset + 2] !== Math.fround(y - model.centre.y)) throw Error('different triangle ' + faces);
              offset += STRIDE;
            }
          },
          false,
          undefined,
          0,
          false,
          true,
          true,
        );
      assert.equal(offset, model.data.length);
      assert(faces > 0);
      entry.faces = faces;
    } catch (e) {
      entry.error = String(e.stack ?? e).slice(0, 1000);
    }
  }
  writeFileSync(dir + (process.env.MU_FOCUS ? 'focused' : 'parity') + '.json', JSON.stringify(report));
  console.log('cities', all.length, 'cases', report.length, 'passed', report.filter(r => r.faces).length, 'rejected by engine', report.filter(r => !r.raw).length);
  const errors = report.filter(r => r.raw && !r.faces);
  if (errors.length) {
    console.log(errors.slice(0, 4));
    throw Error(errors.length + ' differences');
  }
}
