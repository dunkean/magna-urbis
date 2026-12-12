//! Shared lot edges, joins and boundary alignment for cadastral repairs.

use super::cut_geometry::{dot, length, sub, unit, unneedled};
#[cfg(test)]
use super::shared_predicate_tests;
use crate::urban::geometry::{area, distance};
use crate::urban::{Point, Shape};
use geo::{Area, BooleanOps, Coord, LineString, Polygon};
use std::sync::OnceLock;

const SNAP_TOLERANCE: f64 = 0.02;
const SNAP_MARGIN: f64 = 2.0 * SNAP_TOLERANCE;

pub(super) fn shared(a: &Shape, b: &Shape) -> f64 {
    let mut len = 0.0;
    for i in 0..a.outer.len() {
        let p = a.outer[i];
        let q = a.outer[(i + 1) % a.outer.len()];
        let dir = unit(sub(q, p));
        let edge_len = length(sub(q, p));
        for j in 0..b.outer.len() {
            let r = b.outer[j];
            let s = b.outer[(j + 1) % b.outer.len()];
            // Reject by the existing line-distance predicate before paying
            // for the other side's normalized direction. Both tests are pure;
            // their thresholds and the accumulation order are unchanged.
            let off = sub(r, p);
            if (off.x * dir.y - off.y * dir.x).abs() > 0.01 {
                continue;
            }
            if dot(dir, unit(sub(s, r))).abs() < 0.99999 {
                continue;
            }
            // Overlapping collinear edges may use different vertex splits.
            let u = dot(off, dir);
            let v = dot(sub(s, p), dir);
            len += (u.max(v).min(edge_len) - u.min(v).max(0.0)).max(0.0);
        }
    }
    #[cfg(test)]
    shared_predicate_tests::assert_legacy(a, b, len);
    len
}

struct JoinInput<'a> {
    shape: &'a Shape,
    polygon: OnceLock<Polygon<f64>>,
}

impl<'a> JoinInput<'a> {
    fn new(shape: &'a Shape) -> Self {
        Self {
            shape,
            polygon: OnceLock::new(),
        }
    }

    fn polygon(&self) -> &Polygon<f64> {
        let ring = |points: &[Point]| {
            let mut coords = Vec::with_capacity(points.len() + 1);
            coords.extend(points.iter().map(|p| Coord { x: p.x, y: p.y }));
            if let Some(first) = coords.first().copied() {
                coords.push(first);
            }
            LineString::new(coords)
        };
        self.polygon.get_or_init(|| {
            Polygon::new(
                ring(&self.shape.outer),
                self.shape.holes.iter().map(|r| ring(r)).collect(),
            )
        })
    }

    fn reuse<'b>(&'b self, other: &'b Self) -> &'b Self {
        let rings = |a: &[Point], b: &[Point]| {
            a.len() == b.len()
                && a.iter()
                    .zip(b)
                    .all(|(p, q)| p.x.to_bits() == q.x.to_bits() && p.y.to_bits() == q.y.to_bits())
        };
        if rings(&self.shape.outer, &other.shape.outer)
            && self.shape.holes.len() == other.shape.holes.len()
            && self
                .shape
                .holes
                .iter()
                .zip(&other.shape.holes)
                .all(|(a, b)| rings(a, b))
        {
            other
        } else {
            self
        }
    }
}

pub(super) fn joined(a: &Shape, b: &Shape) -> Option<Shape> {
    let left = JoinInput::new(a);
    let right = JoinInput::new(b);
    // The overlay solver can abort on a folded ring: a failed join is no
    // join (native builds also survive a solver panic on odd input).
    let overlay = |x: &JoinInput<'_>, y: &JoinInput<'_>| {
        let inputs = || vec![x.shape.clone(), y.shape.clone()];
        crate::urban::composition::kernel("seams.joined", &inputs, || x.polygon().union(y.polygon())).or_else(|| {
            // Needles and hairline holes of a conformed seam fold the ring: join the outlines
            // without them (only then: merges are tuned on the raw outlines).
            let (a, b) = (unneedled(x.shape), unneedled(y.shape));
            crate::urban::composition::kernel("seams.joined.unneedled", &|| vec![a.clone(), b.clone()], || crate::urban::geometry::polygon(&a).union(&crate::urban::geometry::polygon(&b)))
        })
    };
    let mut union = overlay(&left, &right)?;
    if union.0.len() != 1 {
        // Neighbours cut by separate half-planes share their side only to
        // floating precision (sub-centimetre gaps, T-junctions): conform each
        // ring to the other (vertices snapped onto it, its vertices inserted on
        // the common side) so the overlay sees one boundary, then join again.
        // A join is kept only as one ring holding both areas (no fold).
        let a1 = conform(a, b);
        let b1 = conform(b, &a1);
        let a2 = conform(&a1, &b1);
        let whole = area(a) + area(b);
        let (in_a1, in_b1, in_a2) = (JoinInput::new(&a1), JoinInput::new(&b1), JoinInput::new(&a2));
        let a1 = in_a1.reuse(&left);
        let (b1, a2) = (in_b1.reuse(&right), in_a2.reuse(&left).reuse(a1));
        let attempts = [(&left, &right), (a2, b1), (a1, &right), (&left, b1)];
        union = attempts[1..]
            .iter()
            .enumerate()
            .filter_map(|(i, &(x, y))| {
                // An unchanged ring can make two attempts identical. The initial
                // union is known to lack a single piece, and any earlier retry
                // has already failed the same area and piece count check.
                if attempts[..=i]
                    .iter()
                    .any(|&(p, q)| std::ptr::eq(x, p) && std::ptr::eq(y, q))
                {
                    None
                } else {
                    overlay(x, y)
                }
            })
            .find(|u| u.0.len() == 1 && (u.unsigned_area() - whole).abs() <= 0.01 + 1e-4 * whole)?;
    }
    let p = &union.0[0];
    let points = |r: &LineString| {
        r.0.iter()
            .take(r.0.len().saturating_sub(1))
            .map(|p| Point { x: p.x, y: p.y })
            .collect()
    };
    Some(Shape {
        outer: points(p.exterior()),
        holes: p.interiors().iter().map(points).collect(),
    })
}

