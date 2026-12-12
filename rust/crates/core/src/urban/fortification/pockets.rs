//! A credible curtain (docs/WALLS_ROADS_PLAN.md §3b): bridge re-entrant bays and folds, close pinched
//! bays, cut thin lobes at their neck, open sharp re-entrant corners and straighten zigzags, while
//! retaining the occupied banks and every chord over water, too steep ground or off the site.

#[cfg(test)]
use magna_urbis_geom::simple_around;

use crate::urban::{Point, Shape, Surface, geometry as g, par, routing};
use super::geometry::{V, area, cross, dir, dist, dot, pt};
use super::style::{data, num, regularity, styled};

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
        Shape { outer: spliced(&shape.outer, self.start, self.end, &[self.a, self.b]), holes: shape.holes.clone() }
    }
}
/// `r` with its vertices after `start` up to `end` (cyclically) replaced by `via`, in place: the
/// ring keeps its first vertex unless that one is replaced.
fn spliced(r: &[Point], start: usize, end: usize, via: &[Point]) -> Vec<Point> {
    let n = r.len();
    let count = (end + n - start) % n;
    let mut outer = Vec::with_capacity(n + via.len());
    for i in 0..n {
        let k = (i + n - start) % n;
        if k > 0 && k <= count { continue; }
        outer.push(r[i]);
        if i == start { outer.extend_from_slice(via); }
    }
    outer.dedup_by(|a, b| dist(*a, *b) < 1e-7);
    if outer.len() > 1 && dist(outer[0], *outer.last().unwrap()) < 1e-7 { outer.pop(); }
    outer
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

/// The rules of a credible curtain at one strictness (`fortifications.json` `credibility`): what an
/// architect closes (deep narrow bays, pinched bays), cuts (thin lobes, left outside as faubourgs),
/// opens (re-entrant corners too sharp to flank) and straightens (zigzags shorter than the tower
/// spacing). At the table's default regularity the pocket limits are `invaginations`.
#[derive(Clone, Copy)]
pub(in super::super) struct Credibility {
    pockets: PocketLimits,
    /// A neck: two curtain points under `neck_gap` m apart, more than `neck_ratio` times that apart
    /// along the curtain.
    neck_gap: f64,
    neck_ratio: f64,
    /// The largest share of the circuit a lobe cut off at its neck may hold.
    lobe_share: f64,
    /// Re-entrant corners turning more than this (rad) over `sharp_arm` m on each side are opened.
    sharp_turn: f64,
    sharp_arm: f64,
    /// A zigzag: four or more alternate turns (three are a notch, left to the pocket rules) of `zig_turn` (rad) or more, each under `spacing` m
    /// from the last, straightened within a quarter of `spacing`.
    zig_turn: f64,
    spacing: f64,
    /// The steepest grade a new run of curtain may climb.
    grade: f64,
}

impl Credibility {
    /// The rules at the table's default regularity.
    #[cfg(test)]
    pub(in super::super) fn read() -> Self {
        Self::at(num(&data()["credibility"], "regularity", 0.5), None)
    }
    /// The rules of a circuit in style `style` (empty: unknown) of `culture`: its regularity and its
    /// tower spacing.
    pub(in super::super) fn of(style: &str, culture: &str) -> Self {
        let spacing = (!style.is_empty()).then(|| styled(style, culture, 0).tower_spacing).flatten();
        Self::at(regularity(style, culture), spacing.map(|s| s[0].min(s[1])))
    }
    /// Every half step of regularity above the default divides the tolerances by `tolerance`: the
    /// depth a bay may reach, the run a zigzag may keep; necks and sharp corners by its square root. Below
    /// the default the rules stay the default's.
    fn at(regularity: f64, spacing: Option<f64>) -> Self {
        let v = &data()["credibility"];
        // An organic town is no laxer than the default: the default limits are W11's, what no architect builds.
        let f = num(v, "tolerance", 2.0).powf(2.0 * (num(v, "regularity", 0.5) - regularity.clamp(0.0, 1.0))).min(1.0);
        let base = PocketLimits::read();
        Self {
            pockets: PocketLimits { depth_span: base.depth_span * f, min_depth: base.min_depth * f, ..base },
            neck_gap: num(v, "neckGapM", 40.0) / f.sqrt(),
            neck_ratio: num(v, "neckRatio", 4.0),
            lobe_share: num(v, "lobeShare", 0.25),
            sharp_turn: (num(v, "sharpTurnDeg", 90.0) * f.sqrt()).min(179.0).to_radians(),
            sharp_arm: num(v, "sharpArmM", 10.0),
            zig_turn: num(v, "zigTurnDeg", 20.0).to_radians(),
            spacing: spacing.filter(|s| *s > 0.0).unwrap_or_else(|| num(v, "zigzagM", 40.0)) / f,
            grade: num(&data()["trace"], "maxGrade", 0.9),
        }
    }
}

/// What a repair does to the land of the circuit.
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// Adds the land between the chain and its mouth (a bay, a sharp corner).
    Close,
    /// Gives a lobe back across its neck.
    Cut,
    /// Replaces a zigzag by straighter runs.
    Straighten,
}
/// The ring's vertices after `start` up to `end` replaced by `via`.
struct Repair {
    start: usize,
    end: usize,
    via: Vec<Point>,
    kind: Kind,
}

