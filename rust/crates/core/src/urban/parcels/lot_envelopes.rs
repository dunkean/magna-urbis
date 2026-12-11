//! Admission envelopes and their per-parcel probe memo.

use super::contacts::{Front, parcel_fronts};
use super::contacts;
use super::cut_geometry::{add, bounds, dot, length, normal, scale, sub, unit};
use crate::urban::point_index::PointIndex;
use crate::urban::{Parcel, Point, Shape};
use std::cell::OnceCell;

/// Provenance of a lot admitted by a witness at any orientation (odd ground).
pub(super) const POLYGONAL: &str = "polygonal-lot";
/// How far from its contact the witness of such a lot may stand, in metres.
pub(super) const POLYGONAL_REACH: f64 = 3.0;
/// Provenance of a lot too small or thin for the native admission rectangle,
/// kept built with the largest scaled-down body it holds (shed, annex, narrow
/// house of odd ground).
pub(super) const DEGENERATE: &str = "degenerate-lot";
/// Smallest side (m) of the body the occupation keeps on a degenerate lot. It lies under the smallest
/// scaled admission rectangle, so a lot that is admitted is a lot that is built (a shed, an annex).
pub(super) const MIN_BODY_SIDE: f64 = 2.0;
/// Scales of the admission rectangle tried for a degenerate lot.
pub(super) const DEGENERATE_SCALES: [f64; 4] = [1.0, 0.85, 0.7, 0.55];

/// Shared exact witness used by allocation as well as cadastral qualification.
/// Courtyard-family lots are entered through a gate: any contact as wide as
/// the access admits a house set anywhere inside the lot.
pub(in crate::urban) fn parcel_envelope(
    p: &Parcel,
    width: f64,
    depth: f64,
    access_width: f64,
) -> Option<Shape> {
    parcel_envelope_with(p, &envelope_fronts(p), width, depth, access_width)
}
/// The per-parcel part of `parcel_envelope` (fronts, contacts, support spans),
/// computed once for every witness size tested on the same parcel.
pub(in crate::urban) fn envelope_fronts(p: &Parcel) -> Vec<Front> {
    let inward = p.family == "courtyard";
    parcel_fronts(p)
        .into_iter()
        .map(|f| Front {
            gate: f.gate || inward,
            ..f
        })
        .collect()
}
pub(in crate::urban) fn parcel_envelope_with(
    p: &Parcel,
    fronts: &[Front],
    width: f64,
    depth: f64,
    access_width: f64,
) -> Option<Shape> {
    parcel_envelope_search::<false>(p, fronts, width, depth, access_width)
}

/// Admission callers need a witness to exist. They can stop on the first
/// admissible rectangle and share the exact answer across programme passes.
pub(in crate::urban) fn has_parcel_envelope(p: &Parcel, width: f64, depth: f64, access_width: f64) -> bool {
    let fronts = envelope_fronts(p);
    match envelope_memo(p, &fronts) {
        Some(memo) => memo.has(p, &fronts, width, depth, access_width),
        None => has_parcel_envelope_with(p, &fronts, width, depth, access_width),
    }
}

pub(in crate::urban) fn has_parcel_envelope_with(
    p: &Parcel, fronts: &[Front], width: f64, depth: f64, access_width: f64,
) -> bool {
    parcel_envelope_search::<true>(p, fronts, width, depth, access_width).is_some()
}

