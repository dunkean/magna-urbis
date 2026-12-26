import { parseAzgaarBurg } from './externalCity/azgaar';
import { payloadOptions } from './cityEmbedOptions';
import type { ExternalCityHints } from './externalCity/types';

export * from './cityEmbedFrame';

/** The payload's forced culture and settlement form (`magnaUrbis`) replace the automatic picks; the toponym language stays the source's. */
export function cityEmbedHints(source: string): ExternalCityHints {
  const hints = parseAzgaarBurg(source);
  if (!hints) throw new Error('Invalid city payload.');
  const { culture, form } = payloadOptions(source) ?? {};
  return { ...hints, ...(culture && { culture }), ...(form && { form }) };
}
