//! Close gates that no longer carry access to the town or suburbs.

use std::collections::{BTreeMap, HashSet};

use crate::urban::{GateOrigin, GateState, Layout, Point, Shape, Street, Surface, WallNote, geometry as g};
use crate::urban::types::GatePurpose;
use super::gate_budget::DEAD_END;
use super::geometry::{Box2, dist, pt};
use super::reserve::{gate_masses, release_gate_reserve};
use super::wall_index::{Curtain, Seg, StreetGrid, WallIndex, tol};

/// A gate kept on less than this length (m) of street outside that leads no further is a stub of the
/// audit (W3): it is kept for the lots along it, and noted.
const SUBURB: f64 = 150.0;
const FRONTAGE: f64 = 12.0;

#[path = "dead_gates_suburb.rs"]
mod suburb;
pub(in crate::urban) use suburb::include_frontages;

pub(super) fn share_suburb_access(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) {
    suburb::share(layout, roads, surface);
}

fn point_on(s: Seg, t: f64) -> Point {
    if t == 0.0 { return s.a; }
    if t == 1.0 { return s.b; }
    pt(s.a.x + t * (s.b.x - s.a.x), s.a.y + t * (s.b.y - s.a.y))
}

/// The part of a street segment on one side of the curtain, including re-entrances.
fn spans(c: &Curtain, s: Seg, inside: bool) -> impl Iterator<Item = (f64, f64)> {
    let mut breaks = vec![0.0, 1.0];
    breaks.extend(c.near(tol::CROSSING_CELL).crossed(s.a, s.b).into_iter().filter_map(|k| {
        g::segment_hit(s.a, s.b, c.path[k], c.path[k + 1]).map(|(t, _)| t.min(1.0))
    }));
    breaks.sort_unstable_by(f64::total_cmp);
    breaks.dedup_by(|a, b| (*a - *b).abs() < 1e-8);
    let spans: Vec<_> = breaks.windows(2)
        .filter(|t| c.contains(point_on(s, (t[0] + t[1]) * 0.5)) == inside)
        .map(|t| (t[0], t[1]))
        .collect();
    spans.into_iter()
}

fn deck(s: &Street) -> bool {
    matches!(s.role.as_str(), "bridge" | "causeway" | "ford" | "boardwalk")
}

fn road(s: &Street) -> bool {
    matches!(s.role.as_str(), "regional" | "outbound")
}

fn waterfront(s: &Street) -> bool {
    matches!(s.role.as_str(), "quay" | "pier" | "landing" | "mole")
}

type CutSpans = BTreeMap<(usize, usize), Vec<(f64, f64)>>;

struct ConnectionNetwork<'a> {
    grid: StreetGrid,
    streets: &'a [Street],
    roads: StreetGrid,
    landings: Vec<Point>,
}