fn parcel_envelope_search<const ANY: bool>(
    p: &Parcel, fronts: &[Front], width: f64, depth: f64, access_width: f64,
) -> Option<Shape> {
    let contacts = contacts::boundary_contacts(&p.shape, fronts);
    let mut rectangles = RectangleSearch::new(&p.shape);
    envelope_from_contacts(&mut rectangles, &contacts, width, depth, access_width).or_else(|| {
        // A lot of odd ground (`polygonal-lot`) was admitted by a rectangle at
        // any orientation; allocation and sites ask the same question.
        let degenerate = p.provenance.iter().any(|x| x == DEGENERATE);
        if !degenerate && !p.provenance.iter().any(|x| x == POLYGONAL) {
            return None;
        }
        // A degenerate lot keeps the largest body of the admission shape it holds.
        let scales: &[f64] = if degenerate { &DEGENERATE_SCALES } else { &[1.0] };
        let served = served_contacts(&contacts, access_width);
        scales.iter().copied().find_map(|k| {
            search_served::<ANY>(&mut rectangles, &served, width * k, depth * k, POLYGONAL_REACH)
        })
    })
}
/// Memoised witnesses (`probe_cache`) shared by the allocation passes of one
/// quarters run, per lot then per admission size.
static ENVELOPES: crate::urban::probe_cache::Memo<std::sync::Arc<EnvelopeMemo>> = crate::urban::probe_cache::Memo::new();
#[derive(Default)]
pub(in crate::urban) struct EnvelopeMemo(std::sync::Mutex<std::collections::HashMap<(u64, u64, u64), bool>>);
/// The witness memo of one lot. The search (`parcel_envelope_with`) reads
/// only the lot outline, its fronts (streets compared for identity only) and
/// its degenerate/polygonal provenance, so those are the key. `None` when
/// the probe memo is off.
pub(in crate::urban) fn envelope_memo(p: &Parcel, fronts: &[Front]) -> Option<std::sync::Arc<EnvelopeMemo>> {
    if !crate::urban::probe_cache::enabled() {
        return None;
    }
    let mut k = crate::urban::probe_cache::Key::new("parcels.envelope/v1");
    k.shape(&p.shape)
        .bool(p.provenance.iter().any(|x| x == DEGENERATE))
        .bool(p.provenance.iter().any(|x| x == POLYGONAL));
    let mut streets: Vec<usize> = fronts.iter().map(|f| f.street).collect();
    streets.sort_unstable();
    streets.dedup();
    k.usize(fronts.len());
    for f in fronts {
        let local = streets.binary_search(&f.street).expect("listed street");
        k.point(f.a).point(f.b).usize(f.rank).usize(local).bool(f.shared).bool(f.gate);
    }
    if let Some(hit) = ENVELOPES.get(&k) {
        return Some(hit);
    }
    let memo = std::sync::Arc::new(EnvelopeMemo::default());
    ENVELOPES.put(k, memo.clone());
    Some(memo)
}
impl EnvelopeMemo {
    /// `parcel_envelope_with(..).is_some()` for the lot this memo was made for.
    pub(in crate::urban) fn has(&self, p: &Parcel, fronts: &[Front], width: f64, depth: f64, access_width: f64) -> bool {
        let key = (width.to_bits(), depth.to_bits(), access_width.to_bits());
        if let Some(&hit) = self.0.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            return hit;
        }
        let ok = has_parcel_envelope_with(p, fronts, width, depth, access_width);
        self.0.lock().unwrap_or_else(|e| e.into_inner()).insert(key, ok);
        ok
    }
}
/// Uncut reserves use the same admission search without synthetic properties.
pub(in crate::urban) fn contact_envelope(
    shape: &Shape,
    contacts: &[crate::urban::ParcelContact],
    width: f64,
    depth: f64,
    access_width: f64,
) -> Option<Shape> {
    let fronts: Vec<_> = contacts
        .iter()
        .map(|c| Front {
            a: c.a,
            b: c.b,
            street: c.street,
            rank: c.rank,
            shared: c.kind == "collective",
            gate: matches!(c.kind.as_str(), "private" | "collective"),
        })
        .collect();
    envelope(shape, &fronts, width, depth, access_width)
}

pub(super) fn clear_probe_cache() {
    ENVELOPES.clear();
}

/// Consecutive edges of one ring, with a shared world-space box. The
/// edges stay in ring order, including the edge crossing a chunk boundary.
struct BoundaryChunk<'a> {
    first: Point,
    rest: &'a [Point],
    bounds: BoundaryBox,
}

#[derive(Clone, Copy)]
struct BoundaryBox {
    low: Point,
    high: Point,
}

impl<'a> BoundaryChunk<'a> {
    fn of(shape: &'a Shape) -> Vec<Self> {
        let rings = || std::iter::once(shape.outer.as_slice()).chain(shape.holes.iter().map(Vec::as_slice));
        if !rings().flatten().all(|p| p.x.is_finite() && p.y.is_finite()) {
            return Vec::new();
        }
        let mut chunks = Vec::new();
        for ring in rings() {
            let Some(&first) = ring.first() else { continue };
            let mut previous = first;
            for rest in ring[1..].chunks(16).chain(std::iter::once(&ring[..1])) {
                let bounds = rest.iter().fold(BoundaryBox::point(previous), |bounds, &p| {
                    bounds.union(BoundaryBox::point(p))
                });
                chunks.push(Self { first: previous, rest, bounds });
                previous = rest[rest.len() - 1];
            }
        }
        chunks
    }
}

impl BoundaryBox {
    fn point(p: Point) -> Self {
        Self { low: p, high: p }
    }

    fn union(self, other: Self) -> Self {
        Self {
            low: Point { x: self.low.x.min(other.low.x), y: self.low.y.min(other.low.y) },
            high: Point { x: self.high.x.max(other.high.x), y: self.high.y.max(other.high.y) },
        }
    }

    fn outside(&self, origin: Point, axis: Point, low: f64, high: f64) -> bool {
        let (x0, x1) = if axis.x < 0.0 { (self.high.x, self.low.x) } else { (self.low.x, self.high.x) };
        let (y0, y1) = if axis.y < 0.0 { (self.high.y, self.low.y) } else { (self.low.y, self.high.y) };
        // The same monotone subtract, multiply and add as on an endpoint.
        // Finite extrema bound each descendant without a tolerance or a
        // change of frame. Nonfinite projections use the original edge test.
        let a = dot(sub(Point { x: x0, y: y0 }, origin), axis);
        let b = dot(sub(Point { x: x1, y: y1 }, origin), axis);
        a.is_finite() && b.is_finite() && (b <= low || a >= high)
    }
}

