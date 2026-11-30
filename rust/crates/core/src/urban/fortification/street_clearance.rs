//! Index curtain segments and build street ribbons for clearance and causeways.

use super::geometry::dist;
use crate::urban::{Point, Shape, Street, geometry as g, par};
use std::collections::HashMap;

type Cell = (i64, i64);
type Bins = HashMap<Cell, Vec<usize>>;

fn sampled_cells(a: Point, b: Point, cell: f64) -> impl Iterator<Item = Cell> {
    let k = (dist(a, b) / cell).ceil().max(1.0) as usize;
    (0..=k).map(move |j| {
        let t = j as f64 / k as f64;
        (
            ((a.x + (b.x - a.x) * t) / cell).floor() as i64,
            ((a.y + (b.y - a.y) * t) / cell).floor() as i64,
        )
    })
}

fn neighbours((cx, cy): Cell) -> impl Iterator<Item = Cell> {
    (-1..=1).flat_map(move |dx| (-1..=1).map(move |dy| (cx.wrapping_add(dx), cy.wrapping_add(dy))))
}

#[cfg(test)]
#[test]
fn expanded_neighbourhoods_preserve_crossing_ids_and_distances() {
    let point = |x, y| Point { x, y };
    let wall = [
        point(-44.0, -24.0),
        point(-3.0, -24.0),
        point(9.0, 12.0),
        point(16.0, 16.0),
        point(45.0, 44.0),
        point(80.0, 80.0),
        point(15.0, 36.0),
        point(-44.0, -24.0),
    ];
    for cell in [8.0, 16.0, 40.0] {
        let sparse = Near::new(&wall, cell);
        let expanded = Near::with_queries(&wall, cell, 10_000);
        assert!(expanded.expanded);
        for x in -8..=12 {
            for y in -8..=12 {
                let a = point(f64::from(x) * cell, f64::from(y) * cell);
                for b in [a, point(2.5, 1.5), point(a.x + 100.7, a.y - 50.0)] {
                    assert_eq!(expanded.crossed(a, b), sparse.crossed(a, b));
                    assert_eq!(
                        expanded.distance(a, b).to_bits(),
                        sparse.distance(a, b).to_bits()
                    );
                }
            }
        }
    }
}

/// Uniform grid of curtain segments, for "is this street segment near the wall".
pub(in super::super) struct Near {
    cell: f64,
    cells: Bins,
    expanded: bool,
    segs: Vec<(Point, Point)>,
}
impl Near {
    pub(in super::super) fn new(path: &[Point], cell: f64) -> Self {
        Self::with_queries(path, cell, 0)
    }

    /// Street sweeps can amortise merging each sample cell's 3 × 3
    /// neighbourhood at construction. Small and exceptionally large sweeps
    /// keep the original sparse bins.
    pub(super) fn with_queries(path: &[Point], cell: f64, queries: usize) -> Self {
        let mut cells = Bins::new();
        let segs: Vec<(Point, Point)> = path.windows(2).map(|w| (w[0], w[1])).collect();
        for (i, &(a, b)) in segs.iter().enumerate() {
            for key in sampled_cells(a, b, cell) {
                let v = cells.entry(key).or_default();
                if v.last() != Some(&i) {
                    v.push(i);
                }
            }
        }
        let expanded = queries / 8 >= cells.len().max(16)
            && cells.len() <= 16_384
            && cells.values().map(Vec::len).sum::<usize>() <= 65_536;
        if expanded {
            let mut merged = Bins::with_capacity(cells.len() * 3);
            for (key, segments) in cells {
                for neighbour in neighbours(key) {
                    merged
                        .entry(neighbour)
                        .or_default()
                        .extend_from_slice(&segments);
                }
            }
            for segments in merged.values_mut() {
                segments.sort_unstable();
                segments.dedup();
            }
            cells = merged;
        }
        Near {
            cell,
            cells,
            expanded,
            segs,
        }
    }

    fn visit(&self, a: Point, b: Point, mut visit: impl FnMut(&[usize])) {
        if self.cells.is_empty() {
            return;
        }
        let mut previous = None;
        for key in sampled_cells(a, b, self.cell) {
            if previous == Some(key) {
                continue;
            }
            previous = Some(key);
            if self.expanded {
                if let Some(segments) = self.cells.get(&key) {
                    visit(segments);
                }
            } else {
                for neighbour in neighbours(key) {
                    if let Some(segments) = self.cells.get(&neighbour) {
                        visit(segments);
                    }
                }
            }
        }
    }
    /// Curtain segments in the cells segment ab passes (candidates for a
    /// crossing), in index order.
    pub(in super::super) fn crossed(&self, a: Point, b: Point) -> Vec<usize> {
        let mut seen = Vec::new();
        self.visit(a, b, |segments| seen.extend_from_slice(segments));
        if !seen.is_sorted() {
            seen.sort_unstable();
        }
        seen.dedup();
        seen
    }
    /// Distance from segment ab to the curtain (0 when it crosses it), or
    /// infinity beyond `cell`.
    pub(in super::super) fn distance(&self, a: Point, b: Point) -> f64 {
        let mut best = f64::INFINITY;
        for s in self.crossed(a, b) {
            let (c, d) = self.segs[s];
            let d = if g::segment_hit(a, b, c, d).is_some() {
                0.0
            } else {
                g::distance(a, c, d)
                    .0
                    .min(g::distance(b, c, d).0)
                    .min(g::distance(c, a, b).0)
                    .min(g::distance(d, a, b).0)
            };
            if d < self.cell {
                if d == 0.0 {
                    return 0.0;
                }
                best = best.min(d);
            }
        }
        best
    }
}

