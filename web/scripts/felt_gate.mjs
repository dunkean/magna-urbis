import { CACHE_GESTURES } from './felt_gestures.mjs';

export const FELT_INTERACTIONS = ['Generate', 'Frame town', ...CACHE_GESTURES.slice(0, -1), 'Return to town', 'Painted map', 'Topographic', 'Parchment', 'Cadastre', 'Satellite', 'Winter', 'Tilt', '3D trees off', '3D trees on', CACHE_GESTURES.at(-1), 'Back to 2D'];

const topView = new Set(['Frame town', 'Return to town', 'Painted map', 'Topographic', 'Parchment', 'Cadastre', 'Satellite', 'Winter']);
const thresholds = {
  settleFactor: 1.2,
  settleSlackMs: 100,
  slowFrameFactor: 1.2,
  slowFrameSlack: 1,
  longestMs: 100,
  standInShare: 0.55,
  missingVectorShare: 0.1,
  paintedMs: 2000,
  paintedSlowFrames: 3,
  sharpSlackMs: 200,
  maximumSharpMs: 1800,
  gestureSlowFrameSlack: 2,
  motion: { blank: 0.05, standIn: 0.9, missingVectors: 0.25 },
  recovery: { blank: 0, standIn: 0.4, missingVectors: 0.05 },
};
const ms = n => (Number.isFinite(n) ? Math.round(n) : '—');
const pct = n => (Number.isFinite(n) ? (100 * n).toFixed(1) + '%' : '—');
const share = (coverage, kind) => (coverage?.samples > 0 && Number.isFinite(coverage[kind]) ? coverage[kind] / coverage.samples : undefined);
const quiet = row => row?.status === 'quiet' && Number.isFinite(row.settledMs) && row.rAF?.frames > 0 && Number.isFinite(row.rAF?.over33) && Number.isFinite(row.rAF?.longestMs);
const coverageKinds = ['blank', 'standIn', 'blurry', 'missingVectors'];
const coverageText = coverage => (coverage?.samples ? coverageKinds.map(kind => pct(share(coverage, kind))).join(' / ') : '—');
const slowFrames = (row, gesture) => (gesture ? row.motion?.over33 + row.recovery?.over33 : row.rAF.over33);

function gestureDelivered(label, row, width) {
  if (!row?.gesture || !row.input) return false;
  const { wheelPixels, dragXPx, strokes } = row.input;
  if (label.startsWith('Fling')) return strokes === 3 && dragXPx >= 2 * width;
  if (label === 'Zoom-out + sweep') return wheelPixels >= 800 && dragXPx >= width;
  if (label === 'Tilt orbit + zoom') return wheelPixels >= 2000 && strokes === 3 && dragXPx >= width * 0.55;
  return wheelPixels >= 2500;
}

function checkGestureCoverage(local, label, failures) {
  for (const [phase, window, limits] of [
    ['gesture', local.motion, thresholds.motion],
    ['first 2 s', local.recovery, thresholds.recovery],
  ]) {
    if (!window?.frames || !coverageKinds.every(kind => share(window.coverage, kind) !== undefined)) {
      failures.push(`${phase} coverage unavailable`);
      continue;
    }
    if (share(window.coverage, 'blank') > limits.blank) failures.push(`${phase} blank ground > ${pct(limits.blank)}`);
    if (label !== 'Tilt orbit + zoom' && Math.max(share(window.coverage, 'standIn'), share(window.coverage, 'blurry')) > limits.standIn) failures.push(`${phase} stand-in or blurry ground > ${pct(limits.standIn)}`);
    if (share(window.coverage, 'missingVectors') > limits.missingVectors) failures.push(`${phase} missing vectors > ${pct(limits.missingVectors)}`);
  }
}

