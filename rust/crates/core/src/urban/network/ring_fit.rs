//! Fit the centreline of a peripheral road across the steps of a raster land boundary.
//! The default line follows the outer corners. The quarter boundaries stay in place.

use super::curtains::Curtains;
use super::parallel::MIN_LAND;
use super::spatial::{BoxGrid, distance, lerp, segment_box};
use super::street::width;
use crate::urban::{Point, Street, Surface, geometry as g, routing};

pub(super) enum Mode {
    Outer,
    #[cfg(not(target_arch = "wasm32"))]
    Inner,
}

impl Mode {
    pub(super) fn for_generation() -> Option<Self> {
        // Native replay can compare the same engine with either fit, or with the
        // original ring. Web, desktop and native all default to the outer fit.
        #[cfg(not(target_arch = "wasm32"))]
        match std::env::var("URBAN_RING_FIT").as_deref() {
            Ok("inner") => return Some(Self::Inner),
            Ok("off") => return None,
            _ => {}
        }
        Some(Self::Outer)
    }

    pub(super) fn side(&self, land_left: bool) -> bool {
        match self {
            Self::Outer => !land_left,
            #[cfg(not(target_arch = "wasm32"))]
            Self::Inner => land_left,
        }
    }
}

pub(super) struct Surroundings<'a> {
    pub(super) fixed: &'a [(usize, usize)],
    pub(super) fixed_grid: &'a BoxGrid,
    pub(super) first_section: usize,
    pub(super) edges: &'a [(Point, Point)],
    pub(super) edge_grid: &'a BoxGrid,
    pub(super) curtains: &'a Curtains,
    pub(super) surface: Surface<'a>,
    pub(super) max_grade: f64,
}

impl Surroundings<'_> {
    pub(super) fn fit_section(
        &self,
        line: &[Point],
        ring: &[Point],
        anchor_edges: [usize; 2],
        fit_left: bool,
        streets: &[Street],
        ring_width: f64,
    ) -> Option<Vec<Point>> {
        if line.len() < 4
            || !line
                .windows(3)
                .any(|w| corner(w[0], w[1], w[2], fit_left) == Corner::Convex)
        {
            return None;
        }
        // An already laid section may supply a junction or obstruct a chord.
        // All chords lie in this section's bounding box. Scan older sections
        // once and keep only the segments close enough to affect this fit.
        let bounds = line.iter().fold(segment_box(line[0], line[0], 0.0), |bb, p| {
            (bb.0.min(p.x), bb.1.min(p.y), bb.2.max(p.x), bb.3.max(p.y))
        });
        let bounds = (
            bounds.0 - MIN_LAND,
            bounds.1 - MIN_LAND,
            bounds.2 + MIN_LAND,
            bounds.3 + MIN_LAND,
        );
        let mut previous = Vec::new();
        for (i, street) in streets.iter().enumerate().skip(self.first_section) {
            for (k, w) in street.path.windows(2).enumerate() {
                let reach = (width(street, k).max(width(street, k + 1)) + ring_width) * 0.5;
                let bb = segment_box(w[0], w[1], reach);
                if g::boxes_meet(bounds, bb) {
                    previous.push((bb, (i, k)));
                }
            }
        }
        let nearby = |a, b, pad| {
            let bb = segment_box(a, b, pad);
            let fixed = self
                .fixed_grid
                .query(bb.0, bb.1, bb.2, bb.3)
                .into_iter()
                .map(move |n| self.fixed[n]);
            let laid = previous
                .iter()
                .filter_map(move |&(other, id)| g::boxes_meet(bb, other).then_some(id));
            fixed.chain(laid)
        };
        let mut contacts = vec![];
        let mut station = 0.0;
        for pair in line.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            let length = distance(a, b);
            if length < 1e-6 {
                continue;
            }
            for (i, k) in nearby(a, b, 0.0) {
                let s = &streets[i];
                let (c, d) = (s.path[k], s.path[k + 1]);
                if let Some((t, _)) = g::segment_hit(a, b, c, d) {
                    contacts.push(station + t * length);
                }
                for (p, j) in [(c, k), (d, k + 1)] {
                    let (gap, t, _) = g::distance(p, a, b);
                    let end = j == 0 || j + 1 == s.path.len();
                    if gap < 1e-6 || end && gap < (width(s, j) + ring_width) * 0.5 {
                        contacts.push(station + t * length);
                    }
                }
            }
            station += length;
        }
        let accept = |p: Point, q: Point| {
            let (x0, y0, x1, y1) = segment_box(p, q, 0.0);
            routing::segment_clear(self.surface, p, q, self.max_grade)
                && self.curtains.segment_clear(p, q, ring_width * 0.5)
                && !self.curtains.crosses(p, q)
                && !self.edge_grid.query(x0, y0, x1, y1).into_iter().any(|k| {
                    let (c, d) = self.edges[k];
                    crosses_edge(p, q, c, d)
                })
                && !nearby(p, q, MIN_LAND).any(|(i, k)| {
                    let s = &streets[i];
                    let road_width = width(s, k).max(width(s, k + 1));
                    conflicts_with_street(
                        p,
                        q,
                        s.path[k],
                        s.path[k + 1],
                        (road_width + ring_width) * 0.5 + MIN_LAND,
                    )
                })
        };
        let reflex = |j: usize, p| {
            let n = ring.len();
            distance(p, ring[j]) < 1e-6
                && corner(ring[(j + n - 1) % n], ring[j], ring[(j + 1) % n], fit_left) == Corner::Reflex
        };
        let anchored_corner = |edge, p| reflex(edge, p) || reflex((edge + 1) % ring.len(), p);
        let ends = [
            anchored_corner(anchor_edges[0], line[0]),
            anchored_corner(anchor_edges[1], *line.last()?),
        ];
        fit_steps(line, fit_left, &contacts, ends, ring_width * 0.5, accept)
    }
}

