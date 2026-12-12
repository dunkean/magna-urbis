//! Street ends a curtain cut: each resolves to an end the town could have built with the wall standing.

use crate::urban::{Block, Enclosure, Layout, Point, Shape, Street, Surface, WallNote, geometry as g, network};
use super::connect::Ground;
use super::gate_budget;
use super::geometry::{dist, pt};
use super::wall_index::{Curtain, Near, Seg, StreetGrid, WallIndex, tol};
use std::sync::Arc;

#[cfg(test)]
#[path = "cut_ends_tests.rs"]
mod tests;

/// An end within this distance (m) of a curtain face was left there by the wall.
pub(in super::super) const NEAR_WALL: f64 = 30.0;
/// The last `SERVE` m of a street serve a block (or an outer lean-to) when it lies within the street's
/// half width plus `FRONT_GAP` m of them: a dead end that serves its lots is a real close.
pub(in super::super) const SERVE: f64 = 15.0;
pub(in super::super) const FRONT_GAP: f64 = 4.0;
use tol::GATE_CLEAR;
/// Longest link (m) along the wall from an outer end to another street (an extramural lane), and from an
/// inner end (a short close along the wall, a wall-lane).
const OUT_LINK: f64 = 60.0;
const IN_LINK: f64 = 25.0;
/// A main road's loose end this near (m) a curtain line is a wall end of the audit (W9).
const MAIN_END: f64 = 34.0;
/// A street end this near (m) a road of the request runs on along it.
const ON_ROAD: f64 = 0.6;
/// A link that folds back leaves the street this far (m) back from its end at most.
const LEAVE: f64 = 15.0;
use tol::T_JOIN;

/// Shapes a street end may serve, with their boxes: blocks and outer lean-tos.
pub(in super::super) struct Frontage(Vec<(Shape, [f64; 4])>);

impl Frontage {
    pub(in super::super) fn new(blocks: &[Block], enclosures: &[Enclosure]) -> Self {
        let shapes = blocks.iter().map(|b| &b.shape).chain(enclosures.iter().flat_map(|e| e.attached.iter().map(|a| &a.shape)));
        Self(shapes.filter(|s| s.outer.len() >= 3).map(|s| (s.clone(), bbox(&s.outer))).collect())
    }
    /// Within `reach` of a frontage edge, or inside one.
    fn near(&self, p: Point, reach: f64) -> bool {
        self.0.iter().any(|(s, b)| {
            p.x >= b[0] - reach && p.x <= b[2] + reach && p.y >= b[1] - reach && p.y <= b[3] + reach
                && (ring_distance(&s.outer, p) <= reach || g::contains(s, p))
        })
    }
    fn inside(&self, p: Point) -> bool {
        self.0.iter().any(|(s, b)| p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3] && g::contains(s, p) && ring_distance(&s.outer, p) > 0.5)
    }
    /// The last `SERVE` m of `path` (walked from its last point) front a block or a lean-to.
    pub(in super::super) fn serves(&self, path: &[Point], half: f64) -> bool {
        let reach = half + FRONT_GAP;
        let mut walked = 0.0;
        for w in path.windows(2).rev() {
            let l = dist(w[0], w[1]);
            let steps = (l / 2.0).ceil().max(1.0) as usize;
            for k in 0..=steps {
                let t = k as f64 / steps as f64;
                if walked + l * t > SERVE {
                    return false;
                }
                if self.near(pt(w[1].x + (w[0].x - w[1].x) * t, w[1].y + (w[0].y - w[1].y) * t), reach) {
                    return true;
                }
            }
            walked += l;
        }
        false
    }
}

fn bbox(ring: &[Point]) -> [f64; 4] {
    ring.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)])
}

fn ring_distance(ring: &[Point], p: Point) -> f64 {
    (0..ring.len()).map(|k| g::distance(p, ring[k], ring[(k + 1) % ring.len()]).0).fold(f64::INFINITY, f64::min)
}

/// Streets that pass a curtain on a deck or along the water, and the wall-lanes: never cut ends.
/// Reach (m) around a street end or a landing within which a road of the request is read for a curtain
/// crossing: an end the wall left (`MAIN_END`, `FLOAT_REACH`) and the curtain beyond it.
const THROUGH: f64 = 45.0;

