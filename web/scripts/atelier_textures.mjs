// Run via atelier_pilot_catalogue.mjs --textures (add --roles for the whole catalogue). Check the actual metric
// coordinates consumed by the viewer, including rotated and curved roofs.
import { writeFileSync } from 'node:fs';

function check(data) {
  let triangles = 0,
    collapsed = 0,
    stretched = 0,
    area = 0,
    affected = 0;
  let example;
  // Three position, three normal, three colour, two UV and one layer.
  for (let i = 0; i < data.length; i += 36) {
    if (data[i + 11] >= 0) continue;
    const ax = data[i + 12] - data[i],
      ay = data[i + 13] - data[i + 1],
      az = data[i + 14] - data[i + 2];
    const bx = data[i + 24] - data[i],
      by = data[i + 25] - data[i + 1],
      bz = data[i + 26] - data[i + 2];
    const cross = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    // Exclude fine fittings, trim, ground and narrow slivers.
    if (cross < 0.1 || Math.max(data[i + 1], data[i + 13], data[i + 25]) < 0.2) continue;
    const du = data[i + 21] - data[i + 9],
      dv = data[i + 22] - data[i + 10];
    const eu = data[i + 33] - data[i + 9],
      ev = data[i + 34] - data[i + 10];
    const ratio = Math.abs(du * ev - dv * eu) / cross;
    // Singular values of the mapping from the triangle plane to the atlas.
    const trace =
      ((du * du + dv * dv) * (bx * bx + by * by + bz * bz) +
        (eu * eu + ev * ev) * (ax * ax + ay * ay + az * az) -
        2 * (du * eu + dv * ev) * (ax * bx + ay * by + az * bz)) /
      (cross * cross);
    const major = Math.sqrt(0.5 * (trace + Math.sqrt(Math.max(0, trace * trace - 4 * ratio * ratio))));
    if (!Number.isFinite(major)) throw Error('invalid triangle');
    triangles++;
    area += cross * 0.5;
    if (ratio < 0.01) collapsed++;
    else if (major > 5 || ratio / major < 0.2) stretched++;
    else continue;
    if (!example || example.area < cross * 0.5) example = { area: cross * 0.5, ratio, major, face: Array.from(data.slice(i, i + 36), x => +x.toFixed(3)) };
    affected += cross * 0.5;
  }
  return { triangles, collapsed, stretched, affected, area, example };
}

export async function auditTextures(load, dir) {
  const { cultures, uses } = await load('catalogue');
  const { catalogueExterior } = await load('catalogueDraw');
  const { recommendedLot } = await load('variants');
  const { example } = await load('document');
  const { propose } = await load('propose');
  const { atelierModel } = await load('scene');
  const { facadeProgramme } = await load('facadeProgramme');
  const { sheetSeeds } = await load('sheetReview');
  const rows = [];
  // A second pass covers every selectable role, rotating cultures so
  // rare building types do not always exercise the same materials.
  const catalogue = process.argv.includes('--roles');
  const ids = Object.keys(cultures).sort();
  const roles = catalogue
    ? Object.keys(uses).sort()
    : ['dwelling', 'civic.council-house', 'commerce.inn', 'worship.temple', 'craft.smithy', 'defence.castle.european', 'elite.palace', 'commerce.market'];
  for (const [index, role] of roles.entries()) {
    for (const [i, seed] of sheetSeeds.entries()) {
      // Stride 23 spaces the five samples evenly around the 115 palettes.
      const offset = (i + sheetSeeds.length - (index % sheetSeeds.length)) % sheetSeeds.length;
      for (const culture of catalogue ? [ids[(index + offset * Math.floor(ids.length / sheetSeeds.length)) % ids.length]] : ids) {
        const [width, depth] = recommendedLot(role, culture, 'auto');
        const row = { role, culture, seed };
        rows.push(row);
        try {
          const d = await catalogueExterior(
            { ...example(true, true), culture, role, seed: seed - 1, lot: { width, depth, wealth: 0.55 } },
            'auto',
            true,
            id => id,
          );
          const { plan } = await propose(d, true, true);
          const model = atelierModel(d, plan, -1, undefined, [], true, true, true);
          // Open sites often use solid-colour geometry. Distinguish those
          // from a genuinely empty preview (the plinth ends at zero).
          let high = 0;
          for (let i = 1; i < model.data.length; i += 12) high = Math.max(high, model.data[i]);
          if (!(high > 0)) throw Error('plinth only');
          Object.assign(row, check(model.data), { high, group: facadeProgramme(d).group, wall: d.levels[0]?.wallMaterial, cover: d.levels[0]?.coverMaterial });
        } catch (e) {
          row.error = String(e);
        }
      }
    }
    if (catalogue && (index + 1) % 100 && index + 1 !== roles.length) continue;
    writeFileSync(dir + (catalogue ? 'texture-roles.json' : 'textures.json'), JSON.stringify(rows));
    console.log(
      role,
      rows.length,
      'total,',
      rows.filter(r => r.error).length,
      'errors,',
      rows.filter(r => r.collapsed).length,
      'collapsed,',
      rows.filter(r => r.stretched).length,
      'stretched',
    );
  }
  console.log(
    'Models with sampled surfaces',
    rows.filter(r => r.triangles > 0).length,
    'Triangles',
    rows.reduce((n, r) => n + (r.triangles || 0), 0),
  );
  if (rows.some(r => r.error || r.collapsed || r.stretched || r.group === 'unknown'))
    throw Error('Check the texture report for invalid charts or missing cultures');
}