/// A proper crossing of the domain boundary. Taut lines may touch intermediate
/// corners of their own boundary, so a touch alone does not disqualify a chord.
fn crosses_edge(a: Point, b: Point, c: Point, d: Point) -> bool {
    let side = |p: Point, q: Point, x: Point| {
        ((q.x - p.x) * (x.y - p.y) - (q.y - p.y) * (x.x - p.x)) / distance(p, q).max(1e-9)
    };
    let straddles = |u: f64, v: f64| u < -1e-4 && v > 1e-4 || v < -1e-4 && u > 1e-4;
    straddles(side(a, b, c), side(a, b, d)) && straddles(side(c, d, a), side(c, d, b))
}

fn conflicts_with_street(p: Point, q: Point, c: Point, d: Point, clearance: f64) -> bool {
    if g::segment_hit(p, q, c, d).is_some_and(|(_, x)| distance(x, p) > 1e-6 && distance(x, q) > 1e-6) {
        return true;
    }
    // Exclude the two 8 m junction mouths from the parallel-street clearance.
    let length = distance(p, q);
    let along = ((d.x - c.x) * (q.x - p.x) + (d.y - c.y) * (q.y - p.y)).abs();
    if length <= 16.0 || along < 0.94 * length * distance(c, d).max(1e-9) {
        return false;
    }
    let a = lerp(p, q, 8.0 / length);
    let b = lerp(q, p, 8.0 / length);
    // Check both directions: one long street can span the entire chord.
    [a, b].into_iter().any(|x| g::distance(x, c, d).0 < clearance)
        || [c, d].into_iter().any(|x| g::distance(x, a, b).0 < clearance)
}