/// A road of the request near `p` crosses a curtain away from its gates within `THROUGH` m: it does not
/// run on in the regional network from there. The network passes a wall only at a gate (the page draws
/// no regional road through a curtain), so an end or a landing on that road is judged as a loose one.
fn request_through_wall(request: &StreetGrid, walls: &WallIndex, enclosures: &[Enclosure], p: Point) -> bool {
    request.around(p, THROUGH).filter(|sg| g::distance(p, sg.a, sg.b).0 <= THROUGH).any(|sg| {
        walls.curtains.iter().any(|c| {
            let e = &enclosures[c.enclosure];
            c.path.windows(2).filter_map(|w| g::segment_hit(sg.a, sg.b, w[0], w[1])).any(|(_, q)| dist(q, p) <= THROUGH && !gated(e, q))
        })
    })
}

/// Within `GATE_CLEAR` m of a gate or a gatehouse passage of `e`.
fn gated(e: &Enclosure, q: Point) -> bool {
    e.gates.iter().any(|&o| dist(o, q) < GATE_CLEAR) || e.gatehouses.iter().any(|gh| g::distance(q, gh.passage[0], gh.passage[1]).0 < GATE_CLEAR)
}

/// Margin (m) beyond half a curtain's body that a deck's ribbon keeps from it, away from the gates.
const FOOT_MARGIN: f64 = 1.0;

fn exempt(s: &Street) -> bool {
    gate_budget::water_way(s, false) || matches!(s.role.as_str(), "causeway")
}

