import services from '../../../../rust/crates/core/src/urban/services.json';
import { contributorCultureBase } from '../../gen/contributorCultures';
import { defaultProgrammeContext } from '../../../../rust/bridge/urbanConfig';
import type { V2Settings } from '../contracts';
import type { ExternalCityHints } from './types';

const CASTLE_ROLES = ['defence.keep', 'defence.castle', 'defence.kasbah'];
const catalogue = services as unknown as { cultures: Record<string, string>; families: Record<string, { role: string }[]>; cultureServices?: Record<string, { role: string }[]> };

/** An explicit source castle is a required native building, not a legacy drawing option. */
export function applyExternalCastle(settings: V2Settings, hints: ExternalCityHints): void {
  const present = !!(hints.citadel || hints.urbanCastle);
  if (!present && hints.citadel !== false) return;
  const culture = contributorCultureBase(settings.options.culture);
  const entries = [...(catalogue.cultureServices?.[culture] ?? []), ...(catalogue.families[catalogue.cultures[culture]] ?? [])];
  const role = entries.find(entry => CASTLE_ROLES.includes(entry.role))?.role ?? 'defence.keep';
  const layout = settings.urban?.layout;
  settings.urban = {
    ...settings.urban,
    layout: {
      ...layout,
      ...(present ? { oldEnclosureCitadel: true, powerHighGround: !hints.urbanCastle } : { heightsCastle: 'none' }),
      programme: { ...defaultProgrammeContext(), ...layout?.programme, counts: { ...layout?.programme?.counts, ...Object.fromEntries(CASTLE_ROLES.map(candidate => [candidate, present && candidate === role ? 1 : 0])) }, ...(present ? { countMode: 'force' } : {}) },
    },
  };
}
