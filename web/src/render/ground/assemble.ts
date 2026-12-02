/**
 * Provenance: the GLSL modules port the Rust display kernel as it stood at commit f1f0bcaf
 * (rust/crates/terrain/src/material/**), deleted since. Their comments cite its files and functions by those names.
 *
 * Composes one fragment source per pass of a ground family from small GLSL modules: common API, only the input
 * sections the modules declare, accessors of the earlier outputs the pass reads, the modules in dependency order (each
 * once), then the pass main. Continuous parameters stay uniforms, so a style or season change re-binds and never
 * recompiles.
 *
 * A family is a pass graph:
 * - world passes draw once per bake context into world-space textures over the height rectangle (`metres` per texel,
 *   256..`maxSide` texels a side, nearest filtering, redrawn only when what they read changes); later passes read output N
 *   through sampler `uN` with `uNRect` (and `u<Pass>Rect`) = (x, y, width, 0), e.g. with texelFetch and a manual
 *   bilinear (modules/world.glsl);
 * - tile passes draw per tile; an intermediate tile pass writes its outputs `oN` into pooled scratch targets of the
 *   tile's size, read by later tile passes at the same pixel through sampler `uN` or the generated `tN()`;
 * - the last pass is a tile pass without outputs of its own: it writes the three ground planes (`encodeMaterial`).
 * A module or main may declare `oN` / `uN` / `uNRect` itself; the assembler then does not. Accessors are generated only
 * when the pass calls them.
 */
import COMMON from './glsl/common.glsl?raw';
import INPUTS from './glsl/inputs.glsl?raw';
import PLANES from './glsl/planes.glsl?raw';
import type { AnyGroundBakeContext, GroundInput, AnyGroundModule } from './module';
import type { MaterialRecipe } from '../style/spec';

/** Colour-renderable in core WebGL2 (no EXT_color_buffer_float): float fields are packed with packHalf2x16. */
export type GroundTargetFormat = 'rgba8' | 'rg32ui' | 'rgba32ui';

export interface GroundOutput {
  name: string;
  format: GroundTargetFormat;
}

/** Outputs `prefix0..count-1`, for subsequent passes to read by name. */
export const words = (prefix: string, count: number, format: GroundTargetFormat = 'rgba32ui'): GroundOutput[] => Array.from({ length: count }, (_, i) => ({ name: `${prefix}${i}`, format }));
export const outputNames = (outputs: readonly GroundOutput[]): string[] => outputs.map(output => output.name);

export interface GroundPass {
  name: string;
  kind: 'world' | 'tile';
  /** Modules the main calls directly; their `requires` are pulled in from the family registry. */
  modules: readonly string[];
  main: string;
  /** Written as `o<Name>` (layout locations in order; at most 4). Empty for the final pass, which writes the ground planes. */
  outputs?: readonly GroundOutput[];
  /** Outputs of earlier passes this pass samples. */
  reads?: readonly string[];
  /** World passes: texel size in metres and the texel budget of a side (large worlds get coarser texels). */
  metres?: number;
  maxSide?: number;
  /** Tile passes: true skips the draw for this tile; readers must guard reads of its outputs. */
  skip?(context: AnyGroundBakeContext, metresPerPixel: number): boolean;
}

export interface GroundFamily {
  name: string;
  /** The recipes this family bakes. ground/registry.ts takes the highest `priority` that matches (a fast path over its
   * general family), so `matches` of equal priority must be disjoint. */
  matches(recipe: MaterialRecipe): boolean;
  priority?: number;
  /** The context its modules, uniforms, textures and skip rules see, when it differs from the producer's (e.g. a recipe
   * mapped onto the shape shared modules read). Called once per context. */
  context?(context: AnyGroundBakeContext): AnyGroundBakeContext;
  /** Every module the passes may use, by name (moduleRegistry.ts). */
  registry: ReadonlyMap<string, AnyGroundModule>;
  /** Module swaps: a required name served by another module of the registry (a cheaper variant this family can use). */
  substitute?: Readonly<Record<string, string>>;
  passes: readonly GroundPass[];
}

interface PassRead {
  output: GroundOutput;
  kind: GroundPass['kind'];
}