/// The natural defence `credible` keeps (W11's justification): across the mouth of `chain` (from one
/// end of the mouth to the other, either way round) no curtain stands (water, too steep, off the site),
/// a bay holds water, or a lobe is no thin lobe (more than `lobeShare` of the circuit's `whole` area).
/// A bay holding `built` land (beyond `BUILT_SHARE` of it) is no natural defence: it is walled in
/// across ground too steep for a curtain elsewhere.
pub(super) fn kept_by_nature(chain: &[Point], lobe: bool, whole: f64, surface: Surface<'_>, built: &[Shape]) -> bool {
    let v = &data()["credibility"];
    if lobe {
        let (a, b) = (chain[0], chain[chain.len() - 1]);
        return !standing(a, b, surface, num(&data()["trace"], "maxGrade", 0.9)) || g::signed(chain).abs() > num(v, "lobeShare", 0.25) * whole;
    }
    !closable(chain, surface, num(&data()["trace"], "maxGrade", 0.9), built)
}

/// Share of a bay's land that, built, walls the bay in across steep ground.
const BUILT_SHARE: f64 = 0.05;

/// A bay the curtain closes by its mouth: dry, its chord on the site and dry, and either no steeper
/// than `grade` or the bay holding built land (`BUILT_SHARE`): an architect walls the built quarter.
fn closable(chain: &[Point], surface: Surface<'_>, grade: f64, built: &[Shape]) -> bool {
    let (a, b) = (chain[0], chain[chain.len() - 1]);
    dry_pocket(chain, surface)
        && (standing(a, b, surface, grade) || standing(a, b, surface, f64::INFINITY) && holds_built(chain, built))
}

/// A finished town circuit walls in its built bays: the run between two hull vertices that makes a
/// bay (the audit's W11 depth and ratio) gives way to its mouth chord when the land between them is
/// dry, built on (`BUILT_SHARE`) and clear of `others` (the other circuits), whatever the slope: an
/// architect walls the built quarter. The chord is a hull edge, so the result is one simple ring;
/// `None` when no bay is closed.
pub(in super::super) fn closed_built_bays(shape: &Shape, surface: Surface<'_>, built: &[Shape], others: &[Shape]) -> Option<Shape> {
    use super::wall_audit::{BAY_DEPTH, BAY_RATIO, hull, seg_dist};
    let (ring, n) = (&shape.outer, shape.outer.len());
    if n < 4 || built.is_empty() { return None; }
    let mut on = hull(ring);
    on.sort_unstable();
    on.dedup();
    if on.len() < 3 { return None; }
    let (mut out, mut closed) = (vec![], false);
    for t in 0..on.len() {
        let (a, b) = (on[t], if t + 1 < on.len() { on[t + 1] } else { on[0] + n });
        let chain: Vec<Point> = (a..=b).map(|k| ring[k % n]).collect();
        let (pa, pb) = (chain[0], chain[chain.len() - 1]);
        let depth = chain.iter().map(|&p| seg_dist(p, pa, pb)).fold(0.0, f64::max);
        let bay = b - a >= 2 && depth > BAY_DEPTH && depth > BAY_RATIO * dist(pa, pb)
            && holds_built(&chain, built) && dry_pocket(&chain, surface)
            && { let land = pocket_land(&chain); others.iter().all(|o| g::intersection(o, &land).iter().all(|p| g::area(p) < 1.0)) };
        out.push(pa);
        if bay { closed = true; } else { out.extend_from_slice(&chain[1..chain.len() - 1]); }
    }
    let result = g::normalized(Shape { outer: out, holes: vec![] });
    (closed && result.outer.len() >= 3 && g::simple(&result)).then_some(result)
}

