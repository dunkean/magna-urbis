import type { V2Settings } from '../contracts';
import { defaultSettings } from '../settings';
import { embedCrop, type EmbedOptions } from '../cityEmbedOptions';
import { applyExternalCity } from './apply';
import type { ExternalCityHints } from './types';
import { fmgPlainRelief } from './fmgPlainRelief';

/** One physical recipe for a script import, the FMG frame and its Open in Magna Urbis link. */
export function fmgBurgSettings(hints: ExternalCityHints, options?: EmbedOptions): V2Settings {
  const settings = applyExternalCity({ ...hints, ...(options?.culture ? { culture: options.culture } : {}), ...(options?.form ? { form: options.form } : {}) }, defaultSettings(), embedCrop(options));
  // Both entry points use the deterministic physical CPU path; backend selection still follows the host.
  settings.runtime!.compute = 'cpu';
  if (typeof settings.extent === 'number' && (settings.terrain?.relief ?? settings.options.relief) === 'flat' && !settings.terrain?.modification && (settings.options.coast === 'none' || settings.terrain?.coastTrace)) {
    settings.terrain = { ...settings.terrain, modification: fmgPlainRelief(hints.seed, settings.extent, settings.terrain?.coastTrace) };
  }
  return settings;
}
