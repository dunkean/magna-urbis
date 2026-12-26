//! Incremental street segment bins and regional orientation queries.

use crate::urban::{Point, Street, fortification::CellMap, geometry as g};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};

type Cell = (i64, i64);

#[derive(Clone, Copy)]
struct BinEdge {
    street: u32,
    edge: u32,
    first: Cell,
}

/// Uniform segment bins over the growing street list. Streets are only appended
/// while quarters are cut, so `sync` indexes the new tail incrementally. Queries
/// return exactly what a linear scan within the same reach returns.
pub(super) struct Bins {
    cell: f64,
    max_rank: usize,
    map: CellMap<Vec<BinEdge>>,
    indexed: usize,
}
impl Bins {
    /// Index only streets of rank <= `max_rank` (arterial queries stay cheap).
    pub(super) fn new(cell: f64, max_rank: usize) -> Self {
        Self {
            cell,
            max_rank,
            map: CellMap::default(),
            indexed: 0,
        }
    }
    fn cell_bounds(&self, a: Point, b: Point, pad: f64) -> (Cell, Cell) {
        let c = self.cell;
        let (x0, x1) = (
            ((a.x.min(b.x) - pad) / c).floor() as i64,
            ((a.x.max(b.x) + pad) / c).floor() as i64,
        );
        let (y0, y1) = (
            ((a.y.min(b.y) - pad) / c).floor() as i64,
            ((a.y.max(b.y) + pad) / c).floor() as i64,
        );
        ((x0, y0), (x1, y1))
    }
    fn cells((x0, y0): Cell, (x1, y1): Cell) -> impl Iterator<Item = Cell> {
        (y0..=y1).flat_map(move |y| (x0..=x1).map(move |x| (x, y)))
    }
    fn edges(&self, a: Point, b: Point, pad: f64) -> impl Iterator<Item = (usize, usize)> + '_ {
        let (first, last) = self.cell_bounds(a, b, pad);
        Self::cells(first, last).flat_map(move |cell| {
            self.map.get(&cell).into_iter().flatten().filter_map(move |e| {
                // The segment and query both cover rectangles of bins.
                // Their first shared bin is also its first old occurrence.
                let shared = (e.first.0.max(first.0), e.first.1.max(first.1));
                (cell == shared).then_some((e.street as usize, e.edge as usize))
            })
        })
    }
    pub(super) fn sync(&mut self, streets: &[Street]) {
        if streets.len() < self.indexed {
            self.map.clear();
            self.indexed = 0;
        }
        for (i, s) in streets.iter().enumerate().skip(self.indexed) {
            if s.rank > self.max_rank {
                continue;
            }
            for (j, w) in s.path.windows(2).enumerate() {
                let (first, last) = self.cell_bounds(w[0], w[1], 0.0);
                let edge = BinEdge { street: i as u32, edge: j as u32, first };
                for cell in Self::cells(first, last) {
                    self.map.entry(cell).or_default().push(edge);
                }
            }
        }
        self.indexed = streets.len();
    }
    pub(super) fn around(&self, p: Point, reach: f64) -> impl Iterator<Item = (usize, usize)> + '_ {
        self.edges(p, p, reach)
    }
    /// Nearest segment of rank <= `max_rank` within `reach`: distance and heading.
    pub(super) fn nearest(
        &self,
        p: Point,
        streets: &[Street],
        max_rank: usize,
        reach: f64,
    ) -> Option<(f64, f64)> {
        let (first, last) = self.cell_bounds(p, p, reach);
        let home = self.cell_bounds(p, p, 0.0).0;
        // The winner of the row-by-row walk of `around`: the nearest segment and, among equals, the
        // first of that walk (its first cell there, then street order). That order is part of the
        // comparison, so the cells can be read ring by ring from the point's own.
        type Order = (i64, i64, u32, u32);
        let mut best: (f64, Option<(Order, Point, Point)>) = (reach, None);
        let mut visit = |cell: Cell| {
            for e in self.map.get(&cell).into_iter().flatten() {
                let s = &streets[e.street as usize];
                if s.rank > max_rank {
                    continue;
                }
                let (a, b) = (s.path[e.edge as usize], s.path[e.edge as usize + 1]);
                if g::distance_squared(p, a, b) > best.0 * best.0 * g::SQUARE_SLACK {
                    continue;
                }
                let d = g::distance(p, a, b).0;
                let order = (e.first.1.max(first.1), e.first.0.max(first.0), e.street, e.edge);
                if d < best.0 || d == best.0 && best.1.is_none_or(|(o, ..)| order < o) {
                    best = (d, Some((order, a, b)));
                }
            }
            best.0
        };
        // Distance from `p` to the nearest side of its own cell.
        let inside = [p.x - home.0 as f64 * self.cell, p.y - home.1 as f64 * self.cell]
            .into_iter().fold(f64::INFINITY, |m, v| m.min(v).min(self.cell - v));
        let (mut ring, mut nearest) = (0, reach);
        loop {
            let ((x0, y0), (x1, y1)) = ((home.0 - ring, home.1 - ring), (home.0 + ring, home.1 + ring));
            for y in y0.max(first.1)..=y1.min(last.1) {
                let side = if y == y0 || y == y1 { 1 } else { (2 * ring).max(1) as usize };
                for x in (x0..=x1).step_by(side) {
                    if (first.0..=last.0).contains(&x) {
                        nearest = visit((x, y));
                    }
                }
            }
            // A segment met by none of these cells lies outside their square.
            let covered = x0 <= first.0 && y0 <= first.1 && x1 >= last.0 && y1 >= last.1;
            if covered || inside + ring as f64 * self.cell > nearest + 1e-6 {
                break;
            }
            ring += 1;
        }
        best.1.map(|(_, a, b)| (best.0, (b.y - a.y).atan2(b.x - a.x)))
    }
    /// Whether the open polyline crosses any indexed street.
    pub(super) fn crosses(&self, path: &[Point], streets: &[Street]) -> bool {
        path.windows(2).any(|cut| {
            self.edges(cut[0], cut[1], 0.0).any(|(i, j)| {
                let s = &streets[i];
                g::segment_hit(cut[0], cut[1], s.path[j], s.path[j + 1]).is_some()
            })
        })
    }
}