/// Walk the side the gate serves. Only connected segments beyond the curtain can supply a
/// destination. A bridge is reached at a landing, and the request contributes land roads.
fn connection_leg(
    net: &ConnectionNetwork<'_>,
    c: &Curtain,
    q: Point,
    inside: bool,
    reach: f64,
    frontage: &[(Box2, &Shape)],
    other_gates: &[Point],
) -> (bool, CutSpans) {
    let mut seen = HashSet::new();
    let mut stack = Vec::new();
    let mut append = |p: Point, reach: f64, stack: &mut Vec<_>| {
        for &s in net.grid.around(p, reach) {
            if deck(&net.streets[s.street]) || net.streets[s.street].role == "wall-lane"
                || g::distance(p, s.a, s.b).0 >= reach
            {
                continue;
            }
            for (i, (lo, hi)) in spans(c, s, inside).enumerate() {
                if g::distance(p, point_on(s, lo), point_on(s, hi)).0 < reach && seen.insert((s.street, s.k, i)) {
                    stack.push((s, lo, hi));
                }
            }
        }
    };
    append(q, reach, &mut stack);
    let mut cut: CutSpans = BTreeMap::new();
    while let Some((s, lo, hi)) = stack.pop() {
        let a = point_on(s, lo);
        let b = point_on(s, hi);
        let close = |p: Point, r: f64| g::distance(p, a, b).0 < r;
        if road(&net.streets[s.street]) || waterfront(&net.streets[s.street])
            || net.landings.iter().any(|&p| close(p, tol::VERTEX_JOIN) && c.contains(p) == inside)
            || other_gates.iter().any(|&p| close(p, tol::GATE_LINE))
            || [a, b].into_iter().any(|p| net.roads.at(p).iter().any(|sg| g::distance(p, sg.a, sg.b).0 < tol::VERTEX_JOIN))
            || frontage.iter().any(|(bb, shape)| {
                a.x.min(b.x) - FRONTAGE <= bb.2 && a.x.max(b.x) + FRONTAGE >= bb.0
                    && a.y.min(b.y) - FRONTAGE <= bb.3 && a.y.max(b.y) + FRONTAGE >= bb.1
                    && (g::contains(shape, a) || g::contains(shape, b)
                        || shape.outer.iter().copied().zip(shape.outer.iter().copied().cycle().skip(1)).any(|(u, v)| {
                            close(u, FRONTAGE) || g::distance(a, u, v).0 < FRONTAGE
                                || g::distance(b, u, v).0 < FRONTAGE || g::segment_hit(a, b, u, v).is_some()
                        }))
            })
        {
            return (true, BTreeMap::new());
        }
        // A span ending at the wall cannot join another road through the closed curtain.
        for p in [a, b].into_iter().filter(|&p| c.near(tol::BODY_CELL).distance(p, p) > tol::VERTEX_JOIN) {
            append(p, tol::VERTEX_JOIN, &mut stack);
        }
        // A street can also branch from the middle of this span (a T junction).
        let steps = (dist(a, b) / 8.0).ceil().max(1.0) as usize;
        for i in 0..=steps {
            let p = point_on(s, lo + (hi - lo) * i as f64 / steps as f64);
            for sg in net.grid.at(p) {
                for end in [sg.a, sg.b].into_iter().filter(|&end| close(end, tol::VERTEX_JOIN)
                    && c.near(tol::BODY_CELL).distance(end, end) > tol::VERTEX_JOIN)
                {
                    append(end, tol::VERTEX_JOIN, &mut stack);
                }
            }
        }
        // Leave the surviving inner road clear of the restored curtain face.
        let gap = (c.body_half + 1.0) / dist(s.a, s.b).max(0.01);
        cut.entry((s.street, s.k)).or_default().push((
            if lo > 0.0 { (lo - gap).max(0.0) } else { lo },
            if hi < 1.0 { (hi + gap).min(1.0) } else { hi },
        ));
    }
    (false, cut)
}

