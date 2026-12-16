import { fmgWaterShore } from './fmgShore';
import { fmgCityNetwork } from './fmgNetwork';
import { sampleFmgCurve } from './fmgPath';

/**
 * Snippet pasted into the Azgaar Fantasy Map Generator browser console (F12). It reads one burg from the
 * page and copies a `fmg-burg-v1` JSON object that `parseAzgaarBurg` (./azgaar.ts) reads.
 *
 * It relies on `pack` and `grid` only (the globals every FMG version has); `options` (current FMG) or the
 * classic FMG globals (`populationRate`, `urbanization`, `nameBases`, `biomesData`, `seed`, `Burgs`) are
 * used when present, with FMG's defaults otherwise. No network requests.
 *
 * Exported values: population in people, elevation in metres, temperature in °C (FMG's yearly mean at the
 * burg), precipitation in mm per year (FMG's cell value × 100, as FMG shows it), coast `sea` direction as in
 * FMG's watabou links (0 = east, 0.5 = north, 1 = west, 1.5 = south).
 */
export const FMG_EXPORT_SCRIPT = String.raw`(() => {
  const F = globalThis.FMG;
  const P = globalThis.pack || F && F.pack, G = globalThis.grid || F && F.grid;
  const O = globalThis.options || F && F.options;
  if (!P || !P.burgs || !P.cells || !G || !G.cells) return console.warn('Open a map in Azgaar FMG first.');
  const units = O && O.map ? O.map.units : null;
  const scale = units ? units.population.scale : typeof populationRate !== 'undefined' ? +populationRate : 1000;
  const rate = units ? units.population.urbanization.rate : typeof urbanization !== 'undefined' ? +urbanization : 1;
  const exponentInput = document.getElementById('heightExponentInput');
  const exponent = units ? units.height.exponent : exponentInput ? +exponentInput.value || 2 : 2;
  const bases = typeof nameBases !== 'undefined' ? nameBases : null;
  const mapSeed = O && O.map ? O.map.seed : typeof seed !== 'undefined' ? seed : '';

  // Default: the burg open in the Burg editor.
  const burgs = P.burgs.filter(b => b && b.i && !b.removed);
  const editor = document.getElementById('burgEditor');
  let openId = '';
  if (editor && editor.offsetParent !== null) {
    const entity = /burg:(\d+)/.exec(editor.dataset.entity || '');
    openId = entity ? entity[1] : editor.dataset.burgId || '';
    if (!openId && typeof elSelected !== 'undefined' && elSelected && elSelected.attr) openId = elSelected.attr('data-id') || '';
  }
  const answer = prompt('Magna Urbis export: burg name or id', openId);
  if (answer === null) return;
  const q = answer.trim().toLowerCase();
  const b = burgs.find(x => String(x.i) === q) || burgs.find(x => (x.name || '').toLowerCase() === q)
    || burgs.find(x => (x.name || '').toLowerCase().includes(q));
  if (!b) return console.warn('No burg matches "' + answer + '".');

  const c = P.cells, cell = b.cell, g = c.g[cell], h = c.h[cell];
  const biomeId = c.biome[cell];
  const biomeName = P.biomes && P.biomes[biomeId] ? P.biomes[biomeId].name
    : typeof biomesData !== 'undefined' ? biomesData.name[biomeId] : null;
  // Kilometres per map unit; a custom distance unit counts as kilometres, as in FMG's Units editor.
  const scaleInput = document.getElementById('distanceScaleInput'), unitInput = document.getElementById('distanceUnitInput');
  const distance = units && units.distance ? units.distance : { scale: scaleInput ? +scaleInput.value : NaN, unit: unitInput ? unitInput.value : 'km' };
  const km = (distance.scale || NaN) * ({ mi: 1.609344, lg: 4.828032, vr: 1.0668, nmi: 1.852, nlg: 5.556 }[distance.unit] || 1);
  // Rivers reaching the largest map Magna Urbis may generate for this population (its import extent).
  const people = Math.round((b.population || 0) * scale * rate);
  const target = Number.isInteger(b.populationTarget) && b.populationTarget >= people ? b.populationTarget : people;
  const extentKm = Math.min(40, Math.max(1.5, Math.round(6 * (target / 2500) ** 0.45) / 2));
  // Rivers as FMG draws them (its meandered course), when the page exposes FMG's river module.
  const R = globalThis.Rivers || F && F.Rivers;
  const meander = R && R.addMeandering ? river => {
    try {
      const course = R.addMeandering(river.cells, river.points && river.points.length === river.cells.length ? river.points : null);
      let flux = 0;
      const widths = R.getOffset ? course.map((p, pointIndex) => {
        flux = Math.max(flux, p[2] || 0);
        return 2 * R.getOffset({ flux, pointIndex, widthFactor: river.widthFactor, startingWidth: river.sourceWidth });
      }) : undefined;
      return { points: course.map(p => [p[0], p[1]]), widths: widths && widths.every(Number.isFinite) ? widths : undefined };
    } catch (e) { return undefined; }
  } : undefined;
  const coast = (${fmgWaterShore.toString()})(P, cell, b.x, b.y, km) ?? null;
  const culture = P.cultures[b.culture || 0] || {};
  const state = P.states && P.states[b.state || 0];
  let mfcg = b.link || null;
  const B = globalThis.Burgs || F && F.Burgs;
  try {
    if (!mfcg && B && B.getPreview) {
      mfcg = B.getPreview(b, { localGeometry: true }).link || null;
      if (mfcg) {
        const embedded = new URLSearchParams(new URL(mfcg).hash.slice(1)).get('burg');
        if (embedded) mfcg = JSON.parse(embedded).mfcg || null;
      }
    }
  } catch (e) { mfcg = null; }

  const data = {
    format: 'fmg-burg-v1', i: b.i, name: b.name,
    population: people, populationFrom: b.populationFrom, populationTarget: b.populationTarget,
    group: typeof b.group === 'string' ? b.group : undefined,
    capital: !!b.capital, port: !!b.port, citadel: !!b.citadel, walls: !!b.walls, plaza: !!b.plaza, temple: !!b.temple, shanty: !!b.shanty,
    type: b.type || null,
    elevation: Math.round(h >= 20 ? (h - 18) ** exponent : 0),
    temperature: G.cells.temp[g],
    precipitation: G.cells.prec[g] * 100,
    biome: { id: biomeId, name: biomeName },
    river: !!c.r[cell], confluence: !!(c.conf && c.conf[cell]), coast,
    network: (${fmgCityNetwork.toString()})(P, cell, b.x, b.y, km, extentKm * 0.55, meander, (${sampleFmgCurve.toString()})),
    culture: {
      name: culture.name || null,
      baseId: typeof culture.base === 'string' ? culture.base : undefined,
      base: bases && bases[culture.base] ? bases[culture.base].name : F && F.NameBases?.has?.(culture.base) ? F.NameBases.entry(culture.base).name : culture.base,
      type: culture.type || null
    },
    state: state && state.i ? state.name : null,
    mfcg, mfcgSeed: String(b.MFCG || mapSeed + String(b.i).padStart(4, '0')),
  };
  const json = JSON.stringify(data);
  console.log(json);
  if (typeof copy === 'function') { copy(json); console.log('Copied: paste it into Magna Urbis.'); }
  else if (navigator.clipboard) navigator.clipboard.writeText(json).then(() => console.log('Copied: paste it into Magna Urbis.'), () => console.log('Copy the line above.'));
})();`;