/// Whether built land covers `BUILT_SHARE` of the land between `chain` and its mouth.
fn holds_built(chain: &[Point], built: &[Shape]) -> bool {
    if built.is_empty() { return false; }
    let land = pocket_land(chain);
    let (x0, y0, x1, y1) = g::bbox(&land);
    let held: f64 = built.iter().filter(|s| { let (u0, v0, u1, v1) = g::bbox(s); u0 <= x1 && u1 >= x0 && v0 <= y1 && v1 >= y0 })
        .flat_map(|s| g::intersection(s, &land)).map(|p| g::area(&p)).sum();
    held >= BUILT_SHARE * g::area(&land)
}

/// A new run of curtain from `a` to `b` stands on the site, on dry ground no steeper than `grade`.
fn standing(a: Point, b: Point, surface: Surface<'_>, grade: f64) -> bool {
    let on_site = |p: Point| (0.0..=surface.width).contains(&p.x) && (0.0..=surface.width).contains(&p.y);
    on_site(a) && on_site(b) && routing::segment_clear(surface, a, b, grade)
}

/// The curtain as an architect would build it on `shape`: `fill_pockets` and the repairs of
/// `repaired`, in turn, until neither changes it (so `credible` of its own result is that result).
/// A chord over water (`dry_pocket`), over ground steeper than the wall stands on or off the site is
/// never drawn: the curtain keeps following the natural defence there.
pub(in super::super) fn credible(shape: &Shape, surface: Surface<'_>, rules: Credibility) -> Shape {
    credible_around(shape, surface, rules, &[])
}

/// `credible`, the bays holding `built` land (`holds_built`) walled in across steep ground too.
pub(in super::super) fn credible_around(shape: &Shape, surface: Surface<'_>, rules: Credibility, built: &[Shape]) -> Shape {
    const PASSES: usize = 8;
    const ROUNDS: usize = 64;
    let bay = |chain: &[Point]| closable(chain, surface, rules.grade, built);
    // A ring left by an overlay may carry sides of a few micrometres or needles that read as touching
    // sides: they go (vertices under a centimetre apart are one) before the ring is judged.
    let cleaned = (!g::simple(shape)).then(|| {
        let mut ring: Vec<Point> = vec![];
        for &p in &shape.outer {
            if ring.last().is_none_or(|&q| dist(q, p) >= 0.01) { ring.push(p); }
        }
        while ring.len() > 3 && dist(ring[0], ring[ring.len() - 1]) < 0.01 { ring.pop(); }
        g::normalized(Shape { outer: g::unneedled(&ring, 1e-6), holes: shape.holes.clone() })
    });
    let shape = cleaned.as_ref().unwrap_or(shape);
    let mut trace = fill_pockets(shape, rules.pockets, f64::INFINITY, &bay);
    if !g::simple(&trace) { return trace; }
    // The test of a repair's land, by its exact chain and new runs (it reads nothing else).
    let mut tested: std::collections::HashMap<Vec<u64>, bool> = Default::default();
    for _ in 0..PASSES {
        let mut moved = false;
        for _ in 0..ROUNDS {
            let Some(next) = repaired(&trace, surface, &rules, &bay, &mut tested) else { break };
            trace = next;
            moved = true;
        }
        if !moved { break; }
        let filled = fill_pockets(&trace, rules.pockets, f64::INFINITY, &bay);
        if filled == trace { break; }
        trace = filled;
    }
    trace
}