/// Close provisional connections after the selected decks and their approaches have settled.
/// Return the former streets so the derivation can retain the cuts in its wall source.
pub(super) fn close_connection_gates(layout: &mut Layout, roads: &[Street]) -> Option<Vec<Street>> {
    if !layout.enclosures.iter().any(|e| e.gate_records.iter().any(|r| r.origin == GateOrigin::Connect && r.state == GateState::Open)) {
        return None;
    }
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    let request: Vec<Street> = roads.iter().filter(|s| road(s)).cloned().collect();
    let net = ConnectionNetwork {
        streets: &layout.streets,
        grid: StreetGrid::new(&layout.streets),
        roads: StreetGrid::new(&request),
        landings: layout.streets.iter().filter(|s| s.path.len() >= 2 && deck(s))
            .flat_map(|s| s.path.first().into_iter().chain(s.path.last()).copied()).collect(),
    };
    let built: Vec<_> = layout.blocks.iter().filter(|b| matches!(b.kind.as_str(), "block" | "place" | "compound"))
        .map(|b| (g::bbox(&b.shape), &b.shape)).collect();
    let quays: Vec<_> = layout.structure.iter().flat_map(|s| &s.quays).map(|q| (g::bbox(&q.shape), &q.shape)).collect();
    let mut closings = Vec::new();
    let mut cuts: CutSpans = BTreeMap::new();
    for c in &walls.curtains {
        let e = &layout.enclosures[c.enclosure];
        let automatic = |q| super::gates::record_at(e, q).filter(|r| r.origin == GateOrigin::Connect);
        let crossings = walls.crossings(c, &layout.streets);
        let other: Vec<_> = e.gates.iter().copied().filter(|&q| automatic(q).is_none()
            && (super::gates::placed(e, q) || crossings.iter().any(|&p| dist(p, q) < tol::GATE_REACH))).collect();
        let on_side = |inside| built.iter().chain(&quays).copied()
            .filter(|(_, s)| c.contains(g::interior_point(s)) == inside).collect::<Vec<_>>();
        let outside = on_side(false);
        let inside = on_side(true);
        for (i, &q) in e.gates.iter().enumerate() {
            let Some(r) = automatic(q) else { continue };
            if e.gatehouses.iter().any(|gh| matches!(gh.kind.as_str(), "water" | "shore")
                && (gh.gate == i || gh.passage.iter().any(|&p| dist(p, q) < 1.0))) {
                continue;
            }
            let inward = matches!(r.purpose, Some(GatePurpose::Quarter { anchor }) if c.contains(anchor));
            let crossing = crossings.iter().copied().filter(|&p| dist(p, q) < tol::GATE_REACH)
                .min_by(|&a, &b| dist(a, q).total_cmp(&dist(b, q)));
            let walk = |p, inward, reach| connection_leg(&net, c, p, inward, reach, if inward { &inside } else { &outside }, &other);
            let entering = net.grid.at(q).iter().any(|s| {
                let street = &layout.streets[s.street];
                road(street) && (s.k == 0 && !c.contains(s.b) && dist(s.a, q) < tol::VERTEX_JOIN
                    || s.k + 2 == street.path.len() && !c.contains(s.a) && dist(s.b, q) < tol::VERTEX_JOIN)
            });
            if entering || crossing.is_some_and(|p| walk(p, false, tol::VERTEX_JOIN).0
                || inward && walk(p, true, tol::VERTEX_JOIN).0)
            {
                continue;
            }
            closings.push((c.enclosure, i));
            for (key, spans) in walk(crossing.unwrap_or(q), false, tol::GATE_LINE).1 {
                cuts.entry(key).or_default().extend(spans);
            }
            // A severed piece can still start at the former landing without touching the gate.
            if let Some(GatePurpose::Bridge { landing }) = r.purpose
                && !c.contains(landing) && dist(landing, q) < super::crossings::BRIDGE_GATE + tol::GATE_REACH
            {
                for (key, spans) in walk(landing, false, tol::VERTEX_JOIN).1 {
                    cuts.entry(key).or_default().extend(spans);
                }
            }
        }
    }
    if closings.is_empty() {
        return None;
    }
    let old_masses = gate_masses(layout);
    for (ei, i) in closings.into_iter().rev() {
        super::gates::remove(&mut layout.enclosures[ei], i, "close_dead_gates", "the final street reaches no deck, road, quay or occupied frontage");
    }
    release_gate_reserve(layout, old_masses);
    let before = layout.streets.clone();
    cut_connection_stubs(&mut layout.streets, cuts);
    Some(before)
}