struct RectangleIndex<'a> {
    chunks: Vec<BoundaryChunk<'a>>,
    groups: Vec<BoundaryBox>,
    center: Option<PointIndex<'a>>,
}

impl<'a> RectangleIndex<'a> {
    const GROUP_SIZE: usize = 4;

    fn new(shape: &'a Shape) -> Self {
        let vertices = shape.outer.len() + shape.holes.iter().map(Vec::len).sum::<usize>();
        let center = if vertices >= 24 && !crate::urban::geometry::reference_search() {
            PointIndex::new(shape, |len| (len / 4).clamp(1, 64))
        } else {
            None
        };
        let chunks = if vertices >= 48 { BoundaryChunk::of(shape) } else { Vec::new() };
        let groups = if chunks.len() >= Self::GROUP_SIZE * 3 {
            chunks
                .chunks(Self::GROUP_SIZE)
                .map(|chunks| {
                    chunks[1..]
                        .iter()
                        .fold(chunks[0].bounds, |bounds, chunk| bounds.union(chunk.bounds))
                })
                .collect()
        } else {
            Vec::new()
        };
        Self { chunks, groups, center }
    }
}

/// Reuse immutable geometry across trials and sizes for this outline. A
/// crossing edge often rules out the next grid position as well.
struct RectangleSearch<'a> {
    shape: &'a Shape,
    index: OnceCell<RectangleIndex<'a>>,
    last_crossing: Option<(Point, Point)>,
}

impl<'a> RectangleSearch<'a> {
    fn new(shape: &'a Shape) -> Self {
        Self { shape, index: OnceCell::new(), last_crossing: None }
    }

    fn fits(&mut self, a: Point, u: Point, v: Point, width: f64, depth: f64, indexed: bool) -> bool {
        let shape = self.shape;
        let index = indexed.then(|| self.index.get_or_init(|| RectangleIndex::new(shape)));
        rect_within_chunks(shape, a, u, v, (width, depth), index, &mut self.last_crossing)
    }
}

/// Exact convex-rectangle containment, holes included: no boundary edge enters
/// the rectangle shrunk by 0.1 mm, and its centre lies inside. Liang-Barsky
/// clipping tests the edges that could cross.
pub(super) fn rect_within(
    shape: &Shape,
    a: Point,
    u: Point,
    v: Point,
    width: f64,
    depth: f64,
) -> bool {
    rect_within_chunks(shape, a, u, v, (width, depth), None, &mut None)
}

fn rect_within_chunks(
    shape: &Shape,
    a: Point,
    u: Point,
    v: Point,
    (width, depth): (f64, f64),
    index: Option<&RectangleIndex<'_>>,
    last_crossing: &mut Option<(Point, Point)>,
) -> bool {
    const EPS: f64 = 1e-4;
    let (s0, s1, t0, t1) = (EPS, width - EPS, EPS, depth - EPS);
    if s1 <= s0 || t1 <= t0 {
        return false;
    }
    let local = |p: Point| {
        let d = sub(p, a);
        (dot(d, u), dot(d, v))
    };
    let crossing = |(px, py): (f64, f64), (qx, qy): (f64, f64)| {
        if px.max(qx) <= s0 || px.min(qx) >= s1 || py.max(qy) <= t0 || py.min(qy) >= t1 {
            return false;
        }
        let (dx, dy) = (qx - px, qy - py);
        let (mut enter, mut exit) = (0.0_f64, 1.0_f64);
        for (pk, qk) in [(-dx, px - s0), (dx, s1 - px), (-dy, py - t0), (dy, t1 - py)] {
            if pk.abs() < 1e-15 {
                if qk < 0.0 {
                    return false;
                }
            } else if pk < 0.0 {
                enter = enter.max(qk / pk);
            } else {
                exit = exit.min(qk / pk);
            }
            if enter > exit {
                return false;
            }
        }
        enter <= exit
    };
    if last_crossing.is_some_and(|(p, q)| crossing(local(p), local(q))) {
        return false;
    }
    *last_crossing = None;
    let mut crosses = |first: Point, rest: &[Point], close: bool| {
        let start = local(first);
        let mut previous = start;
        let mut p = first;
        for &q in rest {
            let current = local(q);
            if crossing(previous, current) {
                *last_crossing = Some((p, q));
                return true;
            }
            previous = current;
            p = q;
        }
        if close && crossing(previous, start) {
            *last_crossing = Some((p, first));
            return true;
        }
        false
    };
    let boundary = if let Some(index) = index.filter(|i| !i.chunks.is_empty()) {
        let overlaps = |bounds: &BoundaryBox| {
            !bounds.outside(a, u, s0, s1) && !bounds.outside(a, v, t0, t1)
        };
        let mut chunk_crosses = |chunk: &BoundaryChunk<'_>| {
            overlaps(&chunk.bounds) && crosses(chunk.first, chunk.rest, false)
        };
        if index.groups.is_empty() {
            index.chunks.iter().any(chunk_crosses)
        } else {
            index
                .groups
                .iter()
                .zip(index.chunks.chunks(RectangleIndex::GROUP_SIZE))
                .any(|(bounds, chunks)| overlaps(bounds) && chunks.iter().any(&mut chunk_crosses))
        }
    } else {
        std::iter::once(&shape.outer).chain(&shape.holes).any(|ring| {
            let Some((&first, rest)) = ring.split_first() else { return false };
            crosses(first, rest, true)
        })
    };
    if boundary {
        return false;
    }
    let center = add(a, add(scale(u, width * 0.5), scale(v, depth * 0.5)));
    if let Some(index) = index.and_then(|i| i.center.as_ref()) {
        index.contains(center, || {})
    } else {
        super::super::geometry::contains(shape, center)
    }
}

