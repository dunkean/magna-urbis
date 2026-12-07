/** The options an FMG burg's preview keeps: a forced Magna Urbis culture, the map size around the town and the land use.
 * Sources, strongest first: the choice just made in this frame (`muOptions` in the frame's hash, a JSON object), the
 * payload's `magnaUrbis` (stored by FMG in its .map), this frame's storage (keyed by the burg's seed), then the defaults.
 * Defaults are omitted everywhere: `{}` is the automatic culture and form, the normal size and no land use. */
import defaults from './cityCodeDefaults.json';
import { EMBED_DISABLED_CULTURES, FANTASY_CULTURES } from './fantasyCultures';
import { UNDERDARK_CULTURES } from './underdarkCultures';
import { FMG_SETTLEMENT_FORMS, type FmgSettlementForm } from './externalCity/fmgSettlementForm';

export const EMBED_SIZES = ['normal', 'wide', 'large'] as const;
export type EmbedSize = (typeof EMBED_SIZES)[number];
export interface EmbedOptions {
  culture?: string;
  /** A forced settlement form; absent = the FMG population band. */
  form?: FmgSettlementForm;
  size?: Exclude<EmbedSize, 'normal'>;
  landuse?: true;
}
/** The share of the importer's extent each size generates. */
export const EMBED_SIZE_CROP: Readonly<Record<EmbedSize, number>> = { normal: 0.4, wide: 0.7, large: 1 };

const known: ReadonlySet<string> = new Set(defaults.cultures.filter(id => !EMBED_DISABLED_CULTURES.has(id)));
export const isEmbedCulture = (id: unknown): id is string => typeof id === 'string' && known.has(id);

/** Only known values, defaults omitted. Undefined: not an options object. */
export function embedOptions(value: unknown): EmbedOptions | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { culture, form, size, landuse } = value as Record<string, unknown>;
  return {
    ...(isEmbedCulture(culture) ? { culture } : {}),
    ...(FMG_SETTLEMENT_FORMS.includes(form as FmgSettlementForm) ? { form: form as FmgSettlementForm } : {}),
    ...(size === 'wide' || size === 'large' ? { size } : {}),
    ...(landuse === true ? { landuse: true as const } : {}),
  };
}
export const embedCrop = (options: EmbedOptions | undefined): number => EMBED_SIZE_CROP[options?.size ?? 'normal'];

const payload = (source: string): Record<string, unknown> | undefined => {
  try {
    const data = JSON.parse(source);
    return data && typeof data === 'object' ? data : undefined;
  } catch {
    return undefined;
  }
};
export const payloadOptions = (source: string): EmbedOptions | undefined => embedOptions(payload(source)?.magnaUrbis);
/** The payload with `magnaUrbis` set to these options, or removed when they are all defaults. */
export function withPayloadOptions(source: string, options: EmbedOptions): string {
  const data = payload(source);
  if (!data) return source;
  if (Object.keys(options).length) data.magnaUrbis = options;
  else delete data.magnaUrbis;
  return JSON.stringify(data);
}
/** FMG's burg id in the payload. */
export const payloadBurg = (source: string): number | string | undefined => {
  const id = payload(source)?.i;
  return typeof id === 'number' || typeof id === 'string' ? id : undefined;
};

const storageKey = (seed: string) => 'magna-urbis:burg-options:' + seed;
export function storedOptions(seed: string): EmbedOptions | undefined {
  try {
    const value = localStorage.getItem(storageKey(seed));
    return value === null ? undefined : embedOptions(JSON.parse(value));
  } catch {
    return undefined; // Partitioned or blocked storage, or a damaged entry.
  }
}
export function storeOptions(seed: string, options: EmbedOptions): void {
  try {
    if (Object.keys(options).length) localStorage.setItem(storageKey(seed), JSON.stringify(options));
    else localStorage.removeItem(storageKey(seed));
  } catch {
    /* The host copy and the frame's hash still carry the choice. */
  }
}

/** The options in force: `chosen` is the frame's own `muOptions` (any JSON object, `{}` for the defaults). */
export function resolveEmbedOptions(source: string, seed: string, chosen: string | null): EmbedOptions {
  if (chosen !== null) {
    try {
      const own = embedOptions(JSON.parse(chosen));
      if (own) return own;
    } catch {
      /* A damaged fragment falls back to the stored choices. */
    }
  }
  return payloadOptions(source) ?? storedOptions(seed) ?? {};
}

/** The cultures a burg may take: fantasy (the Underdark ones included), then medieval and ancient, then modern and
 * futuristic (`era` of each id). */
export function embedCultureChoices(era: (id: string) => string | undefined): { fantasy: string[]; historical: string[]; modern: string[] } {
  const underground = new Set(UNDERDARK_CULTURES);
  const groups = { fantasy: [] as string[], historical: [] as string[], modern: [] as string[] };
  for (const id of known) (FANTASY_CULTURES.has(id) || underground.has(id) ? groups.fantasy : era(id) ? groups.modern : groups.historical).push(id);
  return groups;
}
const viewKey = (seed: string) => 'magna-urbis:burg-view:' + seed;
/** The view a burg's preview was last left in: its next opening shows it again. */
export type EmbedView = 'plan' | 'detail';
export function storedView(seed: string): EmbedView | undefined {
  try {
    const value = localStorage.getItem(viewKey(seed));
    return value === 'plan' || value === 'detail' ? value : undefined;
  } catch {
    return undefined;
  }
}
export function storeView(seed: string, view: EmbedView): void {
  try {
    localStorage.setItem(viewKey(seed), view);
  } catch {
    /* The frame's hash still carries it. */
  }
}