fn cut_connection_stubs(streets: &mut Vec<Street>, mut cuts: CutSpans) {
    for (i, s) in std::mem::take(streets).into_iter().enumerate() {
        if cuts.range((i, 0)..=(i, usize::MAX)).next().is_none() {
            streets.push(s);
            continue;
        }
        let mut path = Vec::new();
        let mut widths = Vec::new();
        let mut flush = |path: &mut Vec<_>, widths: &mut Vec<_>| {
            if path.len() >= 2 {
                streets.push(Street { path: std::mem::take(path), widths: std::mem::take(widths), rank: s.rank, role: s.role.clone() });
            }
            path.clear();
            widths.clear();
        };
        for (k, w) in s.path.windows(2).enumerate() {
            let seg = Seg { street: i, k, a: w[0], b: w[1] };
            let wa = s.widths.get(k).copied().or_else(|| s.widths.last().copied()).unwrap_or(4.0);
            let wb = s.widths.get(k + 1).copied().unwrap_or(wa);
            let append = |lo, hi, path: &mut Vec<_>, widths: &mut Vec<_>| {
                for t in [lo, hi] {
                    let p = point_on(seg, t);
                    if path.last().is_none_or(|&last| dist(last, p) > 1e-7) {
                        path.push(p);
                        widths.push(wa + t * (wb - wa));
                    }
                }
            };
            let mut ranges = cuts.remove(&(i, k)).unwrap_or_default();
            ranges.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            let mut at: f64 = 0.0;
            for (lo, hi) in ranges {
                if lo > at {
                    append(at, lo, &mut path, &mut widths);
                }
                flush(&mut path, &mut widths);
                at = at.max(hi);
            }
            if at < 1.0 {
                append(at, 1.0, &mut path, &mut widths);
            }
        }
        flush(&mut path, &mut widths);
    }
}

