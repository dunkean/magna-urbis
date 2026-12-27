//! i_overlay geometry adapter; checked cuts distinguish failure from a valid empty result.
use super::geom::*;
use i_overlay::{
    core::{fill_rule::FillRule, overlay::ShapeType, overlay_rule::OverlayRule},
    float::{overlay::FloatOverlay, single::SingleFloatOverlay},
    i_float::{adapter::FloatPointAdapter, float::rect::FloatRect},
};
#[derive(Clone, Copy)]
pub enum Op {
    Union,
    Intersection,
    Difference,
}
fn clean(mut pts: Polygon) -> Polygon {
    for _ in 0..6 {
        let n = pts.len();
        let mut out: Polygon = vec![];
        for q in pts {
            if out.last().is_some_and(|&p| dist(p, q) < 0.005) {
                continue;
            }
            out.push(q);
        }
        while out.len() > 2 && dist(out[0], *out.last().unwrap()) < 0.005 {
            out.pop();
        }
        if out.len() < 3 {
            return vec![];
        }
        let mut keep: Polygon = vec![];
        for i in 0..out.len() {
            let a = keep
                .last()
                .copied()
                .unwrap_or(out[(i + out.len() - 1) % out.len()]);
            let b = out[i];
            let c = out[(i + 1) % out.len()];
            let (ux, uy, vx, vy) = (b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y);
            let (lu, lv) = (ux.hypot(uy), vx.hypot(vy));
            if lu < 1e-9 || lv < 1e-9 {
                continue;
            }
            let (s, co) = (
                (ux * vy - uy * vx) / (lu * lv),
                (ux * vx + uy * vy) / (lu * lv),
            );
            let tri = 0.5 * (ux * vy - uy * vx).abs();
            if s.abs() < (0.5_f64.to_radians()).sin() && co > 0.0 && tri <= 0.002
                || co < -0.99 && tri < 0.05
            {
                continue;
            }
            keep.push(b);
        }
        pts = keep;
        if pts.len() < 3 {
            return vec![];
        }
        if pts.len() == n {
            break;
        }
    }
    if area(&pts).abs() < 1e-4 { vec![] } else { pts }
}
fn canonical(mut a: Polygon) -> Polygon {
    a = orient(a);
    if let Some((i, _)) = a
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| a.x.total_cmp(&b.x).then(a.y.total_cmp(&b.y)))
    {
        a.rotate_left(i);
    }
    a
}
// Validate after snapping: float adapters must never see NaNs, collapsed rings,
// duplicate closing points, or an unbounded extent (integer conversion overflow).
fn sanitize_ring(ring: &[Point], snap: f64) -> Option<Polygon> {
    if ring.len() < 3
        || ring
            .iter()
            .any(|p| !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > 1e12 || p.y.abs() > 1e12)
    {
        return None;
    }
    let mut out = Vec::with_capacity(ring.len());
    for &pt in ring {
        let q = if snap > 0.0 {
            p(
                (pt.x * snap + 0.5).floor() / snap,
                (pt.y * snap + 0.5).floor() / snap,
            )
        } else {
            pt
        };
        if out.last() != Some(&q) {
            out.push(q);
        }
    }
    if out.first() == out.last() {
        out.pop();
    }
    (out.len() >= 3 && area(&out).is_finite() && area(&out).abs() > 0.0).then_some(out)
}
fn sanitize(a: &[Region], snap: f64) -> Vec<Region> {
    a.iter()
        .filter_map(|r| {
            Some(Region {
                outer: sanitize_ring(&r.outer, snap)?,
                holes: r
                    .holes
                    .iter()
                    .filter_map(|h| sanitize_ring(h, snap))
                    .collect(),
            })
        })
        .collect()
}
fn shapes(a: &[Region]) -> Vec<Vec<Vec<[f64; 2]>>> {
    a.iter()
        .map(|r| {
            std::iter::once(&r.outer)
                .chain(&r.holes)
                .enumerate()
                .map(|(i, r)| {
                    let mut ring = orient(r.clone());
                    if i > 0 {
                        ring.reverse();
                    }
                    ring.iter().map(|p| [p.x, p.y]).collect()
                })
                .collect()
        })
        .collect()
}
pub fn checked(
    a: &[Region],
    b: &[Region],
    op: Op,
    snapped: bool,
    preserve: bool,
) -> Result<Vec<Region>, ()> {
    run(a, b, op, if snapped { 1000.0 } else { 0.0 }, preserve)
}
fn run(a: &[Region], b: &[Region], op: Op, snap: f64, preserve: bool) -> Result<Vec<Region>, ()> {
    run_in(a, b, op, snap, preserve, None)
}
/// `frame` = `[min_x, max_x, min_y, max_y]`: build i_overlay's integer grid from this box instead of the operands'
/// box, so a sequence of overlays inside the box all round on one grid. Every operand must lie inside it.
fn run_in(
    a: &[Region],
    b: &[Region],
    op: Op,
    snap: f64,
    preserve: bool,
    frame: Option<[f64; 4]>,
) -> Result<Vec<Region>, ()> {
    let a = sanitize(a, snap);
    let b = sanitize(b, snap);
    if a.is_empty() {
        return Ok(if matches!(op, Op::Union) {
            b.to_vec()
        } else {
            vec![]
        });
    }
    if b.is_empty() {
        return Ok(if matches!(op, Op::Intersection) {
            vec![]
        } else {
            a.to_vec()
        });
    }
    let aa = shapes(&a);
    let bb = shapes(&b);
    let rule = match op {
        Op::Union => OverlayRule::Union,
        Op::Intersection => OverlayRule::Intersect,
        Op::Difference => OverlayRule::Difference,
    };
    let result = std::panic::catch_unwind(|| match frame {
        None => aa.overlay(&bb, rule, FillRule::NonZero),
        Some([x0, x1, y0, y1]) => {
            let adapter = FloatPointAdapter::new(FloatRect::new(x0, x1, y0, y1));
            let capacity = [&aa, &bb].iter().flat_map(|s| s.iter().flatten()).map(Vec::len).sum();
            FloatOverlay::with_adapter(adapter, capacity)
                .unsafe_add_source(&aa, ShapeType::Subject)
                .unsafe_add_source(&bb, ShapeType::Clip)
                .overlay(rule, FillRule::NonZero)
        }
    })
    .map_err(|_| ())?;
    let mut out = vec![];
    for rs in result {
        let mut rings = rs.into_iter().map(|r| {
            let p: Polygon = r
                .into_iter()
                .map(|[x, y]| {
                    if snap > 0.0 {
                        p(
                            (x * snap + 0.5).floor() / snap,
                            (y * snap + 0.5).floor() / snap,
                        )
                    } else {
                        p(x, y)
                    }
                })
                .collect();
            canonical(if preserve { p } else { clean(p) })
        });
        let Some(outer) = rings.next() else {
            continue;
        };
        if outer.len() < 3 || area(&outer).abs() < if preserve { 1e-6 } else { 0.01 } {
            continue;
        }
        let holes = rings
            .filter(|h| {
                h.len() >= 3 && area(h).abs() >= if preserve { f64::from_bits(1) } else { 0.01 }
            })
            .collect();
        out.push(Region { outer, holes });
    }
    sort_regions(&mut out);
    Ok(out)
}
/// The deterministic region order of every overlay result (first outer vertex, x then y).
pub fn sort_regions(out: &mut [Region]) {
    out.sort_by(|a, b| {
        a.outer[0]
            .x
            .total_cmp(&b.outer[0].x)
            .then(a.outer[0].y.total_cmp(&b.outer[0].y))
    });
}
pub fn safe(a: &[Region], b: &[Region], op: Op) -> Vec<Region> {
    checked(a, b, op, true, false)
        .or_else(|_| run(a, b, op, 20.0, false))
        .unwrap_or_else(|_| {
            if matches!(op, Op::Union) {
                [a, b].concat()
            } else {
                vec![]
            }
        })
}
pub fn exact(a: &[Region], b: &[Region], op: Op) -> Result<Vec<Region>, ()> {
    checked(a, b, op, false, true)
}
/// `exact` on the integer grid of a fixed `frame` (`[min_x, max_x, min_y, max_y]`, holding both operands).
pub fn exact_in(a: &[Region], b: &[Region], op: Op, frame: [f64; 4]) -> Result<Vec<Region>, ()> {
    run_in(a, b, op, 0.0, true, Some(frame))
}
pub fn union_many(a: &[Region]) -> Vec<Region> {
    union_pruned(a, |_| true)
}
pub fn union_pruned(a: &[Region], keep: impl Fn(&Region) -> bool) -> Vec<Region> {
    let mut cur: Vec<Vec<Region>> = a
        .iter()
        .filter(|r| r.outer.len() >= 3)
        .map(|r| if keep(r) { vec![r.clone()] } else { vec![] })
        .collect();
    if cur.is_empty() {
        return vec![];
    }
    while cur.len() > 1 {
        cur = cur
            .chunks(24)
            .map(|group| {
                let mut iter = group.iter().filter(|a| !a.is_empty());
                let Some(first) = iter.next() else {
                    return vec![];
                };
                let rest: Vec<Region> = iter.flat_map(|r| r.iter().cloned()).collect();
                if rest.is_empty() {
                    first.clone()
                } else {
                    safe(first, &rest, Op::Union)
                }
            })
            .collect();
    }
    cur.pop().unwrap_or_default()
}
pub fn retain(a: &[Region], b: &[Region], failures: &mut f64) -> Vec<Region> {
    if a.is_empty() || b.is_empty() {
        return a.to_vec();
    }
    match checked(a, b, Op::Difference, true, true) {
        Ok(r) => r,
        Err(()) => {
            *failures += 1.0;
            if b.len() == 1 {
                return a.to_vec();
            }
            let m = b.len() / 2;
            retain(&retain(a, &b[..m], failures), &b[m..], failures)
        }
    }
}
/// Box index over the outer rings of `cuts`, for `cuts_touching` / `clear_roads`.
pub fn cut_index(cuts: &[Region]) -> BoxIndex {
    BoxIndex::new(cuts.iter().map(|c| bbox(&c.outer)).collect())
}
/// `index` is `cut_index(cuts)`: the candidates come in the order of `cuts`, as a linear filter.
pub fn cuts_touching(r: &Region, cuts: &[Region], index: &BoxIndex) -> Vec<Region> {
    let near: Vec<&Region> = index.query(bbox(&r.outer)).into_iter().map(|i| &cuts[i]).collect();
    if near.len() <= 16 {
        return near.into_iter().cloned().collect();
    }
    overlapping(r, near)
}
/// The cuts of `index` that overlap `r` (crossing edges, or either inside the other), in their slice order. A large
/// wood or pasture mass has every nearby water tile in its box, though most lie in its holes or beyond its outline: the
/// overlay then rebuilt the whole mass for nothing.
pub fn cuts_overlapping(r: &Region, cuts: &[Region], index: &BoxIndex) -> Vec<Region> {
    let near: Vec<&Region> = index.query(bbox(&r.outer)).into_iter().map(|i| &cuts[i]).collect();
    if near.is_empty() {
        return vec![];
    }
    overlapping(r, near)
}
fn overlapping(r: &Region, near: Vec<&Region>) -> Vec<Region> {
    let mut grid: super::hash::HashMap<(i32, i32), Vec<(Point, Point)>> =
        super::hash::HashMap::default();
    for ring in std::iter::once(&r.outer).chain(&r.holes) {
        for i in 0..ring.len() {
            let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
            let bb = bbox(&[a, b]);
            for y in (bb.y0 / 32.0).floor() as i32..=(bb.y1 / 32.0).floor() as i32 {
                for x in (bb.x0 / 32.0).floor() as i32..=(bb.x1 / 32.0).floor() as i32 {
                    grid.entry((x, y)).or_default().push((a, b));
                }
            }
        }
    }
    fn cross(a: Point, b: Point, c: Point, d: Point) -> bool {
        let orient =
            |p: Point, q: Point, r: Point| (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
        let (d1, d2, d3, d4) = (
            orient(c, d, a),
            orient(c, d, b),
            orient(a, b, c),
            orient(a, b, d),
        );
        (d1 > 0.0) != (d2 > 0.0) && (d3 > 0.0) != (d4 > 0.0) || [d1, d2, d3, d4].contains(&0.0)
    }
    // `inside(r, p)` for every nearby cut scanned the whole outline of `r`, a field or wood mass of tens of thousands of
    // vertices on a large map; the band index visits only the edges at the height of `p`, with the same parity test.
    let outer = BandRing::new(&r.outer);
    let holes: Vec<_> = r.holes.iter().map(|h| BandRing::new(h)).collect();
    near.into_iter()
        .filter(|c| {
            if c.outer.first().is_some_and(|&p| outer.contains(p) && !holes.iter().any(|h| h.contains(p)))
                || r.outer.first().is_some_and(|&p| contains(&c.outer, p))
            {
                return true;
            }
            let bb = bbox(&c.outer);
            for y in (bb.y0 / 32.0).floor() as i32..=(bb.y1 / 32.0).floor() as i32 {
                for x in (bb.x0 / 32.0).floor() as i32..=(bb.x1 / 32.0).floor() as i32 {
                    if let Some(edges) = grid.get(&(x, y)) {
                        for &(a, b) in edges {
                            if !bb.meets(bbox(&[a, b])) {
                                continue;
                            }
                            if contains(&c.outer, a)
                                || contains(&c.outer, b)
                                || (0..c.outer.len()).any(|i| {
                                    cross(a, b, c.outer[i], c.outer[(i + 1) % c.outer.len()])
                                })
                            {
                                return true;
                            }
                        }
                    }
                }
            }
            false
        })
        .cloned()
        .collect()
}
/// The edges of one ring by horizontal band, for repeated `geom::contains` tests: the even-odd rule only counts the edges
/// that span the query height, and they are all in the band of that height. Each edge is tested with the very formula of
/// `contains` (same operands, same order), so the answer is the same.
/// A region prepared for many `geom::inside` tests: the same answer, visiting only the edges at the query height.
pub(crate) struct InsideTest {
    outer: BandRing,
    holes: Vec<BandRing>,
}
impl InsideTest {
    pub(crate) fn new(r: &Region) -> Self {
        Self { outer: BandRing::new(&r.outer), holes: r.holes.iter().map(|h| BandRing::new(h)).collect() }
    }
    pub(crate) fn inside(&self, q: Point) -> bool {
        self.outer.contains(q) && !self.holes.iter().any(|h| h.contains(q))
    }
}
struct BandRing {
    base: i64,
    bands: Vec<Vec<(Point, Point)>>,
    /// Edges with a non-finite height, tested for every query as `contains` does.
    always: Vec<(Point, Point)>,
}
impl BandRing {
    const BAND: f64 = 32.0;
    fn new(ring: &[Point]) -> Self {
        let mut edges = vec![];
        if !ring.is_empty() {
            let mut j = ring.len() - 1;
            for i in 0..ring.len() {
                edges.push((ring[i], ring[j]));
                j = i;
            }
        }
        let band = |y: f64| (y / Self::BAND).floor() as i64;
        let (finite, always): (Vec<_>, Vec<_>) = edges.into_iter().partition(|(a, b)| a.y.is_finite() && b.y.is_finite());
        let base = finite.iter().map(|(a, b)| band(a.y.min(b.y))).min().unwrap_or(0);
        let top = finite.iter().map(|(a, b)| band(a.y.max(b.y))).max().unwrap_or(-1);
        let mut bands = vec![vec![]; (top - base + 1).max(0) as usize];
        for (a, b) in finite {
            for k in band(a.y.min(b.y))..=band(a.y.max(b.y)) {
                bands[(k - base) as usize].push((a, b));
            }
        }
        Self { base, bands, always }
    }
    fn contains(&self, q: Point) -> bool {
        let k = if q.y.is_finite() { (q.y / Self::BAND).floor() as i64 - self.base } else { -1 };
        let band = if k >= 0 && (k as usize) < self.bands.len() { self.bands[k as usize].as_slice() } else { &[] };
        let mut inside = false;
        for &(a, b) in band.iter().chain(&self.always) {
            if (a.y > q.y) != (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x {
                inside = !inside;
            }
        }
        inside
    }
}
/// `index` is `cut_index(cuts)`, built once for many calls.
pub fn clear_roads(a: &[Region], cuts: &[Region], index: &BoxIndex, failures: &mut f64) -> Vec<Region> {
    a.iter()
        .flat_map(|r| {
            let near = cuts_touching(r, cuts, index);
            if near.is_empty() {
                vec![r.clone()]
            } else {
                retain(&[r.clone()], &near, failures)
                    .into_iter()
                    .filter(|r| region_area(r) > 0.01)
                    .collect()
            }
        })
        .collect()
}
/// `regions` less the roads then the water, in one overlay for a region that meets both: a wood of tens of thousands of
/// vertices was rebuilt whole for each.
pub(crate) fn cut_both(regions: Vec<Region>, roads: (&[Region], &BoxIndex), water: (&[Region], &BoxIndex), failures: &mut f64) -> Vec<Region> {
    regions
        .into_iter()
        .flat_map(|r| {
            let mut near = cuts_overlapping(&r, water.0, water.1);
            if near.is_empty() {
                return clear_roads(&[r], roads.0, roads.1, failures);
            }
            near.extend(cuts_touching(&r, roads.0, roads.1));
            safe(&[r], &near, Op::Difference)
        })
        .collect()
}
#[cfg(test)]
mod band_tests {
    use super::*;
    /// Above 16 000 segments i_overlay splits the plane into columns; the published 4.5.2 lost crossings at their borders,
    /// left contours open and walked them until the memory ran out (vendor/i_overlay/PATCH.md).
    #[test]
    fn a_very_large_ring_is_cut_without_losing_area() {
        for seed in 0..6_u64 {
            let mut state = 0x9e37_79b9_7f4a_7c15_u64.wrapping_mul(seed + 1);
            let mut unit = || {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                (state >> 11) as f64 / (1_u64 << 53) as f64
            };
            let n = 17_000;
            let ring: Polygon = (0..n)
                .map(|i| {
                    let (a, r) = (i as f64 / n as f64 * std::f64::consts::TAU, 3000.0 + 12.0 * unit());
                    p(4000.0 + r * a.cos(), 4000.0 + r * a.sin())
                })
                .collect();
            // Boxes astride the outline, with vertical sides that can fall on a column border.
            let boxes: Vec<Region> = (0..400)
                .map(|_| {
                    let (a, w, h) = (unit() * std::f64::consts::TAU, 5.0 + 60.0 * unit(), 5.0 + 60.0 * unit());
                    let (x, y) = ((4000.0 + 3000.0 * a.cos()).round(), (4000.0 + 3000.0 * a.sin()).round());
                    Region { outer: vec![p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)], holes: vec![] }
                })
                .collect();
            let whole = [Region { outer: ring, holes: vec![] }];
            let sum = |rs: &[Region]| rs.iter().map(region_area).sum::<f64>();
            let kept = checked(&whole, &boxes, Op::Difference, true, false).expect("difference");
            let cut = checked(&whole, &boxes, Op::Intersection, true, false).expect("intersection");
            assert!((sum(&kept) + sum(&cut) - sum(&whole)).abs() < 5.0, "seed {seed}: {} + {} != {}", sum(&kept), sum(&cut), sum(&whole));
        }
    }
    #[test]
    fn band_ring_contains_matches_contains() {
        // A wavy ring with long and short edges, and query points on vertices, edges, band lines and outside.
        let ring: Vec<Point> = (0..900)
            .map(|k| {
                let a = k as f64 * std::f64::consts::TAU / 900.0;
                let r = 3000.0 + 700.0 * (7.0 * a).sin() + 64.0 * (53.0 * a).cos();
                p(5000.0 + r * a.cos(), 4000.0 + r * a.sin())
            })
            .chain([p(5000.0, 4000.0), p(5000.0, 4000.0 + 32.0 * 40.0)])
            .collect();
        let band = BandRing::new(&ring);
        let mut queries: Vec<Point> = ring.clone();
        for y in (-200..9000).step_by(16) {
            for x in (-200..10_400).step_by(37) {
                queries.push(p(x as f64 + 0.25, y as f64));
            }
        }
        queries.push(p(f64::NAN, 10.0));
        for q in queries {
            assert_eq!(band.contains(q), contains(&ring, q), "{q:?}");
        }
    }
}