/// Width a street will have once the network hierarchy has re-ranked it
/// (`network::hierarchy` widens through routes after this stage): a street
/// crossing the curtain becomes an arterial gate street.
pub(super) fn final_width(s: &Street, i: usize, crossing: bool, predicted: &Predicted) -> f64 {
    let w = s.widths.get(i).or(s.widths.first()).copied().unwrap_or(4.0);
    if !matches!(
        s.role.as_str(),
        "street" | "lane" | "radial" | "ring" | "market" | "gate-street" | "processional"
    ) {
        return w;
    }
    let rank = if crossing {
        s.rank.min(predicted.arterial)
    } else {
        s.rank
    };
    w.max(predicted.widths[rank.min(4)])
}
/// Rank widths the later hierarchy applies (`network::rank_widths` × the
/// gate-street factor) and the arterial rank for this population.
#[derive(Clone, Copy)]
pub(in super::super) struct Predicted {
    pub widths: [f64; 5],
    pub arterial: usize,
    /// Smallest dwelling lot the culture admits (frontage, depth, m): a
    /// faubourg lean-to is laid at least this size, so it can be built.
    pub dwelling: [f64; 2],
}
/// Street ribbons (+1 m) within `reach` of the curtain.
pub(super) fn street_clear(
    path: &[Point],
    streets: &[Street],
    reach: f64,
    predicted: &Predicted,
) -> Vec<Shape> {
    let queries = streets.iter().map(|s| s.path.len().saturating_sub(1)).sum();
    let near = Near::with_queries(path, reach, queries);
    let runs: Vec<(Vec<Point>, Vec<f64>)> = streets
        .iter()
        .filter(|s| s.role != "wall-lane")
        .flat_map(|s| {
            let mut runs = vec![];
            let (mut pts, mut ws): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
            let crossing = s.path.windows(2).any(|w| near.distance(w[0], w[1]) == 0.0);
            let w = |i: usize| final_width(s, i, crossing, predicted) + 1.0;
            for i in 0..s.path.len().saturating_sub(1) {
                if near.distance(s.path[i], s.path[i + 1]).is_finite() {
                    if pts.is_empty() {
                        pts.push(s.path[i]);
                        ws.push(w(i));
                    }
                    pts.push(s.path[i + 1]);
                    ws.push(w(i + 1));
                } else if !pts.is_empty() {
                    runs.push((std::mem::take(&mut pts), std::mem::take(&mut ws)));
                }
            }
            if pts.len() >= 2 {
                runs.push((pts, ws));
            }
            runs
        })
        .collect();
    par::map(&runs, |_, (p, w)| g::ribbon(p, w))
        .into_iter()
        .flatten()
        .collect()
}

type StreetSegment = (Point, Point, f64);

/// Near-curtain street segments (with half widths) and their clearance
/// ribbons. An inside segment is omitted from the ribbons when its width
/// cannot reach the curtain. Both consumers share the distance measurement.
pub(super) fn near_streets(
    path: &[Point],
    streets: &[&Street],
    reach: f64,
    inner: &Shape,
) -> (Vec<Shape>, Vec<StreetSegment>) {
    let queries = streets.iter().map(|s| s.path.len().saturating_sub(1)).sum();
    let near = Near::with_queries(path, reach, queries);
    let measured = par::map(streets, |_, s| {
        let mut runs = vec![];
        let mut segments = vec![];
        let (mut pts, mut ws): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
        let width = |i| s.widths.get(i).or(s.widths.first()).copied().unwrap_or(4.0);
        for (i, w) in s.path.windows(2).enumerate() {
            let (a, b) = (w[0], w[1]);
            let d = near.distance(a, b);
            let mut wanted = false;
            if d.is_finite() {
                segments.push((a, b, width(i) * 0.5));
                wanted = d <= (width(i) + 1.0).max(width(i + 1) + 1.0) * 0.5 + 1.0
                    || !g::contains(inner, a)
                    || !g::contains(inner, b);
            }
            if wanted {
                if pts.is_empty() {
                    pts.push(a);
                    ws.push(width(i) + 1.0);
                }
                pts.push(b);
                ws.push(width(i + 1) + 1.0);
            } else if !pts.is_empty() {
                runs.push((std::mem::take(&mut pts), std::mem::take(&mut ws)));
            }
        }
        if pts.len() >= 2 {
            runs.push((pts, ws));
        }
        (runs, segments)
    });
    let mut runs = Vec::new();
    let mut segments = Vec::new();
    for (street_runs, street_segments) in measured {
        runs.extend(street_runs);
        segments.extend(street_segments);
    }
    let ribbons = par::map(&runs, |_, (p, w)| g::ribbon(p, w))
        .into_iter()
        .flatten()
        .collect();
    (ribbons, segments)
}