/// Invariant (a street cut by a wall ends where the town could have ended it): a dead end within
/// `NEAR_WALL` m of a curtain face, away from its gates, that serves no block or lean-to over its last
/// `SERVE` m either
/// - runs on along the wall to the nearest street on its side (`OUT_LINK` outside: an extramural lane
///   to the gate road; `IN_LINK` inside: a close onto the wall-lane or the next street), clear of the
///   curtain, its reserve, the blocks and the water; or
/// - goes back to the last point that serves a block, else to its last junction, else whole.
///
/// A link that would fold the street into a V (`network::runs_on`, a seeded share `improvisation` left as
/// drawn) gives way to the next clear one; where every clear link folds, the nearest leaves the street
/// before the apex (`network::leave_for`, `LEAVE` m back at most, the tail beyond goes), else it is laid
/// as it is: the end stays joined. A link that folds back beside the street itself
/// (`network::folds_on_itself`) only doubles it: it is no link.
///
/// A dead end that serves its lots stays as the curtain cut stopped it (`STOP_SHORT` short of the face).
/// `walls` indexes `enclosures`.
///
/// With `main` (the regional roads of the request), a main road never ends at a
/// wall either (W9): the loose end of a main street (rank 0–1), a regional road, an approach or an
/// outbound road beside a curtain runs on to the nearest street on its side like any other end, lots
/// or not; where no link is clear, the stretch beyond its last junction is the close of the lots it
/// serves, no main road any more (a street of rank 2). An end on a road of the request is no loose
/// end: the road runs on in the regional network. The ramp of a bridge is such a main road: its deck was
/// judged first (`resolve_decks`), so what is left of it beside a wall is led on or closes like the others.
pub(super) fn resolve_ends(streets: &mut Vec<Street>, walls: &WallIndex, enclosures: &[Enclosure], blocks: &[Block], surface: Surface<'_>, main: Option<&[Street]>, improvisation: f64) -> Vec<(usize, WallNote)> {
    struct Wall<'a> {
        near: Arc<Near>,
        half: f64,
        ring: &'a Shape,
        e: &'a Enclosure,
        enclosure: usize,
    }
    let walls_index = walls;
    let walls: Vec<Wall> = walls
        .curtains
        .iter()
        .map(|c: &Curtain| Wall { near: c.near(c.body_half + NEAR_WALL.max(OUT_LINK)), half: c.body_half, ring: &c.ring, e: &enclosures[c.enclosure], enclosure: c.enclosure })
        .collect();
    let mut notes: Vec<(usize, WallNote)> = vec![];
    if walls.is_empty() {
        return notes;
    }
    let request = main.map(StreetGrid::new);
    let on_road = |p: Point| request.as_ref().is_some_and(|r| r.around(p, ON_ROAD).any(|sg| g::distance(p, sg.a, sg.b).0 < ON_ROAD) && !request_through_wall(r, walls_index, enclosures, p));
    // Ends that become the close of their lots: (street, at its last point).
    let mut closes: Vec<(usize, bool)> = vec![];
    let frontage = Frontage::new(blocks, enclosures);
    // Street segments by cell (a snapshot: the ends are cut below).
    let grid = StreetGrid::new(streets);
    let meets = |i: usize, p: Point| grid.at(p).iter().any(|s| s.street != i && g::distance(p, s.a, s.b).0 < T_JOIN);
    let near_gate = |w: &Wall, p: Point| {
        w.e.gates.iter().any(|&q| dist(q, p) < GATE_CLEAR) || w.e.gatehouses.iter().any(|gh| g::distance(p, gh.passage[0], gh.passage[1]).0 < GATE_CLEAR)
    };
    let reserved = |p: Point| walls.iter().any(|w| w.e.reserve.iter().any(|r| g::contains(r, p)));
    // A straight link from `q` to `t` on the same side of every curtain, clear of the curtain bodies,
    // their reserve, the blocks and the water.
    let clear = |q: Point, t: Point| {
        let steps = (dist(q, t) / 0.5).ceil().max(1.0) as usize;
        walls.iter().all(|w| w.near.distance(q, t) > w.half + 1.0)
            && (1..steps).all(|k| {
                let f = k as f64 / steps as f64;
                let s = pt(q.x + (t.x - q.x) * f, q.y + (t.y - q.y) * f);
                !surface.wet(s) && !reserved(s) && !frontage.inside(s)
            })
    };
    let linkable: Vec<bool> = streets.iter().map(|s| !exempt(s) || s.role == "wall-lane").collect();
    // Nearest clear point on another street within `reach` of the end `q` of `path` (its segments' feet
    // and a point every metre): the nearest with no V at the end, else the nearest that does not fold back
    // beside the street itself (`network::folds_on_itself`, `half` m wide each side).
    let link = |i: usize, path: &[Point], half: f64, reach: f64| -> Option<(usize, Point)> {
        let q = path[path.len() - 1];
        let mut options: Vec<(f64, usize, Point)> = vec![];
        for &Seg { street: j, a, b, .. } in grid.around(q, reach) {
            if j == i || !linkable[j] {
                continue;
            }
            let (d, _, p) = g::distance(q, a, b);
            if d > reach {
                continue;
            }
            options.push((d, j, p));
            let steps = dist(a, b).floor() as usize;
            options.extend((0..=steps).map(|k| {
                let f = if steps == 0 { 0.0 } else { k as f64 / steps as f64 };
                let p = pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
                (dist(q, p), j, p)
            }).filter(|o| o.0 <= reach));
        }
        options.sort_by(|a, b| a.0.total_cmp(&b.0));
        options.dedup_by(|a, b| a.1 == b.1 && dist(a.2, b.2) < 1e-6);
        let mut nearest = None;
        for (_, j, p) in options.into_iter().take(48).filter(|&(_, _, p)| clear(q, p)) {
            if network::runs_on(path, p, improvisation) {
                return Some((j, p));
            }
            if nearest.is_none() && !network::folds_on_itself(path, p, half) {
                nearest = Some((j, p));
            }
        }
        nearest
    };
    let mut joins: Vec<(usize, Point)> = vec![];
    let mut gone = vec![false; streets.len()];
    for i in 0..streets.len() {
        if exempt(&streets[i]) || streets[i].path.len() < 2 {
            continue;
        }
        for end in [true, false] {
            if gone[i] {
                break;
            }
            let s = &streets[i];
            let n = s.path.len();
            let p = if end { s.path[n - 1] } else { s.path[0] };
            if meets(i, p) || s.path[1..n - 1].iter().any(|&q| dist(q, p) < T_JOIN) {
                continue;
            }
            let high = main.is_some() && (s.rank <= 1 || matches!(s.role.as_str(), "regional" | "approach" | "outbound"));
            let Some(w) = walls.iter().find(|w| w.near.distance(p, p) < if high { (w.half + NEAR_WALL).max(MAIN_END) } else { w.half + NEAR_WALL }) else { continue };
            if walls.iter().any(|w| near_gate(w, p)) {
                continue;
            }
            if high && on_road(p) {
                notes.push((w.enclosure, WallNote { rule: "W9".into(), at: p, reason: "the street ends on a road of the request (as joined to the neighbours): it runs on in the regional network".into() }));
                continue;
            }
            // Walked from this end.
            let mut path = s.path.clone();
            let mut widths = s.widths.clone();
            widths.resize(path.len(), widths.last().copied().unwrap_or(4.0));
            if !end {
                path.reverse();
                widths.reverse();
            }
            let half = widths.last().copied().unwrap_or(4.0) * 0.5;
            let serves = frontage.serves(&path, half);
            if serves && !high {
                continue;
            }
            let inside = g::contains(w.ring, p);
            // The ribbon of a main road already touches a street on its side of every curtain (an end led
            // to a gate that closed since): it joins it, nothing new is laid on the ground.
            let touch = if high {
                let before = path[path.len() - 2];
                grid.around(p, half + 1.0)
                    .filter(|sg| sg.street != i && linkable[sg.street])
                    .map(|sg| (g::distance(p, sg.a, sg.b), sg.street))
                    .filter(|(d, _)| d.0 <= half + 1.0 && walls.iter().all(|w| g::contains(w.ring, d.2) == g::contains(w.ring, before)))
                    .min_by(|a, b| a.0.0.total_cmp(&b.0.0))
                    .map(|(d, j)| (j, d.2))
            } else {
                None
            };
            if let Some((j, t)) = touch.or_else(|| link(i, &path, half, if inside { IN_LINK } else { OUT_LINK })) {
                if let Some((k, r)) = network::leave_for(&path, t, network::free_tail(&path, LEAVE, |q| meets(i, q)), improvisation, |r| clear(r, t)).filter(|&(k, _)| k + 1 < path.len()) {
                    let w = widths[k];
                    path.truncate(k + 1);
                    widths.truncate(k + 1);
                    path.push(r);
                    widths.push(w);
                }
                path.push(t);
                widths.push(half * 2.0);
                joins.push((j, t));
            } else if serves {
                closes.push((i, end));
                continue;
            } else {
                // Back to the last point that serves a block or meets another street.
                let mut cut: Option<(usize, Point)> = None;
                'walk: for k in (0..path.len() - 1).rev() {
                    let (a, b) = (path[k], path[k + 1]);
                    let steps = (dist(a, b) / 0.5).ceil().max(1.0) as usize;
                    for m in 1..=steps {
                        let f = m as f64 / steps as f64;
                        let q = pt(b.x + (a.x - b.x) * f, b.y + (a.y - b.y) * f);
                        if meets(i, q) || frontage.near(q, half + FRONT_GAP) {
                            cut = Some((k, q));
                            break 'walk;
                        }
                    }
                }
                match cut {
                    Some((k, q)) => {
                        let wq = widths[k];
                        path.truncate(k + 1);
                        widths.truncate(k + 1);
                        if dist(*path.last().unwrap(), q) > 1e-3 {
                            path.push(q);
                            widths.push(wq);
                        }
                        gone[i] = path.len() < 2 || path.windows(2).map(|w| dist(w[0], w[1])).sum::<f64>() < 1.0;
                        // Cut back to the lots it serves, not to a junction: their close.
                        if high && !gone[i] && !meets(i, q) {
                            closes.push((i, end));
                        }
                    }
                    None => gone[i] = true,
                }
            }
            if !end {
                path.reverse();
                widths.reverse();
            }
            let s = &mut streets[i];
            s.path = path;
            s.widths = widths;
        }
    }
    // A link ends on a vertex of its target: the junction is in the graph.
    for (j, t) in joins {
        let s = &mut streets[j];
        if gone[j] || s.path.len() < 2 || s.path.iter().any(|&p| dist(p, t) < 1e-6) {
            continue;
        }
        s.widths.resize(s.path.len(), s.widths.last().copied().unwrap_or(4.0));
        let (m, (d, u, _)) = (0..s.path.len() - 1).map(|m| (m, g::distance(t, s.path[m], s.path[m + 1]))).min_by(|a, b| a.1.0.total_cmp(&b.1.0)).unwrap();
        if d < 1e-3 {
            let w = s.widths[m] + (s.widths[m + 1] - s.widths[m]) * u;
            s.path.insert(m + 1, t);
            s.widths.insert(m + 1, w);
        }
    }
    // The close of its lots: the stretch beyond the last junction is no main road.
    let mut spurs: Vec<Street> = vec![];
    for (i, end) in closes {
        if gone[i] || streets[i].path.len() < 2 {
            continue;
        }
        let s = &mut streets[i];
        s.widths.resize(s.path.len(), s.widths.last().copied().unwrap_or(4.0));
        if !end {
            s.path.reverse();
            s.widths.reverse();
        }
        let n = s.path.len();
        // The grid is a snapshot: a vertex of the street as it was meets what it met.
        let junction = (1..n - 1).rev().find(|&k| meets(i, s.path[k]));
        let role = if matches!(s.role.as_str(), "lane" | "close" | "street") { s.role.clone() } else { "street".into() };
        let rank = s.rank.max(2);
        match junction {
            Some(m) => {
                spurs.push(Street { path: s.path[m..].to_vec(), widths: s.widths[m..].to_vec(), rank, role });
                s.path.truncate(m + 1);
                s.widths.truncate(m + 1);
            }
            // The whole street beyond its far junction; a street that joins no other is the network of
            // its piece (the one street of a village), no close of anything.
            None if meets(i, s.path[0]) => (s.rank, s.role) = (rank, role),
            None => {
                if let Some(w) = walls.iter().min_by(|a, b| a.near.distance(s.path[n - 1], s.path[n - 1]).total_cmp(&b.near.distance(s.path[n - 1], s.path[n - 1]))) {
                    notes.push((w.enclosure, WallNote { rule: "W9".into(), at: s.path[n - 1], reason: "the street joins no other street: it is the whole network of its piece, not the close of a main road".into() }));
                }
            }
        }
        if !end {
            let s = &mut streets[i];
            s.path.reverse();
            s.widths.reverse();
        }
    }
    let mut k = 0;
    streets.retain(|_| {
        k += 1;
        !gone[k - 1]
    });
    streets.extend(spurs);
    notes
}

