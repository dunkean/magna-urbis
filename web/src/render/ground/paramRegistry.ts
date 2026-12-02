/**
 * Every named ground parameter group by name, and the validation of a style's overrides against them. Data only (no
 * GLSL), so style resolution can import it.
 */
import { PAINTED_PIGMENT, PAINTED_STAMPS, PAINTED_STROKES, PAINTED_WASH } from './modules/painted/painted.params';
import { PAPER_MARKS, PAPER_ROCK, PAPER_SCALLOPS } from './modules/paper/paper.params';
import { paramError, type GroundParamKind, type GroundParamOverrides, type GroundParams } from './params';

export const GROUND_PARAMS: ReadonlyMap<string, GroundParams> = new Map([PAINTED_PIGMENT, PAINTED_WASH, PAINTED_STROKES, PAINTED_STAMPS, PAPER_MARKS, PAPER_SCALLOPS, PAPER_ROCK].map(params => [params.group, params]));

/** The problems of `overrides` for a style whose ground bakes a `kind` recipe: unknown group or member, a group that
 * recipe kind never reads, a wrong shape or a value out of range. Each names the style and the member. */
export function groundParamErrors(style: string, kind: string, overrides: GroundParamOverrides): string[] {
  const errors: string[] = [];
  for (const [group, members] of Object.entries(overrides)) {
    const params = GROUND_PARAMS.get(group);
    if (!params) {
      errors.push(`style '${style}': unknown ground parameter group '${group}' (known: ${[...GROUND_PARAMS.keys()].join(', ')})`);
      continue;
    }
    if (params.kind !== (kind as GroundParamKind)) errors.push(`style '${style}': ground parameter group '${group}' belongs to ${params.kind} grounds, this style bakes ${kind}`);
    for (const [member, value] of Object.entries(members)) {
      const param = Object.hasOwn(params.members, member) ? params.members[member] : undefined;
      const error = param ? paramError(param, value) : `is unknown (known: ${Object.keys(params.members).join(', ')})`;
      if (error) errors.push(`style '${style}': ground parameter ${group}.${member} ${error}`);
    }
  }
  return errors;
}

/** Throws on the first resolution of a style whose overrides do not fit (styles/<style>.ts `groundParams`). */
const checked = new WeakSet<GroundParamOverrides>();
export function validateGroundParams(style: string, kind: string, overrides: GroundParamOverrides): GroundParamOverrides {
  if (checked.has(overrides)) return overrides;
  const errors = groundParamErrors(style, kind, overrides);
  if (errors.length) throw new Error(`Invalid ground parameters in styles/${style}.ts:\n${errors.join('\n')}`);
  checked.add(overrides);
  return overrides;
}
