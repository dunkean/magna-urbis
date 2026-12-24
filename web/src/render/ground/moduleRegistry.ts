/**
 * Every GroundModule exported under ground/modules/ (recursive: a family keeps its own modules in modules/<family>/),
 * by name. The modules were ported from the CPU ground kernel of rust/crates/terrain/src/material (removed in acea31a0):
 * their comments keep some of its names (ForestField, LandTile, WaterLook...). A module joins by existing; names are global, so a duplicate is an error, not a silent override.
 */
import type { AnyGroundModule } from './module';

const isModule = (value: unknown): value is AnyGroundModule => !!value && typeof value === 'object' && typeof (value as AnyGroundModule).name === 'string' && typeof (value as AnyGroundModule).glsl === 'string' && Array.isArray((value as AnyGroundModule).requires);

function discover(): Map<string, AnyGroundModule> {
  const found = new Map<string, AnyGroundModule>();
  for (const [file, exports] of Object.entries(import.meta.glob<Record<string, unknown>>('./modules/**/*.ts', { eager: true })))
    for (const value of Object.values(exports)) {
      if (!isModule(value)) continue;
      const held = found.get(value.name);
      if (held && held !== value) throw new Error(`Ground module '${value.name}' is defined twice (${file})`);
      found.set(value.name, value);
    }
  return found;
}

export const GROUND_MODULES: ReadonlyMap<string, AnyGroundModule> = discover();
