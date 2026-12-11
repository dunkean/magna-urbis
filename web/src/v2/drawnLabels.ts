/** The last frame's label ids let the picker prioritize names actually drawn under the pointer. */
let drawn: Set<string> | undefined;

export function reportDrawnLabels(ids: Iterable<string | undefined>): void {
  const next = new Set<string>();
  for (const id of ids) if (id) next.add(id);
  drawn = next;
}
/** Undefined until a renderer has reported a frame. */
export function drawnLabelIds(): ReadonlySet<string> | undefined {
  return drawn;
}
