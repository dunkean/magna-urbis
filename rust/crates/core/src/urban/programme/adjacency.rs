//! Parcel neighbours from positive shared boundary, in deterministic edge order.

use crate::urban::{Partition, Point, Shape};

use super::{Adjacency, dist};

type Bounds = (f64, f64, f64, f64);

fn edges(shape: &Shape) -> impl Iterator<Item = (Point, Point)> + Clone + '_ {
    std::iter::once(&shape.outer).chain(&shape.holes).flat_map(|ring| {
        ring.iter().copied().zip(ring.iter().copied().cycle().skip(1)).take(ring.len())
    })
}

#[derive(Clone, Copy)]
struct Edge {
    a: Point,
    b: Point,
    len: f64,
}

impl Edge {
    fn new((a, b): (Point, Point)) -> Self {
        Self { a, b, len: dist(a, b) }
    }

    fn cross(self, p: Point) -> f64 {
        ((p.x - self.a.x) * (self.b.y - self.a.y) - (p.y - self.a.y) * (self.b.x - self.a.x)) / self.len
    }

    fn along(self, p: Point) -> f64 {
        ((p.x - self.a.x) * (self.b.x - self.a.x) + (p.y - self.a.y) * (self.b.y - self.a.y)) / self.len
    }

    /// Box extrema use the original operations, applied at monotone corners
    /// of the chunk. Skip only whole chunks whose projections cannot overlap,
    /// or whose endpoints are all outside the original cross tolerance.
    fn misses(self, (x0, y0, x1, y1): Bounds) -> bool {
        let (dx, dy) = (self.b.x - self.a.x, self.b.y - self.a.y);
        let (ax0, ax1) = if dx < 0.0 { (x1, x0) } else { (x0, x1) };
        let (ay0, ay1) = if dy < 0.0 { (y1, y0) } else { (y0, y1) };
        let low = self.along(Point { x: ax0, y: ay0 });
        let high = self.along(Point { x: ax1, y: ay1 });
        if low.is_finite() && high.is_finite() && (high <= 0.0 || low >= self.len) {
            return true;
        }
        // Cross ascends with dy on x and with -dx on y.
        let (cx0, cx1) = if dy < 0.0 { (x1, x0) } else { (x0, x1) };
        let (cy0, cy1) = if dx > 0.0 { (y1, y0) } else { (y0, y1) };
        let low = self.cross(Point { x: cx0, y: cy0 });
        let high = self.cross(Point { x: cx1, y: cy1 });
        low.is_finite() && high.is_finite() && (low > 0.02 || high < -0.02)
    }

    fn add_shared(self, p: Point, q: Point, sum: &mut f64) {
        // Keep abs() before division, and the original strict rejection:
        // a NaN does not satisfy either > comparison.
        let cross = |p: Point| ((p.x - self.a.x) * (self.b.y - self.a.y)
            - (p.y - self.a.y) * (self.b.x - self.a.x)).abs() / self.len;
        if cross(p) > 0.02 || cross(q) > 0.02 {
            return;
        }
        let (p, q) = (self.along(p), self.along(q));
        let (lo, hi) = (p.min(q), p.max(q));
        *sum += (hi.min(self.len) - lo.max(0.0)).max(0.0);
    }
}

/// Positive collinear overlap gives real edge adjacency, never centroid proximity.
pub(super) fn shared(a: &Shape, b: &Shape) -> f64 {
    let mut sum = 0.0;
    for edge in edges(a).map(Edge::new) {
        if edge.len < 0.01 {
            continue;
        }
        for (p, q) in edges(b) {
            edge.add_shared(p, q, &mut sum);
        }
    }
    sum
}

const CHUNK_EDGES: usize = 12;

fn edge_bounds(edges: &[Edge]) -> Option<Bounds> {
    let mut bounds = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for point in edges.iter().flat_map(|e| [e.a, e.b]) {
        if !point.x.is_finite() || !point.y.is_finite() {
            return None;
        }
        bounds.0 = bounds.0.min(point.x);
        bounds.1 = bounds.1.min(point.y);
        bounds.2 = bounds.2.max(point.x);
        bounds.3 = bounds.3.max(point.y);
    }
    Some(bounds)
}