/// What a deck lands on leads on when the street within `DECK_WALK` m of the landing (the deck aside)
/// holds more than `DECK_DEAD_END` m, or reaches the main network: the measure of the audit (W7).
const DECK_DEAD_END: f64 = 60.0;
const DECK_WALK: f64 = 400.0;
/// A landing within `tol::FLOAT_REACH` m of a curtain is at the wall; the piece it lands on is led to the
/// network `DECK_LEAD` m away at most, by a way `LEAD_WIDTH` m wide.
const DECK_LEAD: f64 = 60.0;
const LEAD_WIDTH: f64 = 5.0;
/// A piece of network this short (m), joined to nothing beside a curtain, is a leftover of the wall cuts.
const ORPHAN: f64 = 150.0;

fn deck(s: &Street) -> bool {
    matches!(s.role.as_str(), "bridge" | "ford" | "causeway")
}

/// A main road: beside a curtain, the hang of a deck that went does not take it back (`resolve_ends` judges
/// its end).
fn main_road(s: &Street) -> bool {
    s.rank <= 1 || matches!(s.role.as_str(), "regional" | "outbound")
}

/// Step 6 of the derivation, decks at the walls (W7: both ends of a deck are on the network, and what it
/// lands on leads on), on the streets the walls left and the regional `roads` of the request:
/// - a deck end that meets no street, or lands on a dead end or an island, beside a curtain
///   (`FLOAT_REACH` m: the strip between the water and the wall): the piece it lands on is led along the
///   wall to the nearest street of the main network on its side of every curtain (the gate street, a
///   lane outside the wall), by a straight way `DECK_LEAD` m long at most over ground a link may take
///   (`connect::Ground`); with no such way the deck goes, unless it is the only way to the lots of that
///   piece (an exception);
/// - away from the walls, a deck end that meets no street goes with its deck;
/// - a street left hanging where a deck that went landed goes back to its last junction, whole without
///   one (a main road within `MAIN_END` m of a curtain stays: `resolve_ends` judges its end); a road
///   reaches water only over a deck;
/// - a piece under `ORPHAN` m joined to nothing, beside a curtain, holding a deck or made of wall-lanes
///   only, goes whole;
/// - a deck whose ribbon lands under a curtain's footprint (half its body plus `FOOT_MARGIN`) away from its
///   gates goes: only a wall crossing at a gate lies under a curtain.
///
/// A deck these rules leave with a problem (it lands on a dead end or an island away from the walls, or
/// on a road of the request only) is returned per nearest circuit as an exception. A road of the request
/// that runs on through a curtain away from its gates (`request_through_wall`) is no way on.
pub(super) fn resolve_decks(layout: &mut Layout, walls: &WallIndex, roads: &[Street], surface: Surface<'_>) -> Vec<(usize, WallNote)> {
    let near: Vec<(Arc<Near>, usize)> = walls.curtains.iter().map(|c| (c.near(tol::FLOAT_REACH), c.enclosure)).collect();
    if near.is_empty() {
        return vec![];
    }
    let at_wall = |p: Point| near.iter().any(|(w, _)| w.distance(p, p) < tol::FLOAT_REACH);
    // The footprint of each curtain: its line, half its body plus `FOOT_MARGIN`, its circuit.
    let foot: Vec<(Arc<Near>, f64, usize)> = walls.curtains.iter().map(|c| (c.near(tol::FLOAT_REACH), c.body_half + FOOT_MARGIN, c.enclosure)).collect();
    let nearest_circuit = |p: Point| {
        walls.curtains.iter().map(|c| (c.path.windows(2).map(|w| g::distance(p, w[0], w[1]).0).fold(f64::INFINITY, f64::min), c.enclosure)).min_by(|a, b| a.0.total_cmp(&b.0)).map_or(0, |d| d.1)
    };
    let length = |s: &Street| s.path.windows(2).map(|w| dist(w[0], w[1])).sum::<f64>();
    let request = StreetGrid::new(roads);
    // Bounded: each round removes a deck or a street, or lays a way that joins a piece to the network.
    for _ in 0..8 {
        let own = layout.streets.len();
        let net: Vec<Street> = layout.streets.iter().chain(roads).cloned().collect();
        let grid = StreetGrid::new(&net);
        let touch = |i: usize, p: Point| -> Vec<usize> {
            let mut out: Vec<usize> = grid.at(p).iter().filter(|sg| sg.street != i && g::distance(p, sg.a, sg.b).0 < tol::VERTEX_JOIN).map(|sg| sg.street).collect();
            out.sort_unstable();
            out.dedup();
            out
        };
        let adjacent: Vec<Vec<usize>> = net
            .iter()
            .enumerate()
            .map(|(i, s)| {
                let mut a: Vec<usize> = s.path.iter().flat_map(|&p| touch(i, p)).collect();
                a.sort_unstable();
                a.dedup();
                a
            })
            .collect();
        // Pieces of the network; the main one holds the most layout street.
        let mut parent: Vec<usize> = (0..net.len()).collect();
        fn root(parent: &mut [usize], mut i: usize) -> usize {
            while parent[i] != i {
                parent[i] = parent[parent[i]];
                i = parent[i];
            }
            i
        }
        for (i, a) in adjacent.iter().enumerate() {
            for &j in a {
                let (x, y) = (root(&mut parent, i), root(&mut parent, j));
                parent[x] = y;
            }
        }
        let roots: Vec<usize> = (0..net.len()).map(|i| root(&mut parent, i)).collect();
        let mut held: std::collections::HashMap<usize, f64> = Default::default();
        for i in 0..own {
            *held.entry(roots[i]).or_default() += length(&net[i]);
        }
        let main = held.iter().max_by(|a, b| a.1.total_cmp(b.1).then(b.0.cmp(a.0))).map(|(&r, _)| r);
        // From the streets `from` meets, without the deck `i`: the street walked (`DECK_WALK` m at most)
        // and the streets walked.
        // `own_only`: the roads of the request are no way on (one that runs through a curtain off its gates).
        let walk = |i: usize, from: Vec<usize>, own_only: bool| -> (f64, Vec<usize>) {
            let mut seen: std::collections::HashSet<usize> = [i].into();
            let (mut frontier, mut total, mut piece) = (from, 0.0, vec![]);
            while let Some(j) = frontier.pop() {
                if !seen.insert(j) {
                    continue;
                }
                total += length(&net[j]);
                piece.push(j);
                if total > DECK_WALK {
                    break;
                }
                frontier.extend(adjacent[j].iter().copied().filter(|&k| !seen.contains(&k) && (!own_only || k < own)));
            }
            (total, piece)
        };
        let ground = Ground::new(layout, walls, surface);
        // A street with a block along it (`FRONT_GAP` m from its ribbon).
        let frontage = Frontage::new(&layout.blocks, &[]);
        let built = |s: &Street| {
            let reach = s.widths.iter().copied().fold(0.0, f64::max) * 0.5 + FRONT_GAP;
            s.path.windows(2).any(|w| {
                let steps = (dist(w[0], w[1]) / 4.0).ceil().max(1.0) as usize;
                (0..=steps).any(|k| frontage.near(pt(w[0].x + (w[1].x - w[0].x) * k as f64 / steps as f64, w[0].y + (w[1].y - w[0].y) * k as f64 / steps as f64), reach))
            })
        };
        // The shortest clear way (`DECK_LEAD` m at most) from a point of `piece` (or the landing `p`) to a
        // street of the main network on the same side of every curtain, not one the deck lands on at its
        // other end (`across`): (from, to, the street it joins).
        let lead = |i: usize, p: Point, piece: &[usize], across: &[usize]| -> Option<(Point, Point, usize)> {
            let Some(main) = main else { return None };
            let sources: Vec<Point> = std::iter::once(p).chain(piece.iter().filter(|&&j| j < own && !deck(&net[j])).flat_map(|&j| net[j].path.iter().copied())).collect();
            let mut options: Vec<(f64, Point, Point, usize)> = vec![];
            for &from in &sources {
                for sg in grid.around(from, DECK_LEAD).filter(|sg| sg.street < own && sg.street != i && roots[sg.street] == main && !deck(&net[sg.street]) && !piece.contains(&sg.street) && !across.contains(&sg.street)) {
                    let (d, _, to) = g::distance(from, sg.a, sg.b);
                    if d >= tol::VERTEX_JOIN && d <= DECK_LEAD {
                        options.push((d, from, to, sg.street));
                    }
                }
            }
            options.sort_by(|a, b| a.0.total_cmp(&b.0));
            let side = |p: Point| walls.curtains.iter().map(|c| c.contains(p)).collect::<Vec<bool>>();
            options.into_iter().take(48).find(|&(_, from, to, _)| side(from) == side(to) && ground.clear(from, to, None, false)).map(|o| (o.1, o.2, o.3))
        };
        let mut gone = vec![false; own];
        let mut landings: Vec<Point> = vec![];
        let mut leads: Vec<(usize, Point, Point, usize)> = vec![];
        let mut notes: Vec<(usize, WallNote)> = vec![];
        for i in (0..own).filter(|&i| deck(&net[i]) && net[i].path.len() >= 2) {
            let s = &net[i];
            let ends = [s.path[0], s.path[s.path.len() - 1]];
            // A deck whose ribbon lands under a curtain's footprint away from its gates goes, and the streets that
            // led only to it go back: only a wall crossing at a gate lies under a curtain.
            let half = s.widths.iter().copied().fold(0.0, f64::max) * 0.5;
            if ends.iter().any(|&p| foot.iter().any(|(w, reach, e)| w.distance(p, p) < reach + half && !gated(&layout.enclosures[*e], p))) {
                gone[i] = true;
                landings.extend(ends);
                continue;
            }
            let mut judged = false;
            for (k, p) in ends.into_iter().enumerate() {
                let others = touch(i, p);
                // On a road of the request only (as joined to the neighbours): the road runs on in the
                // regional network, which the layout does not hold; not where that road runs on through a
                // curtain away from its gates.
                let through = request_through_wall(&request, walls, &layout.enclosures, p);
                if !others.is_empty() && others.iter().all(|&j| j >= own) && !through {
                    judged = true;
                    notes.push((nearest_circuit(p), WallNote { rule: "W7".into(), at: p, reason: format!("the {} lands on a road of the request (as joined to the neighbours): it runs on in the regional network", s.role) }));
                    continue;
                }
                // Through a curtain, the road of the request is no way on: only the town's streets are.
                let others: Vec<usize> = if through { others.into_iter().filter(|&j| j < own).collect() } else { others };
                let loose = others.is_empty();
                let (total, piece) = if loose { (0.0, vec![]) } else { walk(i, others, through) };
                // What it lands on joins a road of the request (as joined to the neighbours), which runs on
                // in the regional network the layout does not hold.
                let own_street: f64 = piece.iter().filter(|&&j| j < own).map(|&j| length(&net[j])).sum::<f64>() + 0.0;
                if !loose && !through && own_street <= DECK_DEAD_END && total > DECK_DEAD_END && piece.iter().any(|&j| j >= own) {
                    judged = true;
                    notes.push((nearest_circuit(p), WallNote { rule: "W7".into(), at: p, reason: format!("the {} lands on {own_street:.0} m of street that joins a road of the request (as joined to the neighbours): it runs on in the regional network", s.role) }));
                    continue;
                }
                let problem = if loose {
                    "meets no street".to_string()
                } else if total <= DECK_DEAD_END {
                    format!("lands on a dead end of {total:.0} m")
                } else if total <= DECK_WALK && Some(roots[i]) != main {
                    format!("lands on an island of {total:.0} m")
                } else {
                    continue;
                };
                judged = true;
                if at_wall(p) || piece.iter().any(|&j| j < own && !deck(&net[j]) && net[j].path.iter().any(|&q| at_wall(q))) {
                    match lead(i, p, &piece, &touch(i, ends[1 - k])) {
                        Some((from, to, j)) => leads.push((i, from, to, j)),
                        // The deck is the only way to lots between the water and the wall: it stays.
                        None if piece.iter().any(|&j| j < own && !deck(&net[j]) && built(&net[j])) => {
                            let street: f64 = piece.iter().filter(|&&j| j < own).map(|&j| length(&net[j])).sum();
                            notes.push((nearest_circuit(p), WallNote { rule: "W7".into(), at: p, reason: format!("the {} is the only way to {street:.0} m of built street between the water and the wall: no clear way along the wall to the network", s.role) }));
                        }
                        None => gone[i] = true,
                    }
                } else if loose {
                    gone[i] = true;
                } else {
                    notes.push((nearest_circuit(p), WallNote { rule: "W7".into(), at: p, reason: format!("the {} {problem} away from the walls: no wall cut it, the bridge choice left it so", s.role) }));
                }
            }
            if !judged && Some(roots[i]) != main {
                notes.push((nearest_circuit(ends[0]), WallNote { rule: "W7".into(), at: ends[0], reason: format!("the {} joins two pieces off the main network, away from the walls", s.role) }));
            }
            if gone[i] {
                landings.extend(ends);
            }
        }
        leads.retain(|l| !gone[l.0]);
        // A piece under `ORPHAN` m beside a curtain, off the main network, holding a deck or made of
        // wall-lanes only (a deck and its stub between a wall and the water, a wall-lane shred).
        let mut near_wall: std::collections::HashSet<usize> = Default::default();
        let (mut decked, mut served): (std::collections::HashSet<usize>, std::collections::HashSet<usize>) = Default::default();
        for i in 0..own {
            let s = &net[i];
            if s.path.iter().any(|&p| at_wall(p)) {
                near_wall.insert(roots[i]);
            }
            if deck(s) {
                decked.insert(roots[i]);
            } else if s.role != "wall-lane" {
                served.insert(roots[i]);
            }
        }
        for i in 0..own {
            let r = roots[i];
            if !gone[i] && Some(r) != main && near_wall.contains(&r) && (decked.contains(&r) || !served.contains(&r)) && held[&r] < ORPHAN && !leads.iter().any(|l| roots[l.0] == r) {
                gone[i] = true;
                if deck(&net[i]) {
                    landings.extend([net[i].path[0], net[i].path[net[i].path.len() - 1]]);
                }
            }
        }
        if !gone.iter().any(|&g| g) && leads.is_empty() {
            return notes;
        }
        if std::env::var("URBAN_PROFILE").is_ok() {
            for (i, from, to, _) in &leads {
                eprintln!("  decks: the landing of a {} led from ({:.0},{:.0}) to ({:.0},{:.0})", net[*i].role, from.x, from.y, to.x, to.y);
            }
            for i in (0..own).filter(|&i| gone[i] && deck(&net[i])) {
                let s = &net[i];
                eprintln!("  decks: {} ({:.0},{:.0}) -> ({:.0},{:.0}) goes", s.role, s.path[0].x, s.path[0].y, s.path[s.path.len() - 1].x, s.path[s.path.len() - 1].y);
            }
        }
        // A street that ran onto a deck that went: back to its last junction.
        let streets = &mut layout.streets;
        let alive = |gone: &[bool], j: usize| j >= own || !gone[j];
        // A main road beside a curtain stays (`resolve_ends` leads it on or closes it); away from the walls
        // nothing else judges its end, so it goes back too: a road reaches water only over a deck.
        let wall_end = |p: Point| walls.curtains.iter().any(|c| c.near(MAIN_END + c.body_half).distance(p, p) < MAIN_END + c.body_half);
        for i in 0..own {
            if gone[i] || streets[i].path.len() < 2 {
                continue;
            }
            for end in [true, false] {
                let s = &streets[i];
                let p = if end { *s.path.last().unwrap() } else { s.path[0] };
                if (main_road(s) && wall_end(p)) || !landings.iter().any(|&q| dist(p, q) < tol::T_JOIN) || touch(i, p).iter().any(|&j| alive(&gone, j)) {
                    continue;
                }
                let s = &mut streets[i];
                s.widths.resize(s.path.len(), s.widths.last().copied().unwrap_or(4.0));
                if !end {
                    s.path.reverse();
                    s.widths.reverse();
                }
                let n = s.path.len();
                match (0..n - 1).rev().find(|&m| touch(i, s.path[m]).iter().any(|&j| alive(&gone, j))) {
                    Some(m) => {
                        s.path.truncate(m + 1);
                        s.widths.truncate(m + 1);
                        gone[i] = s.path.len() < 2;
                    }
                    None => gone[i] = true,
                }
                if !end && !gone[i] {
                    s.path.reverse();
                    s.widths.reverse();
                }
                if gone[i] {
                    break;
                }
            }
        }
        for &(_, _, to, j) in leads.iter().filter(|l| !gone[l.3]) {
            super::obey::insert_vertex(&mut streets[j], to);
        }
        streets.extend(leads.iter().filter(|l| !gone[l.3]).map(|&(_, from, to, _)| Street { path: vec![from, to], widths: vec![LEAD_WIDTH; 2], rank: 2, role: "street".into() }));
        let mut k = 0;
        streets.retain(|_| {
            k += 1;
            k > own || !gone[k - 1]
        });
    }
    vec![]
}
