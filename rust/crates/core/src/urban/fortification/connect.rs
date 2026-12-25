//! Outside quarters stay on the network (owner rule, `docs/WALLS_ROADS_PLAN.md`): a street piece the
//! walls left off the main network is joined to it again, and a bridge ramp does not end at a wall.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

use crate::urban::{Block, Enclosure, GateKind, GateOrigin, GateState, Layout, Point, Shape, Street, Surface, WallNote, geometry as g, network};
use crate::urban::types::GatePurpose;
use super::crossings::{BRIDGE_GATE_SPACING, fixed_gates};
use super::gate_budget::{self, GATE_GAP};
use super::geometry::{Box2, cross, dir, dist, pt};
use super::wall_index::{Seg, StreetGrid, WallIndex, tol, walled};

/// A piece off the main network counts from this street length (m): the `STUB` of the wall audit (W6).
const PIECE: f64 = 150.0;
/// Longest link (m) laid to join a piece, and the reach of a gate over the street ends it joins.
const REACH: f64 = 80.0;
const GATE_REACH: f64 = 45.0;
/// A link through a new gate costs this much more (m) than a path on the piece's side of the wall, and
/// one through a standing gate this much less: a gate is opened only where no path and no gate serve.
const NEW_GATE: f64 = 40.0;
const OLD_GATE: f64 = 40.0;
/// A way round the blocks on the piece's side of the walls may run this many times the straight
/// distance to the network before a new gate is considered.
const DETOUR: f64 = 3.0;
/// A link meets a curtain no flatter than this (sine of the angle).
const SQUARE: f64 = 0.5;
/// Lattice step (m) of the ground a link reads, and the reach of a lattice point over the street it joins.
const STEP: f64 = 2.0;
const GOAL: f64 = 3.0;
/// A piece is routed round the blocks from this many of its points, the nearest to the network.
const STARTS: usize = 4;
/// Within this distance (m) of the curtain it passes, a street through a new gate takes its ribbon from
/// the blocks: the spans a street lost when it was cut there (`crossings::STOP_SHORT`, the berm, the moat).
const CUT: f64 = 25.0;
/// A piece of block smaller than this (m²) left beside a new street is dropped.
const SLIVER: f64 = 20.0;
/// A path keeps this far (m) from the outer lip of a moat: beyond the envelope `obey_moats` clears.
const LIP: f64 = 4.0;
/// A block within this distance (m) of a street's ribbon fronts it.
const FRONTAGE: f64 = 4.0;
const WIDTH: f64 = 4.0;
/// A link that joins a piece can bring the next within reach (terraces in a row): the pass runs this
/// many times at most.
const ROUNDS: usize = 8;
/// A piece with no way within `REACH` m looks this far (m) for a street, and tries this many of the
/// nearest pairs.
const FAR: f64 = 200.0;
const TRIES: usize = 200;

struct Link {
    path: Vec<Point>,
    /// The gate this link opens: circuit and point.
    opens: Option<(usize, Point)>,
    /// It crosses blocks, which give its ribbon back.
    cuts: bool,
    /// It leads through a gate or to the street of one: a gate street.
    through: bool,
    cost: f64,
}

/// Invariant (no quarter is cut off by a wall): every street piece of `PIECE` m or more, and every piece
/// a block fronts whatever its length, that is not on the main network (the streets and the regional `roads`), waterside ways aside, is joined to it
/// by, in this order:
/// - the cheapest way on its own side of the walls: a street through a standing gate whose two sides
///   it finds within `GATE_REACH` m (a gate that lost its street keeps it, with its gatehouse), or a
///   path to the network or the lane along the wall, `REACH` m at most, on dry ground, off the blocks,
///   the works, the curtains and their reserve (open within `GATE_REACH` m of a gate, where it joins the
///   gate street): straight, or round the blocks up to `DETOUR` times the straight distance;
/// - a lined piece: across the blocks within `REACH` m, or a clear path within `FAR` m;
/// - only for a piece outside the walls that none of these reaches: a street through a new plain gate,
///   square enough to its curtain and `GATE_GAP` m from every other gate, on a circuit without a fixed
///   gate count; it takes back from the blocks the spans the wall cut (`CUT`). A piece inside the walls
///   never opens a gate.
///
/// A piece none of these reaches stays as it is when a block fronts it; with no frontage and no deck
/// it is a way to nothing and goes. The gates, the moats and the works follow in the derivation
/// (`derive::derive_wall_works`), which runs the pass once more without `gates` (paths only) for the
/// pieces the last cuts left.
/// True when a street was laid.
pub(in super::super) fn connect_pieces(layout: &mut Layout, roads: &[Street], surface: Surface<'_>, gates: bool) -> bool {
    if !layout.enclosures.iter().any(walled) {
        return false;
    }
    reconnect(layout, roads, surface, gates, None)
}

#[derive(Clone, Copy)]
struct Prefix {
    blocks: usize,
    streets: usize,
    walls: usize,
}

/// The splice can cut a previously continuous route at the old town.
/// Reuse standing gates and cut only new land. Never renumber old streets.
pub(in crate::urban) fn reconnect_growth(
    layout: &mut Layout, roads: &[Street], surface: Surface<'_>, blocks: usize, streets: usize, walls: usize,
) {
    reconnect(layout, roads, surface, true, Some(Prefix { blocks, streets, walls }));
}

fn reconnect(layout: &mut Layout, roads: &[Street], surface: Surface<'_>, gates: bool, retained: Option<Prefix>) -> bool {
    let mut laid = false;
    for round in 0..ROUNDS + usize::from(retained.is_some()) {
        let (links, stray) = links(layout, roads, surface, gates, retained);
        if links.is_empty() || round == ROUNDS {
            let mut k = 0;
            layout.streets.retain(|_| {
                k += 1;
                !stray.contains(&(k - 1))
            });
            break;
        }
        laid = true;
        for link in links {
            if let Some(prefix) = retained {
                carve_clean(layout, &link.path, WIDTH, true, prefix.blocks);
            } else if link.cuts || link.opens.is_some() {
                carve(layout, &link.path, WIDTH);
            }
            if let Some((circuit, at)) = link.opens {
                let e = &mut layout.enclosures[circuit];
                e.gates.push(at);
                super::gates::connected(e, at, GatePurpose::Quarter { anchor: link.path[0] }, "connect_pieces", "a street piece off the network has no path and no standing gate in reach");
            }
            if std::env::var("URBAN_PROFILE").is_ok() {
                eprintln!("  connect: {} m from ({:.0},{:.0}) to ({:.0},{:.0}){}", link.cost.round(), link.path[0].x, link.path[0].y, link.path[link.path.len() - 1].x, link.path[link.path.len() - 1].y,
                    if link.opens.is_some() { ", new gate" } else if link.through { ", gate street" } else if link.cuts { ", across the blocks" } else { "" });
            }
            // To a gate it is a gate street; elsewhere no lot lines it: a path, as the trim leaves an
            // empty connection.
            let mut street = Street { widths: vec![WIDTH; link.path.len()], path: link.path, rank: 2, role: "gate-street".into() };
            if !link.through {
                network::downgrade_path(&mut street);
            }
            layout.streets.push(street);
            if retained.is_some() && let Some((circuit, _)) = link.opens {
                super::derive::cross_precinct(&mut layout.enclosures[circuit], &layout.streets);
            }
        }
    }
    laid
}

/// A gate where a new street of a growing town runs through a curtain planned without one; `inner` when it leads from
/// one of two adjoining circuits into the other.
pub(in crate::urban) fn open_for_street(e: &mut Enclosure, at: Point, inner: bool, streets: &[Street]) {
    if inner {
        e.inner_gates.push(e.gates.len());
    }
    e.gates.push(at);
    super::gates::opened(e, at, GateOrigin::Connect, "growth", "a new street of the growing town crosses the curtain");
    super::derive::cross_precinct(e, streets);
}

/// A bridge of a growing town keeps a gate of its own this far (m) from another: its deck cannot be led elsewhere.
pub(in crate::urban) const DECK_GAP: f64 = 40.0;
/// A street stopped at a curtain keeps this far (m) from it, and stays out of its reserve; a shorter piece goes.
const SHY: f64 = 10.0;

/// The streets from the `from`-th on that pass the curtain of `e` at `at`, bridges aside, stop on either side of it.
pub(in crate::urban) fn stop_at_curtain(streets: &mut Vec<Street>, from: usize, e: &Enclosure, at: Point) {
    let reserved = |p: Point| e.reserve.iter().any(|s| g::contains(s, p));
    for i in (from..streets.len()).rev() {
        let s = &streets[i];
        if s.role == "bridge" || s.path.len() < 2 {
            continue;
        }
        let mut along = vec![0.0];
        for w in s.path.windows(2) {
            along.push(along[along.len() - 1] + dist(w[0], w[1]));
        }
        let total = along[along.len() - 1];
        let Some((off, k)) = s.path.windows(2).enumerate().map(|(k, w)| (g::distance(at, w[0], w[1]).0, k)).min_by(|a, b| a.0.total_cmp(&b.0)) else {
            continue;
        };
        if off >= 1.0 {
            continue;
        }
        let spot = |d: f64| -> (Point, f64) {
            let k = along.partition_point(|&a| a <= d).clamp(1, along.len() - 1) - 1;
            let t = ((d - along[k]) / (along[k + 1] - along[k]).max(1e-9)).clamp(0.0, 1.0);
            let (a, b) = (s.path[k], s.path[k + 1]);
            (pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), s.widths[k] + (s.widths[k + 1] - s.widths[k]) * t)
        };
        let hit = along[k] + dist(s.path[k], at);
        let leave = |sign: f64| {
            let mut d = hit + sign * SHY;
            while d > 0.0 && d < total && reserved(spot(d).0) {
                d += sign;
            }
            d
        };
        let mut pieces = vec![];
        for (a, b) in [(0.0, leave(-1.0)), (leave(1.0), total)] {
            if b - a < SHY {
                continue;
            }
            let (mut path, mut widths) = (vec![], vec![]);
            for d in std::iter::once(a).chain(along.iter().copied().filter(|&d| d > a + 0.01 && d < b - 0.01)).chain([b]) {
                let (p, w) = spot(d);
                path.push(p);
                widths.push(w);
            }
            pieces.push(Street { path, widths, rank: s.rank, role: s.role.clone() });
        }
        streets.splice(i..=i, pieces);
    }
}