/// A bounded admissibility witness, checked by exact rectangle containment
/// (including holes). Failed search is a refusal, not proof that no plan exists.
pub(super) fn envelope(
    shape: &Shape,
    fronts: &[Front],
    width: f64,
    depth: f64,
    access_width: f64,
) -> Option<Shape> {
    let contacts = contacts::boundary_contacts(shape, fronts);
    envelope_from_contacts(&mut RectangleSearch::new(shape), &contacts, width, depth, access_width)
}

fn envelope_from_contacts(
    rectangles: &mut RectangleSearch<'_>, contacts: &[Front], width: f64, depth: f64, access_width: f64,
) -> Option<Shape> {
    let mut candidates: Vec<_> = contacts
        .iter()
        .zip(contacts::support_spans(contacts))
        .map(|(f, (lo, hi))| (*f, lo, hi))
        .filter(|(f, lo, hi)| hi - lo + 1e-6 >= if f.gate { access_width } else { width })
        .collect();
    // Bound useful candidates, rather than hiding the only long frontage
    // behind twelve short curved pieces in input vertex order.
    candidates.sort_by(|a, b| {
        (b.2 - b.1)
            .total_cmp(&(a.2 - a.1))
            .then(a.0.rank.cmp(&b.0.rank))
            .then(a.0.a.x.total_cmp(&b.0.a.x))
            .then(a.0.a.y.total_cmp(&b.0.a.y))
    });
    // A single successful door trial needs no index. Complex outlines that
    // take several attempts reuse the same boundary chunks and centre index.
    let shape = rectangles.shape;
    let indexed = !crate::urban::geometry::reference_search();
    let mut attempts = 0;
    let mut fits = |a, u, v| {
        attempts += 1;
        rectangles.fits(a, u, v, width, depth, indexed && attempts > 4)
    };
    for (f, lo, hi) in candidates.into_iter().take(12) {
        let u = unit(sub(f.b, f.a));
        let v = normal(u);
        let len = hi - lo;
        // Do not search from a frontage too short for the admissible entry.
        if len + 1e-6 < if f.gate { access_width } else { width } {
            continue;
        }
        for t in [0.5, 0.25, 0.75, 0.0, 1.0] {
            let along = lo + (len - width) * t;
            for setback in [0.0, 0.5, 1.5, 3.0] {
                let a = add(add(f.a, scale(u, along)), scale(v, setback));
                if fits(a, u, v) {
                    return Some(rect(a, u, v, width, depth));
                }
            }
        }
        if f.gate {
            let (u0, u1) = bounds(shape, u);
            let (v0, v1) = bounds(shape, v);
            if u1 - u0 + 1e-6 >= width && v1 - v0 + 1e-6 >= depth {
                for along in [0.5, 0.25, 0.75, 0.0, 1.0] {
                    for across in [0.0, 0.25, 0.5, 0.75, 1.0] {
                        let a = add(
                            scale(u, u0 + (u1 - u0 - width) * along),
                            scale(v, v0 + (v1 - v0 - depth) * across),
                        );
                        if fits(a, u, v) {
                            return Some(rect(a, u, v, width, depth));
                        }
                    }
                }
            }
        }
    }
    None
}

/// Witness of a lot of odd ground: the admission rectangle at any orientation
/// (along a street contact or a long side of the lot), placed where it lies
/// closest to a contact reaching `access_width`. A wedge, an L or a slanted
/// lot that holds no street-aligned rectangle still holds a house, and the
/// polygon house of such a lot keeps this body inside it. `reach` is how far
/// the rectangle may stand from the contact (a setback, not a hole).
pub(super) fn free_envelope(
    shape: &Shape,
    fronts: &[Front],
    width: f64,
    depth: f64,
    access_width: f64,
    reach: f64,
) -> Option<Shape> {
    let contacts = contacts::boundary_contacts(shape, fronts);
    let served = served_contacts(&contacts, access_width);
    search_served::<false>(&mut RectangleSearch::new(shape), &served, width, depth, reach)
}

