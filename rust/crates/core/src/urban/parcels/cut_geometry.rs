//! Vector, frame and half-plane geometry shared by the lot cutters.

use crate::urban::{Point, Shape};
use magna_urbis_geom::PreparedSubject;

pub(super) fn dot(a: Point, b: Point) -> f64 {
    a.x * b.x + a.y * b.y
}
pub(super) fn sub(a: Point, b: Point) -> Point {
    Point {
        x: a.x - b.x,
        y: a.y - b.y,
    }
}
pub(super) fn add(a: Point, b: Point) -> Point {
    Point {
        x: a.x + b.x,
        y: a.y + b.y,
    }
}
pub(super) fn scale(a: Point, s: f64) -> Point {
    Point {
        x: a.x * s,
        y: a.y * s,
    }
}
pub(super) fn length(a: Point) -> f64 {
    a.x.hypot(a.y)
}
pub(super) fn unit(a: Point) -> Point {
    scale(a, 1.0 / length(a).max(1e-12))
}
pub(super) fn normal(a: Point) -> Point {
    Point { x: -a.y, y: a.x }
}
pub(super) fn distance(p: Point, a: Point, b: Point) -> f64 {
    let d = sub(b, a);
    length(sub(
        p,
        add(
            a,
            scale(
                d,
                (dot(sub(p, a), d) / dot(d, d).max(1e-12)).clamp(0.0, 1.0),
            ),
        ),
    ))
}

pub(super) fn frame_direction(inward: Point, axis: Point) -> Point {
    let v = normal(axis);
    let d = if dot(inward, axis).abs() >= dot(inward, v).abs() {
        axis
    } else {
        v
    };
    scale(d, if dot(inward, d) >= 0.0 { 1.0 } else { -1.0 })
}

pub(super) fn bounds(shape: &Shape, axis: Point) -> (f64, f64) {
    shape
        .outer
        .iter()
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), p| {
            let d = dot(*p, axis);
            (a.min(d), b.max(d))
        })
}

/// `URBAN_PROFILE`: calls of `half` and the time spent in them since the last
/// `parcels.cut.half` line, summed over threads.
static HALF_CALLS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static HALF_NANOS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
#[cfg(not(target_arch = "wasm32"))]
fn profiling() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ON.get_or_init(|| std::env::var("URBAN_PROFILE").is_ok())
}

/// The pieces of `shape` on the `dot(axis, p) <= at` side (`below`) or the
/// other one: an exact boolean half-plane, bounded beyond the complete parent
/// shape. The planner and the lot edits are tuned on the overlay's rings (its
/// grid, ring start and vertices) to the last lot: a direct cut that agrees
/// with it within 1e-5 m still moves small settlements.
pub(super) fn half(shape: &Shape, axis: Point, at: f64, below: bool) -> Vec<Shape> {
    profile_cut(|| {
        HalfFrame::new(shape, axis).ring(at, below).map_or_else(Vec::new, |ring| {
            PreparedSubject::new(shape).intersect_ring(&ring)
        })
    })
}

/// The same covering rectangle as the single-cut path, with the two ends and
/// its perpendicular offsets calculated once for a cut direction.
pub(super) struct HalfFrame {
    axis: Point,
    low: f64,
    high: f64,
    side_low: Point,
    side_high: Point,
}

impl HalfFrame {
    pub(super) fn new(shape: &Shape, axis: Point) -> Self {
        Self::with_bounds(shape, axis, bounds(shape, axis))
    }

    pub(super) fn with_bounds(shape: &Shape, axis: Point, (a, b): (f64, f64)) -> Self {
        let perpendicular = normal(axis);
        let (c, d) = bounds(shape, perpendicular);
        let margin = (b - a).hypot(d - c) + 1.0;
        Self {
            axis,
            low: a - margin,
            high: b + margin,
            side_low: scale(perpendicular, c - margin),
            side_high: scale(perpendicular, d + margin),
        }
    }

    fn ring(&self, at: f64, below: bool) -> Option<[Point; 4]> {
        let (lo, hi) = if below { (self.low, at) } else { (at, self.high) };
        if hi <= lo {
            return None;
        }
        let lo = scale(self.axis, lo);
        let hi = scale(self.axis, hi);
        Some([
            add(lo, self.side_low),
            add(hi, self.side_low),
            add(hi, self.side_high),
            add(lo, self.side_high),
        ])
    }
}

/// One source polygon reused for both cut sides and across cut positions.
pub(super) struct HalfCutter<'a>(PreparedSubject<'a>);

impl<'a> HalfCutter<'a> {
    pub(super) fn new(shape: &'a Shape) -> Self {
        Self(PreparedSubject::new(shape))
    }

    pub(super) fn cut(&self, frame: &HalfFrame, at: f64, below: bool) -> Vec<Shape> {
        profile_cut(|| self.intersect(frame, at, below))
    }