/// Longest straight stretch of the outline that is still a step (about 2.5 growth cells).
const TREAD: f64 = 80.0;
/// Farthest the road may leave the outline (one growth cell).
const RISE: f64 = 32.0;
/// Minimum remnant area and mean width beyond the road ribbon. Reject narrow
/// wedges both inside the town blocks and in the outer frontage strip.
const TOOTH_AREA: f64 = 150.0;
const TOOTH_WIDTH: f64 = 5.0;
/// Match a contact to an existing vertex only within the geometric tolerance.
const SAME: f64 = 1e-6;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Corner {
    /// No turn.
    Straight,
    /// A right angle between two axis-parallel edges, the fitting side inside the angle.
    Convex,
    /// A right angle between two axis-parallel edges, the fitting side outside the angle.
    Reflex,
    /// Any other bend: placed by the terrain or a smoothed contour, never fitted.
    Bend,
}

/// The corner of the outline at `at`, walked from `before` to `after` with the fitting side on the left (`fit_left`) or right.
fn corner(before: Point, at: Point, after: Point, fit_left: bool) -> Corner {
    let (ux, uy, vx, vy) = (at.x - before.x, at.y - before.y, after.x - at.x, after.y - at.y);
    let (lu, lv) = (ux.hypot(uy), vx.hypot(vy));
    if lu < 1e-9 || lv < 1e-9 {
        return Corner::Bend;
    }
    let (cross, dot) = ((ux * vy - uy * vx) / (lu * lv), (ux * vx + uy * vy) / (lu * lv));
    if cross.abs() < 1e-6 && dot > 0.0 {
        return Corner::Straight;
    }
    let axial = |x: f64, y: f64| x.abs() < 1e-4 || y.abs() < 1e-4;
    if !axial(ux, uy) || !axial(vx, vy) || dot.abs() > 1e-6 {
        return Corner::Bend;
    }
    if (cross > 0.0) == fit_left {
        Corner::Convex
    } else {
        Corner::Reflex
    }
}

struct Node {
    p: Point,
    station: f64,
    corner: Corner,
    /// Another street meets the line here, or the line bends off the raster: no chord passes it.
    fixed: bool,
    /// A vertex of the line as given (others are only possible chord ends).
    original: bool,
    /// A point the fitted line may turn at; the others lie on a straight stretch and are put back as they were.
    stop: bool,
}