export interface AssembledPass {
  family: string;
  pass: string;
  index: number;
  kind: GroundPass['kind'];
  final: boolean;
  outputs: readonly GroundOutput[];
  reads: readonly PassRead[];
  source: string;
  modules: readonly AnyGroundModule[];
  inputs: ReadonlySet<GroundInput>;
  samplers: readonly string[];
  /** Comments and whitespace removed, as glsl_check.mjs counts it. */
  strippedBytes: number;
}

export const MAX_PASS_OUTPUTS = 4;
const HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler2DArray;\nprecision highp usampler2D;\n';

/** Sections of inputs.glsl a declared grid also needs. */
const IMPLIED: Partial<Record<GroundInput, readonly string[]>> = { forest: ['bytes'], bank: ['bytes'], occupation: ['bytes'], landDetail: ['bytes'] };

const capital = (name: string): string => name[0].toUpperCase() + name.slice(1);
/** Sampler of a pass output. */
export const outputSampler = (name: string): string => `u${capital(name)}`;

export function stripGlsl(source: string): string {
  return source
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
}

export function glslBytes(source: string): number {
  return new TextEncoder().encode(stripGlsl(source)).byteLength;
}

/** Sampler uniforms the source declares, in order. */
export function glslSamplers(source: string): string[] {
  return samplersIn(stripGlsl(source));
}

function samplersIn(code: string): string[] {
  return [...code.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?[iu]?sampler\w+\s+(\w+)/g)].map(match => match[1]);
}

/** inputs.glsl split at its `// @input name` markers; the text before the first marker is the preamble. */
export function inputSections(text = INPUTS): { preamble: string; sections: Map<string, string> } {
  const parts = text.split(/^\/\/ @input (\w+)\s*$/m);
  const sections = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) sections.set(parts[i], parts[i + 1]);
  return { preamble: parts[0], sections };
}

