//! Holding partition with zero-width, shared separators.
//!
//! A cut follows the directed parent boundary and the separator through their common source
//! vertices. Shells are oriented counterclockwise and holes clockwise, so land lies left of every
//! boundary, and both sides use the same cut point: no world-to-integer overlay frame is involved.
//!
//! Every inherited span refers to stations on its original source edge. Subdividing either side
//! later adds vertices to both incident faces when the finished rings are materialized, so
//! neighbouring holdings tile exactly, also after millimetre rounding.
use super::geom::*;
use std::collections::BTreeMap;

#[derive(Clone, Copy)]
struct Span {
    edge: usize,
    first: usize,
    last: usize,
}

impl Span {
    fn reversed(self) -> Self {
        Self {
            first: self.last,
            last: self.first,
            ..self
        }
    }
}

struct Station {
    parameter: f64,
    point: Point,
}

#[derive(Default)]
struct Boundaries(Vec<Vec<Station>>);

impl Boundaries {
    fn edge(&mut self, a: Point, b: Point) -> Span {
        let edge = self.0.len();
        self.0.push(vec![
            Station {
                parameter: 0.0,
                point: a,
            },
            Station {
                parameter: 1.0,
                point: b,
            },
        ]);
        Span {
            edge,
            first: 0,
            last: 1,
        }
    }

    /// The splitter supplies the parameter on the original support edge. Reusing
    /// that parameter avoids recomputing a crossing with the opposite orientation.
    fn split(&mut self, span: Span, parameter: f64) -> Option<(Span, Span)> {
        let stations = &mut self.0[span.edge];
        let a = stations[span.first].parameter;
        let b = stations[span.last].parameter;
        if !(a.min(b) < parameter && parameter < a.max(b)) {
            return None;
        }
        let index = match stations.iter().position(|s| s.parameter == parameter) {
            Some(index) => index,
            None => {
                let point = lerp(stations[0].point, stations[1].point, parameter);
                stations.push(Station { parameter, point });
                stations.len() - 1
            }
        };
        Some((
            Span {
                last: index,
                ..span
            },
            Span {
                first: index,
                ..span
            },
        ))
    }

    /// Include the first station, omit the last (the following span emits it).
    fn ring(&self, spans: &[Span]) -> Vec<Point> {
        let mut points = Vec::new();
        for &span in spans {
            let stations = &self.0[span.edge];
            let first = stations[span.first].parameter;
            let last = stations[span.last].parameter;
            let mut interior: Vec<_> = stations
                .iter()
                .filter(|s| first.min(last) < s.parameter && s.parameter < first.max(last))
                .collect();
            interior.sort_unstable_by(|a, b| a.parameter.total_cmp(&b.parameter));
            if last < first {
                interior.reverse();
            }
            points.push(stations[span.first].point);
            points.extend(interior.into_iter().map(|s| s.point));
        }
        points
    }
}

type PointKey = (u64, u64);

fn key(p: Point) -> PointKey {
    let bits = |v: f64| if v == 0.0 { 0 } else { v.to_bits() };
    (bits(p.x), bits(p.y))
}

/// Directed inherited spans. A pristine edge is registered only when a cut is accepted.
#[derive(Default)]
pub(super) struct HoldingEdges {
    stored: Boundaries,
    spans: BTreeMap<(PointKey, PointKey), Span>,
}

impl HoldingEdges {
    fn crossing(&self, a: Point, b: Point, t: f64) -> Option<(f64, Point)> {
        let Some(&span) = self.spans.get(&(key(a), key(b))) else {
            let point = lerp(a, b, t);
            return (point != a && point != b).then_some((t, point));
        };
        let stations = &self.stored.0[span.edge];
        let first = stations[span.first].parameter;
        let last = stations[span.last].parameter;
        let parameter = first + (last - first) * t;
        let point = lerp(stations[0].point, stations[1].point, parameter);
        (parameter > first.min(last) && parameter < first.max(last) && point != a && point != b)
            .then_some((parameter, point))
    }