fn served_contacts(contacts: &[Front], access_width: f64) -> Vec<(Point, Point)> {
    contacts.iter()
        .enumerate()
        .filter(|&(i, _)| {
            let (lo, hi) = contacts::support_span(contacts, i);
            hi - lo + 1e-6 >= access_width
        })
        .map(|(_, f)| (f.a, f.b))
        .collect()
}

fn search_served<const ANY: bool>(
    rectangles: &mut RectangleSearch<'_>, served: &[(Point, Point)], width: f64, depth: f64, reach: f64,
) -> Option<Shape> {
    if served.is_empty() {
        return None;
    }
    let shape = rectangles.shape;
    let prune = !crate::urban::geometry::reference_search();
    let mut search = || grid_envelope::<ANY>(rectangles, served, width, depth, reach, prune);
    if ANY {
        search()
    } else {
        super::cadastre::memo_free_witness(shape, served, width, depth, reach, search)
    }
}

/// At a fixed orientation, a served point can be close to a rectangle only
/// along one of its four sides. Encode the possible rows for each point once
/// and unite them per column before doing any polygon containment work.
struct ContactBand {
    left: f64,
    right: f64,
    near: f64,
    across: u32,
    ends: u32,
}

impl ContactBand {
    fn columns(
        marks: &[Point], u: Point, v: Point, w: f64, d: f64,
        s_bounds: (f64, f64), t_bounds: (f64, f64), dt: f64, cutoff: f64,
    ) -> Option<Vec<Self>> {
        const DOMAIN: f64 = 1_048_576.0;
        if ![s_bounds.0, s_bounds.1, t_bounds.0, t_bounds.1, w, d, cutoff]
            .iter().all(|x| x.abs() <= DOMAIN)
            || !(w > 0.0 && d > 0.0 && cutoff >= 0.0)
            || !((dot(u, u) - 1.0).abs() <= 2.0_f64.powi(-40))
        {
            return None;
        }
        // v is the signed perpendicular to u. At world coordinates bounded
        // by 2^20, the norm error moves a projected side by < 2^-18 metres.
        // A rounded vertex, clamped segment projection and dot product each
        // use fewer than 16 operations on coordinates bounded by 8*DOMAIN:
        // the 1/64 m margin covers these errors, including grid endpoints.
        // The 9/8 multiplier bounds projection of the point-to-side distance
        // onto either nearly unit axis. Uncertain candidates use the full test.
        let near = cutoff * 1.125 + 1.0 / 64.0;
        let mut rows = [0.0; 32];
        let mut n = 0;
        let mut t = t_bounds.0;
        while t <= t_bounds.1 - d + 1e-9 {
            if n == rows.len() { return None; }
            rows[n] = t;
            n += 1;
            t += dt;
        }
        let rows = &rows[..n];
        let bits = |lo: f64, hi: f64| {
            let a = rows.partition_point(|&t| t < lo);
            let b = rows.partition_point(|&t| t <= hi);
            ((1_u64 << b) - (1_u64 << a)) as u32
        };
        let mut bands = Vec::with_capacity(marks.len());
        for &m in marks {
            if !(m.x.abs() <= DOMAIN && m.y.abs() <= DOMAIN) { return None; }
            let (s, t) = (dot(m, u), dot(m, v));
            let across = bits(t - d - near, t + near);
            if across != 0 {
                bands.push(Self {
                    left: s - w, right: s, near, across,
                    ends: bits(t - d - near, t - d + near) | bits(t - near, t + near),
                });
            }
        }
        Some(bands)
    }

    fn rows(&self, s: f64) -> u32 {
        if s < self.left - self.near || s > self.right + self.near { 0 }
        else if s <= self.left + self.near || s >= self.right - self.near { self.across }
        else { self.ends }
    }
}

/// The same two-tier minimum as the scalar scan. The squared minimum only
/// decreases, so an offset outside the current cut cannot re-enter the final
/// cut. Keep the candidate offsets and reuse them for the exact norms.
fn reach_gap(marks: &[Point], corners: &[Point; 4], candidates: &mut Vec<(f64, Point)>) -> f64 {
    let edges: [(Point, Point, f64); 4] = std::array::from_fn(|i| {
        let start = corners[i];
        let delta = sub(corners[(i + 1) % 4], start);
        (start, delta, dot(delta, delta).max(1e-12))
    });
    let cut = |least: f64| least * (1.0 + 1e-9) + 1e-300;
    candidates.clear();
    let mut least = f64::INFINITY;
    for &mark in marks {
        for &(start, delta, denominator) in &edges {
            let t = (dot(sub(mark, start), delta) / denominator).clamp(0.0, 1.0);
            let offset = sub(mark, add(start, scale(delta, t)));
            if offset.x == 0.0 && offset.y == 0.0 {
                return 0.0;
            }
            let squared = offset.x * offset.x + offset.y * offset.y;
            least = least.min(squared);
            if squared <= cut(least) {
                candidates.push((squared, offset));
            }
        }
    }
    let threshold = cut(least);
    candidates.iter().filter(|&&(squared, _)| squared <= threshold)
        .map(|&(_, offset)| length(offset)).fold(f64::INFINITY, f64::min)
}

