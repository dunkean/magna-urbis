import type { Enclosure, Street } from '../../../rust/bridge/urban';
import { distToSeg, pointInRing } from '../gen/geo/poly';
import { curtainRing, gatesChanged, landGates, nearestOnRing, ringChanged, type WallShape, type WallGateDraft, type XY } from './wallShape';

const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/** Local approaches touching the opening. Large roads that end or turn away are counted on their own side. */
export function gateApproaches(streets: readonly Street[], ring: XY[], gate: XY): { inside: boolean; outside: boolean } {
  let inside = false;
  let outside = false;
  for (const street of streets) {
    if (street.role === 'wall-lane' || street.role === 'request') continue;
    for (let i = 1; i < street.path.length && !(inside && outside); i++) {
      const a = street.path[i - 1],
        b = street.path[i];
      if (distToSeg(gate, a, b) > 4) continue;
      for (const p of [a, b]) {
        if (nearestOnRing(ring, p).distance < 0.1) continue;
        if (pointInRing(ring, p)) inside = true;
        else outside = true;
      }
    }
  }
  return { inside, outside };
}

/** Ditch data indexes the physical gate array, while the sheet keeps the identity of the gate record. */
export function gateDitchCrossing(wall: Enclosure, at: XY) {
  const index = wall.gates.findIndex(point => distance(point, at) < 0.1);
  return wall.moat?.crossings?.find(crossing => crossing.gate === index);
}

/** Compare the requested draft with the first result from regeneration. These checks report adaptations afterward. */
export function wallResultIssues(source: WallShape, preview: WallShape, wall: Enclosure, streets: readonly Street[]) {
  const ring = curtainRing(wall.path),
    expectedGates = gatesChanged(source.gates, preview.gates),
    expectedPath = ringChanged(source.ring, preview.ring),
    unmatched = landGates(wall),
    adaptedPath = expectedPath && (ring.length < 3 || preview.ring.some(p => nearestOnRing(ring, p).distance > 2) || ring.some(p => nearestOnRing(preview.ring, p).distance > 2));
  const sameOpening = (a: WallGateDraft, b: WallGateDraft) => a.kind === b.kind && distance(a.at, b.at) < 8;
  let adaptedGates = 0;
  let approaches = 0;
  let crossings = 0;
  for (const gate of preview.gates) {
    const existing = unmatched.filter(other => sameOpening(gate, other)).sort((a, b) => distance(a.at, gate.at) - distance(b.at, gate.at))[0];
    if (!existing) {
      if (expectedGates || expectedPath) adaptedGates++;
      continue;
    }
    unmatched.splice(unmatched.indexOf(existing), 1);
    if (expectedGates && distance(existing.at, gate.at) > 1) adaptedGates++;
    if (!expectedPath && source.gates.some(other => other.id === gate.id && other.kind === gate.kind && distance(other.at, gate.at) < 0.5)) continue;
    const access = gateApproaches(streets, ring, existing.at);
    if (!access.inside || !access.outside) approaches++;
    // Not every curtain gate has ditch in front of it. Report only if a ditch run is nearby.
    const nearDitch = wall.moat?.runs?.some(run => run.inner.some(p => distance(p, existing.at) <= (wall.moat?.width_m ?? 16) + 10));
    if (nearDitch && !gateDitchCrossing(wall, existing.at)) crossings++;
  }
  if (expectedGates || expectedPath) adaptedGates += unmatched.length;
  return { adaptedPath, adaptedGates, approaches, crossings };
}
