let drawn: Set<string> | undefined;
const listeners = new Set<() => void>();

export function reportDrawnLabels(ids: Iterable<string | undefined>): void {
  const next = new Set<string>();
  for (const id of ids) if (id) next.add(id);
  if (drawn && drawn.size === next.size && [...next].every(id => drawn!.has(id))) return;
  drawn = next;
  listeners.forEach(listener => listener());
}
/** Undefined until a renderer has reported a frame. */
export function drawnLabelIds(): ReadonlySet<string> | undefined {
  return drawn;
}

export function onDrawnLabelsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
