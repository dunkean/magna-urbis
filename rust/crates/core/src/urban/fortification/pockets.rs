//! Bridge re-entrant bays and folds while retaining the occupied banks.

#[cfg(test)]
use magna_urbis_geom::simple_around;

use crate::urban::{Point, Shape, Surface, geometry as g, par};
use super::geometry::{V, area, cross, dir, dist};
use super::style::{data, num};

#[derive(Clone, Copy)]
pub(super) struct PocketLimits {
    depth_span: f64,
    min_depth: f64,
    fold_gap: f64,
}
impl PocketLimits {
    pub(super) fn read() -> Self {
        let v = &data()["invaginations"];
        Self { depth_span: num(v, "maxDepthSpanRatio", 0.4),
            min_depth: num(v, "minDepthM", 12.0), fold_gap: num(v, "foldGapM", 10.0) }
    }
}
#[derive(Clone, Copy)]
pub(super) struct Pocket {
    start: usize,
    end: usize,
    a: Point,
    b: Point,
    span: f64,
    length: f64,
}

fn chain_duplicates(a: Point, b: Point) -> bool {
    const EPS: f64 = 1e-7;
    let (dx, dy) = (a.x - b.x, a.y - b.y);
    // Either component lower-bounds the norm. Keep a factor-of-two margin
    // and use the original hypot and strict comparison near the threshold.
    if dx.abs() > 2.0 * EPS || dy.abs() > 2.0 * EPS {
        return false;
    }
    (dx == 0.0 && dy == 0.0) || dx.hypot(dy) < EPS
}

impl Pocket {
    fn chain(&self, r: &[Point]) -> Vec<Point> {
        let mut chain = vec![self.a];
        chain.extend((1..=(self.end + r.len() - self.start) % r.len())
            .map(|k| r[(self.start + k) % r.len()]));
        chain.push(self.b);
        chain.dedup_by(|a, b| chain_duplicates(*a, *b));
        chain
    }
    fn bridge(&self, shape: &Shape) -> Shape {
        let r = &shape.outer;
        let count = (self.end + r.len() - self.start) % r.len();
        let mut outer = vec![];
        for i in 0..r.len() {
            let k = (i + r.len() - self.start) % r.len();
            if k > 0 && k <= count { continue; }
            outer.push(r[i]);
            if i == self.start {
                if dist(r[i], self.a) > 1e-7 { outer.push(self.a); }
                outer.push(self.b);
            }
        }
        outer.dedup_by(|a, b| dist(*a, *b) < 1e-7);
        if outer.len() > 1 && dist(outer[0], *outer.last().unwrap()) < 1e-7 { outer.pop(); }
        Shape { outer, holes: shape.holes.clone() }
    }
}
/// Sides of a simple ring, by exact coordinates: a bridged ring is simple when
/// its new sides are (`simple_around`), which is linear instead of quadratic.
type Sides = std::collections::HashSet<[u64; 4]>;
fn side_key(p: Point, q: Point) -> [u64; 4] { [p.x.to_bits(), p.y.to_bits(), q.x.to_bits(), q.y.to_bits()] }
fn sides(r: &[Point]) -> Sides { (0..r.len()).map(|i| side_key(r[i], r[(i + 1) % r.len()])).collect() }
#[cfg(test)]
fn bridged_simple(next: &Shape, base: Option<&Sides>) -> bool {
    let Some(base) = base else { return g::simple(next) };
    let r = &next.outer;
    let fresh: Vec<usize> = (0..r.len()).filter(|&i| !base.contains(&side_key(r[i], r[(i + 1) % r.len()]))).collect();
    simple_around(r, &fresh)
}
/// The shape test of a pocket: a re-entrant chain, no occupied salient cut
/// off, deep enough (or a narrow fold). A corner pair already has its direction.
fn pocket_candidate(
    shape: &Shape,
    start: usize,
    end: usize,
    a: Point,
    b: Point,
    limits: PocketLimits,
    corner_direction: Option<V>,
) -> Option<Pocket> {
    let fold = corner_direction.is_none();
    let span = dist(a, b);
    if span < 1e-6 || (fold && span >= limits.fold_gap) { return None; }
    let p = Pocket { start, end, a, b, span, length: 0.0 };
    let chain = p.chain(&shape.outer);
    if chain.len() < 3 || g::signed(&chain) >= -1e-6 { return None; }
    let u = corner_direction.unwrap_or_else(|| dir(a, b));
    // A cut may fill a pocket, never cut off an occupied salient.
    if chain.iter().any(|&q| cross(u, (q.x - a.x, q.y - a.y)) < -1e-6) { return None; }
    // The old maximum starts at zero and ignores NaN. A single distance
    // strictly over both applicable limits settles the same decision.
    let min_depth = f64::NEG_INFINITY.max(limits.min_depth);
    let depth_limit = if fold { min_depth } else { min_depth.max(span * limits.depth_span) };
    if depth_limit >= 0.0 && !chain.iter().any(|&q| g::distance(q, a, b).0 > depth_limit) {
        return None;
    }
    let length = chain.windows(2).map(|w| dist(w[0], w[1])).sum();
    if fold && length <= span * 4.0 { return None; }
    Some(Pocket { length, ..p })
}
/// The bridged shape when it is a valid repair: simple and larger.
#[cfg(test)]
fn bridged(shape: &Shape, p: &Pocket, base: Option<&Sides>) -> Option<Shape> {
    let next = p.bridge(shape);
    (next.outer.len() >= 3 && bridged_simple(&next, base) && g::area(&next) > g::area(shape)).then_some(next)
}
#[cfg(test)]
pub(super) fn pockets(shape: &Shape, limits: PocketLimits) -> Vec<Pocket> {
    let base = g::simple(shape).then(|| sides(&shape.outer));
    candidates(shape, limits, None, true).0
        .into_iter().filter(|p| bridged(shape, p, base.as_ref()).is_some()).collect()
}
type EdgeBox = [f64; 4];