    fn intersect(&self, frame: &HalfFrame, at: f64, below: bool) -> Vec<Shape> {
        frame.ring(at, below).map_or_else(Vec::new, |ring| self.0.intersect_ring(&ring))
    }
}

fn profile_cut(cut: impl FnOnce() -> Vec<Shape>) -> Vec<Shape> {
    #[cfg(not(target_arch = "wasm32"))]
    let start = profiling().then(std::time::Instant::now);
    let pieces = cut();
    #[cfg(not(target_arch = "wasm32"))]
    if let Some(start) = start {
        HALF_CALLS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        HALF_NANOS.fetch_add(start.elapsed().as_nanos() as u64, std::sync::atomic::Ordering::Relaxed);
    }
    pieces
}

/// Keep points `p` with `dot(n, p) <= c`.
pub(super) type Plane = (Point, f64);

/// Sutherland-Hodgman against a convex window: exact for any simple subject.
pub(super) fn clip(ring: &[Point], planes: &[Plane]) -> Vec<Point> {
    let mut out = ring.to_vec();
    for &(n, c) in planes {
        if out.len() < 3 {
            return Vec::new();
        }
        let input = std::mem::take(&mut out);
        visit_clipped(&input, n, c, |p| out.push(p));
    }
    out
}

/// Emit the kept vertices and intersections of a nonempty ring in boundary order.
fn visit_clipped(ring: &[Point], n: Point, c: f64, visit: impl FnMut(Point)) {
    visit_clipped_with(ring, c, ring.iter().map(|&p| dot(n, p)), visit);
}

fn visit_clipped_with(
    ring: &[Point],
    c: f64,
    mut projected: impl Iterator<Item = f64>,
    mut visit: impl FnMut(Point),
) {
    let first = projected.next().unwrap();
    let mut dp = first - c;
    let next = ring.iter().skip(1).chain(std::iter::once(&ring[0]));
    for ((&p, &q), d) in ring.iter().zip(next).zip(projected.chain(std::iter::once(first))) {
        let dq = d - c;
        if dp <= 0.0 {
            visit(p);
        }
        if (dp < 0.0 && dq > 0.0) || (dp > 0.0 && dq < 0.0) {
            visit(add(p, scale(sub(q, p), dp / (dp - dq))));
        }
        dp = dq;
    }
}

pub(super) fn ring_area(r: &[Point]) -> f64 {
    super::super::geometry::signed(r)
}

/// Area of `shape` on the `dot(axis, p) <= at` side, holes included, without a
/// boolean operation: one Sutherland-Hodgman pass per ring (exact for any simple
/// ring against one half-plane, concave ones included).
pub(super) fn half_area(shape: &Shape, axis: Point, at: f64) -> f64 {
    let ring = |r: &[Point]| half_area_ring(r, at, r.iter().map(|&p| dot(axis, p)));
    ring(&shape.outer) - shape.holes.iter().map(|h| ring(h)).sum::<f64>()
}

fn half_area_ring(ring: &[Point], at: f64, projected: impl Iterator<Item = f64>) -> f64 {
    if ring.len() < 3 {
        return 0.0;
    }
    // Sum the same shoelace terms as the clipped ring, in the same order.
    let cross = |a: Point, b: Point| a.x * b.y - b.x * a.y;
    let mut first = None;
    let mut previous = ring[0];
    let mut sum = -0.0;
    visit_clipped_with(ring, at, projected, |p| {
        if first.is_some() {
            sum += cross(previous, p);
        } else {
            first = Some(p);
        }
        previous = p;
    });
    if let Some(p) = first {
        sum += cross(previous, p);
    }
    (sum * 0.5).abs()
}

const INLINE_PROJECTIONS: usize = 16;

enum Projections {
    Inline([f64; INLINE_PROJECTIONS]),
    Heap(Vec<f64>),
}

/// Vertex projections in ring order for the bisection's repeated area reads.
/// Small lots need no allocation. Cuts still use the original vertices and
/// evaluate the same arithmetic and shoelace terms in the same order.
pub(super) struct HalfAreas<'a> {
    shape: &'a Shape,
    projected: Projections,
}

impl<'a> HalfAreas<'a> {
    pub(super) fn new(shape: &'a Shape, axis: Point) -> Self {
        let points = shape.outer.iter().chain(shape.holes.iter().flatten());
        let n = shape.outer.len() + shape.holes.iter().map(Vec::len).sum::<usize>();
        let projected = if n <= INLINE_PROJECTIONS {
            let mut values = [0.0; INLINE_PROJECTIONS];
            for (value, &p) in values.iter_mut().zip(points) {
                *value = dot(axis, p);
            }
            Projections::Inline(values)
        } else {
            let mut values = Vec::with_capacity(n);
            values.extend(points.map(|&p| dot(axis, p)));
            Projections::Heap(values)
        };
        Self { shape, projected }
    }