/// A main road with an end this close (m) to a land gate a wall edit closed passed that gate; a regional
/// road of the request passes it within `tol::GATE_REACH` m.
const MAIN_END: f64 = 60.0;
/// The way to a placed gate across the blocks, its last resort, runs this long (m) at most.
const ACROSS: f64 = 120.0;
/// A piece of block that a way to a placed gate leaves is dropped under this area (m²) or this mean
/// width (m): no lot fits in it.
const LOT_AREA: f64 = 40.0;
const LOT_WIDTH: f64 = 4.0;
/// The rule of the wall note that records a way to a placed gate along the curtain or across the blocks.
const PLACED_WAY: &str = "placed-way";

/// The main road a placed gate takes over: its street in the network (`serve_placed`: the town's, then
/// the request's) and, for a street of the town, whether its last end (else its first) stopped at the
/// gate the edit closed.
struct Diverted {
    street: usize,
    last: bool,
}

/// How the way from a mouth of a placed gate reaches its street (`serve_placed`).
#[derive(Clone, Copy)]
enum Reach {
    /// Round the blocks (`Ground::route`).
    Round,
    /// Along the curtain, in the band of the wall lane (`along_curtain`).
    Along,
    /// Straight across the blocks: the length over them (m) and the blocks it cuts.
    Across { built: f64, blocks: usize },
}

/// A way laid to a placed gate: its circuit and gate, the street through it, whether the gate is a
/// postern, the main road it takes over, and how each side (inside, outside) reached its street, with
/// its length (m).
struct Placed {
    circuit: usize,
    gate: Point,
    path: Vec<Point>,
    postern: bool,
    main: Option<Diverted>,
    reaches: [(Reach, f64); 2],
}

fn length(path: &[Point]) -> f64 {
    path.windows(2).map(|w| dist(w[0], w[1])).sum()
}

/// Step 4 for a gate a wall edit placed that no street passes (`gate_budget::placed_gates` found none to
/// turn through it). The owner put it there: it never closes. From each mouth of its passage (the first
/// open ground on the curtain normal) a way runs to a street on that side (a regional road of the
/// request too), the first of:
/// 1. along the curtain in the band of the wall lane (`along_curtain`), or round the blocks within
///    `REACH` m (`Ground::route`), the shorter: neither cuts a block;
/// 2. the last resort: straight across the blocks to one of the nearest streets within `ACROSS` m, where
///    it runs least over them (`Ground::built`); the blocks give up its ribbon and keep no piece a lot
///    cannot take (`carve_clean`).
///
/// A way along the curtain or across the blocks is recorded in the circuit's wall notes (`PLACED_WAY`),
/// with its length and the blocks it removed. Where the edit closed a land gate within `FAR` m whose
/// main road ends outside, cut there (`MAIN_END`), or a regional road of the request passes it, the
/// outside way runs to that road and takes its rank, role and width up to the new gate; a street of the
/// town loses its stretch from the way to the closed gate, which stays a street of the faubourg where
/// blocks front it (`follow`). The road of the request is not changed. The street through the gate joins
/// the two ways; a postern takes a path. A gate with no way on one side stays open with no street, noted
/// W3 at the end of the derivation (`dead_gates`). Returns the gates served.
pub(in super::super) fn serve_placed(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) -> Vec<Point> {
    let mut laid: Vec<Placed> = vec![];
    if !layout.enclosures.iter().flat_map(|e| &e.gate_records).any(|r| r.origin == GateOrigin::User) {
        return vec![];
    }
    let trace = |q: Point, why: &str| if std::env::var("URBAN_PROFILE").is_ok() { eprintln!("  connect: placed gate ({:.0},{:.0}): {why}", q.x, q.y) };
    let town = layout.streets.len();
    // A way may end on a street of the town or on a regional road of the request.
    let network: Vec<Street> = layout.streets.iter().chain(roads).cloned().collect();
    {
        let walls = WallIndex::new(&layout.enclosures, &layout.streets);
        let streets = &layout.streets;
        let grid = StreetGrid::new(&network);
        let ground = Ground::new(layout, &walls, surface);
        for c in &walls.curtains {
            let e = &layout.enclosures[c.enclosure];
            if !e.gate_records.iter().any(|r| r.origin == GateOrigin::User) {
                continue;
            }
            let crossings = walls.crossings(c, streets);
            // The land gates the edit closed on this circuit.
            let closed: Vec<Point> = e.gate_records.iter().filter(|r| r.state == GateState::Closed && r.history.last().is_some_and(|h| h.stage == super::gate_edits::STAGE)).map(|r| r.at).collect();
            for &q in e.gates.iter().filter(|&&q| super::gates::placed(e, q) && !crossings.iter().any(|&x| dist(x, q) < tol::GATE_REACH)) {
                // The main road of the closed gate nearest this one: a street end outside, stopped at
                // it, else a regional road of the request through it.
                let main = closed.iter().copied().filter(|&x| dist(x, q) < FAR).min_by(|a, b| dist(*a, q).total_cmp(&dist(*b, q))).and_then(|x| {
                    network.iter().enumerate().filter(|(_, s)| s.path.len() >= 2 && gate_budget::priority(s) >= 2)
                        .flat_map(|(i, s)| [(i, true, s.path[s.path.len() - 1]), (i, false, s.path[0])])
                        .filter(|&(_, _, end)| dist(end, x) < MAIN_END && !c.contains(end))
                        .min_by(|a, b| dist(a.2, x).total_cmp(&dist(b.2, x)))
                        .map(|(street, last, _)| Diverted { street, last })
                        .or_else(|| {
                            network[town..].iter().enumerate().filter(|(_, s)| gate_budget::priority(s) >= 2)
                                .map(|(i, s)| (town + i, s.path.windows(2).map(|w| g::distance(x, w[0], w[1]).0).fold(f64::INFINITY, f64::min)))
                                .filter(|&(_, d)| d < tol::GATE_REACH)
                                .min_by(|a, b| a.1.total_cmp(&b.1))
                                .map(|(street, _)| Diverted { street, last: false })
                        })
                });
                let way_through = || -> Option<(Vec<Point>, Option<Diverted>, [(Reach, f64); 2])> {
                    let (_, k) = c.path.windows(2).enumerate().map(|(k, w)| (g::distance(q, w[0], w[1]).0, k)).min_by(|a, b| a.0.total_cmp(&b.0))?;
                    let t = dir(c.path[k], c.path[k + 1]);
                    let n = if c.contains(pt(q.x - t.1 * 2.0, q.y + t.0 * 2.0)) { (t.1, -t.0) } else { (-t.1, t.0) };
                    // The mouths of the passage: the first open ground on the normal, inside and outside.
                    let mouth = |out: bool| {
                        let sign = if out { 1.0 } else { -1.0 };
                        (1..=(REACH / STEP) as i32)
                            .map(|j| pt(q.x + n.0 * sign * STEP * f64::from(j), q.y + n.1 * sign * STEP * f64::from(j)))
                            .find(|&p| c.contains(p) != out && ground.open(p, None) && ground.off_curtains(p, p, None))
                    };
                    let (Some(inner), Some(outer)) = (mouth(false), mouth(true)) else { trace(q, "no open mouth on one side"); return None };
                    if !ground.clear(inner, outer, Some(c.enclosure), true) {
                        trace(q, "the passage is not clear");
                        return None;
                    }
                    // A street on the side of a mouth (`only` that street).
                    let way = |from: Point, inside: bool, only: Option<usize>| -> Option<(Vec<Point>, Reach)> {
                        let on_side = |sg: &Seg| only.is_none_or(|s| sg.street == s) && !gate_budget::water_way(&network[sg.street], false) && c.contains(sg.a) == inside && c.contains(sg.b) == inside;
                        let goal = |p: Point| grid.at(p).iter().filter(|sg| on_side(sg)).map(|sg| g::distance(p, sg.a, sg.b)).filter(|d| d.0 < GOAL).min_by(|a, b| a.0.total_cmp(&b.0)).map(|d| d.2);
                        let along = along_curtain(c, from, inside, &ground, &goal).map(|p| (p, Reach::Along));
                        let round = ground.route(from, &goal).map(|p| (p, Reach::Round));
                        if let Some(best) = [along, round].into_iter().flatten().min_by(|a, b| length(&a.0).total_cmp(&length(&b.0))) {
                            return Some(best);
                        }
                        let mut feet: Vec<(f64, Point)> = grid.around(from, ACROSS).filter(|sg| on_side(sg)).map(|sg| g::distance(from, sg.a, sg.b)).filter(|d| d.0 < ACROSS).map(|d| (d.0, d.2)).collect();
                        feet.sort_by(|a, b| a.0.total_cmp(&b.0));
                        feet.dedup_by(|a, b| dist(a.1, b.1) < STEP);
                        feet.into_iter()
                            .take(TRIES)
                            .filter(|&(_, foot)| ground.across(from, foot))
                            .map(|(d, foot)| (ground.built(from, foot), d, foot))
                            .min_by(|a, b| a.0.0.total_cmp(&b.0.0).then(a.1.total_cmp(&b.1)))
                            .map(|((built, blocks), _, foot)| (vec![from, foot], Reach::Across { built, blocks }))
                    };
                    let Some((inward, inside)) = way(inner, true, None) else { trace(q, "no way to a street inside"); return None };
                    let ((outward, outside), main) = match main.as_ref().and_then(|m| way(outer, false, Some(m.street))) {
                        Some(w) => (w, main),
                        None => (way(outer, false, None).or_else(|| { trace(q, "no way to a street outside"); None })?, None),
                    };
                    let reaches = [(inside, length(&inward)), (outside, length(&outward))];
                    let mut path: Vec<Point> = inward.into_iter().rev().collect();
                    path.push(q);
                    path.extend(outward);
                    path.dedup_by(|a, b| dist(*a, *b) < 0.05);
                    Some((path, main, reaches))
                };
                match way_through() {
                    Some((path, main, reaches)) => laid.push(Placed { circuit: c.enclosure, gate: q, path, postern: super::gates::record_at(e, q).is_some_and(|r| r.kind == GateKind::Postern), main, reaches }),
                    None => trace(q, "stays open with no street (W3)"),
                }
            }
        }
    }
    for placed in laid.iter_mut() {
        let across = placed.reaches.iter().any(|r| matches!(r.0, Reach::Across { .. }));
        let built = |layout: &Layout| layout.blocks.iter().filter(|b| b.kind == "block").map(|b| g::area(&b.shape)).sum::<f64>();
        let before = if across { built(layout) } else { 0.0 };
        carve_clean(layout, &placed.path, WIDTH, true, 0);
        let removed = if across { before - built(layout) } else { 0.0 };
        for (side, &(reach, length)) in ["inside", "outside"].into_iter().zip(&placed.reaches) {
            let reason = match reach {
                Reach::Round => continue,
                Reach::Along => format!("the way {side} to a gate placed by a wall edit runs {length:.0} m along the curtain to the nearest street"),
                Reach::Across { built, blocks } => format!("the way {side} to a gate placed by a wall edit runs {length:.0} m across {blocks} block(s), {built:.0} m of it over them; {removed:.0} m² of blocks removed"),
            };
            layout.enclosures[placed.circuit].wall_notes.push(WallNote { rule: PLACED_WAY.into(), at: placed.gate, reason });
        }
        let main = placed.main.take();
        let path = &placed.path;
        let mut street = Street { widths: vec![WIDTH; path.len()], path: path.clone(), rank: 2, role: "gate-street".into() };
        if let Some(m) = main {
            // The main road follows its new gate: the way takes its rank and role (a bridge ramp's role
            // stays at its deck) and width, and a street of the town loses its stretch past the way.
            let road = &network[m.street];
            street.rank = road.rank;
            street.role = if road.role == "approach" { "regional".into() } else { road.role.clone() };
            street.widths = vec![road.widths.iter().copied().fold(WIDTH, f64::max); path.len()];
            if m.street < town {
                follow(layout, m.street, m.last, path[path.len() - 1]);
            }
        } else if placed.postern {
            network::downgrade_path(&mut street);
        }
        if std::env::var("URBAN_PROFILE").is_ok() {
            eprintln!("  connect: placed gate ({:.0},{:.0}) served by a {} of {:.0} m", placed.gate.x, placed.gate.y, street.role, length(path));
        }
        layout.streets.push(street);
    }
    laid.into_iter().map(|p| p.gate).collect()
}