fn box_gap(a: EdgeBox, b: EdgeBox) -> f64 {
    (a[0] - b[2]).max(b[0] - a[2]).max(a[1] - b[3]).max(b[1] - a[3])
}

/// A hierarchy over the ring's edge intervals. Each parent is the exact box
/// of its children's union. Its gap lower-bounds the original edge-box test,
/// so a pair rejected by the parent never reaches the more expensive search.
/// Left-first visitation returns edge indices in their original order.
struct EdgeBoxes {
    bounds: Vec<EdgeBox>,
    first_leaf: usize,
    edges: usize,
}

impl EdgeBoxes {
    fn new(boxes: &[EdgeBox]) -> Option<Self> {
        if boxes.iter().flatten().any(|v| !v.is_finite()) {
            return None;
        }
        let first_leaf = boxes.len().next_power_of_two();
        let mut bounds = vec![[f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY]; first_leaf * 2];
        bounds[first_leaf..first_leaf + boxes.len()].copy_from_slice(boxes);
        for i in (1..first_leaf).rev() {
            let (left, right) = (bounds[2 * i], bounds[2 * i + 1]);
            bounds[i] = [
                left[0].min(right[0]), left[1].min(right[1]),
                left[2].max(right[2]), left[3].max(right[3]),
            ];
        }
        Some(Self { bounds, first_leaf, edges: boxes.len() })
    }

    fn nearby(&self, query: EdgeBox, limit: f64, visit: &mut impl FnMut(usize)) {
        self.visit(1, query, limit, visit);
    }

    fn visit(&self, node: usize, query: EdgeBox, limit: f64, visit: &mut impl FnMut(usize)) {
        if box_gap(query, self.bounds[node]) > limit {
            return;
        }
        if node < self.first_leaf {
            self.visit(node * 2, query, limit, visit);
            self.visit(node * 2 + 1, query, limit, visit);
        } else {
            let edge = node - self.first_leaf;
            if edge < self.edges {
                visit(edge);
            }
        }
    }
}