    pub(super) fn area(&self, at: f64) -> f64 {
        let mut values: &[f64] = match &self.projected {
            Projections::Inline(v) => v,
            Projections::Heap(v) => v,
        };
        let mut ring = |points: &[Point]| {
            let (projected, rest) = values.split_at(points.len());
            values = rest;
            half_area_ring(points, at, projected.iter().copied())
        };
        ring(&self.shape.outer) - self.shape.holes.iter().map(|h| ring(h)).sum::<f64>()
    }
}

pub(super) fn profile_half() {
    // Summed over the threads that cut blocks in parallel: time spent in
    // the intersections, not wall time. Shared frame setup happens outside
    // the timer for callers that reuse it.
    eprintln!(
        "  parcels.cut.half: calls={} ms={:.0}",
        HALF_CALLS.swap(0, std::sync::atomic::Ordering::Relaxed),
        HALF_NANOS.swap(0, std::sync::atomic::Ordering::Relaxed) as f64 / 1e6,
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn half_area_matches_the_clipped_ring_bits() {
        let concave = [(0., 0.), (9., 0.), (9., 4.), (6., 4.), (6., 9.), (0., 9.)];
        let hole = [(1., 1.), (1., 3.), (3., 3.), (3., 1.)];
        for offset in [0.0, -127.1, 1e9] {
            let point = |&(x, y): &(f64, f64)| Point { x: x + offset, y: y + offset };
            let mut shape = Shape {
                outer: concave.iter().map(point).collect(),
                holes: vec![hole.iter().map(point).collect()],
            };
            for _ in 0..2 {
                for axis in [Point { x: 1.0, y: 0.0 }, Point { x: 0.37, y: -0.81 }] {
                    let origin = dot(axis, shape.outer[0]);
                    let prepared = HalfAreas::new(&shape, axis);
                    for distance in [-20.0, -1.0, 0.0, 0.25, 4.0, 9.0, 20.0] {
                        let at = origin + distance;
                        let expected = |ring: &[Point]| ring_area(&clip(ring, &[(axis, at)])).abs();
                        let expected = expected(&shape.outer)
                            - shape.holes.iter().map(|h| expected(h)).sum::<f64>();
                        assert_eq!(half_area(&shape, axis, at).to_bits(), expected.to_bits());
                        assert_eq!(prepared.area(at).to_bits(), expected.to_bits());
                    }
                }
                shape.outer.reverse();
                shape.holes[0].reverse();
            }
        }
    }

    #[test]
    fn prepared_halves_match_separate_intersections_at_each_extent() {
        let axis = Point { x: 0.6, y: -0.8 };
        let perpendicular = normal(axis);
        let shift = 1e9;
        let shape = Shape {
            outer: [(0., 0.), (9., 0.), (9., 9.), (6., 9.), (6., 4.), (3., 4.), (3., 9.), (0., 9.)]
                .into_iter()
                .map(|(x, y)| Point { x: x + shift, y: y + shift })
                .collect(),
            holes: vec![magna_urbis_geom::rectangle(shift + 1., shift + 1., shift + 3., shift + 2.).outer],
        };
        let (a, b) = bounds(&shape, axis);
        let (c, d) = bounds(&shape, perpendicular);
        let margin = (b - a).hypot(d - c) + 1.0;
        let frame = HalfFrame::new(&shape, axis);
        let subject = HalfCutter::new(&shape);
        let mut any_piece = false;
        for at in [a - 1e6, a, a + 0.25 * (b - a), 0.5 * (a + b), b, b + 1e6] {
            for below in [true, false] {
                let (lo, hi) = if below { (a - margin, at) } else { (at, b + margin) };
                let expected = if hi <= lo {
                    vec![]
                } else {
                    let point = |u, w| add(scale(axis, u), scale(perpendicular, w));
                    magna_urbis_geom::intersection(&shape, &Shape {
                        outer: vec![
                            point(lo, c - margin),
                            point(hi, c - margin),
                            point(hi, d + margin),
                            point(lo, d + margin),
                        ],
                        holes: vec![],
                    })
                };
                any_piece |= !expected.is_empty();
                assert_eq!(
                    serde_json::to_vec(&subject.cut(&frame, at, below)).unwrap(),
                    serde_json::to_vec(&expected).unwrap(),
                    "level {at}, below {below}"
                );
            }
        }
        assert!(any_piece);
    }

    #[test]
    fn prepared_areas_match_streaming_with_heap_projections() {
        let mut shape = magna_urbis_geom::rectangle(-12.0, -10.0, 20.0, 20.0);
        shape.outer = shape.outer.iter().flat_map(|&p| [p; 5]).collect();
        shape.holes = vec![vec![], magna_urbis_geom::rectangle(-2.0, 1.0, 5.0, 7.0).outer];
        let axis = Point { x: 0.37, y: -0.81 };
        let prepared = HalfAreas::new(&shape, axis);
        for at in [-30.0, -15.0, -0.125, 0.0, 2.0, 40.0] {
            assert_eq!(prepared.area(at).to_bits(), half_area(&shape, axis, at).to_bits());
        }
    }
}