/// The street `i` of the town, a main road whose `last` end (else its first) stopped at a gate a wall
/// edit closed, ends at `foot`, where the way to the new gate joins it. Its stretch from `foot` to the
/// closed gate stays a street of the faubourg where blocks front it, else it goes.
fn follow(layout: &mut Layout, i: usize, last: bool, foot: Point) {
    let s = &layout.streets[i];
    let Some((k, _)) = s.path.windows(2).enumerate().map(|(k, w)| (k, g::distance(foot, w[0], w[1]).0)).min_by(|a, b| a.1.total_cmp(&b.1)) else { return };
    let head = |points: &[Point], widths: &[f64]| (points.iter().copied().chain([foot]).collect::<Vec<_>>(), widths.iter().copied().chain([widths[widths.len() - 1]]).collect::<Vec<_>>());
    let tail = |points: &[Point], widths: &[f64]| ([foot].into_iter().chain(points.iter().copied()).collect::<Vec<_>>(), [widths[0]].into_iter().chain(widths.iter().copied()).collect::<Vec<_>>());
    let (before, after) = (head(&s.path[..=k], &s.widths[..=k]), tail(&s.path[k + 1..], &s.widths[k + 1..]));
    let ((mut kept, mut kept_widths), (mut stretch, _)) = if last { (before, after) } else { (after, before) };
    kept.dedup_by(|a, b| dist(*a, *b) < 0.05);
    stretch.dedup_by(|a, b| dist(*a, *b) < 0.05);
    if kept.len() < 2 {
        return;
    }
    kept_widths.truncate(kept.len());
    let s = &mut layout.streets[i];
    s.path = kept;
    s.widths = kept_widths;
    let old = Street { widths: vec![WIDTH; stretch.len()], path: stretch, rank: 2, role: "street".into() };
    let blocks: Vec<(&Shape, Box2)> = layout.blocks.iter().map(|b: &Block| &b.shape).filter(|s| s.outer.len() >= 3).map(|s| (s, g::bbox(s))).collect();
    if old.path.len() >= 2 && length(&old.path) >= 1.0 && fronted(&blocks, &old) {
        layout.streets.push(old);
    }
}

