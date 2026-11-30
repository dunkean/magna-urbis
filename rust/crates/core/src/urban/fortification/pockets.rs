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
    candidates(shape, limits).into_iter().filter(|p| bridged(shape, p, base.as_ref()).is_some()).collect()
}
/// Every pocket candidate in discovery order (corner pairs, then folds).
fn candidates(shape: &Shape, limits: PocketLimits) -> Vec<Pocket> {
    let r = &shape.outer;
    if r.len() < 4 { return vec![]; }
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
    let folds = par::map(&boxes, |i, _| {
        let mut found = Vec::new();
        for j in 0..r.len() {
            if i == j || (i + 1) % r.len() == j || (j + 1) % r.len() == i { continue; }
            let (p, q) = (boxes[i], boxes[j]);
            if (p[0] - q[2]).max(q[0] - p[2]).max(p[1] - q[3]).max(q[1] - p[3]) > limits.fold_gap { continue; }
            let (a, b) = (r[i], r[(i + 1) % r.len()]);
            let (c, d) = (r[j], r[(j + 1) % r.len()]);
            let candidates = [(a, g::distance(a, c, d).2), (b, g::distance(b, c, d).2),
                (g::distance(c, a, b).2, c), (g::distance(d, a, b).2, d)];
            for (a, b) in candidates {
                if let Some(p) = pocket_candidate(shape, i, j, a, b, limits, None) { found.push(p); }
            }
        }
        found
    });
    corners_found.into_iter().chain(folds).flatten().collect()
}
/// Keep the founding trace except at a deep re-entrant bay or narrow fold.
/// Each round repairs the shortest valid pocket: candidates are sorted by
/// length (stable, discovery order on ties) and only validated in that order,
/// up to the first that passes.
pub(super) fn without_invaginations(shape: &Shape, surface: Surface<'_>) -> Shape {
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
    loop {
        let mut repairs = candidates(&trace, limits);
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
        trace = next;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::fortification::geometry::pt;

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