fn grid_envelope<const ANY: bool>(
    rectangles: &mut RectangleSearch<'_>, served: &[(Point, Point)], width: f64, depth: f64, reach: f64, prune: bool,
) -> Option<Shape> {
    // Sample points of the served contacts, every 0.5 m (at most 48 in all).
    let mut marks: Vec<Point> = Vec::new();
    for &(a, b) in served {
        let n = ((length(sub(b, a)) / 0.5).ceil() as usize).clamp(1, 48);
        marks.extend((0..=n).map(|k| add(a, scale(sub(b, a), k as f64 / n as f64))));
    }
    if marks.len() > 96 {
        let step = marks.len().div_ceil(96);
        marks = marks.into_iter().step_by(step).collect();
    }
    let mut dirs: Vec<(f64, Point)> = served
        .iter()
        .map(|&(a, b)| (length(sub(b, a)), unit(sub(b, a))))
        .collect();
    let shape = rectangles.shape;
    let ring = &shape.outer;
    dirs.extend(
        ring.iter()
            .zip(ring.iter().cycle().skip(1))
            .take(ring.len())
            .map(|(&p, &q)| (length(sub(q, p)), unit(sub(q, p))))
            .filter(|(l, _)| *l >= 2.0),
    );
    dirs.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut axes: Vec<Point> = Vec::new();
    for (_, d) in dirs {
        if axes.len() >= 10 {
            break;
        }
        if axes.iter().all(|a| dot(*a, d).abs() < 0.9994) {
            axes.push(d);
        }
    }
    let index = rectangles.index.get_or_init(|| RectangleIndex::new(shape));
    let last_crossing = &mut rectangles.last_crossing;
    let mut gap_candidates = Vec::new();
    let mut best: Option<(f64, [Point; 4])> = None;
    let mut swapped = false;
    let dimensions = [(width, depth), (depth, width)];
    let dimensions = if width.to_bits() == depth.to_bits() { &dimensions[..1] } else { &dimensions[..] };
    for u in axes {
        let v0 = normal(u);
        let transverse = [1.0, -1.0].map(|sign| {
            let v = scale(v0, sign);
            (v, bounds(shape, v))
        });
        let (s0, s1) = bounds(shape, u);
        for &(w, d) in dimensions {
            let turned = w != width;
            for (v, (t0, t1)) in transverse {
                if s1 - s0 + 1e-6 < w || t1 - t0 + 1e-6 < d {
                    continue;
                }
                let (ds, dt) = (
                    ((s1 - s0 - w) / 24.0).max(0.4),
                    ((t1 - t0 - d) / 24.0).max(0.4),
                );
                let cutoff = best.as_ref().map_or(reach, |(g, _)| *g);
                let bands = if prune && s1 - s0 - w >= ds * 3.0 && t1 - t0 - d >= dt * 3.0 {
                    ContactBand::columns(&marks, u, v, w, d, (s0,s1), (t0,t1), dt, cutoff)
                } else { None };
                let mut s = s0;
                while s <= s1 - w + 1e-9 {
                    let column = scale(u, s);
                    let mut rows = bands.as_ref().map_or(u32::MAX, |bands| {
                        bands.iter().fold(0, |mask, b| mask | b.rows(s))
                    });
                    let mut t = t0;
                    while rows != 0 && t <= t1 - d + 1e-9 {
                        let a = add(column, scale(v, t));
                        if rows & 1 != 0
                            && rect_within_chunks(shape, a, u, v, (w, d), Some(index), last_crossing)
                        {
                            let c = corners(a, u, v, w, d);
                            let g = reach_gap(&marks, &c, &mut gap_candidates);
                            if g <= reach && best.as_ref().is_none_or(|(b, _)| g < *b - 1e-9) {
                                // No nonnegative gap can beat this witness under
                                // the original strict improvement rule.
                                if prune && (ANY || g <= 1e-9) {
                                    let mut c = c;
                                    if turned { c.rotate_left(1); }
                                    return Some(Shape { outer: Vec::from(c), holes: vec![] });
                                }
                                best = Some((g, c));
                                swapped = turned;
                            }
                        }
                        if bands.is_some() { rows >>= 1; }
                        t += dt;
                    }
                    s += ds;
                }
            }
        }
    }
    // The stored witness always reads width x depth from its first corner.
    best.map(|(_, mut c)| {
        if swapped {
            c.rotate_left(1);
        }
        Shape { outer: Vec::from(c), holes: vec![] }
    })
}

pub(super) fn rect(a: Point, u: Point, v: Point, width: f64, depth: f64) -> Shape {
    Shape { outer: Vec::from(corners(a, u, v, width, depth)), holes: vec![] }
}