/// `line` with its staircases replaced by chords on the chosen side, or `None`
/// when it has none to replace (the line is then kept as it is, vertex for
/// vertex). `contacts` are the stations (lengths along `line`) where another
/// street meets it: they stay points of the result, as do both ends. `ends`
/// tells whether each end stands on an inner corner of the outline.
/// `half_width` is the road's; `accept` is the caller's test of one chord
/// against everything else (ground, streets, walls, the rest of the outline).
fn fit_steps(
    line: &[Point],
    fit_left: bool,
    contacts: &[f64],
    ends: [bool; 2],
    half_width: f64,
    accept: impl Fn(Point, Point) -> bool,
) -> Option<Vec<Point>> {
    // The line without repeated points, with stations.
    let mut points: Vec<(Point, f64)> = vec![];
    let mut station = 0.0;
    for (i, &p) in line.iter().enumerate() {
        if i > 0 {
            station += distance(line[i - 1], p);
        }
        if points.last().is_none_or(|&(q, _)| distance(q, p) > 1e-6) {
            points.push((p, station));
        }
    }
    if points.len() < 4 {
        return None;
    }
    let last = points.len() - 1;
    let end_corner = |reflex: bool| if reflex { Corner::Reflex } else { Corner::Bend };
    let mut nodes: Vec<Node> = points
        .iter()
        .enumerate()
        .map(|(i, &(p, station))| {
            let corner = if i == 0 {
                end_corner(ends[0])
            } else if i == last {
                end_corner(ends[1])
            } else {
                corner(points[i - 1].0, p, points[i + 1].0, fit_left)
            };
            let fixed = i == 0 || i == last || corner == Corner::Bend;
            Node {
                p,
                station,
                corner,
                fixed,
                original: true,
                stop: fixed || corner != Corner::Straight,
            }
        })
        .collect();
    if !nodes.iter().any(|n| n.corner == Corner::Convex) {
        return None;
    }
    // A point of the line at a station, as a node (the existing one when it is there).
    let place = |nodes: &mut Vec<Node>, station: f64, fixed: bool| {
        let at = nodes.partition_point(|n| n.station < station - SAME);
        if let Some(n) = nodes.get_mut(at).filter(|n| (n.station - station).abs() <= SAME) {
            n.fixed |= fixed;
            n.stop = true;
            return;
        }
        if at == 0 || at >= nodes.len() {
            return;
        }
        let (a, b) = (&nodes[at - 1], &nodes[at]);
        let p = lerp(a.p, b.p, (station - a.station) / (b.station - a.station));
        nodes.insert(
            at,
            Node {
                p,
                station,
                corner: Corner::Straight,
                fixed,
                original: false,
                stop: true,
            },
        );
    };
    for &station in contacts {
        place(&mut nodes, station, true);
    }
    // A chord that cuts an outer corner off may start or end on the long side beside it, one tread away.
    let turns: Vec<(f64, Corner, bool)> = nodes
        .iter()
        .filter(|n| n.stop)
        .map(|n| (n.station, n.corner, n.fixed))
        .collect();
    for pair in turns.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if b.0 - a.0 <= TREAD + 1.0 {
            continue;
        }
        if a.1 == Corner::Convex && !a.2 {
            place(&mut nodes, a.0 + TREAD, false);
        }
        if b.1 == Corner::Convex && !b.2 {
            place(&mut nodes, b.0 - TREAD, false);
        }
    }
    let stops: Vec<usize> = (0..nodes.len()).filter(|&i| nodes[i].stop).collect();
    let outward = |a: Point, b: Point, p: Point| {
        let d = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / distance(a, b);
        if fit_left { -d } else { d }
    };
    // Whether the chord from stop `u` to stop `v` replaces steps: every point
    // it passes lies beyond it, it cuts an outer corner off, it starts or ends
    // on an inner corner (a lone corner of the road is no staircase), it
    // passes no stretch longer than a tread, and what it cuts off is a block.
    let replaces = |u: usize, v: usize| {
        let (a, b) = (&nodes[stops[u]], &nodes[stops[v]]);
        let length = distance(a.p, b.p);
        if length < 1e-6 || a.corner != Corner::Reflex && b.corner != Corner::Reflex {
            return false;
        }
        let (mut rise, mut convex, mut run, mut twice) = (0.0f64, false, 0.0, 0.0);
        for k in u + 1..=v {
            let (m, n) = (&nodes[stops[k - 1]], &nodes[stops[k]]);
            run += n.station - m.station;
            twice += m.p.x * n.p.y - n.p.x * m.p.y;
            if k == v || matches!(n.corner, Corner::Convex | Corner::Reflex) {
                if run > TREAD + 1e-6 {
                    return false;
                }
                run = 0.0;
            }
            if k < v {
                let out = outward(a.p, b.p, n.p);
                if out < -1e-6 {
                    return false;
                }
                rise = rise.max(out);
                convex |= n.corner == Corner::Convex;
            }
        }
        if !convex || rise > RISE {
            return false;
        }
        if rise <= half_width + 0.5 {
            return true;
        }
        let area = 0.5 * (twice + b.p.x * a.p.y - a.p.x * b.p.y).abs();
        let kept = (rise - half_width) / rise;
        area * kept * kept >= TOOTH_AREA && 2.0 * area / (b.station - a.station + length) * kept >= TOOTH_WIDTH
    };
    // Between two fixed stops, the shortest line through the stops by edges and step-replacing chords.
    let mut next: Vec<usize> = (1..=stops.len()).collect();
    let mut changed = false;
    let fixed: Vec<usize> = (0..stops.len()).filter(|&k| nodes[stops[k]].fixed).collect();
    for span in fixed.windows(2) {
        let (first, end) = (span[0], span[1]);
        let count = end - first + 1;
        if count < 3 {
            continue;
        }
        // Limit the search window on long, uninterrupted stretches. Longer
        // staircases can still use consecutive chords sharing a raster corner.
        const MAX_STOPS_PER_CHORD: usize = 32;
        let mut allowed: Vec<Vec<usize>> = (0..count)
            .map(|v| {
                (v.saturating_sub(MAX_STOPS_PER_CHORD)..v.saturating_sub(1))
                    .filter(|&u| replaces(first + u, first + v))
                    .collect()
            })
            .collect();
        if allowed.iter().all(Vec::is_empty) {
            continue;
        }
        // Strike out refused chords and find the shortest remaining chain.
        // A span falls back to its original line if no chain clears in eight passes.
        for _ in 0..8 {
            let mut best = vec![(f64::INFINITY, 0usize); count];
            best[0] = (0.0, 0);
            for v in 1..count {
                for u in allowed[v].iter().copied().chain(std::iter::once(v - 1)) {
                    let cost = best[u].0 + distance(nodes[stops[first + u]].p, nodes[stops[first + v]].p) + 1e-3;
                    if cost < best[v].0 {
                        best[v] = (cost, u);
                    }
                }
            }
            let mut chain = vec![count - 1];
            while *chain.last().unwrap() > 0 {
                chain.push(best[*chain.last().unwrap()].1);
            }
            chain.reverse();
            let refused: Vec<(usize, usize)> = chain
                .windows(2)
                .map(|w| (w[0], w[1]))
                .filter(|&(u, v)| v > u + 1 && !accept(nodes[stops[first + u]].p, nodes[stops[first + v]].p))
                .collect();
            if refused.is_empty() {
                for w in chain.windows(2) {
                    next[first + w[0]] = first + w[1];
                    changed |= w[1] > w[0] + 1;
                }
                break;
            }
            for (u, v) in refused {
                allowed[v].retain(|&candidate| candidate != u);
            }
        }
    }
    if !changed {
        return None;
    }
    // The fitted line: chords, and between them the line as given.
    let mut out = vec![nodes[0].p];
    let mut k = 0;
    while k + 1 < stops.len() {
        let to = next[k];
        let chord = to > k + 1;
        if !chord {
            out.extend(
                nodes[stops[k] + 1..stops[to]]
                    .iter()
                    .filter(|n| n.original)
                    .map(|n| n.p),
            );
        }
        let node = &nodes[stops[to]];
        let leaves_by_chord = to + 1 < stops.len() && next[to] > to + 1;
        if node.fixed || node.original || chord || leaves_by_chord {
            out.push(node.p);
        }
        k = to;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(points: &[(f64, f64)]) -> Vec<Point> {
        points.iter().map(|&(x, y)| Point { x, y }).collect()
    }
    /// A staircase going east and north by one 30 m cell, the land on the left (north-west): `steps` risers after a
    /// 200 m straight side, then another 200 m straight side.
    fn staircase(steps: usize) -> Vec<Point> {
        let mut points = vec![(0.0, 0.0), (100.0, 0.0), (200.0, 0.0)];
        let (mut x, mut y) = (200.0, 0.0);
        for _ in 0..steps {
            y += 30.0;
            points.push((x, y));
            x += 30.0;
            points.push((x, y));
        }
        points.push((x, y + 100.0));
        points.push((x, y + 200.0));
        line(&points)
    }
    fn turns(path: &[Point]) -> usize {
        path.windows(3)
            .filter(|w| corner(w[0], w[1], w[2], true) != Corner::Straight)
            .count()
    }

    #[test]
    fn a_staircase_between_two_junctions_becomes_one_line_and_the_junctions_stay() {
        // Walking east then north with the fitting side on the left: the first turn (north) is an outer corner.
        let stairs = staircase(4);
        assert_eq!(corner(stairs[1], stairs[2], stairs[3], true), Corner::Convex);
        assert_eq!(corner(stairs[2], stairs[3], stairs[4], true), Corner::Reflex);
        let fitted = fit_steps(&stairs, true, &[], [false, false], 2.0, |_, _| true).expect("a staircase is fitted");
        // Ends kept, no right angle left, never farther than a cell from the outline, never on the far side of it.
        assert_eq!(
            (fitted[0], *fitted.last().unwrap()),
            (stairs[0], *stairs.last().unwrap())
        );
        assert!(
            fitted
                .windows(3)
                .all(|w| !matches!(corner(w[0], w[1], w[2], true), Corner::Convex | Corner::Reflex)),
            "{fitted:?}"
        );
        assert!(turns(&fitted) < turns(&stairs));
        let off = |p: Point| {
            stairs
                .windows(2)
                .map(|w| crate::urban::geometry::distance(p, w[0], w[1]).0)
                .fold(f64::INFINITY, f64::min)
        };
        assert!(
            fitted.iter().all(|&p| off(p) < 1e-6),
            "chords run between points of the outline"
        );
        // A street meeting the road on a tread keeps its junction: the point stays on the fitted line.
        let junction = 200.0 + 30.0 + 30.0 + 30.0 + 15.0;
        let met = Point { x: 245.0, y: 60.0 };
        let fitted = fit_steps(&stairs, true, &[junction], [false, false], 2.0, |_, _| true)
            .expect("still fitted around the junction");
        assert!(fitted.iter().any(|&p| distance(p, met) < 1e-6), "{fitted:?}");
        // A chord the caller refuses everywhere leaves the line as given.
        assert!(fit_steps(&stairs, true, &[], [false, false], 2.0, |_, _| false).is_none());
    }

    #[test]
    fn outer_fit_keeps_contacts_in_both_winding_orders() {
        let stairs = staircase(4);
        let total: f64 = stairs.windows(2).map(|w| distance(w[0], w[1])).sum();
        let contact = Point { x: 245.0, y: 60.0 };
        for reversed in [false, true] {
            let mut path = stairs.clone();
            let station = if reversed {
                path.reverse();
                total - 305.0
            } else {
                305.0
            };
            let fitted = fit_steps(
                &path,
                Mode::Outer.side(!reversed),
                &[station],
                [false; 2],
                2.0,
                |_, _| true,
            )
            .expect("steps outside the town can be fitted around a junction");
            assert!(turns(&fitted) < turns(&path));
            assert_eq!(fitted.first(), path.first());
            assert_eq!(fitted.last(), path.last());
            assert!(fitted.iter().any(|&p| distance(p, contact) < 1e-6));
        }
    }

    #[test]
    fn a_long_parallel_street_can_block_the_entire_new_chord() {
        let [a, b, near_a, near_b, far_a, far_b] = [
            (0.0, 0.0),
            (50.0, 0.0),
            (-20.0, 1.0),
            (70.0, 1.0),
            (-20.0, 12.0),
            (70.0, 12.0),
        ]
        .map(|(x, y)| Point { x, y });
        assert!(conflicts_with_street(a, b, near_a, near_b, 8.0));
        assert!(!conflicts_with_street(a, b, far_a, far_b, 8.0));
    }

    #[test]
    fn a_lone_corner_and_a_straight_side_keep_their_line() {
        let side = line(&[(0.0, 0.0), (50.0, 0.0), (100.0, 0.0), (150.0, 0.0)]);
        assert!(fit_steps(&side, true, &[], [false, false], 2.0, |_, _| true).is_none());
        let corner = line(&[(0.0, 0.0), (100.0, 0.0), (200.0, 0.0), (200.0, 100.0), (200.0, 200.0)]);
        assert!(fit_steps(&corner, true, &[], [false, false], 2.0, |_, _| true).is_none());
        // Steps of two cells are land forms, not raster steps.
        let wide = line(&[
            (0.0, 0.0),
            (200.0, 0.0),
            (200.0, 70.0),
            (270.0, 70.0),
            (270.0, 140.0),
            (340.0, 140.0),
            (340.0, 400.0),
        ]);
        assert!(fit_steps(&wide, true, &[], [false, false], 2.0, |_, _| true).is_none());
    }
}
