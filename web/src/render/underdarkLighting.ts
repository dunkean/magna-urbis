import { isUnderdarkBiome } from '../gen/biomes';
import { ambienceLook } from './style/ambience';

/** Display-only inhabited period: underground, day means lamps on; the cave never gets sunlight. */
export const underdarkLightsOn = (ambience: 'day' | 'night' = 'day'): boolean => ambienceLook(ambience).caveLamps;

/** Surface lamps follow night; underground lamps follow the inhabited period. */
export const settlementLightsOn = (ambience: 'day' | 'night' = 'day', underdark = false): boolean => (underdark ? underdarkLightsOn(ambience) : ambienceLook(ambience).moonlight);

/** Keep physical town sites stable when only the lamp uniforms change. */
export function underdarkLightingLook<T extends { underdark?: boolean; townGlow?: Float32Array; townSites?: Float32Array }>(source: T, ambience: 'day' | 'night' = 'day'): T & { townSites?: Float32Array } {
  return source.underdark ? { ...source, townSites: source.townSites ?? source.townGlow, townGlow: underdarkLightsOn(ambience) ? (source.townSites ?? source.townGlow) : undefined } : source;
}

/** The map and its 3D view share the same town lamps. */
export function underdarkSceneLook(biome: string | undefined, ambience: 'day' | 'night', towns: readonly { center: { x: number; y: number }; radius?: number }[] = []) {
  const underdark = isUnderdarkBiome(biome);
  return underdarkLightingLook({ underdark, townGlow: underdark ? Float32Array.from(towns.slice(0, 16).flatMap(s => [s.center.x, s.center.y, Math.max(120, (s.radius ?? 200) * 1.6)])) : undefined }, ambience);
}