/// The first valid repair of `trace`: necks (the largest bay or lobe first), then sharp re-entrant
/// corners (the sharpest first), then zigzags. A repair is valid when the ring stays simple and the
/// land moves the right way: a closed bay is dry and its mouth stands; a lobe is cut by a standing
/// chord and holds at most `lobe_share` of the circuit; a straightened run stands.
fn repaired(trace: &Shape, surface: Surface<'_>, rules: &Credibility, bay: &dyn Fn(&[Point]) -> bool, tested: &mut std::collections::HashMap<Vec<u64>, bool>) -> Option<Shape> {
    const TRIES: usize = 48;
    let r = &trace.outer;
    let n = r.len();
    // The repairs read the ring counter-clockwise (as `g::normalized` leaves it), like the pockets.
    if n < 4 || g::signed(r) <= 0.0 { return None; }
    let whole = g::area(trace);
    let base = sides(r);
    let bits = |q: &Point| [q.x.to_bits(), q.y.to_bits()];
    let candidates = neck_repairs(r, whole, rules).into_iter().take(TRIES)
        .chain(sharp_repairs(r, rules).into_iter().take(TRIES))
        .chain(zigzag_repairs(r, rules).into_iter().take(TRIES));
    for rep in candidates {
        let count = (rep.end + n - rep.start) % n;
        if count == 0 || (rep.kind != Kind::Straighten && rep.via.len() != 2) { continue; }
        let o = spliced(r, rep.start, rep.end, &rep.via);
        if o.len() < 3 { continue; }
        let fresh: Vec<usize> = (0..o.len()).filter(|&i| !base.contains(&side_key(o[i], o[(i + 1) % o.len()]))).collect();
        if g::touching_side(&o, &fresh).is_err() { continue; }
        let next = Shape { outer: o, holes: trace.holes.clone() };
        let change = g::area(&next) - whole;
        let shaped = match rep.kind {
            Kind::Close => change > 1e-6,
            Kind::Cut => change < -1e-6 && -change <= rules.lobe_share * whole,
            Kind::Straighten => true,
        };
        if !shaped { continue; }
        // The old run and the new one, from one kept vertex to the other.
        let ends = (r[rep.start], r[(rep.end + 1) % n]);
        let old: Vec<Point> = std::iter::once(ends.0).chain((1..=count).map(|k| r[(rep.start + k) % n])).chain(std::iter::once(ends.1)).collect();
        let new: Vec<Point> = std::iter::once(ends.0).chain(rep.via.iter().copied()).chain(std::iter::once(ends.1)).collect();
        let mut key: Vec<u64> = old.iter().chain(&new).flat_map(bits).collect();
        key.push(rep.kind as u64);
        let ok = *tested.entry(key).or_insert_with(|| match rep.kind {
            // The pocket's own chain: from one end of its mouth to the other.
            Kind::Close => bay(&std::iter::once(rep.via[0]).chain(old[1..old.len() - 1].iter().copied()).chain(std::iter::once(rep.via[1])).collect::<Vec<_>>()),
            Kind::Cut => standing(rep.via[0], rep.via[1], surface, rules.grade),
            Kind::Straighten => new.windows(2).all(|w| standing(w[0], w[1], surface, rules.grade)),
        });
        if ok { return Some(next); }
    }
    None
}

/// Curtain samples (m) for the neck search, and the gap (m) between the ends of two necks that are one.
const NECK_STEP: f64 = 4.0;
const NECK_SAME: f64 = 30.0;

/// A neck of a ring: points `a` on side `start` and `b` on side `end`, the shorter way along the ring
/// running forward from `a` (`from` m along the ring from its first vertex) to `b`, `along` m.
#[derive(Clone, Copy, Debug)]
pub(super) struct Neck {
    pub start: usize,
    pub end: usize,
    pub a: Point,
    pub b: Point,
    pub from: f64,
    pub along: f64,
}

/// Every pair of points of the ring `r` (resampled every `NECK_STEP` m) under `gap` m apart and more
/// than `ratio` times that apart along the ring: the measure of W11's necks, shared with the repair.
pub(super) fn necks(r: &[Point], gap: f64, ratio: f64) -> Vec<Neck> {
    let n = r.len();
    let mut samples: Vec<(Point, usize, f64)> = vec![];
    let mut s = 0.0;
    for k in 0..n {
        let (a, b) = (r[k], r[(k + 1) % n]);
        let len = dist(a, b);
        let steps = (len / NECK_STEP).ceil().max(1.0) as usize;
        for m in 0..steps {
            let t = m as f64 / steps as f64;
            samples.push((pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), k, s + len * t));
        }
        s += len;
    }
    let perimeter = s;
    if !(gap > 0.0) || !perimeter.is_finite() { return vec![]; }
    let key = |p: Point| ((p.x / gap).floor() as i64, (p.y / gap).floor() as i64);
    let mut cells: std::collections::HashMap<(i64, i64), Vec<usize>> = Default::default();
    for (i, &(p, _, _)) in samples.iter().enumerate() {
        cells.entry(key(p)).or_default().push(i);
    }
    let mut out = vec![];
    for (i, &(p, kp, sp)) in samples.iter().enumerate() {
        let (cx, cy) = key(p);
        for x in cx - 1..=cx + 1 {
            for y in cy - 1..=cy + 1 {
                for &j in cells.get(&(x, y)).into_iter().flatten() {
                    let (q, kq, sq) = samples[j];
                    let d = dist(p, q);
                    let forward = (sq - sp).rem_euclid(perimeter);
                    let along = forward.min(perimeter - forward);
                    if j <= i || d >= gap || along <= ratio * d { continue; }
                    out.push(if forward <= perimeter * 0.5 {
                        Neck { start: kp, end: kq, a: p, b: q, from: sp, along }
                    } else {
                        Neck { start: kq, end: kp, a: q, b: p, from: sq, along }
                    });
                }
            }
        }
    }
    out
}