/// Step 4 of the derivation at its last stage. A gate must lead somewhere, judged by the graph, not by
/// the role of a street ending on it (docs/WALLS_ROADS_AUDIT.md §5 (a)):
/// - a gate point no street crosses or reaches any more (the street was pruned, moved off the water,
///   trimmed) closes with its gatehouse;
/// - a gate whose outside leg reaches no regional road (a layout street or one of the request's
///   `roads`), no deck, no other gate and no built block it fronts, and runs under `DEAD_END` m beyond
///   the wall and its ditch, closes too. A leg fronting a block is a suburb street: its gate stays, so
///   no built piece loses its access this late. Provisional connections are judged on the final
///   geometry by `close_connection_gates`.
///
/// Water gates, water fronts and regional roads entering from the network stay. Every close is
/// recorded on the gate (`gates::closed`), and its gatehouse masses leave the reserve
/// (`release_gate_reserve`). The streets are left as they are: the derivation holds the street of a
/// closed gate at the wall afterwards. Without `close` nothing changes: the pass only reads, per
/// circuit, the gates that stand on a leg the audit calls a stub (W3), with the reason they are kept.
/// Returns whether a gate closed, and those notes.
pub(super) fn close_dead_gates(layout: &mut Layout, roads: &[Street], close: bool) -> (bool, Vec<(usize, WallNote)>) {
    let mut notes: Vec<(usize, WallNote)> = vec![];
    // A bridge cut off at a wall went before (`cut_ends::resolve_decks`): its gate is judged without it.
    // The curtains do not move here: one index for the whole pass.
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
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
        let joins = |q: Point| super::gates::record_at(e, q).is_some_and(|r| r.origin == GateOrigin::Connect);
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
        // A gate a wall edit placed never closes: where no street serves it, the reason is noted.
        let user = |q: Point| super::gates::placed(e, q);
        let mut remap = vec![None; e.gates.len()];
        let mut gates = vec![];
        let mut closings: Vec<(Point, String)> = vec![];
        for (i, &q) in e.gates.iter().enumerate() {
            if !close && user(q) && !crossings.iter().any(|&x| dist(x, q) < tol::GATE_REACH) {
                let reason = "a gate the wall edit placed where no street passes: no street within reach could be led through it".to_string();
                notes.push((ei, WallNote { rule: "W3".into(), at: q, reason }));
            }
            let kept = if !close || water.contains(&i) || ends.iter().any(|&p| dist(p, q) < 1.0) || entering(q) || joins(q) || user(q) {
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
                }
                alive
            };
            if let Some(all) = Some(q).filter(|_| !close && !water.contains(&i)).and_then(&stub) {
                let reason = if joins(q) {
                    format!("a connection gate (W6): {all:.0} m of street serving a destination on the final network")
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
            super::gates::closed(e, q, "close_dead_gates", &reason);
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
    (closed, notes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::{gates, geometry::closed, reconcile::reconcile_gates, test_fixtures::street};
    use crate::urban::{Block, Enclosure};

    fn connection(role: &str, points: &[(f64, f64)]) -> Street {
        Street { role: role.into(), ..street(points, 2, 4.0) }
    }

    fn town(streets: Vec<Street>, purpose: GatePurpose) -> Layout {
        let at = pt(1000.0, 600.0);
        let mut enclosure = Enclosure {
            path: closed(&g::rectangle(600.0, 600.0, 1400.0, 1400.0).outer),
            style: "curtain".into(), kind: "wall".into(), curtain_width_m: 3.0,
            gates: vec![at], ..Default::default()
        };
        gates::connected(&mut enclosure, at, purpose, "test", "test connection");
        Layout {
            config: None, programme: None, key: "gate".into(), culture: "european-organic".into(),
            center: pt(1000.0, 1000.0), quarters: vec![], streets, blocks: vec![], warnings: vec![],
            enclosures: vec![enclosure], phases: vec![], archetype: String::new(),
            structure: None, claim: Default::default(),
        }
    }

    #[test]
    fn a_lost_bridge_cuts_the_outside_stub_and_its_detached_landing() {
        let mut layout = town(vec![
            connection("street", &[(1000.0, 680.0), (1000.0, 590.0), (1000.0, 581.0)]),
            connection("street", &[(1000.0, 585.0), (1010.0, 585.0)]),
            connection("street", &[(1000.0, 572.0), (1010.0, 572.0)]),
            connection("street", &[(1040.0, 570.0), (1060.0, 570.0)]),
        ], GatePurpose::Bridge { landing: pt(1000.0, 572.0) });
        let manual = pt(1150.0, 600.0);
        layout.enclosures[0].gates.push(manual);
        gates::opened(&mut layout.enclosures[0], manual, GateOrigin::User, "test", "wall edit");

        assert!(close_connection_gates(&mut layout, &[]).is_some());
        assert_eq!(layout.enclosures[0].gates, [manual]);
        assert_eq!(layout.streets.len(), 2);
        assert!(layout.streets[0].path.iter().all(|p| p.y > 600.0));
        assert_eq!(layout.streets[1].path[0], pt(1040.0, 570.0));
        let snapshot = serde_json::to_string(&layout).unwrap();
        assert!(close_connection_gates(&mut layout, &[]).is_none());
        assert_eq!(serde_json::to_string(&layout).unwrap(), snapshot);

        // A restored crossing and a nearby replacement deck cannot reopen the dead head by proximity.
        let streets = [connection("bridge", &[(1010.0, 580.0), (1050.0, 580.0)])];
        reconcile_gates(&mut layout.enclosures[0], vec![pt(1001.0, 600.0)], &streets, false, "test");
        assert_eq!(layout.enclosures[0].gates, [manual]);
    }

    #[test]
    fn a_live_destination_can_keep_a_former_bridge_gate() {
        for role in ["bridge", "regional", "quay"] {
            let mut layout = town(vec![
                connection("street", &[(1000.0, 680.0), (1000.0, 580.0)]),
                connection(role, &[(1000.0, 580.0), (1030.0, 570.0)]),
            ], GatePurpose::Bridge { landing: pt(1000.0, 572.0) });
            assert!(close_connection_gates(&mut layout, &[]).is_none(), "{role}");
            assert_eq!(layout.enclosures[0].gates.len(), 1);
        }
        let mut layout = town(vec![
            connection("street", &[(1000.0, 680.0), (1000.0, 580.0)]),
        ], GatePurpose::Quarter { anchor: pt(1000.0, 580.0) });
        layout.blocks.push(Block {
            shape: g::rectangle(1004.0, 571.0, 1024.0, 585.0), kind: "block".into(),
            quarter: 0, axis: pt(0.0, 1.0), zone: "core".into(), phase: None,
        });
        assert!(close_connection_gates(&mut layout, &[]).is_none());
        layout.blocks.clear();
        assert!(close_connection_gates(&mut layout, &[]).is_some());
    }
}