struct FoldPair {
    end: usize,
    pockets: Vec<Pocket>,
}

struct PreviousFolds {
    ring: Vec<Point>,
    rows: Vec<Vec<FoldPair>>,
}

impl PreviousFolds {
    fn matching_runs(&self, ring: &[Point]) -> Vec<(usize, usize)> {
        // A vertex with ambiguous identity is never used to certify a chain.
        // Include exact coordinate bits, including the sign of zero.
        let bits = |p: Point| (p.x.to_bits(), p.y.to_bits());
        let mut old = std::collections::HashMap::with_capacity(self.ring.len());
        for (i, &p) in self.ring.iter().enumerate() {
            old.entry(bits(p)).and_modify(|v| *v = usize::MAX).or_insert(i);
        }
        let mut runs: Vec<_> = ring.iter().map(|&p| {
            (old.get(&bits(p)).copied().unwrap_or(usize::MAX), 0)
        }).collect();
        // Read twice around the new ring to include runs that pass its seam.
        // A run extends only if every following old vertex is consecutive too.
        let (mut next, mut run) = (usize::MAX, 0);
        for k in (0..2 * ring.len()).rev() {
            let i = k % ring.len();
            let current = runs[i].0;
            run = if current == usize::MAX {
                0
            } else if (current + 1) % self.ring.len() == next {
                run + 1
            } else {
                1
            };
            if k < ring.len() {
                runs[i].1 = run;
            }
            next = current;
        }
        runs
    }

    fn get(&self, runs: &[(usize, usize)], i: usize, j: usize) -> Option<&[Pocket]> {
        let (start, count) = runs[i];
        let span = (j + runs.len() - i) % runs.len();
        // Projection reads both segments, and each predicate reads the chain
        // between them. The matched interval must reach the far segment's end.
        if span >= self.ring.len() || count < span + 2 {
            return None;
        }
        let end = (start + span) % self.ring.len();
        let row = &self.rows[start];
        let slot = row.binary_search_by_key(&end, |pair| pair.end).ok()?;
        Some(&row[slot].pockets)
    }
}

/// Reject clearly positive signed areas before allocating a long fold chain.
struct FoldArea<'a> {
    prefix: &'a [f64],
    changed: Vec<usize>,
    coordinate_limit: f64,
    error: f64,
    profile: Option<[std::sync::atomic::AtomicUsize; 2]>,
}

impl<'a> FoldArea<'a> {
    const MIN_CHAIN: usize = 16;

    fn new(ring: &[Point], prefix: &'a [f64]) -> Option<Self> {
        if !(Self::MIN_CHAIN..=(1 << 20)).contains(&ring.len())
            || ring.iter().any(|p| !p.x.is_finite() || !p.y.is_finite())
        {
            return None;
        }
        let coordinate_limit = 2.0 * ring.iter()
            .fold(1.0_f64, |limit, p| limit.max(p.x.abs()).max(p.y.abs()));
        if coordinate_limit > 1e12 {
            return None;
        }
        let n = ring.len() as f64 + 1.0;
        // Both calculations use the same rounded shoelace terms (each
        // bounded by 3*M²). Up to 2*n sequential additions stay below
        // 12*n*M², so each prefix's total rounding error is at most
        // 24*eps*n²*M². Cover both prefixes, the closing terms and their
        // additions, and the independent g::signed sum with room to spare.
        let error = 128.0 * f64::EPSILON * n * n * coordinate_limit * coordinate_limit;
        let mut changed = Vec::with_capacity(prefix.len());
        changed.push(0);
        for i in 0..2 * ring.len() {
            let (p, q) = (ring[i % ring.len()], ring[(i + 1) % ring.len()]);
            changed.push(changed[i] + usize::from(Self::ambiguous_duplicate(p, q)));
        }
        let profile = std::env::var_os("URBAN_POCKET_PROFILE").is_some_and(|v| v == "1")
            .then(Default::default);
        Some(Self { prefix, changed, coordinate_limit, error, profile })
    }