/// Step 1 of the way from the mouth `from` of a placed gate (`serve_placed`): on its side of the curtain
/// of `c`, at the mouth's offset (the band of the wall lane, which the reserve keeps clear of blocks),
/// along the curtain either way to the first street `goal` accepts, over open ground off the blocks
/// (`Ground::free` through its own circuit); the shorter of the two, `FAR` m at most.
fn along_curtain(c: &super::wall_index::Curtain, from: Point, inside: bool, ground: &Ground<'_>, goal: &impl Fn(Point) -> Option<Point>) -> Option<Vec<Point>> {
    let n = c.path.len().checked_sub(1).filter(|&n| n >= 3)?;
    let (k0, foot) = (0..n).map(|k| (k, g::distance(from, c.path[k], c.path[k + 1]))).min_by(|a, b| a.1.0.total_cmp(&b.1.0)).map(|(k, d)| (k, d.2))?;
    let offset = dist(from, foot);
    // The normal of segment `k` towards the side.
    let normal = |k: usize| {
        let (a, b) = (c.path[k], c.path[k + 1]);
        let t = dir(a, b);
        let m = pt((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
        if c.contains(pt(m.x - t.1, m.y + t.0)) == inside { (-t.1, t.0) } else { (t.1, -t.0) }
    };
    let walk = |forward: bool| -> Option<Vec<Point>> {
        let (mut k, mut at, mut walked) = (k0, foot, 0.0);
        let mut path = vec![from];
        while walked < FAR {
            let to = if forward { c.path[k + 1] } else { c.path[k] };
            let (l, nk) = (dist(at, to), normal(k));
            let steps = (l / STEP).ceil().max(1.0) as usize;
            for j in 1..=steps {
                let f = j as f64 / steps as f64;
                let p = pt(at.x + (to.x - at.x) * f + nk.0 * offset, at.y + (to.y - at.y) * f + nk.1 * offset);
                if c.contains(p) != inside || c.envelope(p, LIP) || !ground.free(p, Some(c.enclosure), false) || !ground.off_curtains(p, p, None) {
                    return None;
                }
                path.push(p);
                if let Some(m) = goal(p) {
                    path.push(m);
                    // Only the corners of the band stay.
                    let mut taut = vec![path[0]];
                    for w in path.windows(2).skip(1) {
                        if g::distance(w[0], taut[taut.len() - 1], w[1]).0 > 0.25 {
                            taut.push(w[0]);
                        }
                    }
                    taut.push(m);
                    return Some(taut);
                }
            }
            walked += l;
            at = to;
            k = if forward { (k + 1) % n } else { (k + n - 1) % n };
        }
        None
    };
    [walk(true), walk(false)].into_iter().flatten().min_by(|a, b| length(a).total_cmp(&length(b)))
}

/// The ribbon of the street along `path` leaves the built blocks, and a block it parts stays as two.
pub(super) fn carve(layout: &mut Layout, path: &[Point], width: f64) {
    carve_clean(layout, path, width, false, 0);
}

/// `carve`; with `clean`, a piece no lot can take goes (`LOT_AREA`, `LOT_WIDTH`), and a block with no
/// piece left with it.
fn carve_clean(layout: &mut Layout, path: &[Point], width: f64, clean: bool, retained: usize) {
    let ribbons: Vec<(Shape, Box2)> = g::ribbon(path, &vec![width; path.len()]).into_iter().map(|r| (g::bbox(&r), r)).map(|(bx, r)| (r, bx)).collect();
    let lot = |p: &Shape| {
        let a = g::area(p);
        let perimeter: f64 = (0..p.outer.len()).map(|k| dist(p.outer[k], p.outer[(k + 1) % p.outer.len()])).sum();
        a >= LOT_AREA && 2.0 * a / perimeter.max(1e-9) >= LOT_WIDTH
    };
    let mut parted = vec![];
    let mut gone = vec![false; layout.blocks.len()];
    for (i, block) in layout.blocks.iter_mut().enumerate().skip(retained).filter(|(_, b)| b.kind == "block") {
        let bx = g::bbox(&block.shape);
        if !ribbons.iter().any(|r| g::boxes_meet(bx, r.1)) {
            continue;
        }
        let mut pieces = vec![block.shape.clone()];
        for (r, _) in &ribbons {
            pieces = pieces.iter().flat_map(|p| g::difference(p, r)).collect();
        }
        pieces.retain(|p| g::area(p) >= SLIVER && (!clean || lot(p)));
        pieces.sort_by(|a, b| g::area(b).total_cmp(&g::area(a)));
        let mut pieces = pieces.into_iter();
        let Some(largest) = pieces.next() else {
            gone[i] = clean;
            continue;
        };
        block.shape = largest;
        parted.extend(pieces.map(|shape| Block { shape, ..block.clone() }));
    }
    let mut k = 0;
    layout.blocks.retain(|_| {
        k += 1;
        !gone[k - 1]
    });
    layout.blocks.extend(parted);
}

/// The gate a street from `p` to `m` opens: it crosses one curtain, of a circuit without a fixed gate
/// count, on dry ground, no flatter than `SQUARE`, `spacing` m from every gate (those `opened` in this
/// pass too), over ground a link may take, the cut spans beside the curtain included (`CUT`).
fn new_gate(layout: &Layout, walls: &WallIndex, ground: &Ground<'_>, p: Point, m: Point, spacing: f64, opened: &[(usize, Point)]) -> Option<(usize, Point)> {
    let mut hits = walls.curtains.iter().flat_map(|c| {
        c.near(tol::CROSSING_CELL).crossed(p, m).into_iter().filter_map(|k| g::segment_hit(p, m, c.path[k], c.path[k + 1]).map(|(_, x)| (c.enclosure, k, x))).collect::<Vec<_>>()
    });
    let (ei, k, x) = hits.next()?;
    if hits.next().is_some() {
        return None;
    }
    let e = &layout.enclosures[ei];
    let free = !fixed_gates(e, layout.config.as_ref())
        && !super::gates::retired_connection(e, x)
        && !ground.surface.wet(x)
        && cross(dir(p, m), dir(e.path[k], e.path[k + 1])).abs() >= SQUARE
        && e.gates.iter().copied().chain(opened.iter().filter(|o| o.0 == ei).map(|o| o.1)).all(|q| dist(q, x) >= spacing);
    (free && ground.clear(p, m, Some(ei), true)).then_some((ei, x))
}

/// A loose end within this distance (m) of a curtain was stopped by it, unless a gate or a passage
/// stands within `AT_GATE` m (the wall ends of the audit, W9).
const AT_WALL: f64 = 33.0;
const AT_GATE: f64 = 12.0;
/// The way to a gate leaves a main road this far (m) back from its end at most.
const LEAVE: f64 = 25.0;

/// Invariant (a main road does not end at a wall): a loose end of a main road (rank 0–1, a regional
/// road, an approach, an outbound road) beside a curtain, away from its gates, runs on to the mouth
/// of the nearest gate of that circuit that a street uses, on its own side and within `GATE_REACH` m,
/// over ground a link may take (`Ground::clear`). Where none stands in reach, the ramp of a bridge
/// (`ramps`) crosses the curtain to the nearest street behind it through a gate of its own, as a
/// bridge head does (`crossings::BRIDGE_GATE_SPACING`, `new_gate`); any other end stays
/// (`cut_ends::resolve_ends` then judges it as a dead end). The way to a mouth behind the end leaves the
/// road before it, with no V (`network::leave_for`, `LEAVE` m back at most); a road that already passed
/// the mouth leaves where it passes it, or, inside the circuit or on a bridge ramp, stops at the junction
/// beyond it (`passed_mouth`). A bridge
/// ramp's way to its new gate leaves it with no V where a street behind allows it.
pub(in super::super) fn lead_to_gates(layout: &mut Layout, surface: Surface<'_>) {
    if !layout.enclosures.iter().any(walled) {
        return;
    }
    let improvisation = layout.config.as_ref().map_or(0.0, |c| c.street_improvisation);
    let tied = ramps(&layout.streets);
    // (street, at its last point, where the way leaves it (segment walked to that end, point), the way
    // on, the gate it opens).
    let mut ways: Vec<(usize, bool, Option<(usize, Point)>, Vec<Point>, Option<(usize, Point)>)> = vec![];
    {
        let walls = WallIndex::new(&layout.enclosures, &layout.streets);
        let grid = StreetGrid::new(&layout.streets);
        let ground = Ground::new(layout, &walls, surface);
        let used = |q: Point| grid.around(q, tol::GATE_LINE).any(|sg| g::distance(q, sg.a, sg.b).0 < tol::GATE_LINE);
        let mut opened: Vec<(usize, Point)> = vec![];
        for (i, s) in layout.streets.iter().enumerate() {
            let main = s.rank <= 1 || matches!(s.role.as_str(), "regional" | "approach" | "outbound");
            if !main || afloat(s) || s.path.len() < 2 {
                continue;
            }
            for (last, p) in [(false, s.path[0]), (true, s.path[s.path.len() - 1])] {
                if grid.at(p).iter().any(|sg| sg.street != i && g::distance(p, sg.a, sg.b).0 < tol::VERTEX_JOIN) {
                    continue;
                }
                let walked: Vec<Point> = if last { s.path.clone() } else { s.path.iter().rev().copied().collect() };
                let half = if last { s.widths.last() } else { s.widths.first() }.copied().unwrap_or(WIDTH) * 0.5;
                let free = network::free_tail(&walked, LEAVE, |q| grid.around(q, tol::VERTEX_JOIN).any(|sg| sg.street != i && g::distance(q, sg.a, sg.b).0 < tol::VERTEX_JOIN));
                // The last vertex of the road walked to its end that another street shares, `LEAVE` m back
                // at most, when no other street ends on the road beyond it: (vertex, metres back).
                let junction = {
                    let vj = tol::VERTEX_JOIN;
                    let shared = |q: Point| grid.around(q, vj).any(|sg| sg.street != i && (dist(q, sg.a) < vj || dist(q, sg.b) < vj));
                    let ends_at = |q: Point| grid.around(q, vj).any(|sg| sg.street != i && ((sg.k == 0 && dist(q, sg.a) < vj) || (sg.k + 2 == layout.streets[sg.street].path.len() && dist(q, sg.b) < vj)));
                    let mut back = 0.0;
                    (1..walked.len() - 1)
                        .rev()
                        .find(|&m| {
                            back += dist(walked[m], walked[m + 1]);
                            back > LEAVE || shared(walked[m])
                        })
                        .filter(|_| back <= LEAVE)
                        .filter(|&m| {
                            !walked[m..].windows(2).any(|w| {
                                let steps = (dist(w[0], w[1]) / 0.5).ceil().max(1.0) as usize;
                                (1..=steps).map(|k| k as f64 / steps as f64).map(|t| pt(w[0].x + (w[1].x - w[0].x) * t, w[0].y + (w[1].y - w[0].y) * t)).any(|q| dist(q, walked[m]) >= vj && ends_at(q))
                            })
                        })
                        .map(|m| (m, back))
                };
                let mut stopped = false;
                let mut best: Option<(f64, Point, (usize, Point), bool)> = None;
                for c in &walls.curtains {
                    let e = &layout.enclosures[c.enclosure];
                    let at_gate = e.gates.iter().any(|&q| dist(q, p) < AT_GATE) || e.gatehouses.iter().any(|gh| g::distance(p, gh.passage[0], gh.passage[1]).0 < AT_GATE);
                    if at_gate || c.near(AT_WALL).distance(p, p) >= AT_WALL {
                        continue;
                    }
                    stopped = true;
                    let inside = c.contains(p);
                    for (gi, &q) in e.gates.iter().enumerate().filter(|&(_, &q)| dist(q, p) < GATE_REACH && used(q)) {
                        let house = e.gatehouses.iter().find(|gh| gh.gate == gi);
                        if house.is_some_and(|gh| matches!(gh.kind.as_str(), "water" | "shore")) {
                            continue;
                        }
                        let mouth = house.and_then(|gh| gh.passage.into_iter().find(|&m| c.contains(m) == inside)).unwrap_or(q);
                        if dist(p, mouth) <= 1.0 {
                            continue;
                        }
                        let fits = |r: Point| c.contains(r) == inside && ground.clear(r, mouth, Some(c.enclosure), false);
                        // Outside, a town street past its gate is the faubourg's: `resolve_ends` leads it on.
                        let overshoot = junction.filter(|_| inside || s.role == "approach");
                        let Some((leave, lead)) = passed_mouth(&walked, mouth, half, free, overshoot)
                            .filter(|&((_, r), lead)| !lead || fits(r))
                            .or_else(|| network::leave_for(&walked, mouth, free, improvisation, fits).map(|l| (l, true)))
                            .or_else(|| ground.clear(p, mouth, Some(c.enclosure), false).then_some(((walked.len() - 1, p), true)))
                        else {
                            continue;
                        };
                        let d = dist(leave.1, mouth);
                        if best.is_none_or(|b| d < b.0) {
                            best = Some((d, mouth, leave, lead));
                        }
                    }
                }
                let way = match best {
                    Some((_, mouth, leave, lead)) => Some((Some(leave), if lead { vec![mouth] } else { vec![] }, None)),
                    None if stopped && tied[i].is_some() => {
                        let mut feet: Vec<(f64, Point)> = grid
                            .around(p, GATE_REACH)
                            .filter(|sg| sg.street != i && !afloat(&layout.streets[sg.street]))
                            .map(|sg| g::distance(p, sg.a, sg.b))
                            .filter(|d| d.0 < GATE_REACH)
                            .map(|d| (d.0, d.2))
                            .collect();
                        feet.sort_by(|a, b| a.0.total_cmp(&b.0));
                        // The way leaves the ramp with no V where a foot allows it (`network::leave_for`), else
                        // from its end.
                        let gate = |r: Point, m: Point| new_gate(layout, &walls, &ground, r, m, BRIDGE_GATE_SPACING, &opened);
                        feet.iter()
                            .find_map(|&(_, m)| network::leave_for(&walked, m, free, improvisation, |r| gate(r, m).is_some()).and_then(|l| gate(l.1, m).map(|gt| (Some(l), vec![gt.1, m], Some(gt)))))
                            .or_else(|| feet.iter().find_map(|&(_, m)| gate(p, m).map(|gt| (None, vec![gt.1, m], Some(gt)))))
                    }
                    None => None,
                };
                if let Some((leave, way, gate)) = way {
                    if std::env::var("URBAN_PROFILE").is_ok() {
                        let to = way.last().copied().or(leave.map(|l| l.1)).unwrap_or(p);
                        eprintln!("  connect: {} end at ({:.0},{:.0}) led to ({:.0},{:.0}){}", s.role, p.x, p.y, to.x, to.y, if gate.is_some() { ", new gate" } else if way.is_empty() { ", cut at its junction past the gate" } else { "" });
                    }
                    opened.extend(gate);
                    ways.push((i, last, leave, way, gate));
                }
            }
        }
    }
    for (i, last, leave, way, gate) in ways {
        let s = &layout.streets[i];
        let width = if last { s.widths.last() } else { s.widths.first() }.copied().unwrap_or(WIDTH);
        let from = leave.map_or(if last { s.path[s.path.len() - 1] } else { s.path[0] }, |l| l.1);
        if let Some((circuit, at)) = gate {
            carve(layout, &[vec![from], way.clone()].concat(), width);
            let e = &mut layout.enclosures[circuit];
            e.gates.push(at);
            let landing = tied[i].expect("only a ramp tied to a deck opens a gate");
            super::gates::connected(e, at, GatePurpose::Bridge { landing }, "lead_to_gates", "a bridge ramp ends at the wall with no gate in reach");
        }
        let s = &mut layout.streets[i];
        let per_vertex = s.widths.len() == s.path.len();
        // The tail beyond the point the way leaves from goes.
        if let Some((k, r)) = leave.filter(|&(k, _)| k + 1 < s.path.len()) {
            let n = s.path.len();
            if last {
                s.path.truncate(k + 1);
                s.path.push(r);
            } else {
                s.path.drain(..n - 1 - k);
                s.path.insert(0, r);
            }
            if per_vertex {
                if last {
                    s.widths.truncate(k + 2);
                } else {
                    s.widths.drain(..n - 2 - k);
                }
            }
        }
        for p in way {
            if last {
                s.path.push(p);
            } else {
                s.path.insert(0, p);
            }
            if per_vertex {
                s.widths.insert(if last { s.widths.len() } else { 0 }, width);
            }
        }
    }
}

/// Where a road walked to its end (`walked`, `half` m wide each side) passes `mouth` before the end, a
/// way back to the mouth would fold beside it (`network::folds_on_itself`): the way leaves from the
/// point of the road nearest the mouth, when the tail beyond it runs `free` (m) of other streets. When
/// a street joins the tail (`junction`: the vertex of `walked`, and how far back from the end it lies),
/// the road already serves the mouth and runs on to that junction: it stops there, with no way, and
/// the tail beyond goes. Returns the point the road leaves from or stops at, the segment it lies on,
/// and whether a way runs on to the mouth.
fn passed_mouth(walked: &[Point], mouth: Point, half: f64, free: f64, junction: Option<(usize, f64)>) -> Option<((usize, Point), bool)> {
    if !network::folds_on_itself(walked, mouth, half) {
        return None;
    }
    let (k, foot) = (0..walked.len() - 1).map(|k| (k, g::distance(mouth, walked[k], walked[k + 1]))).min_by(|a, b| a.1.0.total_cmp(&b.1.0)).map(|(k, d)| (k, d.2))?;
    let tail = dist(foot, walked[k + 1]) + walked[k + 1..].windows(2).map(|w| dist(w[0], w[1])).sum::<f64>();
    if tail <= free {
        return Some(((k, foot), true));
    }
    junction.filter(|&(_, back)| back < tail).map(|(m, _)| ((m - 1, walked[m]), false))
}

/// Per street: a bridge ramp (`approach`) that still meets a deck, directly or through other ramps.
fn ramps(streets: &[Street]) -> Vec<Option<Point>> {
    let grid = StreetGrid::new(streets);
    let deck = |s: &Street| matches!(s.role.as_str(), "bridge" | "causeway" | "ford" | "boardwalk");
    let ramp = |s: &Street| s.role == "approach";
    let mut meets: Vec<Vec<usize>> = vec![vec![]; streets.len()];
    let mut tied = vec![None; streets.len()];
    for (i, s) in streets.iter().enumerate().filter(|(_, s)| ramp(s)) {
        for &p in &s.path {
            for sg in grid.at(p).iter().filter(|sg| sg.street != i && g::distance(p, sg.a, sg.b).0 < tol::VERTEX_JOIN) {
                let other = &streets[sg.street];
                if ramp(other) {
                    meets[i].push(sg.street);
                    meets[sg.street].push(i);
                }
            }
        }
    }
    for s in streets.iter().filter(|s| deck(s)) {
        for &landing in s.path.first().into_iter().chain(s.path.last()) {
            for sg in grid.at(landing).iter().filter(|sg| ramp(&streets[sg.street]) && g::distance(landing, sg.a, sg.b).0 < tol::VERTEX_JOIN) {
                tied[sg.street].get_or_insert(landing);
            }
        }
    }
    let mut queue: Vec<usize> = (0..streets.len()).filter(|&i| tied[i].is_some()).collect();
    while let Some(i) = queue.pop() {
        for &j in &meets[i] {
            if tied[j].is_none() {
                tied[j] = tied[i];
                queue.push(j);
            }
        }
    }
    tied
}

/// Invariant (a ramp leads to its bridge): an `approach` the walls cut off from its deck is no ramp
/// any more. With a block along it, it is a street or a lane of its quarter; between two streets with
/// no frontage, a path; a loose stub that fronts nothing goes.
pub(in super::super) fn settle_ramps(layout: &mut Layout) {
    if !layout.enclosures.iter().any(walled) {
        return;
    }
    let tied = ramps(&layout.streets);
    // Per street: kept, and with a frontage.
    let fate: Vec<(bool, bool)> = {
        let grid = StreetGrid::new(&layout.streets);
        let blocks: Vec<(&Shape, Box2)> = layout.blocks.iter().map(|b: &Block| &b.shape).filter(|s| s.outer.len() >= 3).map(|s| (s, g::bbox(s))).collect();
        layout
            .streets
            .iter()
            .enumerate()
            .map(|(i, s)| {
                if s.role != "approach" || tied[i].is_some() || s.path.len() < 2 {
                    return (true, true);
                }
                let loose = [s.path[0], s.path[s.path.len() - 1]].into_iter().any(|p| !grid.at(p).iter().any(|sg| sg.street != i && g::distance(p, sg.a, sg.b).0 < tol::VERTEX_JOIN));
                let lined = fronted(&blocks, s);
                (lined || !loose, lined)
            })
            .collect()
    };
    for (i, s) in layout.streets.iter_mut().enumerate().filter(|(i, s)| s.role == "approach" && tied[*i].is_none()) {
        if fate[i].1 {
            s.role = if s.rank <= 2 { "street" } else { "lane" }.into();
        } else {
            network::downgrade_path(s);
        }
    }
    let mut k = 0;
    layout.streets.retain(|_| {
        k += 1;
        fate[k - 1].0
    });
}

/// Final wall cuts can leave a short public connection entirely on released
/// land. Keep both junctions, but do not grant it frontage on a reserve.
/// Use the final blocks, since the trim's lots predate the gate works.
pub(super) fn classify_wall_links(layout: &mut Layout, walls: &WallIndex) {
    if walls.curtains.is_empty() || !layout.blocks.iter().any(|b| b.kind == "reserve") {
        return;
    }
    let edges: Vec<_> = walls.curtains.iter().map(|c| c.near(CUT)).collect();
    let blocks = g::BoxGrid::new(layout.blocks.iter().map(|b| g::bbox(&b.shape)).collect());
    let gates: Vec<_> = layout.enclosures.iter().flat_map(|e| &e.gates).copied().collect();
    for s in &mut layout.streets {
        if !matches!(s.role.as_str(), "street" | "lane") || s.path.len() < 2 || length(&s.path) > CUT {
            continue;
        }
        let reach = s.widths.iter().copied().fold(0., f64::max) * 0.5 + FRONTAGE;
        if !s.path.windows(2).any(|w| edges.iter().any(|c| c.distance(w[0], w[1]) < reach))
            || s.path.windows(2).any(|w| gates.iter().any(|&p| g::distance(p, w[0], w[1]).0 < reach))
        {
            continue;
        }
        let p = s.path[0];
        let mut released = false;
        let mut occupied = false;
        for i in blocks.query((p.x, p.y, p.x, p.y), CUT + reach) {
            let b = &layout.blocks[i];
            if !fronted(&[(&b.shape, g::bbox(&b.shape))], s)
                && !s.path.iter().any(|&q| g::contains(&b.shape, q))
            {
                continue;
            }
            if b.kind == "reserve" {
                released = true;
            } else {
                occupied = true;
                break;
            }
        }
        if released && !occupied {
            network::downgrade_path(s);
        }
    }
}

/// A block stands along the street, within `FRONTAGE` m of its ribbon.
fn fronted(blocks: &[(&Shape, Box2)], s: &Street) -> bool {
    let reach = s.widths.iter().copied().fold(0.0, f64::max) * 0.5 + FRONTAGE;
    s.path.windows(2).any(|w| {
        let steps = (dist(w[0], w[1]) / STEP).ceil().max(1.0) as usize;
        (0..=steps).any(|k| {
            let f = k as f64 / steps as f64;
            let p = pt(w[0].x + (w[1].x - w[0].x) * f, w[0].y + (w[1].y - w[0].y) * f);
            blocks.iter().any(|(b, bx)| {
                p.x > bx.0 - reach && p.x < bx.2 + reach && p.y > bx.1 - reach && p.y < bx.3 + reach
                    && (0..b.outer.len()).any(|k| g::distance(p, b.outer[k], b.outer[(k + 1) % b.outer.len()]).0 < reach)
            })
        })
    })
}

/// Decks and waterside ways: no link starts or lands on them.
fn afloat(s: &Street) -> bool {
    gate_budget::water_way(s, true) || matches!(s.role.as_str(), "causeway")
}

/// One link per piece off the main network, on the layout as it stands, and the streets of the pieces
/// that no link reaches and no block fronts.
/// The pieces of the network `net` (the town's `own` streets, then the regional roads): per street its
/// root, and the root of the main network (the longest town length). Actual junctions only: a bridge
/// meets land only at a landing, and nearby but separate ways need a physical link to share access.
fn network_roots(net: &[Street], own: usize, grid: &StreetGrid) -> (Vec<usize>, Option<usize>) {
    let mut parent: Vec<usize> = (0..net.len()).collect();
    fn find(parent: &mut [usize], mut a: usize) -> usize {
        while parent[a] != a {
            parent[a] = parent[parent[a]];
            a = parent[a];
        }
        a
    }
    for (i, s) in net.iter().enumerate().filter(|(_, s)| s.path.len() >= 2) {
        for (k,&p) in s.path.iter().enumerate() {
            if s.role == "bridge" && k>0 && k+1<s.path.len() { continue; }
            for sg in grid.at(p).iter().filter(|sg| sg.street != i && g::distance(p, sg.a, sg.b).0 < 0.01) {
                let t = &net[sg.street];
                if t.role == "bridge" && dist(t.path[0],p).min(dist(*t.path.last().unwrap(),p)) >= 0.01 { continue; }
                let (a, b) = (find(&mut parent, i), find(&mut parent, sg.street));
                parent[a.max(b)] = a.min(b);
            }
        }
    }
    let root: Vec<usize> = (0..net.len()).map(|i| find(&mut parent, i)).collect();
    let mut total = vec![0.0; net.len()];
    for i in 0..own.min(net.len()) {
        total[root[i]] += length(&net[i].path);
    }
    let main = (0..net.len()).reduce(|best, r| if total[r] > total[best] { r } else { best });
    (root, main)
}

/// Per street of `streets`: whether it lies on the town's main network (joined to it by actual
/// junctions, through the regional `roads` too).
pub(in crate::urban) fn on_main_network(streets: &[Street], roads: &[Street]) -> Vec<bool> {
    let net: Vec<Street> = streets.iter().chain(roads).cloned().collect();
    let (root, main) = network_roots(&net, streets.len(), &StreetGrid::new(&net));
    (0..streets.len()).map(|i| Some(root[i]) == main).collect()
}

/// A street with an end on (within `LANDING_REACH` m of) a landing of the town's waterfront: the way
/// to a port feature, joined to the network like a built piece.
fn reaches_landing(landings: &[(&Shape, Box2)], s: &Street) -> bool {
    let r = LANDING_REACH;
    [s.path.first(), s.path.last()].into_iter().flatten().any(|&p| {
        landings.iter().any(|(q, bx)| {
            p.x > bx.0 - r && p.x < bx.2 + r && p.y > bx.1 - r && p.y < bx.3 + r
                && (0..q.outer.len()).any(|k| g::distance(p, q.outer[k], q.outer[(k + 1) % q.outer.len()]).0 < r)
        })
    })
}
/// A street end this close (m) to a landing reaches it.
const LANDING_REACH: f64 = 1.5;

fn links(layout: &Layout, roads: &[Street], surface: Surface<'_>, gates: bool, retained: Option<Prefix>) -> (Vec<Link>, Vec<usize>) {
    let own = layout.streets.len();
    let net: Vec<Street> = layout.streets.iter().chain(roads).cloned().collect();
    let grid = StreetGrid::new(&net);
    let (root, main) = network_roots(&net, own, &grid);
    let total = {
        let mut total = vec![0.0; net.len()];
        for i in 0..own {
            total[root[i]] += length(&net[i].path);
        }
        total
    };
    let Some(main) = main else { return (vec![], vec![]) };
    // The landings of the waterfront: a piece that leads to one is joined like a built piece.
    let landings: Vec<(&Shape, Box2)> =
        layout.structure.iter().flat_map(|s| &s.quays).filter(|q| q.kind == "landing" && q.shape.outer.len() >= 3).map(|q| (&q.shape, g::bbox(&q.shape))).collect();
    // A piece of `PIECE` m or more, or a built one of any length (an outside quarter is always joined).
    let pieces: Vec<usize> = {
        let blocks: Vec<(&Shape, Box2)> = layout.blocks.iter().map(|b: &Block| &b.shape).filter(|s| s.outer.len() >= 3).map(|s| (s, g::bbox(s))).collect();
        let mut short = vec![false; net.len()];
        let mut eligible = vec![false; net.len()];
        for i in 0..own {
            if net[i].path.len() >= 2 && !afloat(&net[i]) { eligible[root[i]] = true; }
        }
        let mut pieces: Vec<usize> = (0..net.len())
            .filter(|&r| r != main && eligible[r])
            .filter(|&r| total[r] >= PIECE || { short[r] = true; false })
            .collect();
        let mut built = vec![false; net.len()];
        for i in 0..own {
            if short[root[i]] && !built[root[i]] && !afloat(&net[i]) {
                built[root[i]] = fronted(&blocks, &net[i]) || reaches_landing(&landings, &net[i]);
            }
        }
        pieces.extend((0..net.len()).filter(|&r| built[r]));
        pieces
    };
    // Only the final round consumes this list. Root indices are the
    // smallest member indices, so a group touching any inherited street
    // is never discarded. Access by boat is handled separately.
    let mut stray: Vec<_> = retained.map_or_else(Vec::new, |prefix| {
        (prefix.streets..own).filter(|&i| root[i] != main && root[i] >= prefix.streets && !afloat(&net[i])).collect()
    });
    if pieces.is_empty() {
        return (vec![], stray);
    }
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    let ground = Ground::new(layout, &walls, surface);
    let standing: Vec<Point> = layout.enclosures.iter().filter(|e| walled(e)).flat_map(|e| e.gates.iter().copied()).collect();
    let mut opened: Vec<(usize, Point)> = vec![];
    let mut out = vec![];
    // After the transport phase, a late street can still use a portal but
    // cannot create one. Gate/bridge edits own their explicit passages.
    let allow_new = gates && !layout.structure.as_ref().and_then(|s|s.wall_source.as_ref())
        .is_some_and(|s|s.passages_set());
    // A link may borrow a strip from the extension but the entire width
    // must clear inherited lots and reserved sites, including on bends.
    let safe = |path: &[Point]| {
        let Some(prefix) = retained else { return true };
        let grade = layout.config.as_ref().map_or(0.0, |cfg| cfg.max_street_grade);
        crate::urban::routing::path_clear(surface, path, grade)
            && g::ribbon(path, &vec![WIDTH; path.len()]).iter().all(|r| {
                let bbox = g::bbox(r);
                layout.blocks.iter().enumerate().filter(|(i, b)| *i < prefix.blocks || b.kind != "block")
                    .all(|(_, b)| !g::boxes_meet(bbox, g::bbox(&b.shape))
                        || g::intersection(r, &b.shape).iter().map(g::area).sum::<f64>() < 0.01)
            })
    };
    let offer = |best: &mut Option<Link>, link: Link| {
        if best.as_ref().is_none_or(|b| link.cost < b.cost) && safe(&link.path) {
            *best = Some(link);
        }
    };
    for piece in pieces {
        let mut best: Option<Link> = None;
        // A new gate is the last resort, for a piece outside the walls with no way on its side.
        let mut gated: Option<Link> = None;
        let ends: Vec<Point> = (0..own).filter(|&i| root[i] == piece && !afloat(&net[i])).flat_map(|i| net[i].path.iter().copied()).collect();
        // A new gate opens into a circuit the piece lies outside of, or out of a circuit the main network
        // does not enter (a walled piece of its own); never from inside a circuit to its own network.
        let held = walls.curtains.iter().map(|c| (c, ends.iter().filter(|&&p| c.contains(p)).count())).max_by_key(|&(_, n)| n).filter(|&(_, n)| n * 2 >= ends.len()).map(|(c, _)| c);
        let alone = held.is_some_and(|c| !(0..own).any(|i| root[i] == main && net[i].path.iter().any(|&p| c.contains(p))));
        let may_open = |gate: &(usize, Point), p: Point| allow_new
            && retained.is_none_or(|prefix| gate.0 >= prefix.walls && layout.enclosures[gate.0].purpose.is_empty())
            && (alone || walls.of(gate.0).is_some_and(|c| !c.contains(p)));
        // A link lands on a street of the main network, the lane along the wall included.
        let on_main = |sg: &Seg| root[sg.street] == main && (!afloat(&net[sg.street]) || net[sg.street].role == "wall-lane");
        // Through a standing gate: the nearest end of the piece on one side, the main network on the other.
        for (ei, e) in layout.enclosures.iter().enumerate().filter(|(_, e)| gates && walled(e)) {
            let Some(curtain) = walls.of(ei) else { continue };
            for (gi, &q) in e.gates.iter().enumerate() {
                let house = e.gatehouses.iter().find(|gh| gh.gate == gi);
                if house.is_some_and(|gh| matches!(gh.kind.as_str(), "water" | "shore")) {
                    continue;
                }
                let Some(&p) = ends.iter().filter(|&&p| dist(p, q) < GATE_REACH).min_by(|a, b| dist(**a, q).total_cmp(&dist(**b, q))) else { continue };
                let inside = curtain.contains(p);
                let Some(m) = grid.around(q, GATE_REACH).filter(|sg| on_main(sg)).map(|sg| g::distance(q, sg.a, sg.b))
                    .filter(|d| d.0 < GATE_REACH && d.0 > 1.0 && curtain.contains(d.2) != inside).min_by(|a, b| a.0.total_cmp(&b.0)).map(|d| d.2) else { continue };
                // The mouths of the passage, each on the side of its end.
                let (a, b) = match house {
                    Some(gh) if dist(gh.passage[0], p) <= dist(gh.passage[1], p) => (gh.passage[0], gh.passage[1]),
                    Some(gh) => (gh.passage[1], gh.passage[0]),
                    None => (q, q),
                };
                if ground.clear(p, a, Some(ei), false) && ground.clear(b, m, Some(ei), false) {
                    let path: Vec<Point> = [p, a, b, m].into_iter().fold(vec![], |mut path: Vec<Point>, x| {
                        if path.last().is_none_or(|&l| dist(l, x) > 0.1) {
                            path.push(x);
                        }
                        path
                    });
                    offer(&mut best, Link { cost: dist(p, a) + dist(a, b) + dist(b, m) - OLD_GATE, path, opens: None, cuts: false, through: true });
                }
            }
        }
        // A straight path on its side of the walls, or a street through a new gate.
        let mut starts: Vec<(f64, Point)> = vec![];
        for &p in &ends {
            let mut nearest = f64::INFINITY;
            for sg in grid.around(p, REACH).filter(|sg| on_main(sg)) {
                let (d, _, m) = g::distance(p, sg.a, sg.b);
                if d > REACH || d < 0.01 {
                    continue;
                }
                nearest = nearest.min(d);
                if ground.clear(p, m, None, false) {
                    offer(&mut best, Link { path: vec![p, m], opens: None, cuts: false, through: false, cost: d });
                } else if allow_new && let Some(gate) = new_gate(layout, &walls, &ground, p, m, GATE_GAP, &opened).filter(|gate| may_open(gate, p)) {
                    offer(&mut gated, Link { path: vec![p, gate.1, m], opens: Some(gate), cuts: false, through: true, cost: d + NEW_GATE });
                }
            }
            if nearest < REACH {
                starts.push((nearest, p));
            }
        }
        // Round the blocks, from the points of the piece nearest to the network.
        if best.is_none() {
            starts.sort_by(|a, b| a.0.total_cmp(&b.0));
            let goal = |q: Point| grid.around(q, GOAL).filter(|sg| on_main(sg)).map(|sg| g::distance(q, sg.a, sg.b)).filter(|d| d.0 < GOAL).min_by(|a, b| a.0.total_cmp(&b.0)).map(|d| d.2);
            for &(near, p) in starts.iter().take(STARTS) {
                let Some(path) = ground.route(p, &goal) else { continue };
                let cost = path.windows(2).map(|w| dist(w[0], w[1])).sum::<f64>();
                let end = path[path.len() - 1];
                if cost <= (DETOUR * near).max(REACH) {
                    offer(&mut best, Link { path, opens: None, cuts: false, through: standing.iter().any(|&q| dist(q, end) < GATE_REACH), cost });
                }
            }
        }
        let members: Vec<usize> = (0..own).filter(|&i| root[i] == piece).collect();
        let unlined = members.iter().all(|&i| !afloat(&net[i]) && !fronted(&ground.blocks, &net[i]) && !reaches_landing(&landings, &net[i]));
        // A lined piece with nothing within reach, or with blocks in every way (terraces behind a
        // row): the nearest street within `REACH` m across the blocks, or one within `FAR` m by a
        // path or a new gate.
        if best.is_none() && !unlined {
            let mut far_gate: Option<Link> = None;
            let mut ways: Vec<(f64, Point, Point)> = ends
                .iter()
                .flat_map(|&p| grid.around(p, FAR).filter(|sg| on_main(sg)).map(move |sg| (g::distance(p, sg.a, sg.b), p)).map(|((d, _, m), p)| (d, p, m)))
                .filter(|w| w.0 >= 0.1 && w.0 <= FAR)
                .collect();
            ways.sort_by(|a, b| a.0.total_cmp(&b.0));
            best = ways.iter().take(TRIES).find_map(|&(cost, p, m)| {
                if !safe(&[p, m]) { return None; }
                // Inside the walls a piece never opens a gate: a street across the blocks, `FAR` m at most.
                if cost <= REACH || held.is_some() && !alone {
                    ground.across(p, m).then(|| Link { path: vec![p, m], opens: None, cuts: true, through: false, cost })
                } else if ground.clear(p, m, None, false) {
                    Some(Link { path: vec![p, m], opens: None, cuts: false, through: false, cost })
                } else {
                    if allow_new && far_gate.is_none() {
                        far_gate = new_gate(layout, &walls, &ground, p, m, GATE_GAP, &opened).filter(|gate| may_open(gate, p)).map(|gate| Link { path: vec![p, gate.1, m], opens: Some(gate), cuts: false, through: true, cost });
                    }
                    None
                }
            });
            if best.is_none() && gated.is_none() {
                gated = far_gate;
            }
        }
        if best.is_none() {
            best = gated;
        }
        match best {
            Some(link) => {
                opened.extend(link.opens);
                out.push(link);
            }
            None if retained.is_none() && unlined => stray.extend(members),
            None => {}
        }
    }
    (out, stray)
}

/// A walled circuit, for the ground of a link: its reserve, the masses of its works, its gates.
struct Held<'a> {
    circuit: usize,
    reserve: Vec<(&'a Shape, Box2)>,
    works: Vec<(&'a Shape, Box2)>,
    gates: &'a [Point],
}

/// What a link may not run over.
pub(super) struct Ground<'a> {
    surface: Surface<'a>,
    blocks: Vec<(&'a Shape, Box2)>,
    held: Vec<Held<'a>>,
    walls: &'a WallIndex,
}

/// Every `STEP` m of the way from `a` to `b` is `ok`.
fn along(a: Point, b: Point, ok: impl Fn(Point) -> bool) -> bool {
    let steps = (dist(a, b) / STEP).ceil().max(1.0) as usize;
    (1..steps).all(|k| {
        let f = k as f64 / steps as f64;
        ok(pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f))
    })
}

fn within(list: &[(&Shape, Box2)], p: Point) -> bool {
    list.iter().any(|(s, bx)| p.x > bx.0 && p.x < bx.2 && p.y > bx.1 && p.y < bx.3 && g::contains(s, p))
}

/// A suburb link is a lane whose land is taken from ordinary blocks only. Fortification
/// ground, programme sites and other reserved parcels stay intact.
pub(super) const SUBURB_LANE: f64 = 3.0;
const SUBURB_STEP: f64 = 3.0;
const SUBURB_HOP: f64 = 4.5;

pub(super) struct SuburbGround<'a> {
    surface: Surface<'a>,
    exterior: g::ContainmentIndex,
    curtains: Vec<(&'a super::wall_index::Curtain, std::sync::Arc<super::wall_index::Near>, f64)>,
    blocked: Vec<(&'a Shape, Box2)>,
    grade: f64,
}

impl<'a> SuburbGround<'a> {
    pub(super) fn new(layout: &'a Layout, walls: &'a WallIndex, surface: Surface<'a>, at: Point, reach: f64) -> Self {
        let bounds = (at.x - reach, at.y - reach, at.x + reach, at.y + reach);
        let protected: std::collections::HashSet<_> = layout.programme.iter()
            .flat_map(|p| &p.reservations).map(|r| r.block).collect();
        let blocked = layout.blocks.iter().enumerate()
            .filter(|(i, b)| b.kind != "block" || protected.contains(i))
            .map(|(_, b)| &b.shape)
            // UrbanStructure.reserve is the land set aside for the town itself.
            // Only local reservations, water works and defences block its streets.
            .chain(layout.structure.iter().flat_map(|s| s.quays.iter().map(|q| &q.shape)
                .chain(s.waterways.iter().map(|w| &w.shape))))
            .chain(layout.enclosures.iter().flat_map(|e| e.reserve.iter()
                .chain(e.towers_detail.iter().map(|t| &t.footprint))
                .chain(e.gatehouses.iter().flat_map(|h| &h.masses))
                .chain(e.attached.iter().map(|h| &h.shape))
                .chain(e.bastions.iter().chain(&e.outworks).chain(&e.ditch).map(|w| &w.shape))))
            .map(|s| (s, g::bbox(s))).filter(|(_, b)| g::boxes_meet(*b, bounds)).collect();
        let curtains = walls.curtains.iter().map(|c| {
            let face = (layout.enclosures[c.enclosure].curtain_width_m - c.half).max(c.half);
            (c, c.near(face + SUBURB_LANE + 1.0), face)
        }).collect();
        let grade = layout.config.as_ref().map_or(0.18, |c| c.max_lane_grade);
        Self { surface, exterior: g::ContainmentIndex::new(&walls.curtains[0].ring), curtains, blocked, grade }
    }

    fn clear(&self, a: Point, b: Point) -> bool {
        let width = SUBURB_LANE * 0.5;
        if self.exterior.contains(a) || self.exterior.contains(b)
            || self.curtains.iter().any(|(_, near, face)| near.distance(a, b) < face + width + 0.4)
            || !crate::urban::routing::segment_clear(self.surface, a, b, self.grade)
        { return false; }
        let open = |p| !self.surface.wet(p) && !within(&self.blocked, p)
            && !self.curtains.iter().any(|(c, _, _)| !c.bands().is_empty() && c.envelope(p, width));
        let u = dir(a, b);
        let n = (-u.1, u.0);
        [-width, 0.0, width].into_iter().all(|d| {
            let a = super::geometry::add(a, n, d);
            let b = super::geometry::add(b, n, d);
            open(a) && open(b) && along(a, b, &open)
                && self.surface.geometry.is_none_or(|geo| geo.segment_dry(a, b))
        })
    }

    pub(super) fn valid(&self, path: &[Point]) -> bool {
        path.windows(2).all(|p| self.clear(p[0], p[1])) &&
        g::ribbon(path, &vec![SUBURB_LANE; path.len()]).into_iter().all(|ribbon| {
            let b = g::bbox(&ribbon);
            self.blocked.iter().all(|(s, bb)| !g::boxes_meet(b, *bb)
                || g::intersection(s, &ribbon).iter().map(g::area).sum::<f64>() < 0.01)
        })
    }
}

pub(super) fn suburb_link(
    ground: &SuburbGround<'_>,
    starts: &[Point],
    goals: &[Street],
    reach: f64,
) -> Option<Vec<Point>> {
    let &origin = starts.first()?;
    let clear = |a, b| ground.clear(a, b);
    let goals = StreetGrid::new(goals);
    let hit = |p: Point| goals.around(p, SUBURB_HOP).map(|s| g::distance(p, s.a, s.b))
        .filter(|&(d, _, _)| d <= SUBURB_HOP)
        .filter(|&(_, _, q)| clear(p, q))
        .min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, _, q)| q);
    let n = (reach / SUBURB_STEP).ceil() as i32;
    let side = (2 * n + 1) as usize;
    let at = |i: i32, j: i32| pt(origin.x + f64::from(i) * SUBURB_STEP, origin.y + f64::from(j) * SUBURB_STEP);
    let index = |i: i32, j: i32| (j + n) as usize * side + (i + n) as usize;
    let mut previous = vec![usize::MAX; side * side];
    let mut cost = vec![usize::MAX; side * side];
    let mut queue = BinaryHeap::new();
    for (si, &p) in starts.iter().enumerate() {
        let i = ((p.x - origin.x) / SUBURB_STEP).round() as i32;
        let j = ((p.y - origin.y) / SUBURB_STEP).round() as i32;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let (x, y) = (i + dx, j + dy);
                if x.abs() > n || y.abs() > n { continue; }
                let q = at(x, y);
                let k = index(x, y);
                let d = (dist(p, q) * 100.0).round() as usize;
                if d < cost[k] && clear(p, q) {
                    cost[k] = d;
                    previous[k] = cost.len() + si;
                    queue.push(Reverse((d, x, y)));
                }
            }
        }
    }
    while let Some(Reverse((walked, i, j))) = queue.pop() {
        let mut k = index(i, j);
        if walked != cost[k] { continue; }
        let p = at(i, j);
        if let Some(q) = hit(p) {
            let mut path = vec![q];
            while k < cost.len() {
                path.push(at((k % side) as i32 - n, (k / side) as i32 - n));
                k = previous[k];
            }
            path.push(starts[k - cost.len()]);
            path.reverse();
            path.dedup_by(|a, b| dist(*a, *b) < 1e-6);
            if path.len() < 2 { return Some(path); }
            let mut taut = vec![path[0]];
            let mut k = 0;
            while k + 1 < path.len() {
                k = (k + 2..path.len()).rev().find(|&j| clear(path[k], path[j])).unwrap_or(k + 1);
                taut.push(path[k]);
            }
            if ground.valid(&taut) { return Some(taut); }
            if ground.valid(&path) { return Some(path); }
        }
        for (di, dj) in [(1_i32, 0_i32), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
            let (x, y) = (i + di, j + dj);
            if x.abs() > n || y.abs() > n { continue; }
            let d = walked + if di != 0 && dj != 0 { 424 } else { 300 };
            let k = index(x, y);
            if d as f64 <= reach * 100.0 && d < cost[k] && clear(p, at(x, y)) {
                cost[k] = d;
                previous[k] = index(i, j);
                queue.push(Reverse((d, x, y)));
            }
        }
    }
    None
}

