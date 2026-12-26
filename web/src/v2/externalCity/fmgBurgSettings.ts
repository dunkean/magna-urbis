import type { V2Settings } from '../contracts';
import { defaultSettings } from '../settings';
import { embedCrop, type EmbedOptions } from '../cityEmbedOptions';
import { setTownGrowth } from '../townGrowth';
import { applyExternalCity } from './apply';
import type { ExternalCityHints } from './types';
import { fmgPlainRelief } from './fmgPlainRelief';
import { Rng } from '../../gen/core/rng';
import { defaultProgrammeContext } from '../../../../rust/bridge/urbanConfig';
import mapping from './fmgCultureMapping.json';

/** A separate seeded draw: rendering, cropping and host size cannot change a town's density. */
export function fmgBurgDensity(hints: Pick<ExternalCityHints, 'seed' | 'population' | 'walls'>): number | undefined {
  const { smallTownBelow, minimum, maximum } = mapping.density;
  if (hints.walls || hints.population === undefined || hints.population >= smallTownBelow) return;
  return Math.round(new Rng('fmg-burg-density-v1:' + hints.seed).range(minimum, maximum) * 1000) / 1000;
}

/** Cells across the map where the site and the roads are chosen: at most 20 m each, as on the studio's 10 km map. The studio's
 * 512 cells on a map of 2 to 4 km only cost time (2 s), and the preview must choose exactly what the studio does. */
export const fmgRoutingGrid = (extent: number): number => Math.min(512, Math.max(128, 64 * Math.ceil(extent / 20 / 64)));

/** One physical recipe for a script import, the FMG frame and its Open in Magna Urbis link. */
export function fmgBurgSettings(hints: ExternalCityHints, options?: EmbedOptions): V2Settings {
  const growth = hints.growth;
  // Freeze the physical recipe at the destination, including relief, site
  // form and local density. Only the urban stage sees the selected step.
  if (growth) hints = { ...hints, population: growth.target };
  const settings = applyExternalCity({ ...hints, ...(options?.culture ? { culture: options.culture } : {}), ...(options?.form ? { form: options.form } : {}) }, defaultSettings(), embedCrop(options));
  // Both entry points use the deterministic physical CPU path; backend selection still follows the host.
  settings.runtime!.compute = 'cpu';
  const population = settings.options.population;
  const variedTown = population >= 2000 && population <= 10000;
  settings.urban = {
    ...settings.urban,
    layout: {
      ...settings.urban?.layout,
      programme: {
        ...defaultProgrammeContext(),
        ...settings.urban?.layout?.programme,
        minHousingOccupancy: 6,
        ...(variedTown ? { quarterInfillVariation: 0.14 } : {}),
        // An FMG port burg is a declared port, on a coast or a river: its quays skip the river navigability rule.
        ...(hints.port ? { navigableAccess: true } : {}),
        ...(hints.port && hints.coast && hints.coast !== 'none' && (hints.population ?? 2500) < 2000 ? { portPopulation: Math.max(2500, Math.round((hints.population ?? 2500) * 1.5)) } : {}),
      },
    },
  };
  const density = fmgBurgDensity(hints);
  if (density !== undefined) settings.urban = { ...settings.urban, layout: { ...settings.urban?.layout, density } };
  if (typeof settings.extent === 'number' && (settings.terrain?.relief ?? settings.options.relief) === 'flat' && !settings.terrain?.modification && (settings.options.coast === 'none' || settings.terrain?.coastTrace)) {
    // Keep the new relief around the burg at the same physical scale in every crop.
    const span = variedTown && settings.options.coast === 'none' ? Math.sqrt(population / 5000) * 410 : 0;
    settings.terrain = { ...settings.terrain, modification: fmgPlainRelief(hints.seed, settings.extent, settings.terrain?.coastTrace, span) };
  }
  if (typeof settings.extent === 'number') settings.region = { ...settings.region, resolution: fmgRoutingGrid(settings.extent) };
  if (growth) setTownGrowth(settings, 'main', growth);
  return settings;
}
