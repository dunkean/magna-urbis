//! Street ends a curtain cut: each resolves to an end the town could have built with the wall standing.

use crate::urban::{Block, Enclosure, Point, Shape, Street, Surface, WallNote, geometry as g};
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
/// A dead end that serves its lots stays as the curtain cut stopped it (`STOP_SHORT` short of the face).
/// `walls` indexes `enclosures`.
pub(in super::super) fn resolve_cut_ends(streets: &mut Vec<Street>, walls: &WallIndex, enclosures: &[Enclosure], blocks: &[Block], surface: Surface<'_>) {
    resolve_ends(streets, walls, enclosures, blocks, surface, None);
}

/// `resolve_cut_ends`; with `main` (the regional roads of the request), a main road never ends at a
/// wall either (W9): the loose end of a main street (rank 0–1), a regional road, an approach or an
/// outbound road beside a curtain runs on to the nearest street on its side like any other end, lots
/// or not; where no link is clear, the stretch beyond its last junction is the close of the lots it
/// serves, no main road any more (a street of rank 2). An end on a road of the request is no loose
/// end: the road runs on in the regional network. The ramp of a bridge keeps its role: it is returned
/// per circuit as an exception (decks at the walls are lot 4 of docs/WALLS_ROADS_AUDIT.md).
pub(super) fn resolve_ends(streets: &mut Vec<Street>, walls: &WallIndex, enclosures: &[Enclosure], blocks: &[Block], surface: Surface<'_>, main: Option<&[Street]>) -> Vec<(usize, WallNote)> {
    struct Wall<'a> {
        near: Arc<Near>,
        half: f64,
        ring: &'a Shape,
        e: &'a Enclosure,
        enclosure: usize,
    }
    let walls: Vec<Wall> = walls
        .curtains
        .iter()
        .map(|c: &Curtain| Wall { near: c.near(c.body_half + NEAR_WALL.max(OUT_LINK)), half: c.body_half, ring: &c.ring, e: &enclosures[c.enclosure], enclosure: c.enclosure })
        .collect();
    let mut notes: Vec<(usize, WallNote)> = vec![];
    if walls.is_empty() {
        return notes;
    }
    let tied = if main.is_some() { super::connect::ramps(streets) } else { vec![] };
    let request = main.map(StreetGrid::new);
    let on_road = |p: Point| request.as_ref().is_some_and(|r| r.around(p, ON_ROAD).any(|sg| g::distance(p, sg.a, sg.b).0 < ON_ROAD));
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
    // Nearest clear point on another street within `reach` of `q` (its segments' feet and a point every metre).
    let link = |i: usize, q: Point, reach: f64| -> Option<(usize, Point)> {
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
        options.into_iter().take(48).find(|&(_, _, p)| clear(q, p)).map(|(_, j, p)| (j, p))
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
            let ramp = high && tied[i];
            let inside = g::contains(w.ring, p);
            // The ribbon of a main road already touches a street on its side of every curtain (an end led
            // to a gate that closed since): it joins it, nothing new is laid on the ground.
            let touch = if high && !ramp {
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
            if let Some((j, t)) = touch.or_else(|| link(i, p, if inside { IN_LINK } else { OUT_LINK }).filter(|_| !ramp || !serves)) {
                path.push(t);
                widths.push(half * 2.0);
                joins.push((j, t));
            } else if serves {
                if ramp {
                    notes.push((w.enclosure, WallNote { rule: "W9".into(), at: p, reason: "the ramp of a bridge ends on the strip between the water and the wall, where it serves lots: decks at the walls are lot 4".into() }));
                } else {
                    closes.push((i, end));
                }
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
