import assert from 'node:assert/strict';
import test from 'node:test';
import { FELT_INTERACTIONS, feltGate } from './felt_gate.mjs';
import { CACHE_GESTURES, feltGestures } from './felt_gestures.mjs';

function traces() {
  const production = {
    fixtureHash: 'fixture',
    renderer: 'RTX 4090',
    chrome: '1',
    crop: { width: 1500 },
    profile: { viewport: { width: 1920, height: 1080 }, dpr: 1.5, cpuRate: 2 },
    interactions: FELT_INTERACTIONS.map(label => ({
      label,
      status: 'quiet',
      settledMs: 500,
      rAF: { frames: 30, over33: 1, longestMs: 42 },
      quietWindowLongestMs: 42,
      ...(CACHE_GESTURES.includes(label) && { sharpMs: 300, gesture: { sent: 30 }, input: { wheelPixels: 4000, dragXPx: 3500, strokes: 3 }, motion: { frames: 10, over33: 1 }, recovery: { frames: 60, over33: 1 } }),
    })),
  };
  const candidate = structuredClone(production);
  for (const row of candidate.interactions) {
    row.coverage = { samples: 30, standIn: 4, missingVectors: 1 };
    row.postSettle = { samples: 30, blank: 0, missingVectors: 0, held: 0 };
    row.state = { visibleComplete: true, frame: { presenter: 'composed' } };
    if (row.gesture) {
      row.motion.coverage = { ...row.coverage, blank: 0, blurry: 4 };
      row.recovery.coverage = { ...row.postSettle, standIn: 4, blurry: 4 };
    }
  }
  return { production, candidate, publicRow: label => production.interactions.find(row => row.label === label), localRow: label => candidate.interactions.find(row => row.label === label) };
}

test('accepts a measured session at the limits including a long generation frame', () => {
  const { production, candidate, localRow } = traces();
  localRow('Generate').quietWindowLongestMs = 700;
  const pan = localRow('Frame town');
  pan.settledMs = 700;
  pan.rAF.over33 = 3;
  pan.quietWindowLongestMs = 100;
  assert.equal(feltGate(production, candidate).pass, true);
});

test('rejects slow timing and bad motion and settled coverage', () => {
  const { production, candidate, localRow } = traces();
  const pan = localRow('Frame town');
  pan.settledMs = 701;
  pan.rAF.over33 = 4;
  pan.quietWindowLongestMs = 101;
  pan.coverage.standIn = 17;
  pan.coverage.missingVectors = 4;
  pan.postSettle.missingVectors = 1;
  const gate = feltGate(production, candidate);
  assert.equal(gate.pass, false);
  assert.equal(gate.rows.find(row => row.interaction === pan.label).failures.length, 6);
});

test('applies local budgets to unavailable public Painted map and fails other missing measurements', () => {
  const { production, candidate, localRow, publicRow } = traces();
  publicRow('Painted map').status = 'unavailable';
  localRow('Painted map').settledMs = 2000;
  assert.equal(feltGate(production, candidate).pass, true);
  localRow('Painted map').settledMs++;
  publicRow('Tilt orbit + zoom').status = 'no-visible-change';
  delete localRow('Zoom-out + sweep').postSettle;
  const gate = feltGate(production, candidate);
  assert.deepEqual(
    gate.rows.filter(row => row.verdict === 'FAIL').map(row => row.interaction),
    ['Zoom-out + sweep', 'Painted map', 'Tilt orbit + zoom'],
  );
});

test('requires a matching capture profile and candidate coverage', () => {
  const { production, candidate, localRow } = traces();
  candidate.profile.cpuRate = 1;
  delete localRow('Frame town').coverage;
  const gate = feltGate(production, candidate);
  assert.equal(gate.pass, false);
  assert.equal(gate.problems.length, 1);
  assert.deepEqual(gate.rows.find(row => row.interaction === 'Frame town').failures, ['candidate coverage unavailable']);
});

test('requires delivered fling travel and gates the two coverage windows independently', () => {
  const { production, candidate, localRow } = traces();
  const fling = localRow('Fling west');
  fling.input.dragXPx = 700;
  fling.sharpMs = 561;
  fling.motion.coverage.blank = 3;
  fling.recovery.coverage.blurry = 15;
  fling.recovery.coverage.missingVectors = 2;
  const gate = feltGate(production, candidate);
  assert.deepEqual(gate.rows.find(row => row.interaction === fling.label).failures, ['candidate input did not complete the gesture', 'time to sharp > 560 ms', 'gesture blank ground > 5.0%', 'first 2 s stand-in or blurry ground > 40.0%', 'first 2 s missing vectors > 5.0%']);
});

test('plans in-viewport flings of 2–3 widths in 300 ms and a wheel burst with immediate drag', () => {
  const crop = { x: 390, y: 95, width: 1530, height: 985 };
  const gestures = feltGestures(crop, { x: 900, y: 500 });
  for (const [label, events] of Object.entries(gestures)) {
    for (const {
      input: { x, y },
    } of events) {
      assert.ok(x > crop.x && x < crop.x + crop.width);
      assert.ok(y > crop.y && y < crop.y + crop.height);
    }
    if (!label.startsWith('Fling')) continue;
    const starts = events.filter(({ input }) => input.type === 'mousePressed');
    const ends = events.filter(({ input }) => input.type === 'mouseReleased');
    const travel = starts.reduce((total, point, index) => total + Math.abs(point.input.x - ends[index].input.x), 0);
    assert.equal(starts.length, 3);
    assert.equal(events.at(-1).ms, 300);
    assert.ok(travel >= 2 * crop.width && travel <= 3 * crop.width);
  }
  const sweep = gestures['Zoom-out + sweep'];
  const wheels = sweep.filter(({ input }) => input.type === 'mouseWheel');
  assert.equal(wheels.length, 11);
  assert.equal(wheels.at(-1).ms - wheels[0].ms, 350);
  assert.equal(sweep.find(({ input }) => input.type === 'mousePressed').ms - wheels.at(-1).ms, 8);
});
