const retainedFields = new WeakMap<Uint8Array, Uint8Array>();

/** Reconstruct the soft wall field of a retained binary cave overview, sampled at cell centres.
 * A symmetric tent estimates the wall normal. Preserve each cell's side of the wall so a narrow
 * gallery stays connected and an isolated chamber stays sealed. Physical soft fields take precedence. */
export function retainedCaveField(mask: Uint8Array, n: number): Uint8Array {
  const previous = retainedFields.get(mask);
  if (previous) return previous;
  const field = new Uint8Array(mask.length);
  const weights = [1, 4, 6, 4, 1];
  const horizontal = new Float32Array(mask.length);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) if (mask[y * n + Math.max(0, Math.min(n - 1, x + k))]) sum += weights[k + 2];
      horizontal[y * n + x] = sum;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += weights[k + 2] * horizontal[Math.max(0, Math.min(n - 1, y + k)) * n + x];
      const i = y * n + x;
      // Give even a one-cell spine or partition at least one quarter of a cell on either side.
      field[i] = mask[i] ? Math.max(170, Math.round((255 * sum) / 256)) : Math.min(85, Math.round((255 * sum) / 256));
    }
  retainedFields.set(mask, field);
  return field;
}
