import { outputSampler, type AssembledPass, type GroundTargetFormat } from './assemble';

export interface ScratchSlot {
  format: GroundTargetFormat;
  index: number;
}

/** Storage can be reused only after the final reader, including readers in conditionally executed passes. */
export function scratchSlots(passes: readonly AssembledPass[]): ReadonlyMap<string, ScratchSlot> {
  const lastRead = new Map<string, number>();
  const slots = new Map<GroundTargetFormat, number[]>();
  const outputs = new Map<string, ScratchSlot>();
  for (const pass of passes) for (const { kind, output } of pass.reads) if (kind === 'tile') lastRead.set(output.name, pass.index);
  for (const pass of passes) {
    if (pass.kind !== 'tile') continue;
    for (const { name, format } of pass.outputs) {
      let ends = slots.get(format);
      if (!ends) slots.set(format, (ends = []));
      const available = ends.findIndex(end => end < pass.index);
      const index = available < 0 ? ends.length : available;
      ends[index] = lastRead.get(name) ?? pass.index;
      outputs.set(outputSampler(name), { format, index });
    }
  }
  return outputs;
}