/// Close a pinched bay at its neck, or cut a thin lobe there (its land stays outside the circuit, a
/// faubourg, and holds at most `lobe_share` of the circuit's `whole` area): the largest first, by the
/// signed area of the chain closed by its neck, one per pinch (ends within `NECK_SAME` m). A lobe is
/// cut whole at its root or not at all: a neck inside a larger lobe (its stretch of curtain within the
/// lobe's) is never cut, even when the lobe holds too much of the circuit to be cut itself.
fn neck_repairs(r: &[Point], whole: f64, rules: &Credibility) -> Vec<Repair> {
    let n = r.len();
    let mut prefix = vec![0.0; 2 * n + 1];
    for k in 0..2 * n {
        let (p, q) = (r[k % n], r[(k + 1) % n]);
        prefix[k + 1] = prefix[k] + (p.x * q.y - q.x * p.y);
    }
    let perimeter: f64 = (0..n).map(|k| dist(r[k], r[(k + 1) % n])).sum();
    let turn = |p: Point, q: Point| p.x * q.y - q.x * p.y;
    let mut found: Vec<(f64, Neck, Kind)> = necks(r, rules.neck_gap, rules.neck_ratio).into_iter().filter_map(|k| {
        let span = (k.end + n - k.start) % n;
        if span == 0 { return None; }
        let (first, last) = (k.start + 1, k.start + span);
        let signed = 0.5 * (prefix[last] - prefix[first] + turn(k.a, r[first % n]) + turn(r[last % n], k.b) + turn(k.b, k.a));
        Some(if signed < 0.0 { (-signed, k, Kind::Close) } else { (signed, k, Kind::Cut) })
    }).collect();
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    // The outermost lobes seen so far, largest first.
    let mut lobes: Vec<Neck> = vec![];
    let within = |outer: &Neck, k: &Neck| (k.from - outer.from).rem_euclid(perimeter) + k.along <= outer.along + 1e-6;
    found.retain(|(area, k, kind)| {
        if *kind == Kind::Close { return true; }
        if lobes.iter().any(|o| within(o, k)) { return false; }
        lobes.push(*k);
        *area <= rules.lobe_share * whole
    });
    let mut kept: Vec<Neck> = vec![];
    found.into_iter().filter_map(|(_, k, kind)| {
        if kept.iter().any(|o| dist(o.a, k.a) < NECK_SAME && dist(o.b, k.b) < NECK_SAME) { return None; }
        kept.push(k);
        Some(Repair { start: k.start, end: k.end, via: vec![k.a, k.b], kind })
    }).collect()
}

/// The point `len` m along the ring from vertex `k`, forwards or backwards, and the side it lies on.
fn walked(r: &[Point], k: usize, len: f64, forward: bool) -> (Point, usize) {
    let n = r.len();
    let (mut i, mut left) = (k, len);
    for _ in 0..n {
        let (j, side) = if forward { ((i + 1) % n, i) } else { ((i + n - 1) % n, (i + n - 1) % n) };
        let d = dist(r[i], r[j]);
        if d >= left {
            let t = left / d.max(1e-12);
            return (pt(r[i].x + (r[j].x - r[i].x) * t, r[i].y + (r[j].y - r[i].y) * t), side);
        }
        left -= d;
        i = j;
    }
    (r[i], if forward { i } else { (i + n - 1) % n })
}

/// Signed turn (rad) at vertex `i` of a ring: positive to the left (a salient of a counter-clockwise ring).
fn signed_turn(r: &[Point], i: usize) -> f64 {
    let n = r.len();
    let (u, v) = (dir(r[(i + n - 1) % n], r[i]), dir(r[i], r[(i + 1) % n]));
    cross(u, v).atan2(dot(u, v))
}

