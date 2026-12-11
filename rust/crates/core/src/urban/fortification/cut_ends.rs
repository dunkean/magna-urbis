//! Street ends a curtain cut: each resolves to an end the town could have built with the wall standing.

use crate::urban::{Block, Enclosure, Point, Shape, Street, Surface, geometry as g};
use super::gate_budget;
use super::geometry::{dist, pt, ribbon_half};
use super::street_clearance::Near;

#[cfg(test)]
#[path = "cut_ends_tests.rs"]
mod tests;

/// An end within this distance (m) of a curtain face was left there by the wall.
pub(in super::super) const NEAR_WALL: f64 = 30.0;
/// The last `SERVE` m of a street serve a block (or an outer lean-to) when it lies within the street's
/// half width plus `FRONT_GAP` m of them: a dead end that serves its lots is a real close.
pub(in super::super) const SERVE: f64 = 15.0;
pub(in super::super) const FRONT_GAP: f64 = 4.0;
/// An end this close (m) to a gate belongs to the gate's street.
pub(in super::super) const GATE_CLEAR: f64 = 12.0;
/// Longest link (m) along the wall from an outer end to another street (an extramural lane), and from an
/// inner end (a short close along the wall, a wall-lane).
const OUT_LINK: f64 = 60.0;
const IN_LINK: f64 = 25.0;
/// An end this close (m) to another street's segment meets it.
const T_JOIN: f64 = 0.5;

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
pub(in super::super) fn resolve_cut_ends(streets: &mut Vec<Street>, enclosures: &[Enclosure], blocks: &[Block], surface: Surface<'_>) {
    struct Wall<'a> {
        near: Near,
        half: f64,
        ring: Shape,
        e: &'a Enclosure,
    }
    let walls: Vec<Wall> = enclosures
        .iter()
        .filter(|e| !e.style.is_empty() && e.path.len() >= 4)
        .map(|e| {
            let half = ribbon_half(&e.kind).max(e.curtain_width_m * 0.5);
            Wall { near: Near::with_queries(&e.path, half + NEAR_WALL.max(OUT_LINK), streets.len() * 4), half, ring: g::normalized(Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] }), e }
        })
        .collect();
    if walls.is_empty() {
        return;
    }
    let frontage = Frontage::new(blocks, enclosures);
    const CELL: f64 = 16.0;
    let cell = |p: Point| ((p.x / CELL).floor() as i64, (p.y / CELL).floor() as i64);
    let mut grid: std::collections::HashMap<(i64, i64), Vec<(usize, Point, Point)>> = Default::default();
    for (i, s) in streets.iter().enumerate() {
        for w in s.path.windows(2) {
            let (lo, hi) = (cell(pt(w[0].x.min(w[1].x) - 1.0, w[0].y.min(w[1].y) - 1.0)), cell(pt(w[0].x.max(w[1].x) + 1.0, w[0].y.max(w[1].y) + 1.0)));
            for x in lo.0..=hi.0 {
                for y in lo.1..=hi.1 {
                    grid.entry((x, y)).or_default().push((i, w[0], w[1]));
                }
            }
        }
    }
    let meets = |i: usize, p: Point| grid.get(&cell(p)).into_iter().flatten().any(|&(j, a, b)| j != i && g::distance(p, a, b).0 < T_JOIN);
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
        let r = (reach / CELL).ceil() as i64 + 1;
        let (cx, cy) = cell(q);
        let mut options: Vec<(f64, usize, Point)> = vec![];
        for x in cx - r..=cx + r {
            for y in cy - r..=cy + r {
                for &(j, a, b) in grid.get(&(x, y)).into_iter().flatten() {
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
            }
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
            let Some(w) = walls.iter().find(|w| w.near.distance(p, p) < w.half + NEAR_WALL) else { continue };
            if walls.iter().any(|w| near_gate(w, p)) {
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
            if frontage.serves(&path, half) {
                continue;
            }
            let inside = g::contains(&w.ring, p);
            if let Some((j, t)) = link(i, p, if inside { IN_LINK } else { OUT_LINK }) {
                path.push(t);
                widths.push(half * 2.0);
                joins.push((j, t));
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
    let mut k = 0;
    streets.retain(|_| {
        k += 1;
        !gone[k - 1]
    });
}