impl<'a> Ground<'a> {
    pub(super) fn new(layout: &'a Layout, walls: &'a WallIndex, surface: Surface<'a>) -> Self {
        let boxed = |s: &'a Shape| (s, g::bbox(s));
        let works = |e: &'a Enclosure| e.towers_detail.iter().map(|t| &t.footprint).chain(e.gatehouses.iter().flat_map(|gh| gh.masses.iter())).map(boxed).collect();
        Ground {
            surface,
            blocks: layout.blocks.iter().map(|b: &Block| &b.shape).filter(|s| s.outer.len() >= 3).map(boxed).collect(),
            held: layout.enclosures.iter().enumerate().filter(|(_, e)| walled(e)).map(|(i, e)| Held { circuit: i, reserve: e.reserve.iter().map(boxed).collect(), works: works(e), gates: &e.gates }).collect(),
            walls,
        }
    }
    /// `p` is open ground: dry, off the works, off the reserve of every circuit but the one a link
    /// passes (`through`) unless a gate of that circuit stands within `GATE_REACH` m, and off their
    /// moats (`LIP`).
    fn open(&self, p: Point, through: Option<usize>) -> bool {
        !self.surface.wet(p)
            && !self.walls.curtains.iter().any(|c| Some(c.enclosure) != through && c.envelope(p, LIP))
            && !self.held.iter().any(|h| within(&h.works, p) || Some(h.circuit) != through && within(&h.reserve, p) && h.gates.iter().all(|&q| dist(q, p) >= GATE_REACH))
    }
    /// A link may stand on `p`: open ground off the blocks; with `cut`, a block within `CUT` m of the
    /// curtain it passes is open to it.
    fn free(&self, p: Point, through: Option<usize>, cut: bool) -> bool {
        self.open(p, through) && (!within(&self.blocks, p) || cut && through.and_then(|i| self.walls.of(i)).is_some_and(|c| c.near(CUT).distance(p, p) < CUT))
    }
    /// The way from `a` to `b` stays clear of every curtain but the one it passes.
    fn off_curtains(&self, a: Point, b: Point, through: Option<usize>) -> bool {
        !self.walls.curtains.iter().any(|c| Some(c.enclosure) != through && c.near(tol::CROSSING_CELL).distance(a, b) < c.body_half + 1.0)
    }
    /// The straight way from `a` to `b` over ground a link may take (`free`, `off_curtains`).
    pub(super) fn clear(&self, a: Point, b: Point, through: Option<usize>, cut: bool) -> bool {
        self.off_curtains(a, b, through) && along(a, b, |p| self.free(p, through, cut))
    }
    /// The straight way from `a` to `b` on one side of the walls, over open ground and any block.
    fn across(&self, a: Point, b: Point) -> bool {
        self.off_curtains(a, b, None) && along(a, b, |p| self.open(p, None))
    }
    /// The length (m) of the straight way from `a` to `b` over the blocks, and the blocks it crosses.
    fn built(&self, a: Point, b: Point) -> (f64, usize) {
        let steps = (dist(a, b) / STEP).ceil().max(1.0) as usize;
        let mut crossed: Vec<usize> = vec![];
        let mut over = 0;
        for k in 0..steps {
            let f = (k as f64 + 0.5) / steps as f64;
            let p = pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
            if let Some(i) = self.blocks.iter().position(|(s, bx)| p.x > bx.0 && p.x < bx.2 && p.y > bx.1 && p.y < bx.3 && g::contains(s, p)) {
                over += 1;
                if !crossed.contains(&i) {
                    crossed.push(i);
                }
            }
        }
        (f64::from(over) * dist(a, b) / steps as f64, crossed.len())
    }
    /// The shortest way from `p` to a point `goal` accepts, over the free points of a `STEP` lattice
    /// within `REACH` m of `p`, on one side of the walls, pulled taut.
    fn route(&self, p: Point, goal: &impl Fn(Point) -> Option<Point>) -> Option<Vec<Point>> {
        let n = (REACH / STEP) as i32;
        let side = (2 * n + 1) as usize;
        let at = |i: i32, j: i32| pt(p.x + i as f64 * STEP, p.y + j as f64 * STEP);
        let index = |i: i32, j: i32| (j + n) as usize * side + (i + n) as usize;
        let mut from = vec![usize::MAX; side * side];
        from[index(0, 0)] = index(0, 0);
        let mut queue = VecDeque::from([(0, 0)]);
        while let Some((i, j)) = queue.pop_front() {
            if let Some(m) = goal(at(i, j)) {
                let mut path = vec![m];
                let mut k = index(i, j);
                loop {
                    path.push(at((k % side) as i32 - n, (k / side) as i32 - n));
                    if from[k] == k {
                        break;
                    }
                    k = from[k];
                }
                path.reverse();
                // Taut: each point runs straight to the farthest it sees.
                let mut taut = vec![path[0]];
                let mut k = 0;
                while k + 1 < path.len() {
                    k = (k + 2..path.len()).rev().find(|&l| self.clear(path[k], path[l], None, false)).unwrap_or(k + 1);
                    taut.push(path[k]);
                }
                return Some(taut);
            }
            for (di, dj) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (a, b) = (i + di, j + dj);
                if a.abs() > n || b.abs() > n || from[index(a, b)] != usize::MAX {
                    continue;
                }
                let q = at(a, b);
                if self.free(q, None, false) && self.off_curtains(q, q, None) {
                    from[index(a, b)] = index(i, j);
                    queue.push_back((a, b));
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_fixtures::{N, built, street, surface};
    use super::*;

    #[test]
    fn short_wall_links_keep_their_axis_but_a_reserve_is_not_frontage() {
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "links", "culture": "norse-ringfort", "center": {"x": 100.0, "y": 100.0},
            "streets": [], "quarters": [], "blocks": [], "warnings": []
        })).unwrap();
        layout.enclosures.push(Enclosure {
            path: vec![pt(0.,0.), pt(200.,0.), pt(200.,200.), pt(0.,200.), pt(0.,0.)],
            style: "curtain".into(), gates: vec![pt(150.,0.)], ..Default::default()
        });
        let block = |kind: &str, a, b| Block {
            shape: g::rectangle(a, 4., b, 25.), kind: kind.into(), quarter: 0,
            axis: pt(1.,0.), zone: "middle".into(), phase: None,
        };
        layout.blocks = vec![block("reserve", 5., 180.), block("block", 60., 80.)];
        layout.streets = [20., 60., 145.].map(|x| street(&[(x,3.), (x+8.,3.)], 1, 5.)).to_vec();
        let walls = WallIndex::new(&layout.enclosures, &layout.streets);
        let path = layout.streets[0].path.clone();
        classify_wall_links(&mut layout, &walls);
        assert_eq!(layout.streets[0].path, path);
        assert_eq!(layout.streets[0].role, "track");
        assert_eq!(layout.streets[0].widths, [2.,2.]);
        assert_eq!(layout.streets[1].role, "street");
        assert_eq!(layout.streets[2].role, "street");
    }

