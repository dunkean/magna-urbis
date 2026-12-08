import type { V2Settings } from '../contracts';
import { defaultSettings } from '../settings';
import { embedCrop, type EmbedOptions } from '../cityEmbedOptions';
import { applyExternalCity } from './apply';
import type { ExternalCityHints } from './types';

/** One physical recipe for a script import, the FMG frame and its Open in Magna Urbis link. */
export function fmgBurgSettings(hints: ExternalCityHints, options?: EmbedOptions): V2Settings {
  const settings = applyExternalCity({ ...hints, ...(options?.culture ? { culture: options.culture } : {}), ...(options?.form ? { form: options.form } : {}) }, defaultSettings(), embedCrop(options));
  // Both entry points use the deterministic physical CPU path; backend selection still follows the host.
  settings.runtime = { ...settings.runtime, compute: 'cpu' };
  return settings;
}
