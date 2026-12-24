/**
 * The game master's part of a map: what a pin keeps from the players, and the country they have explored. Pure rules,
 * read by every way out of the page (share code, recipe, exports). Only the project file carries all of it.
 */
import type { Vec2 } from '../gen/types';
import type { MapPin, V2Settings } from './contracts';

/** One stroke of the fog's lifting: the ground within `radius` metres of `path`. */
export interface Reveal {
  path: Vec2[];
  radius: number;
  /** The game session it belongs to, from 1. */
  session: number;
  /** The party walked it: its last point is where the token stands. */
  party?: boolean;
}
export interface PlayersMap {
  /** Unexplored country is blank for the players. */
  fog?: boolean;
  /** The session being played, from 1. */
  session?: number;
  reveals?: Reveal[];
}

export const hasSecret = (pin: MapPin): boolean => !!pin.secret?.trim();
/** The red wax: something in this note the players must not read. */
export const isSealed = (pin: MapPin): boolean => hasSecret(pin) && !pin.unsealed;
/** The note as the players may know it: nothing when hidden, no trace of a sealed secret. */
export function playersPin(pin: MapPin): MapPin | undefined {
  if (pin.hidden) return undefined;
  if (!isSealed(pin)) return pin;
  const { secret: _kept, unsealed: _seal, ...open } = pin;
  return open;
}
export const playersPins = (pins: readonly MapPin[] = []): MapPin[] => pins.flatMap(pin => playersPin(pin) ?? []);
/** True when these settings hold something for the game master's eyes. */
export const hasMastersPart = (settings: V2Settings): boolean => !!settings.players || !!settings.pins?.some(pin => pin.hidden || isSealed(pin));
export const hasGameNotes = (settings: V2Settings): boolean => !!settings.pins?.length || !!settings.players?.fog;

/** The settings that may leave the page: no secret, no hidden note, no fog, no tracing paper. The same object when there was none. */
export function sharedSettings(settings: V2Settings): V2Settings {
  if (!hasMastersPart(settings) && !settings.tracing) return settings;
  const { players: _fog, tracing: _sheet, pins, ...rest } = settings,
    open = playersPins(pins);
  return { ...rest, ...(open.length ? { pins: open } : {}) };
}

const TEXT_LIMIT = 20000,
  REVEAL_LIMIT = 5000,
  PATH_LIMIT = 20000;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const point = (value: unknown): boolean => record(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
const flag = (value: unknown): boolean => value === undefined || typeof value === 'boolean';
const text = (value: unknown): boolean => value === undefined || (typeof value === 'string' && value.length <= TEXT_LIMIT);
const session = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 1000;

export const validNote = (pin: Record<string, unknown>): boolean => text(pin.note) && text(pin.secret) && flag(pin.unsealed) && flag(pin.hidden);
export function validPlayersMap(value: unknown): value is PlayersMap {
  if (!record(value) || !flag(value.fog) || (value.session !== undefined && !session(value.session))) return false;
  if (value.reveals === undefined) return true;
  return (
    Array.isArray(value.reveals) &&
    value.reveals.length <= REVEAL_LIMIT &&
    value.reveals.every(
      reveal => record(reveal) && Array.isArray(reveal.path) && reveal.path.length > 0 && reveal.path.length <= PATH_LIMIT && reveal.path.every(point) && Number.isFinite(reveal.radius) && Number(reveal.radius) > 0 && session(reveal.session) && flag(reveal.party),
    )
  );
}
/** The explored country in the frame of a cropped or extended map. */
export function shiftedPlayersMap(players: PlayersMap, shift: (point: Vec2) => Vec2): PlayersMap {
  return { ...players, ...(players.reveals ? { reveals: players.reveals.map(reveal => ({ ...reveal, path: reveal.path.map(shift) })) } : {}) };
}