    fn ambiguous_duplicate(a: Point, b: Point) -> bool {
        // Dropping an identical point only removes a zero shoelace term.
        // Dropping a different nearby point changes the polygon: fall back.
        (a.x.to_bits() != b.x.to_bits() || a.y.to_bits() != b.y.to_bits())
            && chain_duplicates(a, b)
    }

    fn rejects(&self, ring: &[Point], start: usize, end: usize, a: Point, b: Point) -> bool {
        let span = (end + ring.len() - start) % ring.len();
        if span < Self::MIN_CHAIN
            || [a.x, a.y, b.x, b.y].into_iter().any(|v| !(v.abs() <= self.coordinate_limit))
        {
            return false;
        }
        // The original chain is a, then r[start+1..=end], then b, then
        // the closing chord. Prefix indices can pass the seam.
        let first = start + 1;
        let last = start + span;
        let (p, q) = (ring[first % ring.len()], ring[end]);
        let turn = |p: Point, q: Point| p.x * q.y - q.x * p.y;
        let signed = self.prefix[last] - self.prefix[first] + turn(a, p) + turn(q, b) + turn(b, a);
        signed > self.error
            && self.changed[last] == self.changed[first]
            && !Self::ambiguous_duplicate(a, p)
            && !Self::ambiguous_duplicate(q, b)
    }

    fn record_rejection(&self, span: usize, a: Point, b: Point, fold_gap: f64) {
        if let Some([chains, vertices]) = &self.profile {
            let distance = dist(a, b);
            if !(distance < 1e-6 || distance >= fold_gap) {
                use std::sync::atomic::Ordering::Relaxed;
                chains.fetch_add(1, Relaxed);
                vertices.fetch_add(span + 2, Relaxed);
            }
        }
    }
}

