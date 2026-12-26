/** How many people a settlement holds when only its size is asked for. Apart from the classic generator, which the engines load only when they use it (classic.ts). */
import type { Rng } from './core/rng';
import type { Options, SizeName } from './options';

export const POP_RANGE: Record<SizeName, [number, number]> = {
  // Inside each demographic band (sizeForPop): a drawn population never lands in another class.
  hamlet: [40, 140],
  village: [320, 900],
  town: [2200, 5000],
  city: [20000, 30000],
  metropolis: [100000, 150000],
};

export function choosePopulation(size: SizeName, override: number, rng: Rng): number {
  if (override > 0) return override;
  const [a, b] = POP_RANGE[size];
  return Math.round(a * Math.pow(b / a, rng.float()));
}

export function mainPopulation(o: Options, root: Rng): number {
  return choosePopulation(o.size, o.population, root.fork('urban').fork('pop'));
}
