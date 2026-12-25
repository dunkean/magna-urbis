/**
 * The private part of a map: what a note keeps out of what is shared. Pure rules, read by every way out of the page (share
 * code, recipe, exports). Only the project file carries all of it.
 */
import type { MapPin, V2Settings } from './contracts';

export const hasSecret = (pin: MapPin): boolean => !!pin.secret?.trim();
/** The red wax: something in this note to keep out of what is shared. */
export const isSealed = (pin: MapPin): boolean => hasSecret(pin) && !pin.unsealed;
/** The note as it may be shared: nothing when hidden, no trace of a sealed secret. */
export function sharedPin(pin: MapPin): MapPin | undefined {
  if (pin.hidden) return undefined;
  if (!isSealed(pin)) return pin;
  const { secret: _kept, unsealed: _seal, ...open } = pin;
  return open;
}
export const sharedPins = (pins: readonly MapPin[] = []): MapPin[] => pins.flatMap(pin => sharedPin(pin) ?? []);
/** True when these settings hold something for their author alone. */
export const hasPrivatePart = (settings: V2Settings): boolean => !!settings.pins?.some(pin => pin.hidden || isSealed(pin));

/** The settings that may leave the page: no secret, no hidden note, no tracing paper. The same object when there was none. */
export function sharedSettings(settings: V2Settings): V2Settings {
  if (!hasPrivatePart(settings) && !settings.tracing) return settings;
  const { tracing: _sheet, pins, ...rest } = settings,
    open = sharedPins(pins);
  return { ...rest, ...(open.length ? { pins: open } : {}) };
}

const TEXT_LIMIT = 20000;
const flag = (value: unknown): boolean => value === undefined || typeof value === 'boolean';
const text = (value: unknown): boolean => value === undefined || (typeof value === 'string' && value.length <= TEXT_LIMIT);

export const validNote = (pin: Record<string, unknown>): boolean => text(pin.note) && text(pin.secret) && flag(pin.unsealed) && flag(pin.hidden);
