/** Runs a resumable packer to its end (the synchronous packers are their steps run at once: same output). */
export function runSteps<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