/// A regional tangent is evaluated at a small cell's centre, as before.
/// All quarters in one draw use the same roads and reach. Cache each cell
/// once across those cuts and reuse the ordered candidate segment list for
/// all small cells whose centres fall in the same coarse bin.
pub(super) struct RegionalIndex {
    reach: f64,
    step: f64,
    segments: Vec<RegionalSegment>,
    map: HashMap<Cell, Vec<usize>>,
    neighborhoods: RwLock<HashMap<Cell, Arc<Vec<usize>>>>,
    axes: [RwLock<HashMap<Cell, Option<f64>>>; 32],
}

struct RegionalSegment {
    road: usize,
    rank: usize,
    a: Point,
    b: Point,
    weight: f64,
    angle: f64,
}

impl RegionalIndex {
    pub(super) fn new(roads: &[Street], reach: f64) -> Self {
        let reach = reach.max(1.0);
        let mut map: HashMap<Cell, Vec<usize>> = HashMap::new();
        let mut segments = vec![];
        for (road, s) in roads.iter().enumerate() {
            if !matches!(
                s.role.as_str(),
                "regional" | "bridge" | "ford" | "causeway" | "approach"
            ) {
                continue;
            }
            for (j, w) in s.path.windows(2).enumerate() {
                let [a, b] = [w[0], w[1]];
                let length = (a.x - b.x).hypot(a.y - b.y);
                if length <= 1e-6 {
                    continue;
                }
                let width = s.widths.get(j).or_else(|| s.widths.last()).copied().unwrap_or(4.0);
                let next = segments.len();
                segments.push(RegionalSegment {
                    road,
                    rank: s.rank,
                    a,
                    b,
                    weight: length.min(reach * 2.0) * width,
                    angle: (b.y - a.y).atan2(b.x - a.x),
                });
                let (x0, x1) = (
                    (a.x.min(b.x) / reach).floor() as i64,
                    (a.x.max(b.x) / reach).floor() as i64,
                );
                let (y0, y1) = (
                    (a.y.min(b.y) / reach).floor() as i64,
                    (a.y.max(b.y) / reach).floor() as i64,
                );
                for y in y0..=y1 {
                    for x in x0..=x1 {
                        map.entry((x, y)).or_default().push(next);
                    }
                }
            }
        }
        Self {
            reach,
            step: (reach / 50.0).clamp(10.0, 40.0),
            segments,
            map,
            neighborhoods: RwLock::new(HashMap::new()),
            axes: std::array::from_fn(|_| RwLock::new(HashMap::new())),
        }
    }
    pub(super) fn axis(&self, p: Point) -> Option<f64> {
        if self.segments.is_empty() {
            return None;
        }
        let step = self.step;
        let key = ((p.x / step).floor() as i64, (p.y / step).floor() as i64);
        let shard = (key.0 ^ key.1.rotate_left(3) ^ (key.1 >> 2)) as usize % self.axes.len();
        let axes = &self.axes[shard];
        if let Some(&v) = axes.read().unwrap().get(&key) {
            return v;
        }
        let centre = Point {
            x: (key.0 as f64 + 0.5) * step,
            y: (key.1 as f64 + 0.5) * step,
        };
        let v = self.exact(centre);
        let mut cached = axes.write().unwrap();
        if cached.len() < 2048 {
            cached.entry(key).or_insert(v);
        }
        v
    }