    fn remember(&mut self, span: Span) {
        let stations = &self.stored.0[span.edge];
        let a = key(stations[span.first].point);
        let b = key(stations[span.last].point);
        self.spans.insert((a, b), span);
        self.spans.insert((b, a), span.reversed());
    }

    /// Parameters arrive ordered in the directed span, including when it runs backwards.
    pub(super) fn accept(&mut self, a: Point, b: Point, parameters: &[f64]) {
        let mut span = match self.spans.get(&(key(a), key(b))) {
            Some(&span) => span,
            None => {
                let span = self.stored.edge(a, b);
                self.remember(span);
                span
            }
        };
        for &parameter in parameters {
            let (before, after) = self
                .stored
                .split(span, parameter)
                .expect("validated interior station");
            self.remember(before);
            self.remember(after);
            span = after;
        }
    }

    /// Insert the stations that later cuts placed on this region's inherited edges.
    pub(super) fn materialize(&self, r: &mut Region) {
        for ring in std::iter::once(&mut r.outer).chain(&mut r.holes) {
            let mut nodes = Polygon::new();
            for (&a, &b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
                if let Some(span) = self.spans.get(&(key(a), key(b))) {
                    nodes.extend(self.stored.ring(std::slice::from_ref(span)));
                } else {
                    nodes.push(a);
                }
            }
            *ring = nodes;
        }
    }
}

#[derive(Default)]
struct FaceGraph(BTreeMap<PointKey, (Point, Point)>);

impl FaceGraph {
    fn arc(&mut self, a: Point, b: Point) -> Option<()> {
        (a != b && self.0.insert(key(a), (a, b)).is_none()).then_some(())
    }

    fn regions(mut self) -> Option<Vec<Region>> {
        let mut shells = Vec::new();
        let mut holes = Vec::new();
        while let Some((&first, _)) = self.0.first_key_value() {
            let mut at = first;
            let mut ring = Vec::new();
            loop {
                let (p, q) = self.0.remove(&at)?;
                ring.push(p);
                at = key(q);
                if at == first {
                    break;
                }
            }
            let signed = area(&ring);
            if ring.len() < 3 || !signed.is_finite() || signed == 0.0 {
                return None;
            }
            if signed < 0.0 {
                ring.reverse();
            }
            let first = (0..ring.len()).min_by(|&i, &j| {
                ring[i]
                    .x
                    .total_cmp(&ring[j].x)
                    .then(ring[i].y.total_cmp(&ring[j].y))
            })?;
            ring.rotate_left(first);
            if signed > 0.0 {
                shells.push(Region {
                    outer: ring,
                    holes: vec![],
                });
            } else {
                holes.push(ring);
            }
        }
        for hole in holes {
            let shell = shells
                .iter_mut()
                .filter(|s| contains(&s.outer, hole[0]))
                .min_by(|a, b| area(&a.outer).total_cmp(&area(&b.outer)))?;
            shell.holes.push(hole);
        }
        shells.sort_by(|a, b| {
            a.outer[0]
                .x
                .total_cmp(&b.outer[0].x)
                .then(a.outer[0].y.total_cmp(&b.outer[0].y))
        });
        Some(shells)
    }
}

pub(super) struct Split {
    pub(super) pieces: Vec<Region>,
    /// Directed source edges with the ordered parameters of their new stations.
    pub(super) stations: Vec<(Point, Point, Vec<f64>)>,
}

fn cross(a: Point, b: Point) -> f64 {
    a.x * b.y - a.y * b.x
}
fn delta(a: Point, b: Point) -> Point {
    p(b.x - a.x, b.y - a.y)
}

