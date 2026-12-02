/**
 * The Paper family (paper.rs): parchment, engraving, illuminated, atlas, topographic, cadastre, watabou, blueprint, white,
 * minimal and the elevation sheets. Per tile: the ground (relief, ramp, grain, hatch, wood wash), the wood marks when the
 * footprint shows them (plain or scalloped, at most one of the two runs), then the cavern ink, the coast blend and the
 * planes. Intermediates hold f32 bits (rgba32ui) so the finish resumes Rust's arithmetic exactly.
 */
import type { GroundFamily, GroundOutput, GroundPass } from '../assemble';
import { PAPER_MARK_FOOTPRINT, PAPER_PASS_MAINS, paperSymbolMode, type PaperRecipeJson } from '../modules/paper/paper';
import type { GroundBakeContext } from '../module';
import { GROUND_MODULES } from '../moduleRegistry';

const word = (name: string): GroundOutput => ({ name, format: 'rgba32ui' });
const GROUND = [word('paper0'), word('paper1')];

// The finish reads a mark output only under the same rule (uPaperSymbols and the footprint), so a skipped pass's stale
// scratch is never used.
const marksOff =
  (mode: 1 | 2): GroundPass['skip'] =>
  (context, metres) =>
    context.recipe.kind !== 'paper' || paperSymbolMode(context as GroundBakeContext<PaperRecipeJson>) !== mode || metres >= PAPER_MARK_FOOTPRINT;

export const PAPER_FAMILY: GroundFamily = {
  name: 'paper',
  registry: GROUND_MODULES,
  matches: recipe => recipe.kind === 'paper',
  passes: [
    { name: 'paper-ground', kind: 'tile', modules: ['paperGround'], main: PAPER_PASS_MAINS.ground, outputs: GROUND },
    { name: 'paper-marks', kind: 'tile', modules: ['paperMarks'], main: PAPER_PASS_MAINS.marks, reads: ['paper0', 'paper1'], outputs: [word('paperMarks0')], skip: marksOff(1) },
    { name: 'paper-scallops', kind: 'tile', modules: ['paperScallops'], main: PAPER_PASS_MAINS.scallops, reads: ['paper0', 'paper1'], outputs: [word('paperScallops0')], skip: marksOff(2) },
    { name: 'paper-finish', kind: 'tile', modules: ['paperFinish'], main: PAPER_PASS_MAINS.finish, reads: ['paper0', 'paper1', 'paperMarks0', 'paperScallops0'] },
  ],
};
