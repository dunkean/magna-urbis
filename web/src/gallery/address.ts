/** The state of the gallery, which its address holds whole: a view is shared by copying it. */
import { ROOF_MODES, type RoofMode } from '../render/roofMode';
import { WEAR_DEGREES, type HouseWearChoice } from '../render/houseWear';
import { FIRST_SEEDS } from './seeds';

export const VIEWS = ['quarter', 'front', 'open'] as const;
export type View = (typeof VIEWS)[number];
/** The names people see: the engine's own are older. */
export const DETAILS = ['minimal', 'low', 'high', 'extra', 'ultra'] as const;
export type Detail = (typeof DETAILS)[number];
export const roofModeOf = (detail: Detail): RoofMode => ROOF_MODES[DETAILS.indexOf(detail)];

export const WEARS: readonly HouseWearChoice[] = ['auto', ...WEAR_DEGREES];

export interface GalleryState {
  type: string;
  /** The building asked for among those of its function (`?type=worship.pagoda`): the cultures that raise it show it first. */
  role?: string;
  query: string;
  detail: Detail;
  /** How worn the buildings are. */
  wear: HouseWearChoice;
  view: View;
  seeds: string;
  hide: boolean;
  /** The building shown large. */
  open?: { culture: string; seed: string };
  review: boolean;
}
export const DEFAULT_STATE: Readonly<GalleryState> = { type: 'dwelling.house', query: '', detail: 'high', wear: 'auto', view: 'quarter', seeds: FIRST_SEEDS, hide: false, review: false };

const among = <T extends string>(value: string | null, allowed: readonly T[], otherwise: T): T => (allowed.includes(value as T) ? (value as T) : otherwise);
const word = (value: string | null, otherwise: string): string => (value && /^[\w.:-]{1,80}$/.test(value) ? value : otherwise);
/** `typeShowing` gives the type of the list that shows a building. */
export function readAddress(search: string, types: ReadonlySet<string>, typeShowing: (role: string) => string, cultures: ReadonlySet<string>): GalleryState {
  const at = new URLSearchParams(search),
    [culture, seed] = (at.get('open') ?? '').split('~');
  const asked = at.get('type') ?? '',
    type = typeShowing(asked);
  return {
    type: types.has(type) ? type : DEFAULT_STATE.type,
    ...(types.has(type) && type !== asked ? { role: asked } : {}),
    query: (at.get('q') ?? '').slice(0, 80),
    detail: among(at.get('detail'), DETAILS, DEFAULT_STATE.detail),
    wear: among(at.get('wear'), WEARS, DEFAULT_STATE.wear),
    view: among(at.get('view'), VIEWS, DEFAULT_STATE.view),
    seeds: word(at.get('seeds'), DEFAULT_STATE.seeds),
    hide: at.get('hide') === '1',
    ...(cultures.has(culture) && word(seed ?? null, '') ? { open: { culture, seed } } : {}),
    review: at.get('review') === '1',
  };
}
/** The address of a state: only what differs from a first visit, and the parameters that are not ours (the language). */
export function writeAddress(state: GalleryState, search = ''): string {
  const at = new URLSearchParams(search),
    put = (name: string, value: string, first: string): void => (value === first ? at.delete(name) : at.set(name, value));
  put('type', state.role ?? state.type, DEFAULT_STATE.type);
  put('q', state.query, '');
  put('detail', state.detail, DEFAULT_STATE.detail);
  put('wear', state.wear, DEFAULT_STATE.wear);
  put('view', state.view, DEFAULT_STATE.view);
  put('seeds', state.seeds, DEFAULT_STATE.seeds);
  put('hide', state.hide ? '1' : '', '');
  put('open', state.open ? `${state.open.culture}~${state.open.seed}` : '', '');
  put('review', state.review ? '1' : '', '');
  const text = at.toString().replace(/%7E/g, '~');
  return text ? '?' + text : '';
}
