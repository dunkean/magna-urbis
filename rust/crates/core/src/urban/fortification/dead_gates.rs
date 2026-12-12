//! Close gates that no longer carry access to the town or suburbs.

use crate::urban::{Layout, Point, Shape, Street, WallNote, geometry as g};
use super::gate_budget::DEAD_END;
use super::geometry::{Box2, add, curtain_body, dir, dist, pt, ribbon_half};
use super::reserve::{gate_masses, release_gate_reserve};
use super::wall_index::{StreetGrid, WallIndex, tol};

/// Last of the pipeline. A gate must lead somewhere, judged by the graph, not by the role of a street
/// ending on it (docs/WALLS_ROADS_AUDIT.md §5 (a)):
/// - a gate point no street crosses or reaches any more (the street was pruned, moved off the water,
///   trimmed) closes with its gatehouse;
/// - a gate whose outside leg reaches no regional road (a layout street or one of the request's
///   `roads`), no deck, no other gate and no built block it fronts, and runs under `DEAD_END` m beyond
///   the wall and its ditch, closes too: its outer stub goes and the inner street ends at the wall. A
///   leg fronting a block is a suburb street: its gate stays, so no built piece loses its access this
///   late; a gate opened to join a piece to the network (`GateOrigin::Connect`) stays for the same
///   reason.
///
/// Water gates, water fronts and regional roads entering from the network stay. Every close is
/// recorded on the gate (`gates::closed`).
///
/// A closed gate leaves no trace (a curtain is cut only by gates): its gatehouse masses leave the
/// reserve (`release_gate_reserve`) and the slot its street cut through the curtain body is the
/// curtain's again.
/// A gate kept on less than this length (m) of street outside that leads no further is a stub of the
/// audit (W3): it is kept for the lots along it, and noted.
const SUBURB: f64 = 150.0;

pub(in super::super) fn drop_dead_gates(layout: &mut Layout, roads: &[Street]) {
    close_dead_gates(layout, roads, true, true);
}