/// Open a re-entrant corner turning more than `sharp_turn` over `sharp_arm` m on each side (as W11
/// measures it): its point is cut off by a mouth at least `sharp_arm` wide, so each new corner turns
/// about half as much, and deep enough to be a pocket (its point at least the pockets' `min_depth`
/// from the mouth). A corner is concave between the ends of its mouth: a narrow notch (a salient
/// within the arms) or a shallow one is a pocket, kept or bridged by the pocket rules. The sharpest first.
fn sharp_repairs(r: &[Point], rules: &Credibility) -> Vec<Repair> {
    let n = r.len();
    let mut found: Vec<(f64, usize)> = (0..n).filter_map(|k| {
        let (q1, _) = walked(r, k, rules.sharp_arm, false);
        let (q2, _) = walked(r, k, rules.sharp_arm, true);
        let (u, v) = (dir(q1, r[k]), dir(r[k], q2));
        let turn = -cross(u, v).atan2(dot(u, v));
        (turn > rules.sharp_turn + 1e-3).then_some((turn, k))
    }).collect();
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    found.into_iter().filter_map(|(turn, k)| {
        let depth = rules.pockets.min_depth;
        let wide = rules.sharp_arm / (2.0 * ((std::f64::consts::PI - turn) * 0.5).sin()).max(1e-9);
        let arm = wide.max(depth / (turn * 0.5).sin().max(1e-9)).clamp(rules.sharp_arm, 6.0 * rules.sharp_arm);
        let ((a, start), (b, end)) = (walked(r, k, arm, false), walked(r, k, arm, true));
        let chain = 1..=(end + n - start) % n;
        let concave = chain.clone().all(|i| signed_turn(r, (start + i) % n) <= 1e-9);
        let deep = chain.into_iter().any(|i| g::distance(r[(start + i) % n], a, b).0 >= depth - 1e-6);
        (concave && deep).then(|| Repair { start, end, via: vec![a, b], kind: Kind::Close })
    }).collect()
}