    #[test]
    fn growth_rejoins_an_outside_street_without_replacing_the_gate_or_old_roads() {
        let (water, height) = (vec![0u8; N * N], vec![10.0f32; N * N]);
        let (e, mut streets) = built("flanked", "wall", &water, 60_000);
        let gates = e.gates.clone();
        let inherited = streets.clone();
        streets.push(street(&[(600.0, 1040.0), (600.0, 1240.0)], 3, 4.0));
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "growth", "culture": "medina", "center": {"x": 1000.0, "y": 1000.0},
            "streets": [], "quarters": [], "blocks": [], "warnings": []
        })).unwrap();
        layout.streets = streets;
        layout.enclosures = vec![e];
        reconnect_growth(&mut layout, &[], surface(&height, &water), 0, inherited.len(), 1);
        assert_eq!(layout.streets.len(), inherited.len() + 2);
        for (old, present) in inherited.iter().zip(&layout.streets) {
            assert_eq!(old.path, present.path);
        }
        let link = layout.streets.last().unwrap();
        assert!(dist(link.path[0], pt(600.0, 1040.0)) < 0.1);
        assert!((link.path.last().unwrap().y - 1008.0).abs() < 2.0);
        assert_eq!(layout.enclosures[0].gates, gates);
    }

    #[test]
    fn growth_leaves_no_street_for_a_lot_beyond_the_reachable_network() {
        let (water, height) = (vec![0u8; N * N], vec![10.0f32; N * N]);
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "growth", "culture": "medina", "center": {"x": 1000.0, "y": 1000.0},
            "streets": [], "quarters": [], "blocks": [], "warnings": []
        })).unwrap();
        layout.streets.push(street(&[(900., 800.), (900., 1200.)], 1, 5.));
        layout.streets.push(street(&[(300., 850.), (300., 940.)], 3, 4.));
        layout.blocks.push(Block {
            shape: g::rectangle(302., 860., 345., 930.), kind: "block".into(), quarter: 0,
            axis: pt(1.,0.), zone: "middle".into(), phase: None,
        });
        reconnect_growth(&mut layout, &[], surface(&height, &water), 0, 1, 0);
        assert_eq!(layout.streets.len(), 1);
        assert_eq!(layout.streets[0].path[0].x, 900.);
    }

    /// A street outside the wall, 30 m from the road to the gate, is joined to it by a path; one out of
    /// reach, with no block along it, goes.
    #[test]
    fn an_outside_piece_is_joined_by_a_path_and_a_way_to_nothing_goes() {
        let (water, height) = (vec![0u8; N * N], vec![10.0f32; N * N]);
        let (e, mut streets) = built("flanked", "wall", &water, 60_000);
        streets.push(street(&[(600.0, 1040.0), (600.0, 1240.0)], 3, 4.0));
        streets.push(street(&[(300.0, 1300.0), (300.0, 1500.0)], 3, 4.0));
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "connect", "culture": "european-organic", "center": {"x": 1000.0, "y": 1000.0},
            "streets": [], "quarters": [], "blocks": [], "warnings": []
        }))
        .unwrap();
        let before = streets.len();
        layout.streets = streets;
        layout.enclosures = vec![e];
        connect_pieces(&mut layout, &[], surface(&height, &water), true);
        assert_eq!(layout.streets.len(), before, "one path laid, one stray piece removed");
        let link = layout.streets.last().unwrap();
        assert_eq!(link.role, "track");
        assert!(dist(link.path[0], pt(600.0, 1040.0)) < 0.1 && (link.path[1].y - 1008.0).abs() < 2.0, "{:?}", link.path);
        assert!(!layout.streets.iter().any(|s| s.path[0].x == 300.0), "the piece out of reach is gone");
    }
}