/// Every pocket candidate in discovery order (corner pairs, then folds).
fn candidates(
    shape: &Shape,
    limits: PocketLimits,
    previous: Option<&PreviousFolds>,
    indexed: bool,
) -> (Vec<Pocket>, Vec<Vec<FoldPair>>) {
    let r = &shape.outer;
    if r.len() < 4 { return (vec![], vec![]); }
    let n = r.len();
    // Twice-around prefix of the shoelace terms: the signed area of the chain
    // r[i..=j] closed by its chord in O(1). A chain clearly positive (> 1 m²)
    // is no pocket (it must be below -1e-6): skipped before building it.
    let mut prefix = vec![0.0; 2 * n + 1];
    for k in 0..2 * n {
        let (p, q) = (r[k % n], r[(k + 1) % n]);
        prefix[k + 1] = prefix[k] + (p.x * q.y - q.x * p.y);
    }
    let corners: Vec<_> = (0..n).filter(|&i|
        cross(dir(r[(i + n - 1) % n], r[i]), dir(r[i], r[(i + 1) % n])) >= -1e-8).collect();
    let corners_found = par::map(&corners, |_, &i| {
        let mut found = Vec::new();
        for &j in &corners {
            let span = (j + n - i) % n;
            if span < 2 { continue; }
            let end = (j + n - 1) % n;
            if 0.5 * (prefix[i + span] - prefix[i] + (r[j].x * r[i].y - r[i].x * r[j].y)) > 1.0 {
                continue;
            }
            // A vertex clearly right of the chord (an occupied salient) rejects
            // the pair before its chain is built; `pocket_candidate` decides the rest.
            let u = dir(r[i], r[j]);
            if (1..span).any(|k| { let q = r[(i + k) % n]; cross(u, (q.x - r[i].x, q.y - r[i].y)) < -1e-3 }) {
                continue;
            }
            if let Some(p) = pocket_candidate(shape, i, end, r[i], r[j], limits, Some(u)) { found.push(p); }
        }
        found
    });
    // Opposing stretches can fold inside a broad, otherwise shallow bay.
    // Use their closest endpoint/projection, rather than moving either stretch.
    // Sides whose boxes lie more than the fold gap apart have no point pair
    // closer than it: skipped.
    let boxes: Vec<[f64; 4]> = (0..n).map(|i| { let (a, b) = (r[i], r[(i + 1) % n]);
        [a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y)] }).collect();
    let bounds = indexed.then(|| EdgeBoxes::new(&boxes)).flatten();
    let fold_area = indexed.then(|| FoldArea::new(r, &prefix)).flatten();
    let matching = previous.map(|old| old.matching_runs(r));
    const RETAINED_PAIRS: usize = 65_536;
    let per_row = if indexed { RETAINED_PAIRS / n } else { 0 };
    let folds = par::map(&boxes, |i, &bounds_i| {
        let mut found = Vec::new();
        let mut row = Vec::new();
        let mut consider = |j| {
            if i == j || (i + 1) % n == j || (j + 1) % n == i {
                return;
            }
            let reused = previous.zip(matching.as_deref()).and_then(|(old, runs)| old.get(runs, i, j));
            let pockets: Vec<Pocket> = if let Some(pockets) = reused {
                pockets.iter().map(|p| Pocket { start: i, end: j, ..*p }).collect()
            } else {
                let (a, b) = (r[i], r[(i + 1) % n]);
                let (c, d) = (r[j], r[(j + 1) % n]);
                [(a, g::distance(a, c, d).2), (b, g::distance(b, c, d).2),
                    (g::distance(c, a, b).2, c), (g::distance(d, a, b).2, d)]
                    .into_iter()
                    .filter_map(|(a, b)| {
                        if let Some(area) = &fold_area && area.rejects(r, i, j, a, b) {
                            area.record_rejection((j + n - i) % n, a, b, limits.fold_gap);
                            return None;
                        }
                        pocket_candidate(shape, i, j, a, b, limits, None)
                    })
                    .collect()
            };
            if row.len() < per_row {
                found.extend(pockets.iter().copied());
                row.push(FoldPair { end: j, pockets });
            } else {
                found.extend(pockets);
            }
        };
        if let Some(bounds) = &bounds {
            bounds.nearby(bounds_i, limits.fold_gap, &mut consider);
        } else {
            for j in 0..n {
                if !(box_gap(bounds_i, boxes[j]) > limits.fold_gap) {
                    consider(j);
                }
            }
        }
        (found, row)
    });
    let mut repairs: Vec<_> = corners_found.into_iter().flatten().collect();
    let rows = folds.into_iter().map(|(pockets, row)| {
        repairs.extend(pockets);
        row
    }).collect();
    if let Some([chains, vertices]) = fold_area.and_then(|area| area.profile) {
        use std::sync::atomic::Ordering::Relaxed;
        eprintln!("  wall.fold_area: chains={} vertices={}", chains.load(Relaxed), vertices.load(Relaxed));
    }
    (repairs, rows)
}
/// Keep the founding trace except at a deep re-entrant bay or narrow fold.
/// Each round repairs the shortest valid pocket: candidates are sorted by
/// length (stable, discovery order on ties) and only validated in that order,
/// up to the first that passes.
pub(in super::super) fn without_invaginations(shape: &Shape, surface: Surface<'_>) -> Shape {
    fill_pockets(shape, PocketLimits::read(), f64::INFINITY, &|chain| dry_pocket(chain, surface))
}
/// Re-entrant bends (deeper than a sixth of their chord, chord under 400 m)
/// of a joined circuit are cut by straight runs: two circuits made one go
/// straight across where each used to turn in, never across water.
pub(in super::super) fn straight_across(shape: &Shape, surface: Surface<'_>) -> Shape {
    let limits = PocketLimits { depth_span: 1.0 / 6.0, ..PocketLimits::read() };
    fill_pockets(shape, limits, 400.0, &|chain| dry_pocket(chain, surface))
}
/// The pockets of a trace that `fits` accepts (read as the chain of the pocket, from one end of its
/// mouth to the other) are closed by a straight run across their mouth.
pub(super) fn closed_at_mouth(shape: &Shape, fits: &dyn Fn(&[Point]) -> bool) -> Shape {
    fill_pockets(shape, PocketLimits::read(), f64::INFINITY, fits)
}
/// The land between a pocket's chain and its mouth.
pub(super) fn pocket_land(chain: &[Point]) -> Shape {
    g::normalized(Shape { outer: chain.to_vec(), holes: vec![] })
}
/// A pocket cut never creates an empty corner across a river.
fn dry_pocket(chain: &[Point], surface: Surface<'_>) -> bool {
    let land = pocket_land(chain);
    // A pocket of a bank is mostly a bay of open water or plain ground: read without the overlay
    // of the pocket on the whole water, which only a pocket along a shore still needs.
    let wet = g::wet_reading(&surface, &land, 1.0)
        .unwrap_or_else(|| g::area(&land) - area(&g::dry_clip(&surface, &land)));
    wet < 1.0
}
fn fill_pockets(shape: &Shape, limits: PocketLimits, max_span: f64, fits: &dyn Fn(&[Point]) -> bool) -> Shape {
    fill_pockets_inner(shape, limits, max_span, fits, true)
}