    fn neighborhood(&self, key: Cell) -> Arc<Vec<usize>> {
        if let Some(v) = self.neighborhoods.read().unwrap().get(&key) {
            return Arc::clone(v);
        }
        let (cx, cy) = key;
        let mut segments = vec![];
        for y in cy - 1..=cy + 1 {
            for x in cx - 1..=cx + 1 {
                if let Some(v) = self.map.get(&(x, y)) {
                    segments.extend(v);
                }
            }
        }
        // Index order is road order, then the segment order on that road.
        segments.sort_unstable();
        segments.dedup();
        let segments = Arc::new(segments);
        let mut neighborhoods = self.neighborhoods.write().unwrap();
        if neighborhoods.len() < 128 {
            neighborhoods.entry(key).or_insert_with(|| Arc::clone(&segments));
        }
        segments
    }

    fn exact(&self, p: Point) -> Option<f64> {
        let reach = self.reach;
        let key = ((p.x / reach).floor() as i64, (p.y / reach).floor() as i64);
        // (rank, score, index, tangent), preserving the original reduction.
        let mut best: Option<(usize, f64, usize, f64)> = None;
        let mut current: Option<(&RegionalSegment, f64, f64, f64)> = None;
        let finish = |c: Option<(&RegionalSegment, f64, f64, f64)>,
                      best: &mut Option<(usize, f64, usize, f64)>| {
            if let Some((segment, score, _, angle)) = c {
                let better = best.is_none_or(|(r, s, b, _)| {
                    segment.rank.cmp(&r)
                        .then_with(|| s.total_cmp(&score))
                        .then_with(|| segment.road.cmp(&b))
                        .is_lt()
                });
                if better {
                    *best = Some((segment.rank, score, segment.road, angle));
                }
            }
        };
        let radius = (reach * 0.3).max(1.0);
        for &i in self.neighborhood(key).iter() {
            let segment = &self.segments[i];
            let d = g::distance(p, segment.a, segment.b).0;
            if d > reach {
                continue;
            }
            if current.is_some_and(|c| c.0.road != segment.road) {
                finish(current.take(), &mut best);
            }
            let gain = segment.weight / (1.0 + d / radius).powi(2);
            let c = current.get_or_insert((segment, 0.0, f64::INFINITY, segment.angle));
            c.1 += gain;
            if d < c.2 {
                c.2 = d;
                c.3 = segment.angle;
            }
        }
        finish(current.take(), &mut best);
        best.map(|b| b.3)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::{macroplan, par};

    fn street(role: &str, rank: usize, path: &[(f64, f64)], widths: &[f64]) -> Street {
        Street {
            role: role.into(),
            rank,
            path: path.iter().map(|&(x, y)| Point { x, y }).collect(),
            widths: widths.to_vec(),
        }
    }

    #[test]
    fn indexed_nearest_matches_the_original_bin_walk_on_ties() {
        let streets = [
            street("street", 1, &[(-63.0, 13.0), (0.0, 13.0), (62.0, 13.0)], &[5.0]),
            street("street", 1, &[(62.0, -13.0), (-63.0, -13.0)], &[4.0]),
            street("lane", 3, &[(0.0, 13.0), (0.0, -13.0), (0.0, -13.0)], &[3.0]),
            street("lane", 4, &[(-17.0, -50.0), (37.0, 48.0)], &[]),
        ];
        let mut index = Bins::new(20.0, usize::MAX);
        index.sync(&streets[..2]);
        index.sync(&streets);
        let old = |p: Point, reach: f64, max_rank: usize| {
            let (first, last) = index.cell_bounds(p, p, reach);
            let mut best = (reach, None);
            for cell in Bins::cells(first, last) {
                for e in index.map.get(&cell).into_iter().flatten() {
                    let st = &streets[e.street as usize];
                    if st.rank > max_rank {
                        continue;
                    }
                    let a = st.path[e.edge as usize];
                    let b = st.path[e.edge as usize + 1];
                    let d = g::distance(p, a, b).0;
                    if d < best.0 || best.1.is_none() && d <= reach {
                        best = (d, Some((b.y - a.y).atan2(b.x - a.x)));
                    }
                }
            }
            best.1.map(|angle| (best.0, angle))
        };
        let bits = |pair: (f64, f64)| [pair.0.to_bits(), pair.1.to_bits()];
        for x in [-40.0, -20.0, 0.0, 13.0, 19.9, 20.0, 40.0] {
            for y in [-19.0, 0.0, 20.0, 51.0] {
                let p = Point { x, y };
                for reach in [0.0, 0.2, 13.0, 50.0, 150.0] {
                    for max_rank in [1, 4] {
                        assert_eq!(
                            index.nearest(p, &streets, max_rank, reach).map(bits),
                            old(p, reach, max_rank).map(bits),
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn shared_regional_bearings_match_scalar_centres() {
        let roads = [
            street("regional", 1, &[(-130.0, -65.0), (-15.0, 0.0), (130.0, 35.0)], &[6.0]),
            street("bridge", 1, &[(80.0, -140.0), (80.0, -140.0), (82.0, 160.0)], &[3.0, 5.0]),
            street("approach", 2, &[(-130.0, 13.0), (30.0, 80.0), (90.0, 160.0)], &[]),
            street("street", 0, &[(10.0, 0.0), (10.0, 100.0)], &[20.0]),
        ];
        let reach = 120.0_f64;
        let index = RegionalIndex::new(&roads, reach);
        let step = index.step;
        let queries: Vec<_> = (-32..=32).flat_map(|x| {
            (-10..=10).map(move |y| Point { x: x as f64 * 5.0, y: y as f64 * 30.0 })
        }).collect();
        let scalar = |p: Point| {
            let c = Point {
                x: ((p.x / step).floor() + 0.5) * step,
                y: ((p.y / step).floor() + 0.5) * step,
            };
            macroplan::regional_axis(c, reach, &roads).map(f64::to_bits)
        };
        let expected: Vec<_> = queries.iter().copied().map(scalar).collect();
        let reused = par::with_threads(4, || {
            par::map(&queries, |_, &p| index.axis(p).map(f64::to_bits))
        });
        assert_eq!(expected, reused);
    }
}
