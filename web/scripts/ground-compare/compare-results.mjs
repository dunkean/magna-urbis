import { displayStats, navigationStats, readiness } from './metrics.mjs';
import { qualificationRenderer } from './inputs.mjs';

export function usableRun(record) {
  return record.status === 'ok' && record.load?.loaded === false && record.ended && qualificationRenderer(record.renderer, record.backend) && !record.appLosses?.length;
}

/** Requested slots remain visible even if a setup error prevented their browser session. */
export function compareVerdict({ backend, styles, runs, trial, steps }, records) {
  const slots = new Map(),
    errors = [];
  const expected = new Set(styles.flatMap(style => Array.from({ length: runs }, (_, index) => (trial ? ['cold'] : ['cold', 'warm']).map(pass => `${style}/${index + 1}/${pass}`))).flat());
  for (const record of records) {
    const key = `${record.style}/${record.sample}/${record.pass}`;
    if (!expected.has(key) || record.backend !== backend) errors.push(`unexpected run ${record.backend}/${key}`);
    else if (slots.has(key)) errors.push(`duplicate run ${key}`);
    else slots.set(key, record);
  }
  if (new Set(records.map(record => record.renderer).filter(Boolean)).size > 1) errors.push('runs come from different graphics cards');
  const display = new Set();
  for (const key of expected) {
    const record = slots.get(key);
    if (!record) {
      errors.push(`missing run ${key}`);
      continue;
    }
    if (!usableRun(record)) {
      errors.push(`${key}: ${record.failure?.message ?? (record.status !== 'ok' ? record.status : record.appLosses?.length ? 'context lost' : record.load?.loaded ? 'loaded generation' : 'missing load, renderer or shutdown evidence')}`);
      continue;
    }
    const timings = readiness(record);
    if (record.timerExtension !== true) errors.push(`${key}: compositor GPU timer unavailable`);
    if (!timings || ![timings.hook, timings.world, timings.programs, timings.first, timings.visible, timings.exact].every(value => Number.isFinite(value) && value >= 0)) errors.push(`${key}: incomplete style milestones or exact-frame check`);
    if (record.pass === 'cold') {
      const observed = record.navigation?.results?.map(step => step.name);
      const navigation = navigationStats(record);
      if (JSON.stringify(observed) !== JSON.stringify(steps) || !navigation || navigation.timeouts || !Number.isFinite(navigation.p90) || !Number.isFinite(navigation.firstGesture)) errors.push(`${key}: incomplete navigation, missing first gesture or unsettled zoom/pan`);
    }
    if (
      !trial &&
      record.pass === 'cold' &&
      ['top', 'tilt', 'orbit'].every(mode => {
        const sample = displayStats(record, mode);
        return sample?.frames > 0 && sample.samplesGpu > 0 && Number.isFinite(sample.interval);
      })
    )
      display.add(record.style);
  }
  if (trial) errors.push('Trial is missing the warm runs and complete display measurements');
  else for (const style of styles) if (!display.has(style)) errors.push(`${style}: no complete cold top/tilt/orbit sample with GPU timing`);
  return { qualified: errors.length === 0, errors, expected: [...expected], observed: [...slots.keys()] };
}