/// `shape` conformed to its neighbour `onto`: each vertex within the tolerance
/// of a vertex of `onto` moved onto it (else onto its nearest side), and each
/// vertex of `onto` lying on one of its sides inserted there, so the common
/// boundary carries the same vertices in both rings.
fn conform(shape: &Shape, onto: &Shape) -> Shape {
    let rings = || std::iter::once(&onto.outer).chain(&onto.holes);
    let corners: Vec<Point> = rings().flatten().copied().collect();
    let sides: Vec<_> = rings()
        .flat_map(|ring| {
            ring.iter()
                .zip(ring.iter().cycle().skip(1))
                .map(|(&a, &b)| SeamSide::new(a, b))
        })
        .collect();
    let snap = |p: Point| {
        let p = sides
            .iter()
            .filter_map(|side| side.near(p))
            .min_by(|x, y| x.0.total_cmp(&y.0))
            .map_or(p, |d| d.2);
        corners
            .iter()
            .filter_map(|&q| {
                let offset = sub(p, q);
                if offset.x.abs() > SNAP_MARGIN || offset.y.abs() > SNAP_MARGIN {
                    return None;
                }
                let d = length(offset);
                (d <= SNAP_TOLERANCE).then_some((d, q))
            })
            .min_by(|x, y| x.0.total_cmp(&y.0))
            .map_or(p, |(_, q)| q)
    };
    let ring = |r: &[Point]| {
        let snapped: Vec<_> = r.iter().copied().map(snap).collect();
        let mut out: Vec<Point> = Vec::with_capacity(r.len());
        let mut inner = Vec::new();
        for (&p, &q) in snapped.iter().zip(snapped.iter().cycle().skip(1)) {
            out.push(p);
            let len = length(sub(q, p));
            let side = SeamSide::new(p, q);
            inner.clear();
            inner.extend(corners.iter().filter_map(|&v| {
                let (_, t, _) = side.near(v)?;
                (t * len > 1e-6 && (1.0 - t) * len > 1e-6).then_some((t, v))
            }));
            inner.sort_by(|x, y| x.0.total_cmp(&y.0));
            out.extend(inner.iter().map(|&(_, v)| v));
        }
        let mut clean: Vec<Point> = Vec::with_capacity(out.len());
        for p in out {
            if clean.last().is_none_or(|q| length(sub(p, *q)) > 1e-7) {
                clean.push(p);
            }
        }
        while clean.len() > 1 && length(sub(clean[0], *clean.last().unwrap())) <= 1e-7 {
            clean.pop();
        }
        clean
    };
    Shape {
        outer: ring(&shape.outer),
        holes: shape.holes.iter().map(|r| ring(r)).collect(),
    }
}

struct SeamSide {
    a: Point,
    b: Point,
    low: Point,
    high: Point,
}

impl SeamSide {
    fn new(a: Point, b: Point) -> Self {
        let d = sub(b, a);
        // The clamped projection reconstructs its endpoint as a + (b - a).
        // This rounded point can lie beyond b, especially across a large span.
        let end = Point {
            x: a.x + d.x,
            y: a.y + d.y,
        };
        Self {
            a,
            b,
            low: Point {
                x: a.x.min(end.x),
                y: a.y.min(end.y),
            },
            high: Point {
                x: a.x.max(end.x),
                y: a.y.max(end.y),
            },
        }
    }

    fn near(&self, p: Point) -> Option<(f64, f64, Point)> {
        // Keep a full tolerance of headroom before the exact distance test.
        if self.low.x - p.x > SNAP_MARGIN
            || p.x - self.high.x > SNAP_MARGIN
            || self.low.y - p.y > SNAP_MARGIN
            || p.y - self.high.y > SNAP_MARGIN
        {
            return None;
        }
        let nearest = distance(p, self.a, self.b);
        (nearest.0 <= SNAP_TOLERANCE).then_some(nearest)
    }
}

pub(super) fn boxes_touch(a: (f64, f64, f64, f64), b: (f64, f64, f64, f64)) -> bool {
    a.0 <= b.2 + 0.05 && b.0 <= a.2 + 0.05 && a.1 <= b.3 + 0.05 && b.1 <= a.3 + 0.05
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seam_bounds_include_the_rounded_projection_endpoint() {
        let a = Point { x: 1e16, y: 0.0 };
        let b = Point { x: 0.9, y: 0.0 };
        let p = Point { x: 0.0, y: 0.0 };
        assert_eq!(SeamSide::new(a, b).near(p).map(|d| d.0), Some(0.0));
    }

    /// Captured S-1 join (`seams.joined`): two neighbours with sub-micron needles and a
    /// hairline hole made the union panic. The cleaned operands join without a panic.
    #[test]
    fn needled_neighbours_join_without_overlay_panic() {
        let [a, b]: [Shape; 2] = serde_json::from_str(include_str!("fixtures/overlay-needle-join.json")).unwrap();
        let (a1, b1) = (unneedled(&a), unneedled(&b));
        let union = crate::urban::geometry::polygon(&a1).union(&crate::urban::geometry::polygon(&b1));
        let total: f64 = union.unsigned_area();
        assert!(total >= area(&a).max(area(&b)) - 0.01 && total <= area(&a) + area(&b) + 0.01, "{total}");
        assert!(joined(&a, &b).is_some());
    }
}
