/**
 * Named ground parameters (docs/GROUND_STYLE_COMPOSITION_DESIGN.md §2.3): a module's colour and noise constants as plain
 * uniforms `u<Group>_<member>`, declared in TS next to the module. The defaults are the literals they replaced, so a style
 * without overrides bakes the same pixels; a style overrides members through `recipe.params[group][member]`, validated
 * when the style resolves (paramRegistry.ts). Plain uniforms keep each program's FXC cold compile where it was (lot 1
 * measurements in web/out/gpu-bake/p3/I-report.md); a parameter change re-binds and never recompiles.
 */
import type { GroundUniformValue } from './module';

type Rgb = readonly [number, number, number];

export type GroundParam =
  /** Display-referred sRGB 0..1 per channel, as the GLSL uses it (no linearisation). */
  | Readonly<{ kind: 'rgb'; value: Rgb }>
  /** World metres (a noise wavelength or a feature width): float, or vec2 for an anisotropic wavelength. */
  | Readonly<{ kind: 'metres'; value: number | readonly [number, number]; range: readonly [number, number] }>
  /** World metres per entry of a uniform array indexed by a loop counter (float[N]). */
  | Readonly<{ kind: 'metresList'; value: readonly number[]; range: readonly [number, number] }>
  /** Integer hash salt (uint): a different salt draws a different but statistically equal pattern. */
  | Readonly<{ kind: 'salt'; value: number }>
  /** Plain number in a range (a weight or a grade). */
  | Readonly<{ kind: 'scalar'; value: number; range: readonly [number, number] }>;

export const rgb = (r: number, g: number, b: number): GroundParam => ({ kind: 'rgb', value: [r, g, b] });
export const metres = (value: number | readonly [number, number], range: readonly [number, number] = [0.5, 20_000]): GroundParam => ({ kind: 'metres', value, range });
export const metresList = (value: readonly number[], range: readonly [number, number] = [0.5, 20_000]): GroundParam => ({ kind: 'metresList', value, range });
export const salt = (value: number): GroundParam => ({ kind: 'salt', value });
export const scalar = (value: number, range: readonly [number, number]): GroundParam => ({ kind: 'scalar', value, range });

/** A member override: the same shape as its default. */
export type GroundParamValue = number | readonly number[];
/** Overrides by group, then member: `{ paperMarks: { autumnRed: [0.7, 0.3, 0.2] } }`. */
export type GroundParamOverrides = Readonly<Record<string, Readonly<Record<string, GroundParamValue>>>>;

/** The recipe kinds whose families read a group (paper, paintedMap): an override elsewhere would do nothing. */
export type GroundParamKind = 'paper' | 'paintedMap';

export interface GroundParams<M extends Readonly<Record<string, GroundParam>> = Readonly<Record<string, GroundParam>>> {
  readonly group: string;
  readonly kind: GroundParamKind;
  readonly members: M;
  /** The uniform declarations, prepended to the owning module's GLSL. */
  readonly declarations: string;
  /** Uniform values with the recipe's overrides of this group applied (already validated). */
  uniforms(overrides?: GroundParamOverrides | null): Record<string, GroundUniformValue>;
}

const glslType = (param: GroundParam): string => {
  switch (param.kind) {
    case 'rgb':
      return 'vec3';
    case 'metres':
      return typeof param.value === 'number' ? 'float' : 'vec2';
    case 'metresList':
      return 'float';
    case 'salt':
      return 'uint';
    case 'scalar':
      return 'float';
  }
};

export const uniformName = (group: string, member: string): string => `u${group[0].toUpperCase()}${group.slice(1)}_${member}`;

export function defineParams<M extends Readonly<Record<string, GroundParam>>>(group: string, kind: GroundParamKind, members: M): GroundParams<M> {
  for (const [member, param] of Object.entries(members)) {
    const error = paramError(param, param.value);
    if (error) throw new Error(`Ground parameter ${group}.${member}: default ${error}`);
  }
  const declarations = Object.entries(members)
    .map(([member, param]) => `uniform ${glslType(param)} ${uniformName(group, member)}${param.kind === 'metresList' ? `[${param.value.length}]` : ''};`)
    .join('\n');
  return {
    group,
    kind,
    members,
    declarations: `${declarations}\n`,
    uniforms: overrides => {
      const own = overrides?.[group];
      return Object.fromEntries(Object.entries(members).map(([member, param]) => [uniformName(group, member), own && Object.hasOwn(own, member) ? own[member] : param.value]));
    },
  };
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const inRange = (v: number, [min, max]: readonly [number, number]) => v >= min && v <= max;

/** Why a value does not fit a parameter, or undefined. */
export function paramError(param: GroundParam, value: unknown): string | undefined {
  const list = Array.isArray(value) ? (value as unknown[]) : undefined;
  switch (param.kind) {
    case 'rgb':
      return list?.length === 3 && list.every(c => isNumber(c) && c >= 0 && c <= 1) ? undefined : 'must be [r, g, b], display sRGB channels in 0..1';
    case 'metres': {
      const length = typeof param.value === 'number' ? 1 : 2;
      const values = length === 1 ? [value] : list?.length === 2 ? list : undefined;
      return values?.every(v => isNumber(v) && inRange(v, param.range)) ? undefined : `must be ${length === 1 ? 'a number' : '[x, y]'} of metres in ${param.range[0]}..${param.range[1]}`;
    }
    case 'metresList':
      return list?.length === param.value.length && list.every(v => isNumber(v) && inRange(v, param.range)) ? undefined : `must be ${param.value.length} metre values in ${param.range[0]}..${param.range[1]}`;
    case 'salt':
      return isNumber(value) && Number.isInteger(value) && value >= 0 && value <= 0xffffffff ? undefined : 'must be an integer salt in 0..2^32-1';
    case 'scalar':
      return isNumber(value) && inRange(value, param.range) ? undefined : `must be a number in ${param.range[0]}..${param.range[1]}`;
  }
}
