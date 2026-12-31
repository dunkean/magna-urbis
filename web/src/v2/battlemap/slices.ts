/** Yield to input and painting between chunks. The generator keeps its drawing order and random state. */
export async function finish<T>(steps: Generator<void, T>): Promise<T> {
  for (let until = performance.now() + 12; ;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() < until) continue;
    await new Promise(resolve => setTimeout(resolve, 0));
    until = performance.now() + 12;
  }
}