fn corners(a: Point, u: Point, v: Point, width: f64, depth: f64) -> [Point; 4] {
    [
            a,
            add(a, scale(u, width)),
            add(add(a, scale(u, width)), scale(v, depth)),
            add(a, scale(v, depth)),
    ]
}

#[cfg(test)]
mod rectangle_tests {
    use super::*;
    use crate::urban::geometry::{contains, rectangle};

    #[test]
    fn shared_contacts_keep_the_anchored_or_degenerate_witness() {
        let point = |x, y| Point { x, y };
        let mut shape = Shape { outer: vec![point(0.0, 0.0), point(13.5, 0.0), point(12.0, 3.8),
            point(9.0, 8.0), point(3.0, 9.0), point(0.0, 7.0)], holes: vec![] };
        shape.holes.push(rectangle(3.5, 3.3, 5.4, 5.1).outer);
        let fronts = [Front { a: point(0.0, 0.0), b: point(13.5, 0.0), rank: 2, street: 0,
            shared: false, gate: true }];
        let mut parcel = super::super::identity::parcel(shape.clone(), 0, point(1.0, 0.0), &fronts, "plot");
        for provenance in [POLYGONAL, DEGENERATE, "ordinary"] {
            parcel.provenance = vec![provenance.into()];
            for (w, d, access) in [(3.0, 3.0, 0.8), (6.5, 4.5, 3.0), (7.0, 11.0, 0.8), (2.5, 6.5, 16.0)] {
                let expected = envelope(&shape, &fronts, w, d, access).or_else(|| {
                    let scales = match provenance { POLYGONAL => &[1.0][..], DEGENERATE => &DEGENERATE_SCALES[..], _ => &[] };
                    scales.iter().find_map(|&s| free_envelope(&shape, &fronts, w * s, d * s, access, POLYGONAL_REACH))
                });
                let expected_bits = serde_json::to_vec(&expected).unwrap();
                assert_eq!(serde_json::to_vec(&parcel_envelope_with(&parcel, &fronts, w, d, access)).unwrap(), expected_bits);
                assert_eq!(has_parcel_envelope_with(&parcel, &fronts, w, d, access), expected.is_some());
            }
        }
    }

    #[test]
    fn retained_contact_offsets_match_two_pass_gap_bits() {
        let mut scratch = Vec::new();
        for factor in [1e-159, 1.0, 1e100, 1e155] {
            let p = |x, y| Point { x: x * factor, y: y * factor };
            let corners = [p(-2.0, 1.0), p(4.0, 2.0), p(3.0, 8.0), p(-3.0, 7.0)];
            let finite = [p(2.0, 1.1), p(5.0, 2.0), p(0.5, 5.0), p(0.4, 4.7), p(-20.0, -20.0),
                p(3.0, 8.0 + 1e-7)];
            let exact = [corners[2], corners[0]];
            let invalid = [Point { x: f64::NAN, y: 0.0 }, Point { x: f64::INFINITY, y: 1.0 }];
            for marks in [&finite[..], &exact[..], &invalid[..], &[][..]] {
                let squared = |m: Point, k: usize| {
                    let (a, b) = (corners[k], corners[(k + 1) % 4]);
                    let d = sub(b, a);
                    let o = sub(m, add(a, scale(d, (dot(sub(m, a), d) / dot(d, d).max(1e-12)).clamp(0.0, 1.0))));
                    o.x * o.x + o.y * o.y
                };
                let pairs = || marks.iter().flat_map(|&m| (0..4).map(move |k| (m, k)));
                let min = pairs().map(|(m, k)| squared(m, k)).fold(f64::INFINITY, f64::min);
                let cut = min * (1.0 + 1e-9) + 1e-300;
                let expected = pairs().filter(|&(m, k)| squared(m, k) <= cut)
                    .map(|(m, k)| super::super::cut_geometry::distance(m, corners[k], corners[(k + 1) % 4]))
                    .fold(f64::INFINITY, f64::min);
                assert_eq!(reach_gap(marks, &corners, &mut scratch).to_bits(), expected.to_bits());
            }
        }
    }