// A stored production reference (docs/NAVIGATION_PERF_PROTOCOL.md) may predate a Chrome update: that is a warning, not a failure.
export function feltGate(production, candidate, { storedReference = false } = {}) {
  const problems = [],
    warnings = [];
  if (production.fixtureHash !== candidate.fixtureHash || !candidate.fixtureHash) problems.push('Fixture hashes differ or are absent');
  if (!candidate.profile || JSON.stringify(production.profile) !== JSON.stringify(candidate.profile)) problems.push('Capture profiles differ or are absent');
  if (production.renderer !== candidate.renderer) problems.push('Renderer differs');
  if (production.chrome !== candidate.chrome) (storedReference ? warnings : problems).push(`Chrome version differs (reference ${production.chrome}, candidate ${candidate.chrome})`);
  if (production.errors?.length || candidate.errors?.length) problems.push('A page reported JavaScript errors');
  const publicRows = new Map(production.interactions.map(row => [row.label, row]));
  const localRows = new Map(candidate.interactions.map(row => [row.label, row]));
  const rows = FELT_INTERACTIONS.map(label => {
    const ref = publicRows.get(label),
      local = localRows.get(label),
      failures = [];
    const painted = label === 'Painted map' && ref?.status === 'unavailable';
    const gesture = CACHE_GESTURES.includes(label);
    const measured = row => quiet(row) && (!gesture || (Number.isFinite(row.sharpMs) && Number.isFinite(slowFrames(row, true)) && row.recovery?.frames > 0));
    const comparable = measured(ref);
    if (!comparable && !painted) failures.push('production has no valid settle sample');
    if (gesture) {
      if (!gestureDelivered(label, ref, production.crop?.width)) failures.push('production input did not complete the gesture');
      if (!gestureDelivered(label, local, candidate.crop?.width)) failures.push('candidate input did not complete the gesture');
    }
    const limits = {
      settleMs: comparable ? thresholds.settleFactor * (gesture ? ref.sharpMs : ref.settledMs) + (gesture ? thresholds.sharpSlackMs : thresholds.settleSlackMs) : painted ? thresholds.paintedMs : undefined,
      over33: comparable ? Math.ceil(thresholds.slowFrameFactor * slowFrames(ref, gesture)) + (gesture ? thresholds.gestureSlowFrameSlack : thresholds.slowFrameSlack) : painted ? thresholds.paintedSlowFrames : undefined,
    };
    const standIn = share(local?.coverage, 'standIn'),
      missingVectors = share(local?.coverage, 'missingVectors');
    if (!measured(local)) failures.push(`candidate ${quiet(local) ? 'has incomplete gesture measurements' : (local?.status ?? 'has no sample')}`);
    else {
      const time = gesture ? local.sharpMs : local.settledMs;
      const cap = gesture ? Math.min(limits.settleMs ?? Infinity, thresholds.maximumSharpMs) : limits.settleMs;
      if (cap !== undefined && time > cap) failures.push(`${gesture ? 'time to sharp' : 'settle'} > ${ms(cap)} ms`);
      if (limits.over33 !== undefined && slowFrames(local, gesture) > limits.over33) failures.push(`more than ${limits.over33} slow frames`);
      if (label !== 'Generate' && (!Number.isFinite(local.quietWindowLongestMs) || Math.max(local.rAF.longestMs, local.quietWindowLongestMs) > thresholds.longestMs)) failures.push('missing cadence or frame > 100 ms');
      if (standIn === undefined || missingVectors === undefined) failures.push('candidate coverage unavailable');
      if (topView.has(label) && standIn > thresholds.standInShare) failures.push(`stand-in ground > ${pct(thresholds.standInShare)}`);
      if (topView.has(label) && missingVectors > thresholds.missingVectorShare) failures.push(`missing vectors > ${pct(thresholds.missingVectorShare)}`);
      if (gesture) checkGestureCoverage(local, label, failures);
      if (
        !local.postSettle?.samples ||
        local.postSettle.blank ||
        local.postSettle.missingVectors ||
        local.postSettle.held ||
        local.state?.frame?.presenter !== 'composed' ||
        !local.state?.visibleComplete ||
        local.state?.programError ||
        Object.keys(local.state?.compositor?.errors ?? {}).length
      )
        failures.push('missing or stale coverage after settle');
    }
    const timing = row => (measured(row) ? `${ms(gesture ? row.sharpMs : row.settledMs)} ms / ${slowFrames(row, gesture)} / ${ms(Math.max(row.rAF.longestMs, row.quietWindowLongestMs ?? 0))} ms` : (row?.status ?? '—'));
    return {
      interaction: label,
      production: timing(ref),
      candidate: timing(local),
      standIn: pct(standIn),
      missingVectors: pct(missingVectors),
      ...(gesture && { motion: coverageText(local?.motion?.coverage), recovery: coverageText(local?.recovery?.coverage) }),
      limits,
      verdict: failures.length ? 'FAIL' : 'PASS',
      failures,
    };
  });
  return { pass: !problems.length && rows.every(row => row.verdict === 'PASS'), thresholds, problems, warnings, rows };
}
