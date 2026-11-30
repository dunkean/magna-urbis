//! Ordinate bins for repeated point tests of an immutable polygon.

use super::{Point, Shape, geometry};

struct RingIndex {
    low: f64,
    span: f64,
    rows: Vec<Vec<(Point, Point)>>,
}

impl RingIndex {
    fn new(ring: &[Point], rows: usize) -> Option<Self> {
        if ring.iter().any(|p| !p.x.is_finite() || !p.y.is_finite()) {
            return None;
        }
        let low = ring.iter().map(|p| p.y).fold(f64::INFINITY, f64::min);
        let high = ring.iter().map(|p| p.y).fold(f64::NEG_INFINITY, f64::max);
        let span = high - low;
        if !span.is_finite() || span <= 0.0 {
            return None;
        }
        let mut index = Self {
            low,
            span,
            rows: vec![Vec::new(); rows],
        };
        for (&a, &b) in ring.iter().zip(ring.iter().cycle().skip(1)).take(ring.len()) {
            if a.y == b.y {
                continue;
            }
            let first = index.row(a.y.min(b.y));
            let last = index.row(a.y.max(b.y));
            for row in &mut index.rows[first..=last] {
                row.push((a, b));
            }
        }
        Some(index)
    }

    fn row(&self, y: f64) -> usize {
        // The saturating cast floors nonnegative values and maps negative values to zero.
        (((y - self.low) / self.span * self.rows.len() as f64) as usize)
            .min(self.rows.len() - 1)
    }

    fn contains(&self, p: Point, visit: &mut impl FnMut()) -> bool {
        let mut inside = false;
        // Row assignment is monotone in y. Every crossing is then tested
        // with its original edge direction and exact half-open predicate.
        for &(a, b) in &self.rows[self.row(p.y)] {
            visit();
            if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x {
                inside = !inside;
            }
        }
        inside
    }
}

pub(super) struct PointIndex<'a> {
    shape: &'a Shape,
    outer: RingIndex,
    holes: Vec<RingIndex>,
}

impl<'a> PointIndex<'a> {
    pub(super) fn new(shape: &'a Shape, rows_for: impl Fn(usize) -> usize) -> Option<Self> {
        let build = |ring: &[Point]| RingIndex::new(ring, rows_for(ring.len()));
        let outer = build(&shape.outer)?;
        let holes = shape.holes.iter().map(|h| build(h)).collect::<Option<_>>()?;
        Some(Self { shape, outer, holes })
    }

    pub(super) fn contains(&self, p: Point, mut visit: impl FnMut()) -> bool {
        if !p.x.is_finite() || !p.y.is_finite() {
            return geometry::contains(self.shape, p);
        }
        self.outer.contains(p, &mut visit) && !self.holes.iter().any(|h| h.contains(p, &mut visit))
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn stored_edges(&self) -> usize {
        std::iter::once(&self.outer)
            .chain(&self.holes)
            .flat_map(|ring| &ring.rows)
            .map(Vec::len)
            .sum()
    }
}