/// The field separator is a graph over its tracing axis. Ambiguous boundary touches and
/// coincident edges decline this cut, so the caller's alternate cut trials take over.
pub(super) fn divide(
    r: &Region,
    line: &[Point],
    axis: Point,
    edges: &HoldingEdges,
) -> Option<Split> {
    let project = |q: Point| q.x * axis.x + q.y * axis.y;
    let along: Vec<_> = line.iter().copied().map(project).collect();
    if along.len() < 2 || along.windows(2).any(|ab| ab[0] >= ab[1]) {
        return None;
    }
    let side = |q: Point| {
        let u = project(q);
        let i = along.partition_point(|&v| v <= u).checked_sub(1)?;
        let a = *line.get(i)?;
        let b = *line.get(i + 1)?;
        let signed = cross(delta(a, b), delta(a, q));
        (signed != 0.0).then_some(usize::from(signed > 0.0))
    };
    let mut graphs = [FaceGraph::default(), FaceGraph::default()];
    let mut line_stations = vec![Vec::new(); line.len() - 1];
    let mut stations = Vec::new();
    for (ring_index, input) in std::iter::once(&r.outer).chain(&r.holes).enumerate() {
        let mut ring = orient(input.clone());
        if ring_index > 0 {
            ring.reverse();
        }
        for (&a, &b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
            let edge = delta(a, b);
            let mut points = vec![];
            for (i, pair) in line.windows(2).enumerate() {
                let (c, d) = (pair[0], pair[1]);
                if a.x.min(b.x) > c.x.max(d.x)
                    || a.x.max(b.x) < c.x.min(d.x)
                    || a.y.min(b.y) > c.y.max(d.y)
                    || a.y.max(b.y) < c.y.min(d.y)
                {
                    continue;
                }
                let dir = delta(c, d);
                let den = cross(edge, dir);
                let offset = delta(a, c);
                if den == 0.0 {
                    if cross(offset, edge) == 0.0 {
                        return None;
                    }
                    continue;
                }
                let t = cross(offset, dir) / den;
                let u = cross(offset, edge) / den;
                if !(0.0..=1.0).contains(&t) || !(0.0..=1.0).contains(&u) {
                    continue;
                }
                if t == 0.0 || t == 1.0 || u == 0.0 || u == 1.0 {
                    return None;
                }
                let (station, pt) = edges.crossing(a, b, t)?;
                points.push((t, station, pt));
                line_stations[i].push((u, pt));
            }
            points.sort_by(|a, b| a.0.total_cmp(&b.0));
            if !points.is_empty() {
                if points.windows(2).any(|pair| pair[0].1 == pair[1].1) {
                    return None;
                }
                stations.push((a, b, points.iter().map(|pt| pt.1).collect()));
            }
            let mut last = a;
            for next in points.into_iter().map(|pt| pt.2).chain(std::iter::once(b)) {
                graphs[side(lerp(last, next, 0.5))?].arc(last, next)?;
                last = next;
            }
        }
    }
    if stations.is_empty() {
        return None;
    }
    for (i, mut points) in line_stations.into_iter().enumerate() {
        points.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut last = line[i];
        for next in points
            .into_iter()
            .map(|pt| pt.1)
            .chain(std::iter::once(line[i + 1]))
        {
            if inside(r, lerp(last, next, 0.5)) {
                graphs[1].arc(last, next)?;
                graphs[0].arc(next, last)?;
            }
            last = next;
        }
    }
    let [right, left] = graphs;
    let mut pieces = right.regions()?;
    let left = left.regions()?;
    if pieces.is_empty() || left.is_empty() {
        return None;
    }
    pieces.extend(left);
    let covered: f64 = pieces.iter().map(region_area).sum();
    if !covered.is_finite() || (covered - region_area(r)).abs() >= 0.0005 {
        return None;
    }
    Some(Split { pieces, stations })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(x: f64, y: f64, s: f64) -> Polygon {
        vec![p(x, y), p(x + s, y), p(x + s, y + s), p(x, y + s)]
    }

    #[test]
    fn later_splits_on_either_face_share_the_original_stations() {
        let mut topology = Boundaries::default();
        let shared = topology.edge(p(0.0, 87.0), p(900.0, 687.1));
        let (left, right) = topology.split(shared, 4.0 / 11.0).unwrap();
        let (back_right, back_left) = topology.split(shared.reversed(), 0.75).unwrap();
        topology.split(right, 0.5).unwrap();
        let forward = topology.ring(&[left, right, shared.reversed()]);
        let backward = topology.ring(&[shared, back_right, back_left]);
        assert_eq!(forward, backward);
        let (outbound, inbound) = forward.split_at(4);
        assert_eq!(outbound[1..], [inbound[3], inbound[2], inbound[1]]);
        assert!(topology.split(left, 0.5).is_none());
    }

    #[test]
    fn shared_t_junction_preserves_a_holed_partition_after_millimetre_rounding() {
        let mut edges = Boundaries::default();
        let a = p(0.0, 87.0);
        let b = p(900.0, 687.1);
        let shared = edges.edge(a, b);
        let (left, right) = edges.split(shared, 4.0 / 11.0).unwrap();
        let t = edges.0[shared.edge][left.last].point;
        let foot = p(t.x, 0.0);
        let cross = edges.edge(t, foot);
        let lower_left = [
            left,
            cross,
            edges.edge(foot, p(0.0, 0.0)),
            edges.edge(p(0.0, 0.0), a),
        ];
        let lower_right = [
            right,
            edges.edge(b, p(900.0, 0.0)),
            edges.edge(p(900.0, 0.0), foot),
            cross.reversed(),
        ];
        let upper = [
            shared.reversed(),
            edges.edge(a, p(0.0, 900.0)),
            edges.edge(p(0.0, 900.0), p(900.0, 900.0)),
            edges.edge(p(900.0, 900.0), b),
        ];
        let hole = [
            p(300.0, 720.0),
            p(365.0, 720.0),
            p(365.0, 805.0),
            p(300.0, 805.0),
        ];
        for rounded in [false, true] {
            let sum: f64 = [&lower_left[..], &lower_right[..], &upper[..]]
                .into_iter()
                .map(|face| {
                    let mut points = edges.ring(face);
                    if rounded {
                        for q in &mut points {
                            *q = p(
                                (q.x * 1000.0).round() / 1000.0,
                                (q.y * 1000.0).round() / 1000.0,
                            );
                        }
                    }
                    area(&points).abs()
                })
                .sum();
            assert!((sum - area(&hole).abs() - 804475.0).abs() < 0.0005);
        }
    }

    #[test]
    fn a_bent_separator_crosses_one_hole_and_keeps_the_other_intact() {
        let r = Region {
            outer: square(0.0, 0.0, 100.0),
            holes: vec![square(35.0, 35.0, 30.0), square(8.0, 9.0, 8.0)],
        };
        let line = [p(-50.0, 51.0), p(24.0, 48.0), p(72.0, 52.0), p(150.0, 50.0)];
        let split = divide(&r, &line, p(1.0, 0.0), &HoldingEdges::default()).unwrap();
        assert_eq!(split.pieces.len(), 2);
        assert_eq!(split.pieces.iter().map(|s| s.holes.len()).sum::<usize>(), 1);
        assert!(
            (split.pieces.iter().map(region_area).sum::<f64>() - region_area(&r)).abs() < 0.0005
        );
        for q in [p(55.0, 55.0), p(11.0, 12.0)] {
            assert!(!split.pieces.iter().any(|s| inside(s, q)));
        }
    }

    #[test]
    fn coincident_separator_declines_without_registering_a_station() {
        let r = piece(square(0.0, 0.0, 100.0));
        assert!(
            divide(
                &r,
                &[p(-10.0, 0.0), p(110.0, 0.0)],
                p(1.0, 0.0),
                &HoldingEdges::default()
            )
            .is_none()
        );
    }
}