/// `drop_dead_gates`. Without `surgery` the streets are left as they are (the derivation holds them at
/// the wall afterwards, `derive::derive_wall_works`). Without `close` nothing changes: the pass only
/// reads, per circuit, the gates that stand on a leg the audit calls a stub (W3), with the reason they
/// are kept. Returns whether a gate closed, and those notes.
pub(super) fn close_dead_gates(layout: &mut Layout, roads: &[Street], surgery: bool, close: bool) -> (bool, Vec<(usize, WallNote)>) {
    let mut notes: Vec<(usize, WallNote)> = vec![];
    // A bridge cut off at a wall leads nowhere: it goes first, so its gate is judged without it.
    // The curtains do not move here: one index for the whole pass.
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    if close {
        super::crossings::drop_cut_off(&mut layout.streets, &walls);
    }
    let old_masses = gate_masses(layout);
    // Street segments on a grid, for the walks outside the gates.
    let grid = StreetGrid::new(&layout.streets);
    let touching = |p: Point, reach: f64| -> Vec<(usize, usize)> {
        let mut out: Vec<(usize, usize)> = grid.at(p).iter().filter(|s| g::distance(p, s.a, s.b).0 < reach).map(|s| (s.street, s.k)).collect();
        out.sort_unstable();
        out.dedup();
        out
    };
    let network = |s: &Street| matches!(s.role.as_str(), "regional" | "outbound" | "bridge" | "ford" | "causeway");
    let request = StreetGrid::new(roads);
    let on_road = |p: Point| request.around(p, 1.0).any(|sg| g::distance(p, sg.a, sg.b).0 < 1.0);
    // Built land: a road outside a gate that serves a block leads to a suburb (and its stub keeps the access).
    const SERVES: f64 = 12.0;
    let built: Vec<(Box2, &Shape)> = layout
        .blocks
        .iter()
        .filter(|b| matches!(b.kind.as_str(), "block" | "place" | "compound"))
        .map(|b| (g::bbox(&b.shape), &b.shape))
        .collect();
    // Segments to drop, and crossing segments to stop at the wall (street, segment, new end).
    let mut dropped: std::collections::HashSet<(usize, usize)> = Default::default();
    let mut stops: Vec<(usize, usize, Point, bool)> = vec![];
    // The stretch of each stopped crossing past its new end (enclosure, from, to, width): its ribbon
    // on the curtain body returns to the reserve.
    let mut slots: Vec<(usize, Point, Point, f64)> = vec![];
    let mut closed = false;
    // The circuits: a road that reaches a gate from inside another one (the inner gate of an attached
    // pair) does not enter from the network.
    let rings: Vec<Option<Shape>> = layout
        .enclosures
        .iter()
        .map(|e| (e.path.len() >= 4).then(|| g::normalized(Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] })))
        .collect();
    for c in &walls.curtains {
        let ei = c.enclosure;
        let e = &mut layout.enclosures[ei];
        let streets = &layout.streets;
        let inside = |p: Point| c.contains(p);
        let half = c.body_half;
        // Blocks outside this circuit (the town's own blocks inside do not make a gate lead anywhere).
        let outside: Vec<&(Box2, &Shape)> = built.iter().filter(|(_, s)| !inside(g::interior_point(s))).collect();
        let serves = |a: Point, b: Point| {
        let samples = [a, pt((a.x + b.x) * 0.5, (a.y + b.y) * 0.5), b];
        outside.iter().any(|(bb, s)| {
            a.x.min(b.x) - SERVES <= bb.2 && a.x.max(b.x) + SERVES >= bb.0 && a.y.min(b.y) - SERVES <= bb.3 && a.y.max(b.y) + SERVES >= bb.1
                && samples.iter().any(|&p| {
                    g::contains(s, p) || (0..s.outer.len()).any(|i| g::distance(p, s.outer[i], s.outer[(i + 1) % s.outer.len()]).0 < SERVES)
                })
        })
        };
        let crossings = walls.crossings(c, streets);
        let water: Vec<usize> = e.gatehouses.iter().filter(|gh| matches!(gh.kind.as_str(), "water" | "shore")).map(|gh| gh.gate).collect();
        let ends: Vec<Point> = e.gatehouses.iter().filter(|gh| matches!(gh.kind.as_str(), "water" | "shore")).flat_map(|gh| gh.passage).collect();
        // The length of street a ditch takes before the road is outside the works.
        let band = e.moat.as_ref().filter(|m| !m.runs.is_empty()).map_or(0.0, |m| 2.0 * m.width_m);
        // A connection gate stays while a street passes it: the only way into its piece.
        let joins = |q: Point| super::gates::record_at(e, q).is_some_and(|r| r.origin == crate::urban::GateOrigin::Connect)
            && streets.iter().any(|s| s.path.windows(2).any(|w| g::distance(q, w[0], w[1]).0 < tol::GATE_LINE));
        let entering = |q: Point| {
            // A regional road ending on the curtain enters there (its outer part is the regional network);
            // any other street ending at the wall is a stub and opens nothing.
            let neighbour = |p: Point| rings.iter().enumerate().any(|(j, r)| j != ei && r.as_ref().is_some_and(|r| g::contains(r, p)));
            streets.iter().filter(|s| s.role == "regional" && s.path.len() >= 2).any(|s| {
                let n = s.path.len();
                [(s.path[0], s.path[1], s.widths.first()), (s.path[n - 1], s.path[n - 2], s.widths.last())]
                    .iter()
                    .any(|&(p, body, w)| dist(p, q) < w.copied().unwrap_or(4.0) * 0.5 + 2.0 && !neighbour(body))
            })
        };
        // The street length outside a gate, when it is all the gate leads to (the audit's stub, W3): no
        // regional road, no way back in through another gate, under `SUBURB` m.
        let stub = |q: Point| -> Option<f64> {
            let start: Vec<(usize, usize)> = touching(q, tol::GATE_REACH).into_iter().filter(|&(si, k)| inside(streets[si].path[k]) != inside(streets[si].path[k + 1])).collect();
            if start.is_empty() || start.iter().any(|&(si, _)| streets[si].role == "regional") {
                return None;
            }
            let mut walked: std::collections::HashSet<(usize, usize)> = start.iter().copied().collect();
            let (mut all, mut stack): (f64, Vec<Point>) = (0.0, vec![]);
            for &(si, k) in &start {
                let (a, b) = (streets[si].path[k], streets[si].path[k + 1]);
                let o = if inside(a) { b } else { a };
                if on_road(o) {
                    return None;
                }
                all += dist(q, o);
                stack.push(o);
            }
            while let Some(p) = stack.pop() {
                for (si, k) in touching(p, 1.0) {
                    if !walked.insert((si, k)) {
                        continue;
                    }
                    let (a, b) = (streets[si].path[k], streets[si].path[k + 1]);
                    // Back in through another gate, it leads on; through the gate it left by, the street
                    // only bulges out of it.
                    if inside(a) || inside(b) {
                        if inside(a) != inside(b) && e.gates.iter().any(|&o| dist(o, q) > 1.0 && g::distance(o, a, b).0 < tol::GATE_REACH) {
                            return None;
                        }
                        continue;
                    }
                    if streets[si].role == "regional" || on_road(a) || on_road(b) {
                        return None;
                    }
                    all += dist(a, b);
                    if all >= SUBURB {
                        return None;
                    }
                    stack.extend([a, b].into_iter().filter(|&o| dist(o, p) > 0.5));
                }
            }
            Some(all)
        };
        let mut remap = vec![None; e.gates.len()];
        let mut gates = vec![];
        let mut closings: Vec<(Point, String)> = vec![];
        for (i, &q) in e.gates.iter().enumerate() {
            let kept = if !close || water.contains(&i) || ends.iter().any(|&p| dist(p, q) < 1.0) || entering(q) || joins(q) {
                true
            } else if !crossings.iter().any(|&x| dist(x, q) < tol::GATE_REACH) {
                closings.push((q, "no street crosses the curtain at the gate".into()));
                false
            } else {
                // Walk the streets outside from the gate: does the road lead somewhere?
                let start: Vec<(usize, usize)> = touching(q, tol::GATE_REACH)
                    .into_iter()
                    .filter(|&(si, k)| inside(streets[si].path[k]) != inside(streets[si].path[k + 1]))
                    .collect();
                let mut seen: std::collections::HashSet<(usize, usize)> = start.iter().copied().collect();
                let mut stack: Vec<Point> = vec![];
                let (mut total, mut alive) = (0.0, start.is_empty() || start.iter().any(|&(si, _)| network(&streets[si])));
                for &(si, k) in &start {
                    let (a, b) = (streets[si].path[k], streets[si].path[k + 1]);
                    let o = if inside(a) { b } else { a };
                    total += dist(q, o);
                    alive |= serves(q, o) || on_road(o);
                    stack.push(o);
                }
                while !alive {
                    let Some(p) = stack.pop() else { break };
                    for (si, k) in touching(p, 1.0) {
                        if !seen.insert((si, k)) {
                            continue;
                        }
                        let (a, b) = (streets[si].path[k], streets[si].path[k + 1]);
                        // Back into the town through another gate, onto the regional network: it leads somewhere.
                        if network(&streets[si]) || inside(a) || inside(b) || serves(a, b) || on_road(a) || on_road(b) {
                            alive = true;
                            break;
                        }
                        total += dist(a, b);
                        stack.extend([a, b].into_iter().filter(|&o| dist(o, p) > 0.5));
                    }
                    alive |= total > DEAD_END + band;
                }
                if !alive {
                    closings.push((q, format!("leads nowhere: {:.0} m of street outside, no regional road, deck, other gate or frontage", total)));
                    for &(si, k) in &seen {
                        let s = &streets[si];
                        let (a, b) = (s.path[k], s.path[k + 1]);
                        if inside(a) == inside(b) {
                            dropped.insert((si, k));
                            continue;
                        }
                        // The crossing segment stops at the wall, inside.
                        let (inner, outer) = if inside(a) { (a, b) } else { (b, a) };
                        let Some(x) = e.path.windows(2).find_map(|c| g::segment_hit(inner, outer, c[0], c[1]).map(|h| h.1)) else {
                            dropped.insert((si, k));
                            continue;
                        };
                        let w = s.widths.get(k).copied().unwrap_or(4.0);
                        let back = (half + w * 0.5 + 0.5).min(dist(inner, x));
                        let end = add(x, dir(x, inner), back);
                        stops.push((si, k, end, inside(a)));
                        slots.push((ei, end, outer, w));
                    }
                }
                alive
            };
            if let Some(all) = Some(q).filter(|_| !close && !water.contains(&i)).and_then(&stub) {
                let reason = if joins(q) {
                    format!("a connection gate (W6): the built piece outside, {all:.0} m of street, has no other way to the network")
                } else if touching(q, tol::GATE_REACH).into_iter().any(|(si, _)| network(&streets[si])) {
                    format!("the gate opens on a deck or an outbound road, {all:.0} m of it in the layout")
                } else {
                    format!("the gate serves {all:.0} m of suburb street that leads no further: the lots along it have no other access")
                };
                notes.push((ei, WallNote { rule: "W3".into(), at: q, reason }));
            }
            if kept {
                remap[i] = Some(gates.len());
                gates.push(q);
            }
        }
        for (q, reason) in closings {
            super::gates::closed(e, q, "drop_dead_gates", &reason);
        }
        if gates.len() == e.gates.len() {
            continue;
        }
        closed = true;
        e.gatehouses = std::mem::take(&mut e.gatehouses)
            .into_iter()
            .filter_map(|mut gh| {
                gh.gate = remap.get(gh.gate).copied().flatten()?;
                Some(gh)
            })
            .collect();
        e.inner_gates = e.inner_gates.iter().filter_map(|&i| remap.get(i).copied().flatten()).collect();
        e.gates = gates;
    }
    if closed {
        release_gate_reserve(layout, old_masses);
    }
    for (ei, a, b, w) in slots.into_iter().filter(|_| surgery) {
        let e = &mut layout.enclosures[ei];
        let body = curtain_body(&e.path, e.curtain_width_m, ribbon_half(&e.kind));
        let back: Vec<Shape> = g::ribbon(&[a, b], &[w + 1.0, w + 1.0])
            .iter()
            .flat_map(|r| body.iter().flat_map(|c| g::intersection(r, c)))
            .filter(|s| g::area(s) > 0.5)
            .collect();
        e.reserve.extend(back);
    }
    if !surgery || dropped.is_empty() && stops.is_empty() {
        return (closed, notes);
    }
    // Rebuild the streets without the dropped segments, the crossings stopped at the wall.
    let mut out: Vec<Street> = Vec::with_capacity(layout.streets.len());
    for (si, s) in std::mem::take(&mut layout.streets).into_iter().enumerate() {
        let touched = (0..s.path.len().saturating_sub(1)).any(|k| dropped.contains(&(si, k)) || stops.iter().any(|t| t.0 == si && t.1 == k));
        if !touched {
            out.push(s);
            continue;
        }
        let w = |k: usize| s.widths.get(k).or(s.widths.last()).copied().unwrap_or(4.0);
        let (mut path, mut widths): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
        let flush = |path: &mut Vec<Point>, widths: &mut Vec<f64>, out: &mut Vec<Street>| {
            if path.len() >= 2 {
                out.push(Street { path: std::mem::take(path), widths: std::mem::take(widths), rank: s.rank, role: s.role.clone() });
            } else {
                path.clear();
                widths.clear();
            }
        };
        for k in 0..s.path.len() - 1 {
            if dropped.contains(&(si, k)) {
                flush(&mut path, &mut widths, &mut out);
                continue;
            }
            if let Some(&(_, _, end, inner_first)) = stops.iter().find(|t| t.0 == si && t.1 == k) {
                // The inner part of the crossing segment keeps its run, up to the wall; the stretch past it goes.
                let (a, b) = (s.path[k], s.path[k + 1]);
                if inner_first {
                    if path.is_empty() {
                        path.push(a);
                        widths.push(w(k));
                    }
                    path.push(end);
                    widths.push(w(k));
                    flush(&mut path, &mut widths, &mut out);
                } else {
                    flush(&mut path, &mut widths, &mut out);
                    path.extend([end, b]);
                    widths.extend([w(k), w(k + 1)]);
                }
                continue;
            }
            if path.is_empty() {
                path.push(s.path[k]);
                widths.push(w(k));
            }
            path.push(s.path[k + 1]);
            widths.push(w(k + 1));
        }
        flush(&mut path, &mut widths, &mut out);
    }
    layout.streets = out;
    (closed, notes)
}
