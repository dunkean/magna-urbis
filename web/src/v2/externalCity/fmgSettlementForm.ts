/** FMG burgs' settlement forms. FMG populations are mostly above Magna Urbis' village class (1,000), so small burgs came
 * out as dense town cores: FMG imports get their own bands, applied as V2 settings (`urban.layout.settlementForm`, the
 * Rust kind, and `options.sprawl`), never as a change of the shared demographic classes. */
import type { ExternalCityHints } from './types';
import type { SettlementVariant } from '../../../../rust/bridge/urbanConfig';

export const FMG_SETTLEMENT_FORMS = ['village', 'spread-town', 'town'] as const;
export type FmgSettlementForm = (typeof FMG_SETTLEMENT_FORMS)[number];
/** Below this an FMG burg is a village (Magna Urbis' own village class ends at 999). */
export const FMG_VILLAGE_BELOW = 1500;
/** Below this an FMG town is spread out. */
export const FMG_SPREAD_TOWN_BELOW = 4000;
/** Magna Urbis' city class. */
export const CITY_FROM = 20000;
/** A spread town's sprawl (0.5 compact … 2 loose; 1 = the culture's baseline). */
export const FMG_SPREAD_SPRAWL = 1.35;

/** The automatic form of an FMG burg of this population; `city` above the town class. Below 1,000 inhabitants Magna
 * Urbis' own grammar (hamlet, village, camp) is kept. */
export function fmgAutomaticForm(population = 2500): FmgSettlementForm | 'city' | undefined {
  if (population < 1000) return undefined;
  if (population < FMG_VILLAGE_BELOW) return 'village';
  if (population < FMG_SPREAD_TOWN_BELOW) return 'spread-town';
  return population < CITY_FROM ? 'town' : 'city';
}

export interface FmgFormSettings {
  /** The Rust kind id (`LayoutConfig.settlement_form`); absent = automatic. */
  kind?: 'street-village' | 'nucleated-village' | 'market-town' | 'walled-town' | SettlementVariant;
  sprawl?: number;
  /** Extra room the form needs around the town, on the iframe's cropped map. */
  room: number;
}

export function fmgGroupVariant(group: string | undefined, population: number, port?: boolean): SettlementVariant | undefined {
  if (population >= CITY_FROM) return;
  switch (group?.trim().toLowerCase()) {
    case 'fort':
      return 'garrison-fort';
    case 'monastery':
      return 'monastic-village';
    case 'caravanserai':
      return population < 150 ? 'caravanserai' : 'caravan-hamlet';
    case 'trading_post':
      return port ? 'landing-hamlet' : 'market-village';
  }
}

/** What a form asks of the generator. A village strings along its road where a road crosses a river (Rust
 * kinds.rs village_form: a ribbon past 350 inhabitants only at a bridge or pass), else gathers round its centre. A
 * forced town takes the town grammar below the city class; from 20,000 inhabitants every form stays automatic. */
export function fmgFormSettings(hints: Pick<ExternalCityHints, 'group' | 'population' | 'river' | 'roads' | 'network' | 'walls' | 'sprawl' | 'port'>, forced?: FmgSettlementForm): FmgFormSettings {
  const population = hints.population ?? 2500,
    automatic = fmgAutomaticForm(population),
    // From the city class the form stays automatic: a forced village or town is ignored.
    form = population < CITY_FROM ? (forced ?? automatic) : automatic;
  const town = (): FmgFormSettings['kind'] => (hints.walls ? 'walled-town' : 'market-town');
  const variant = forced ? undefined : fmgGroupVariant(hints.group, population, hints.port);
  if (variant) return { kind: variant, room: 1 };
  if (form === 'village') {
    const road = (hints.network?.roads?.length ?? 0) > 0 || (hints.roads ?? 0) >= 2;
    const bridge = road && !!hints.river && hints.river !== 'none';
    return bridge ? { kind: 'street-village', room: 1.5 } : { kind: 'nucleated-village', room: 1 };
  }
  if (form === 'spread-town') return { ...(forced && population < 1000 ? { kind: town() } : {}), sprawl: Math.max(hints.sprawl ?? 1, FMG_SPREAD_SPRAWL), room: 1 };
  if (form === 'town' && forced && population < 1000) return { kind: town(), room: 1 };
  return { room: 1 };
}