fn shared_prepared(a: &[Edge], b: &[Edge], chunks: &[Option<Bounds>]) -> f64 {
    let mut sum = 0.0;
    for &edge in a {
        if edge.len < 0.01 {
            continue;
        }
        if chunks.is_empty() {
            for other in b {
                edge.add_shared(other.a, other.b, &mut sum);
            }
        } else {
            for (others, bounds) in b.chunks(CHUNK_EDGES).zip(chunks) {
                if edge.len.is_finite() && bounds.is_some_and(|bounds| edge.misses(bounds)) {
                    continue;
                }
                for other in others {
                    edge.add_shared(other.a, other.b, &mut sum);
                }
            }
        }
    }
    sum
}

pub(super) fn graph(partition: &Partition) -> (Vec<Adjacency>, Vec<Vec<usize>>) {
    // Parcels are binned on a 64 m grid, one entry per (cell, parcel). Sorted
    // by (cell, parcel index), the entries give the cells in (x, y) order and
    // the parcels of one cell in index order.
    let mut entries: Vec<(i32, i32, usize)> = vec![];
    let mut boxes = Vec::with_capacity(partition.parcels.len());
    // Cell range of each box: ((first x, last x), (first y, last y)).
    let mut spans: Vec<((i32, i32), (i32, i32))> = Vec::with_capacity(partition.parcels.len());
    // Each edge length and each complex boundary's chunk bounds belong to
    // the parcel itself, so every adjacent candidate can reuse them.
    let mut all_edges = Vec::new();
    let mut all_chunks = Vec::new();
    let mut edge_end = vec![0];
    let mut chunk_end = vec![0];
    for (i, p) in partition.parcels.iter().enumerate() {
        let first = all_edges.len();
        all_edges.extend(edges(&p.shape).map(Edge::new));
        let boundary = &all_edges[first..];
        if boundary.len() >= 3 * CHUNK_EDGES {
            all_chunks.extend(boundary.chunks(CHUNK_EDGES).map(edge_bounds));
        }
        edge_end.push(all_edges.len());
        chunk_end.push(all_chunks.len());
        let (mut x0, mut y0, mut x1, mut y1) = (
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        );
        for p in &p.shape.outer {
            x0 = x0.min(p.x);
            y0 = y0.min(p.y);
            x1 = x1.max(p.x);
            y1 = y1.max(p.y);
        }
        boxes.push((x0, y0, x1, y1));
        let xs = (((x0 - 0.03) / 64.0).floor() as i32, ((x1 + 0.03) / 64.0).floor() as i32);
        let ys = (((y0 - 0.03) / 64.0).floor() as i32, ((y1 + 0.03) / 64.0).floor() as i32);
        spans.push((xs, ys));
        for x in xs.0..=xs.1 {
            for y in ys.0..=ys.1 {
                entries.push((x, y, i));
            }
        }
    }
    entries.sort_unstable();
    // The cells, as ranges of `entries`, in (x, y) order.
    let mut cells: Vec<(usize, usize)> = vec![];
    let mut start = 0;
    while start < entries.len() {
        let (cx, cy, _) = entries[start];
        let mut end = start + 1;
        while end < entries.len() && entries[end].0 == cx && entries[end].1 == cy {
            end += 1;
        }
        cells.push((start, end));
        start = end;
    }
    // Each cell tests its own pairs (pure), in parallel; the pairs are then
    // recorded in cell order, as a serial scan would.
    let found = crate::urban::par::map(&cells, |_, &(start, end)| {
        let ids = &entries[start..end];
        let (cx, cy, _) = entries[start];
        let mut pairs: Vec<(usize, usize, f64)> = vec![];
        for (at, &(_, _, a)) in ids.iter().enumerate() {
            for &(_, _, b) in &ids[at + 1..] {
                // Disjoint boxes cannot share an edge: skip the exact test.
                let (p, q) = (boxes[a], boxes[b]);
                if p.0 > q.2 + 0.05 || q.0 > p.2 + 0.05 || p.1 > q.3 + 0.05 || q.1 > p.3 + 0.05 {
                    continue;
                }
                // A pair is tested once, in the first cell (x, y order) that
                // both boxes cover: the lowest corner of their common cells.
                let (sa, sb) = (spans[a], spans[b]);
                if (cx, cy) != (sa.0.0.max(sb.0.0), sa.1.0.max(sb.1.0)) {
                    continue;
                }
                let boundary = |i: usize| &all_edges[edge_end[i]..edge_end[i + 1]];
                let chunks = &all_chunks[chunk_end[b]..chunk_end[b + 1]];
                let length = shared_prepared(boundary(a), boundary(b), chunks);
                if length > 0.1 {
                    pairs.push((a, b, length));
                }
            }
        }
        pairs
    });
    let mut edges = vec![];
    let mut neighbours = vec![vec![]; partition.parcels.len()];
    for (a, b, length) in found.into_iter().flatten() {
        neighbours[a].push(b);
        neighbours[b].push(a);
        edges.push(Adjacency {
            a: partition.parcels[a].id.clone(),
            b: partition.parcels[b].id.clone(),
            shared_length: length,
        });
    }
    (edges, neighbours)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scalar(a: &Shape, b: &Shape) -> f64 {
        let mut sum = 0.0;
        for (u, v) in edges(a) {
            let len = dist(u, v);
            if len < 0.01 { continue; }
            for (p, q) in edges(b) {
                let cross = |x: Point| ((x.x - u.x) * (v.y - u.y) - (x.y - u.y) * (v.x - u.x)).abs() / len;
                if cross(p) > 0.02 || cross(q) > 0.02 { continue; }
                let t = |x: Point| ((x.x - u.x) * (v.x - u.x) + (x.y - u.y) * (v.y - u.y)) / len;
                let (lo, hi) = (t(p).min(t(q)), t(p).max(t(q)));
                sum += (hi.min(len) - lo.max(0.0)).max(0.0);
            }
        }
        sum
    }

    #[test]
    fn prepared_shared_edges_keep_scalar_bits_with_holes_and_thresholds() {
        for origin in [-0.0, 0.0, 11_000.0, 1e9, 1e140] {
            for cross in [0.0, 0.02_f64.next_down(), 0.02, 0.02_f64.next_up(), -0.018, 0.03] {
                for angle in [0.0_f64, 0.41, -0.57] {
                    let project = |x: f64, y: f64| Point {
                        x: origin + x * angle.cos() - y * angle.sin(),
                        y: origin + x * angle.sin() + y * angle.cos(),
                    };
                    let ring = |x: f64, y: f64, size: f64| {
                        [(x, y), (x + size, y), (x + size, y + size), (x, y + size)]
                            .into_iter().map(|(x, y)| project(x, y)).collect::<Vec<_>>()
                    };
                    let a = Shape { outer: ring(0.0, 0.0, 10.0), holes: vec![ring(7.0, 7.0, 0.8)] };
                    let mut outline: Vec<_> = (0..60).map(|i| project(f64::from(i) / 3.0 - 1.0, cross)).collect();
                    outline.extend([project(19.0, -5.0), project(-1.0, -5.0)]);
                    let b = Shape { outer: outline, holes: vec![ring(45.0, 50.0, 30.0)] };
                    for (a, b) in [(&a, &b), (&b, &a)] {
                        let linear = shared(a, b);
                        let a_edges: Vec<_> = edges(a).map(Edge::new).collect();
                        let b_edges: Vec<_> = edges(b).map(Edge::new).collect();
                        let chunks: Vec<_> = b_edges.chunks(CHUNK_EDGES).map(edge_bounds).collect();
                        let expected = scalar(a, b).to_bits();
                        assert_eq!(linear.to_bits(), expected);
                        assert_eq!(shared_prepared(&a_edges, &b_edges, &chunks).to_bits(), expected);
                    }
                }
            }
        }
    }
}
