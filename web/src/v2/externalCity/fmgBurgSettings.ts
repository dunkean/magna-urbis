import type { V2Settings } from '../contracts';
import { defaultSettings } from '../settings';
import { embedCrop, type EmbedOptions } from '../cityEmbedOptions';
import { applyExternalCity } from './apply';
import type { ExternalCityHints } from './types';
import { fmgPlainRelief } from './fmgPlainRelief';
import { Rng } from '../../gen/core/rng';
import { defaultProgrammeContext } from '../../../../rust/bridge/urbanConfig';
import mapping from './fmgCultureMapping.json';

/** A separate seeded draw: rendering, cropping and host size cannot change a town's density. */
export function fmgBurgDensity(hints: Pick<ExternalCityHints, 'seed' | 'population' | 'walls'>): number | undefined {
  if (hints.walls) return;
  const density = mapping.density;
  const small = (hints.population ?? 2500) < density.smallTownBelow;
  return Math.round(new Rng('fmg-burg-density-v1:' + hints.seed).range(small ? density.smallTownMinimum : density.otherTownMinimum, small ? density.smallTownMaximum : density.otherTownMaximum) * 1000) / 1000;
}

/** One physical recipe for a script import, the FMG frame and its Open in Magna Urbis link. */
export function fmgBurgSettings(hints: ExternalCityHints, options?: EmbedOptions): V2Settings {
  const settings = applyExternalCity({ ...hints, ...(options?.culture ? { culture: options.culture } : {}), ...(options?.form ? { form: options.form } : {}) }, defaultSettings(), embedCrop(options));
  // Both entry points use the deterministic physical CPU path; backend selection still follows the host.
  settings.runtime!.compute = 'cpu';
  settings.urban = {
    ...settings.urban,
    layout: {
      ...settings.urban?.layout,
      programme: {
        ...defaultProgrammeContext(),
        ...settings.urban?.layout?.programme,
        minHousingOccupancy: 6,
        ...(hints.port && hints.coast && hints.coast !== 'none' && (hints.population ?? 2500) < 2000 ? { portPopulation: Math.max(2500, Math.round((hints.population ?? 2500) * 1.5)) } : {}),
      },
    },
  };
  const density = fmgBurgDensity(hints);
  if (density !== undefined) settings.urban = { ...settings.urban, layout: { ...settings.urban?.layout, density } };
  if (typeof settings.extent === 'number' && (settings.terrain?.relief ?? settings.options.relief) === 'flat' && !settings.terrain?.modification && (settings.options.coast === 'none' || settings.terrain?.coastTrace)) {
    settings.terrain = { ...settings.terrain, modification: fmgPlainRelief(hints.seed, settings.extent, settings.terrain?.coastTrace) };
  }
  return settings;
}
