/** What the room planner reads from a design. Names, finishes and roofs are left
 * out: a change confined to them keeps the accepted plan and its 3D view. */
import { validateDesign } from './geometry';
import type { Design, Level, Part } from './types';

const partInput = ({ roof, pitch, turn, extra, roofGroup, coverMaterial, ...part }: Part) => part;
const levelInput = ({ wallMaterial, innerMaterial, coverMaterial, authored, parts, ...level }: Level) => ({ ...level, parts: parts.map(partInput) });

/** Compare designs whose floors already have their layouts. Validation gives both the same order and rounding. */
export function planInput(source: Design): string {
  const { name, condition, authored, generationNote, levels, ...design } = validateDesign(source);
  return JSON.stringify({ ...design, levels: levels.map(levelInput) });
}