    #[test]
    fn contact_bands_keep_the_exhaustive_winner() {
        for offset in [0.0, -3000.0, 1_048_000.0, 2_000_000.0] {
            let p = |x, y| Point { x: offset + x, y: offset + y };
            let shape = Shape {
                outer: vec![p(0.0, 7.5), p(37.0, 1.0), p(43.0, 25.0),
                            p(18.0, 25.0), p(15.0, 33.0), p(-2.0, 28.0)],
                holes: vec![vec![p(20.0, 10.0), p(26.0, 10.3), p(22.0, 17.0)]],
            };
            for served in [
                vec![(shape.outer[0], shape.outer[1])],
                vec![(p(-9.0, 4.1), p(-1.0, 8.0)), (p(17.0, 28.0), p(15.0, 32.9))],
                vec![(p(-25.0, -25.0), p(-24.0, -24.0))],
            ] {
                let mut pruned_search = RectangleSearch::new(&shape);
                let mut existence_search = RectangleSearch::new(&shape);
                for (w, d, reach) in [(6.0, 3.0, 0.0), (5.1, 6.4, 3.0), (9.0, 4.0, 0.5)] {
                    let exhaustive = grid_envelope::<false>(&mut RectangleSearch::new(&shape), &served, w, d, reach, false);
                    let pruned = grid_envelope::<false>(&mut pruned_search, &served, w, d, reach, true);
                    let bits = |s: Shape| s.outer.into_iter()
                        .map(|p| (p.x.to_bits(), p.y.to_bits())).collect::<Vec<_>>();
                    let expected = exhaustive.map(bits);
                    assert_eq!(pruned.map(bits), expected);
                    assert_eq!(grid_envelope::<true>(&mut existence_search, &served, w, d, reach, true).is_some(),
                               expected.is_some());
                }
            }
        }
    }
    #[test]
    fn indexed_rectangles_match_the_direct_predicate() {
        let mut shape: Shape = serde_json::from_str(include_str!("../fixtures/foundation-medina-block27.json")).unwrap();
        let (x0, y0, x1, y1) = crate::urban::geometry::bbox(&shape);
        shape.holes.push(crate::urban::geometry::rectangle(
            x0 + (x1 - x0) * 0.25, y0 + (y1 - y0) * 0.25,
            x0 + (x1 - x0) * 0.5, y0 + (y1 - y0) * 0.5,
        ).outer);
        let mut index = RectangleIndex::new(&shape);
        index.center = PointIndex::new(&shape, |len| (len / 4).clamp(1, 64));
        assert!(index.groups.len() >= 3);
        assert!(index.center.is_some());
        let mut last_crossing = None;
        for u in [Point { x: 1.0, y: 0.0 }, Point { x: 0.6, y: 0.8 }, Point { x: -0.8, y: 0.6 }] {
            for v in [normal(u), scale(normal(u), -1.0)] {
                for i in 0..=20 {
                    for j in 0..=20 {
                        let a = Point { x: x0 + (x1 - x0) * i as f64 / 20.0, y: y0 + (y1 - y0) * j as f64 / 20.0 };
                        for (width, depth) in [(4.0, 1.0), (4.0, 6.0), (18.0, 22.0)] {
                            assert_eq!(
                                rect_within_chunks(&shape, a, u, v, (width, depth), Some(&index), &mut last_crossing),
                                rect_within(&shape, a, u, v, width, depth),
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn indexed_centers_keep_separate_holes_and_exact_boundaries() {
        let mut shape = rectangle(-0.0, -0.0, 100.0, 100.0);
        shape.holes = vec![
            rectangle(10.0, 10.0, 50.0, 50.0).outer,
            rectangle(30.0, 30.0, 70.0, 70.0).outer,
            rectangle(15.0, 15.0, 25.0, 25.0).outer,
        ];
        shape.holes[1].reverse();
        shape.outer.insert(1, shape.outer[0]);
        let index = PointIndex::new(&shape, |_| 8).unwrap();
        for &x in &[-0.0_f64, 0.0, 10.0, 15.0, 20.0, 25.0, 30.0, 32.0, 50.0, 70.0, 99.0, 100.0] {
            for &y in &[0.0_f64, 10.0, 15.0, 20.0, 25.0, 30.0, 32.0, 50.0, 70.0, 100.0] {
                for x in [x.next_down(), x, x.next_up()] {
                    for y in [y.next_down(), y, y.next_up()] {
                        let p = Point { x, y };
                        assert_eq!(index.contains(p, || {}), contains(&shape, p), "{p:?}");
                    }
                }
            }
        }
        for p in [Point { x: f64::NEG_INFINITY, y: 10.0 }, Point { x: 45.0, y: f64::NAN }] {
            assert_eq!(index.contains(p, || {}), contains(&shape, p));
        }

        let beyond_bounds = Point { x: 9e307, y: 0.0 };
        let overflowing_ray = Shape {
            outer: vec![
                Point { x: -8e307, y: -4.0 },
                Point { x: 8e307, y: 4.0 },
                Point { x: 8e307, y: -4.0 },
            ],
            holes: vec![],
        };
        // The scalar crossing expression can overflow even with finite input.
        assert!(contains(&overflowing_ray, beyond_bounds));
        assert!(PointIndex::new(&overflowing_ray, |_| 4).unwrap().contains(beyond_bounds, || {}));

        shape.holes.push(vec![Point { x: 25.0, y: 10.0 }; 3]);
        assert!(PointIndex::new(&shape, |_| 8).is_none());
        shape.holes.last_mut().unwrap()[0].y = f64::NAN;
        assert!(PointIndex::new(&shape, |_| 8).is_none());
    }
}