const { preamble, sections } = inputSections();
const inputBySymbol = new Map<string, GroundInput>();
for (const [name, text] of sections) {
  if (name === 'bytes') continue;
  for (const match of stripGlsl(text).matchAll(/\buniform [^;]+? (\w+);|\b\w+ (\w+)\([^;{}]*\) \{/g)) {
    inputBySymbol.set(match[1] ?? match[2], name as GroundInput);
  }
}
const inputSymbol = new RegExp(`\\b(?:${[...inputBySymbol.keys()].join('|')})\\b`, 'g');

/** Dependencies before dependants, each module once; throws on an unknown name or a cycle. */
export function orderModules(roots: readonly string[], registry: ReadonlyMap<string, AnyGroundModule>, substitute: Readonly<Record<string, string>> = {}): AnyGroundModule[] {
  const ordered: AnyGroundModule[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (wanted: string, from: string): void => {
    const name = substitute[wanted] ?? wanted;
    const seen = state.get(name);
    if (seen === 'done') return;
    if (seen === 'visiting') throw new Error(`Ground module cycle through '${name}'`);
    const module = registry.get(name);
    if (!module) throw new Error(`Ground module '${name}' required by '${from}' is not registered`);
    state.set(name, 'visiting');
    for (const dependency of module.requires) visit(dependency, name);
    state.set(name, 'done');
    ordered.push(module);
  };
  for (const root of roots) visit(root, 'pass');
  return ordered;
}

const declares = (code: string, name: string): boolean => new RegExp(`\\b(?:uniform|out)\\b[^;{}]*\\b${name}\\s*;`).test(code);
const calls = (code: string, name: string): boolean => new RegExp(`\\b${name}\\s*\\(`).test(code);

/** Declarations and the called accessors of an earlier output: world outputs by world position (the reading module
 * filters), tile outputs at this pixel. `code` is the pass's stripped modules and main. */
function readAccessor(output: GroundOutput, kind: GroundPass['kind'], code: string): string {
  const name = capital(output.name),
    sampler = outputSampler(output.name),
    rect = `${sampler}Rect`,
    integer = output.format !== 'rgba8',
    texel = integer ? 'uvec4' : 'vec4';
  let text = declares(code, sampler) ? '' : `uniform highp ${integer ? 'usampler2D' : 'sampler2D'} ${sampler};\n`;
  if (kind === 'tile') return text + (calls(code, `t${name}`) ? `${texel} t${name}() {\n  return texelFetch(${sampler}, bakePixel(), 0);\n}\n` : '');
  if (!declares(code, rect)) text += `uniform vec4 ${rect};\n`;
  return text;
}

/** Outputs written by the passes before `index`, by name. */
function outputsBefore(family: GroundFamily, index: number): Map<string, PassRead> {
  const known = new Map<string, PassRead>();
  for (const pass of family.passes.slice(0, index)) for (const output of pass.outputs ?? []) known.set(output.name, { output, kind: pass.kind });
  return known;
}

export function assemblePass(family: GroundFamily, index: number): AssembledPass {
  const pass = family.passes[index];
  const final = index === family.passes.length - 1;
  const outputs = pass.outputs ?? [];
  if (final !== !outputs.length || (final && pass.kind !== 'tile')) throw new Error(`Ground pass ${family.name}/${pass.name}: only the last pass, a tile pass, writes the ground planes`);
  if (final && pass.skip) throw new Error(`Ground pass ${family.name}/${pass.name}: the ground planes must be written for every tile`);
  if (outputs.length > MAX_PASS_OUTPUTS) throw new Error(`Ground pass ${family.name}/${pass.name}: at most ${MAX_PASS_OUTPUTS} outputs`);
  const known = outputsBefore(family, index);
  const outputSet = new Set(known.keys());
  for (const output of outputs) {
    if (outputSet.has(output.name)) throw new Error(`Ground pass ${family.name}/${pass.name} writes '${output.name}' more than once`);
    outputSet.add(output.name);
  }
  const reads = (pass.reads ?? []).map(name => {
    const found = known.get(name);
    if (!found) throw new Error(`Ground pass ${family.name}/${pass.name} reads '${name}', which no earlier pass writes`);
    // A world pass has no tile pixel grid to share.
    if (pass.kind === 'world' && found.kind === 'tile') throw new Error(`World pass ${family.name}/${pass.name} cannot read tile output '${name}'`);
    return found;
  });
  const modules = orderModules(pass.modules, family.registry, family.substitute);
  const inputs = new Set<GroundInput>(modules.flatMap(module => module.inputs));
  const code = stripGlsl([...modules.map(module => module.glsl), pass.main].join('\n'));
  // Pass mains and transitive module code can use a grid accessor or its raw sampler directly.
  for (const match of code.matchAll(inputSymbol)) inputs.add(inputBySymbol.get(match[0])!);
  const wanted = new Set<string>([...inputs].flatMap(input => [input, ...(IMPLIED[input] ?? [])]));
  for (const name of wanted) if (!sections.has(name)) throw new Error(`No input section '${name}' in inputs.glsl`);
  const chosen = [...sections].filter(([name]) => wanted.has(name)).map(([, text]) => text);
  const needsPreamble = inputs.size > 0 || reads.some(read => read.kind === 'world');
  const declared = final ? PLANES : outputs.map((output, i) => (declares(code, `o${capital(output.name)}`) ? '' : `layout(location = ${i}) out ${output.format === 'rgba8' ? 'vec4' : 'uvec4'} o${capital(output.name)};\n`)).join('');
  const source = [HEADER, COMMON, declared, needsPreamble ? preamble : '', ...chosen, ...reads.map(read => readAccessor(read.output, read.kind, code)), ...modules.map(module => `// module ${module.name}\n${module.glsl}`), pass.main].join('\n');
  const stripped = stripGlsl(source);
  return { family: family.name, pass: pass.name, index, kind: pass.kind, final, outputs, reads, source, modules, inputs, samplers: samplersIn(stripped), strippedBytes: new TextEncoder().encode(stripped).byteLength };
}

export function assembleFamily(family: GroundFamily): AssembledPass[] {
  return family.passes.map((_, index) => assemblePass(family, index));
}

export function requiredGroundInputs(passes: readonly AssembledPass[]): ReadonlySet<GroundInput> {
  return new Set(passes.flatMap(pass => [...pass.inputs]));
}