/// Straighten every zigzag: a run of four or more vertices turning alternately by `zig_turn` or more,
/// each under `spacing` m from the last, simplified within a quarter of `spacing` between its neighbours.
fn zigzag_repairs(r: &[Point], rules: &Credibility) -> Vec<Repair> {
    let n = r.len();
    let turns: Vec<f64> = (0..n).map(|i| signed_turn(r, i)).collect();
    let zig = |i: usize| turns[i].abs() >= rules.zig_turn;
    let linked = |i: usize| {
        let j = (i + n - 1) % n;
        zig(i) && zig(j) && turns[i] * turns[j] < 0.0 && dist(r[j], r[i]) < rules.spacing
    };
    if (0..n).all(|i| linked(i)) { return vec![]; }
    (0..n).filter(|&s| zig(s) && !linked(s)).filter_map(|s| {
        let mut m = 1;
        while m + 2 < n && linked((s + m) % n) { m += 1; }
        if m < 4 { return None; }
        let before = (s + n - 1) % n;
        let chain: Vec<Point> = (0..m + 2).map(|k| r[(before + k) % n]).collect();
        let kept = g::simplify(&chain, rules.spacing * 0.25, |_| false);
        (kept.len() < chain.len()).then(|| Repair { start: before, end: (s + m - 1) % n, via: kept[1..kept.len() - 1].to_vec(), kind: Kind::Straighten })
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::fortification::test_fixtures::{N, surface};

    fn ring(points: &[(f64, f64)]) -> Shape {
        g::normalized(Shape { outer: points.iter().map(|&(x, y)| pt(x, y)).collect(), holes: vec![] })
    }
    /// One rule of `credible` alone, at the default regularity.
    fn only(rule: &str) -> Credibility {
        let all = Credibility::read();
        let none = Credibility {
            // No pocket is ever deep enough for its mouth; the sharp corners keep their depth.
            pockets: PocketLimits { depth_span: f64::INFINITY, fold_gap: 0.0, ..all.pockets },
            neck_gap: 0.0,
            sharp_turn: 4.0,
            zig_turn: f64::INFINITY,
            ..all
        };
        match rule {
            "neck" => Credibility { neck_gap: all.neck_gap, ..none },
            "sharp" => Credibility { sharp_turn: all.sharp_turn, ..none },
            "zigzag" => Credibility { zig_turn: all.zig_turn, ..none },
            _ => all,
        }
    }
    const SQUARE: f64 = 160_000.0;
    /// A 400 m square with a keyhole bay (20 m neck, chamber 120 × 120 m) in its north front.
    fn keyhole() -> Shape {
        ring(&[(400.0, 400.0), (800.0, 400.0), (800.0, 800.0), (610.0, 800.0), (610.0, 760.0), (660.0, 760.0), (660.0, 640.0),
            (540.0, 640.0), (540.0, 760.0), (590.0, 760.0), (590.0, 800.0), (400.0, 800.0)])
    }

    #[test]
    fn credible_closes_a_deep_narrow_bay_by_its_chord_and_strictness_follows_regularity() {
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        let notch = |depth: f64| ring(&[(400.0, 400.0), (800.0, 400.0), (800.0, 800.0), (650.0, 800.0), (650.0, 800.0 - depth),
            (550.0, 800.0 - depth), (550.0, 800.0), (400.0, 800.0)]);
        assert!((g::area(&credible(&notch(160.0), s, Credibility::read())) - SQUARE).abs() < 1e-6);
        // Depth / mouth 0.3: kept at the default (0.4), closed by a planned town (0.2), kept by an organic one.
        let shallow = notch(30.0);
        assert_eq!(credible(&shallow, s, Credibility::read()), shallow);
        assert_eq!(credible(&shallow, s, Credibility::at(0.0, None)), shallow);
        assert!((g::area(&credible(&shallow, s, Credibility::at(1.0, None))) - SQUARE).abs() < 1e-6);
    }

    #[test]
    fn credible_closes_a_pinched_bay_at_its_neck() {
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        let out = credible(&keyhole(), s, only("neck"));
        assert!(g::simple(&out));
        assert!((g::area(&out) - SQUARE).abs() < 1.0, "{}", g::area(&out));
    }

    #[test]
    fn credible_cuts_a_thin_lobe_at_its_neck_and_leaves_its_land_outside() {
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        let finger = ring(&[(400.0, 400.0), (800.0, 400.0), (800.0, 580.0), (1000.0, 580.0), (1000.0, 610.0), (800.0, 610.0),
            (800.0, 800.0), (400.0, 800.0)]);
        let out = credible(&finger, s, only("neck"));
        assert!((g::area(&out) - SQUARE).abs() < 1.0, "{}", g::area(&out));
        assert!(out.outer.iter().all(|p| p.x <= 800.0 + 1e-6));
        // A lobe holding more than `lobe_share` of the circuit stays.
        assert_eq!(credible(&finger, s, Credibility { lobe_share: 0.01, ..only("neck") }), finger);
    }

    #[test]
    fn credible_opens_a_sharp_re_entrant_corner() {
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        // A V notch in the south front: its apex turns about 143°.
        let v = ring(&[(400.0, 400.0), (580.0, 400.0), (600.0, 460.0), (620.0, 400.0), (800.0, 400.0), (800.0, 800.0), (400.0, 800.0)]);
        let rules = only("sharp");
        let out = credible(&v, s, rules);
        assert!(g::simple(&out));
        assert!(g::area(&out) > g::area(&v));
        assert!(!out.outer.contains(&pt(600.0, 460.0)));
        assert!(sharp_repairs(&out.outer, &rules).is_empty());
    }

    #[test]
    fn credible_straightens_a_zigzag_shorter_than_the_tower_spacing() {
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        let saw = ring(&[(400.0, 400.0), (800.0, 400.0), (800.0, 800.0), (650.0, 800.0), (640.0, 806.0), (630.0, 800.0),
            (620.0, 806.0), (610.0, 800.0), (400.0, 800.0)]);
        let out = credible(&saw, s, only("zigzag"));
        assert!((g::area(&out) - SQUARE).abs() < 1e-6);
        assert!(out.outer.iter().all(|p| p.y <= 800.0));
    }

    #[test]
    fn credible_keeps_bays_over_water_or_steep_ground() {
        let flat = vec![10.0; N * N];
        // The keyhole's chamber holds a pond: the bay is a natural defence.
        let cell = 2048.0 / N as f64;
        let mut pond = vec![0u8; N * N];
        for y in 0..N {
            for x in 0..N {
                let (cx, cy) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
                if (560.0..640.0).contains(&cx) && (660.0..740.0).contains(&cy) { pond[y * N + x] = 1; }
            }
        }
        assert_eq!(credible(&keyhole(), surface(&flat, &pond), Credibility::read()), keyhole());
        // Ground rising 2 m per metre eastward: no chord across the neck stands on it.
        let steep: Vec<f32> = (0..N * N).map(|i| ((i % N) as f64 * cell * 2.0) as f32).collect();
        assert_eq!(credible(&keyhole(), surface(&steep, &vec![0; N * N]), Credibility::read()), keyhole());
        // A built quarter in the chamber is walled in across the steep ground all the same.
        let quarter = ring(&[(570.0, 670.0), (630.0, 670.0), (630.0, 730.0), (570.0, 730.0)]);
        let walled = credible_around(&keyhole(), surface(&steep, &vec![0; N * N]), Credibility::read(), &[quarter]);
        assert!(g::area(&walled) > g::area(&keyhole()), "the built bay is closed");
    }

    /// A replayed ring (repro-h83e7z-45k outer-0, `pockets_rings.json`, shifted onto the test surface) whose
    /// thin lobe the audit flagged (W11): credible cuts it. The medina-citadel-30k castle estate is kept in the
    /// fixture for the record: its arm sits inside a lobe over `lobe_share`, so no neck of it is a repair.
    #[test]
    fn credible_cuts_the_lobes_of_replayed_rings() {
        let data: serde_json::Value = serde_json::from_str(include_str!("pockets_rings.json")).unwrap();
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        for (name, at) in [("repro", (1084.5, 2710.0))] {
            let shift = &data[name]["shift"];
            let neck = pt(at.0 + shift[0].as_f64().unwrap(), at.1 + shift[1].as_f64().unwrap());
            let ring = g::normalized(Shape { outer: data[name]["ring"].as_array().unwrap().iter().map(|p| pt(p[0].as_f64().unwrap(), p[1].as_f64().unwrap())).collect(), holes: vec![] });
            let rules = Credibility::read();
            let (r, whole) = (&ring.outer, g::area(&ring));
            let near = |p: Point, q: Point| dist(pt((p.x + q.x) * 0.5, (p.y + q.y) * 0.5), neck) < 30.0;
            let found: Vec<Neck> = necks(r, rules.neck_gap, rules.neck_ratio).into_iter().filter(|k| near(k.a, k.b)).collect();
            eprintln!("{name}: {} vertices, area {whole:.0}, necks near: {}", r.len(), found.len());
            for k in found.iter().take(3) { eprintln!("  neck {:?}", k); }
            let reps = neck_repairs(r, whole, &rules);
            eprintln!("  neck repairs {}, near: {:?}", reps.len(), reps.iter().enumerate().filter(|(_, x)| x.via.len() == 2 && near(x.via[0], x.via[1])).map(|(i, x)| (i, x.kind as u8, x.start, x.end)).collect::<Vec<_>>());
            for rep in reps.iter().filter(|x| x.via.len() == 2 && near(x.via[0], x.via[1])).take(2) {
                let o = spliced(r, rep.start, rep.end, &rep.via);
                let base = sides(r);
                let fresh: Vec<usize> = (0..o.len()).filter(|&i| !base.contains(&side_key(o[i], o[(i + 1) % o.len()]))).collect();
                let next = Shape { outer: o.clone(), holes: vec![] };
                eprintln!("  repair {}..{}: touching {:?}, change {:.0} (share {:.0}), standing {}", rep.start, rep.end, g::touching_side(&o, &fresh).is_ok(),
                    g::area(&next) - whole, rules.lobe_share * whole, standing(rep.via[0], rep.via[1], s, rules.grade));
            }
            let out = credible(&ring, s, rules);
            let left = necks(&out.outer, rules.neck_gap, rules.neck_ratio).into_iter().filter(|k| near(k.a, k.b)).count();
            eprintln!("  credible: {} -> {} vertices, area {:.0}, necks near left {left}", r.len(), out.outer.len(), g::area(&out));
            assert_eq!(left, 0, "{name}: the thin lobe is cut");
        }
    }

    #[test]
    fn credible_is_idempotent() {
        let (height, water) = (vec![10.0; N * N], vec![0; N * N]);
        let s = surface(&height, &water);
        // Every defect at once: a V notch, a finger, a keyhole bay and a sawtooth.
        let messy = ring(&[(400.0, 400.0), (580.0, 400.0), (600.0, 460.0), (620.0, 400.0), (800.0, 400.0),
            (800.0, 580.0), (1000.0, 580.0), (1000.0, 610.0), (800.0, 610.0), (800.0, 800.0),
            (610.0, 800.0), (610.0, 760.0), (660.0, 760.0), (660.0, 640.0), (540.0, 640.0), (540.0, 760.0), (590.0, 760.0), (590.0, 800.0),
            (400.0, 800.0), (400.0, 650.0), (394.0, 640.0), (400.0, 630.0), (394.0, 620.0), (400.0, 610.0)]);
        for rules in [Credibility::read(), Credibility::at(0.0, None), Credibility::at(1.0, None)] {
            let once = credible(&messy, s, rules);
            assert!(g::simple(&once));
            assert_ne!(once, messy);
            assert_eq!(credible(&once, s, rules), once);
        }
    }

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
