export function quantile(values, q) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q,
    lo = Math.floor(i),
    hi = Math.ceil(i);
  return sorted[lo] + (i - lo) * (sorted[hi] - sorted[lo]);
}
export const median = values => quantile(values, 0.5);
export const max = values => quantile(values, 1);

function intervalUnion(intervals) {
  const sorted = intervals.filter(([start, end]) => end > start).sort(([a], [b]) => a - b);
  let total = 0,
    last = -Infinity;
  for (const [start, end] of sorted) {
    if (end > last) total += end - Math.max(start, last);
    last = Math.max(last, end);
  }
  return total;
}

export function compile(record, scope, owner) {
  if (!record.programs || (scope === 'style' && record.requested === undefined)) return null;
  const start = record.requested ?? 0;
  const cutoff = record.status === 'style-timeout' ? start + 120000 : (record.loading?.captured ?? record.captured ?? Infinity);
  const seen = record.compilePrograms ?? record.programs.slice(0, record.loadingPrograms ?? record.programs.length);
  const programs = seen.filter(p => (owner === 'all' || p.owner === owner) && p.link <= cutoff && (scope === 'all' || p.link >= start));
  const done = p => p.done !== undefined && p.done <= cutoff;
  const end = p => {
    if (done(p)) return p.done;
    if (p.lastIncomplete !== undefined) return Math.min(p.lastIncomplete, cutoff);
    // The early baseline recorder kept only the poll count. A frequently polled,
    // capped style is right-censored at the cap; an unused program may never be polled.
    if (record.status === 'style-timeout' && p.polls > 10) return Math.max(p.linkReturn, start + 120000);
    return Math.min(p.linkReturn, cutoff);
  };
  const shaders = new Map();
  for (const p of programs) for (const s of p.shaderCalls ?? []) shaders.set(s.id, Math.max(s.block, shaders.get(s.id) ?? 0));
  return {
    count: programs.length,
    kib: programs.reduce((sum, p) => sum + p.bytes, 0) / 1024,
    wall: intervalUnion(programs.map(p => [scope === 'style' ? Math.max(start, p.start) : p.start, end(p)])),
    slowest: max(programs.map(p => end(p) - p.link)) ?? 0,
    block: programs.reduce((sum, p) => sum + p.block + (p.shaderCalls ? 0 : p.shaderBlock), 0) + [...shaders.values()].reduce((sum, ms) => sum + ms, 0),
    pending: programs.filter(p => !done(p)).length,
    failed: programs.filter(p => done(p) && p.ok === false).length,
  };
}

export function readiness(record) {
  const { worldReady, startup } = record;
  const loading = record.loading ?? record.loadingProgress;
  if (!startup || !worldReady) return null;
  const requested = loading?.requested ?? record.requested;
  const at = milestone => (loading?.milestones[milestone] ?? NaN) - requested;
  return { hook: startup.hookReady, world: worldReady, request: requested, programs: at('programs-ready'), first: at('first-useful-frame'), visible: at('visible-complete'), exact: at('exact') };
}

export function displayStats(record, mode) {
  const frames = record.display?.[mode]?.frames;
  if (!frames?.length) return null;
  const cpu = frames.flatMap(f => f.cpu).filter(Number.isFinite),
    gpu = (record.gpu?.[mode] ?? []).filter(Number.isFinite);
  const intervals = frames.map(f => f.interval),
    raf = frames.map(f => f.raf);
  return {
    frames: cpu.length,
    samplesGpu: gpu.length,
    cpu: median(cpu),
    cpu90: quantile(cpu, 0.9),
    gpu: median(gpu),
    gpu90: quantile(gpu, 0.9),
    interval: median(intervals),
    interval90: quantile(intervals, 0.9),
    raf: median(raf),
    raf90: quantile(raf, 0.9),
    timerExtension: record.timerExtension,
  };
}

export function navigationStats(record) {
  const nav = record.navigation;
  if (!nav?.results?.length || !nav.frames?.length) return null;
  const group = prefix => nav.results.filter(step => step.name.startsWith(prefix)).map(step => step.settleMs);
  // An incomplete step is censored at 20 s. Keep it in the order statistics as 20 s and report the count.
  const settle = group => group.map(ms => ms ?? 20000);
  const inMs = settle(group('in')),
    panMs = settle(group('pan')),
    outMs = settle(group('out'));
  const gesture = nav.frames.filter(frame => frame.gesture);
  const intervals = gesture.map(frame => frame.interval);
  const firstFrame = gesture.find(frame => frame.phase === nav.results[0].name && frame.presented > 0);
  return {
    inMedian: median(inMs),
    inWorst: max(inMs),
    pan: median(panMs),
    outMedian: median(outMs),
    outWorst: max(outMs),
    standIn: (100 * nav.frames.filter(frame => !frame.ready || frame.otherTier > 0).length) / nav.frames.length,
    missingGround: (100 * nav.frames.filter(frame => !frame.ready).length) / nav.frames.length,
    p50: median(intervals),
    p90: quantile(intervals, 0.9),
    max: max(intervals),
    firstGesture: firstFrame ? firstFrame.time - nav.results[0].began : null,
    timeouts: nav.results.filter(step => step.settleMs === null).length,
    steps: Object.fromEntries(nav.results.map(step => [step.name, step.settleMs ?? 20000])),
  };
}