fn fill_pockets_inner(shape: &Shape, limits: PocketLimits, max_span: f64, fits: &dyn Fn(&[Point]) -> bool, reuse: bool) -> Shape {
    if !g::simple(shape) { return shape.clone(); }
    let mut trace = shape.clone();
    // The test of a pocket, by its exact chord and chain: the cut piece is the
    // region between them (the bridge changes nothing else), so pockets a repair
    // leaves untouched are not tested again next round.
    let mut tested: std::collections::HashMap<Vec<u64>, bool> = Default::default();
    // A bridge refused because its new sides touch a side of the trace stays
    // refused while that side is on the trace: the same pocket between the
    // same neighbours makes the same new sides (keyed by chain and
    // neighbours), and a side that survives a repair is no neighbour of them.
    let mut crossed: std::collections::HashMap<Vec<u64>, [u64; 4]> = Default::default();
    let mut previous = None;
    loop {
        let (mut repairs, folds) = candidates(&trace, limits, previous.as_ref(), reuse);
        repairs.retain(|p| p.span <= max_span);
        repairs.sort_by(|a, b| a.length.total_cmp(&b.length));
        // The trace is simple (checked above, then kept by every repair).
        let base = sides(&trace.outer);
        let r = &trace.outer;
        let bits = |q: &Point| [q.x.to_bits(), q.y.to_bits()];
        let Some(next) = repairs.iter().filter_map(|p| {
            let chain = p.chain(r);
            let mut context: Vec<u64> = chain.iter().flat_map(bits).collect();
            context.extend(bits(&r[p.start]));
            context.extend(bits(&r[(p.end + 1) % r.len()]));
            if crossed.get(&context).is_some_and(|side| base.contains(side)) {
                return None;
            }
            let next = p.bridge(&trace);
            let o = &next.outer;
            let fresh: Vec<usize> = (0..o.len()).filter(|&i| !base.contains(&side_key(o[i], o[(i + 1) % o.len()]))).collect();
            match g::touching_side(o, &fresh) {
                Err(Some(j)) => {
                    crossed.insert(context, side_key(o[j], o[(j + 1) % o.len()]));
                    return None;
                }
                Err(None) => return None,
                Ok(()) => {}
            }
            (g::area(&next) > g::area(&trace)).then_some((chain, next))
        }).find_map(|(chain, next)| {
            let key: Vec<u64> = chain.iter().flat_map(bits).collect();
            let ok = *tested.entry(key).or_insert_with(|| fits(&chain));
            ok.then_some(next)
        }) else { return trace; };
        let old = std::mem::replace(&mut trace, next);
        // Keep one round only; enumeration caps the number of stored pairs.
        previous = reuse.then_some(PreviousFolds { ring: old.outer, rows: folds });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::fortification::geometry::pt;

    #[test]
    fn fold_area_certifies_only_scalar_rejections_after_dedup() {
        let prefix = |r: &[Point]| {
            let mut p = vec![0.0];
            for i in 0..2 * r.len() {
                let (a, b) = (r[i % r.len()], r[(i + 1) % r.len()]);
                p.push(p[i] + (a.x * b.y - b.x * a.y));
            }
            p
        };
        let clustered = |shift: f64| {
            let mut outer = (0..80).map(|i| {
                let a = i as f64 * std::f64::consts::TAU / 80.0;
                pt(shift + 100.0 * a.cos(), shift + (90.0 + (5.0 * a).sin()) * a.sin())
            }).collect::<Vec<_>>();
            // Both exact and non-exact runs of deduplicated vertices.
            let p = outer[13];
            outer.insert(13, p);
            outer.insert(28, pt(outer[28].x + 5e-8, outer[28].y));
            outer
        };
        let mut certified = 0;
        for (shift, reverse) in [(0.0, false), (1150.0, false), (1.0e9, false), (0.0, true)] {
            let mut r = clustered(shift);
            if reverse {
                r.reverse();
            }
            let p = prefix(&r);
            let area = FoldArea::new(&r, &p).unwrap();
            let n = r.len();
            for start in 0..n {
                for end in 0..n {
                    let first = r[(start + 1) % n];
                    let last = r[end];
                    for (a, b) in [
                        (r[start], r[(end + 1) % n]),
                        (first, last),
                        (pt(first.x + 5e-8, first.y), last),
                        (first, pt(last.x, last.y - 5e-8)),
                    ] {
                        if area.rejects(&r, start, end, a, b) {
                            let chain = Pocket { start, end, a, b, span: 0.0, length: 0.0 }.chain(&r);
                            assert!(chain.len() < 3 || g::signed(&chain) >= -1e-6);
                            certified += 1;
                        }
                    }
                }
            }
        }
        assert!(certified > 1000);

        let r = clustered(0.0);
        let p = prefix(&r);
        let area = FoldArea::new(&r, &p).unwrap();
        // This positive chain spans the seam and the exact duplicate but not
        // the distinct interior duplicate. Near endpoints are still refused.
        let (start, end) = (48, 24);
        let first = r[start + 1];
        let last = r[end];
        assert!(area.rejects(&r, start, end, first, last));
        assert!(!area.rejects(&r, start, end, pt(first.x + 5e-8, first.y), last));
        assert!(!area.rejects(&r, start, end, first, pt(last.x, last.y - 5e-8)));
        assert!(!area.rejects(&r, start, 30, first, r[30]));
    }

    #[test]
    fn fold_edge_boxes_match_the_ordered_scalar_scan_at_the_gap() {
        let gap = 10.0_f64;
        let boxes = [
            [0.0, 0.0, 1.0, 1.0],
            [11.0_f64.next_up(), 0.0, 13.0, 5.0],
            [11.0, 1.0, 12.0, 5.0],
            [11.0_f64.next_down(), 0.0, 14.0, 3.0],
            [-35.0, -28.0, -9.0, -2.0],
        ];
        let tree = EdgeBoxes::new(&boxes).unwrap();
        for q in boxes {
            let want: Vec<_> = boxes.iter().enumerate()
                .filter_map(|(i, &b)| (box_gap(q, b) <= gap).then_some(i))
                .collect();
            let mut found = Vec::new();
            tree.nearby(q, gap, &mut |i| found.push(i));
            assert_eq!(found, want);
        }
    }

    #[test]
    fn carried_folds_match_full_search_through_successive_bridges() {
        let original = [
            (0.0, 0.0), (300.0, 0.0), (300.0, 180.0),
            (270.0, 180.0), (270.0, 90.0), (264.0, 90.0), (264.0, 180.0),
            (223.0, 180.0), (223.0, 78.0), (215.0, 78.0), (215.0, 180.0),
            (110.0, 180.0), (110.0, 72.0), (103.0, 72.0), (103.0, 180.0),
            (0.0, 180.0),
        ];
        let limits = PocketLimits { depth_span: 0.4, min_depth: 12.0, fold_gap: 10.0 };
        for shift in 0..original.len() {
            let mut outer = original.map(|(x, y)| pt(x, y)).to_vec();
            outer.rotate_left(shift);
            let shape = Shape { outer, holes: vec![] };
            for dry_only in [false, true] {
                let fit = |chain: &[Point]| !dry_only || chain.iter().all(|p| p.x > 125.0);
                // Limit the mouth width so the three narrow folds cannot all
                // be replaced by one broad bridge in a single round.
                let scalar = fill_pockets_inner(&shape, limits, 12.0, &fit, false);
                let reused = fill_pockets_inner(&shape, limits, 12.0, &fit, true);
                assert!(g::area(&scalar) > g::area(&shape) + 1200.0);
                assert_eq!(serde_json::to_vec(&reused).unwrap(), serde_json::to_vec(&scalar).unwrap());
            }
        }
    }

    #[test]
    fn chain_duplicates_match_hypot_at_the_boundary() {
        let eps = 1e-7_f64;
        let coordinates = [
            -f64::INFINITY, -1.0, -eps, -0.0, 0.0, eps * 0.5, eps.next_down(),
            eps, eps.next_up(), eps * 2.0, (eps * 2.0).next_up(), f64::INFINITY,
            f64::NAN,
        ];
        for x in coordinates {
            for y in coordinates {
                let p = pt(x, y);
                let q = pt(0.0, -0.0);
                assert_eq!(chain_duplicates(p, q), dist(p, q) < eps, "{p:?}");
            }
        }
    }

    #[test]
    fn pocket_candidate_matches_full_depth_and_length_at_thresholds() {
        let a = pt(0.0, 0.0);
        let b = pt(5.0, 0.0);
        let span = dist(a, b);
        let u = dir(a, b);
        for h in [0.0, 7.5_f64.next_down(), 7.5, 7.5_f64.next_up(), 20.0] {
            let left = pt(0.0, h);
            let right = pt(5.0, h);
            let shape = Shape {
                outer: vec![pt(-10.0, -10.0), a, left, right, right, b, pt(10.0, -10.0)],
                holes: vec![],
            };
            let mut chain = vec![a, left, right, right, b];
            chain.dedup_by(|a, b| dist(*a, *b) < 1e-7);
            let depth = chain.iter().map(|&q| g::distance(q, a, b).0).fold(0.0, f64::max);
            let length: f64 = chain.windows(2).map(|w| dist(w[0], w[1])).sum();
            for min_depth in [-1.0, h.next_down(), h, h.next_up(), f64::NAN] {
                for depth_span in [0.4, 1.5, f64::INFINITY, f64::NAN] {
                    for fold_gap in [span.next_down(), span, span.next_up(), f64::NAN] {
                        let limits = PocketLimits { min_depth, depth_span, fold_gap };
                        for fold in [false, true] {
                            let denied = chain.len() < 3
                                || g::signed(&chain) >= -1e-6
                                || depth <= min_depth
                                || if fold {
                                    span >= fold_gap || length <= span * 4.0
                                } else {
                                    depth <= span * depth_span
                                };
                            let expected = (!denied).then_some((span.to_bits(), length.to_bits()));
                            let actual = pocket_candidate(&shape, 1, 4, a, b, limits, (!fold).then_some(u))
                                .map(|p| (p.span.to_bits(), p.length.to_bits()));
                            assert_eq!(actual, expected, "{h} {min_depth} {depth_span} {fold_gap} {fold}");
                        }
                    }
                }
            }
        }
    }
}
