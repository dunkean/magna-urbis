//! Local terrain routing for urban streets. Cultural fields suggest routes; this
//! module enforces water obstacles and longitudinal grades on the physical surface.
//! The anisotropic path cost follows the approach of Galin et al. (2010), without
//! changing the terrain or creating bridges. Existing regional crossings are owned
//! by the regional road network and are not passed through this dry-land router.
mod bank_barrier;

use super::{Point, Shape, Surface, geometry as g};
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

/// Route queries since the start: lattice searches run, searches put off as fruitless, put-off
/// searches run after all, and repeated queries answered from memory (`URBAN_PROFILE`).
static TALLY: [AtomicUsize; 4] = [const { AtomicUsize::new(0) }; 4];
const SEARCHED: usize = 0;
const PUT_OFF: usize = 1;
const RERUN: usize = 2;
const REPEATED: usize = 3;
pub(super) fn tally(label: &str) {
    if std::env::var_os("URBAN_PROFILE").is_some() {
        let [searched, put_off, rerun, repeated] = [SEARCHED, PUT_OFF, RERUN, REPEATED].map(|i| TALLY[i].load(Relaxed));
        eprintln!("  routes up to {label}: {searched} searched, {put_off} put off, {rerun} run after all, {repeated} repeated");
    }
}

const DIRS: [(isize, isize); 16] = [
    (1, 0),
    (2, 1),
    (1, 1),
    (1, 2),
    (0, 1),
    (-1, 2),
    (-1, 1),
    (-2, 1),
    (-1, 0),
    (-2, -1),
    (-1, -1),
    (-1, -2),
    (0, -1),
    (1, -2),
    (1, -1),
    (2, -1),
];
const HEADINGS: usize = DIRS.len();
const HALF_HEADINGS: usize = HEADINGS / 2;
const NONE: usize = usize::MAX;
/// Route cost of one switchback hairpin, in metres of ordinary road.
const HAIRPIN: f64 = 45.0;

#[inline]
fn grade_slot<const COMPACT: bool>(cell: usize, next: usize, dir: usize) -> usize {
    if COMPACT {
        let owner = if dir < HALF_HEADINGS { cell } else { next };
        owner * HALF_HEADINGS + dir % HALF_HEADINGS
    } else {
        cell * HEADINGS + dir
    }
}

pub(super) struct Profile(Option<std::time::Instant>, &'static str);
impl Profile {
    pub(super) fn new(label: &'static str) -> Self {
        let enabled = std::env::var_os("URBAN_PROFILE").is_some();
        #[cfg(test)]
        let enabled = enabled || bridge_timing::active();
        Self(enabled.then(std::time::Instant::now), label)
    }
}
impl Drop for Profile {
    fn drop(&mut self) {
        if let Some(start) = self.0 {
            let elapsed = start.elapsed();
            #[cfg(test)]
            bridge_timing::add(elapsed);
            if std::env::var_os("URBAN_PROFILE").is_some() {
                eprintln!("  {}: {:.3}s", self.1, elapsed.as_secs_f64());
            }
        }
    }
}

#[cfg(test)]
pub(super) mod bridge_timing {
    use std::{cell::Cell, time::Duration};
    thread_local! { static TIME: Cell<Option<(Duration, usize)>> = const { Cell::new(None) }; }
    pub(super) fn active() -> bool { TIME.with(|t| t.get().is_some()) }
    pub(super) fn add(elapsed: Duration) {
        TIME.with(|t| { if let Some((total, calls)) = t.get() { t.set(Some((total + elapsed, calls + 1))); } });
    }
    pub(in crate::urban) fn measure<R>(f: impl FnOnce() -> R) -> (R, Duration, usize) {
        TIME.with(|t| t.set(Some((Duration::ZERO, 0))));
        let result = f();
        let (elapsed, calls) = TIME.with(|t| t.take().unwrap());
        (result, elapsed, calls)
    }
}

fn distance(a: Point, b: Point) -> f64 {
    (b.x - a.x).hypot(b.y - a.y)
}

fn lerp(a: Point, b: Point, t: f64) -> Point {
    Point {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
    }
}

fn valid_surface(surface: Surface<'_>) -> bool {
    surface.n > 0
        && surface.width.is_finite()
        && surface.width > 0.0
        && surface.height_resolution() >= 2
        && surface.height_resolution().checked_mul(surface.height_resolution()) == Some(surface.height.len())
        && surface.water.len() == surface.n * surface.n
}

fn on_map(surface: Surface<'_>, p: Point) -> bool {
    p.x.is_finite()
        && p.y.is_finite()
        && p.x >= 0.0
        && p.y >= 0.0
        && p.x < surface.width
        && p.y < surface.width
}

/// Visit intervals bounded by both water-cell edges and height interpolation
/// knots. On each interval bilinear height restricted to a line is a quadratic.
/// Its greatest absolute derivative is at one of the interval's endpoints; three
/// height samples therefore give the exact grade, including a hidden crest.
fn inspect_segment(surface: Surface<'_>, a: Point, b: Point, dry: bool) -> Option<f64> {
    inspect_until(surface, a, b, dry, f64::INFINITY)
}

/// Above the caller's limit neither the exact peak nor later wet intervals can
/// make the segment acceptable. Below it the samples and their order are unchanged.
fn inspect_until(surface: Surface<'_>, a: Point, b: Point, dry: bool, limit: f64) -> Option<f64> {
    if !valid_surface(surface) {
        return None;
    }
    let half = surface.width / surface.height_resolution() as f64 * 0.5;
    inspect_samples(surface, a, b, dry, limit, half, |point, _| surface.height_at(point))
}

#[derive(Clone, Copy)]
enum EdgeSample {
    Start,
    Interior,
    End,
}

/// The surface has already been validated, and `half` is its half-cell width.
fn inspect_samples(
    surface: Surface<'_>, a: Point, b: Point, dry: bool, limit: f64, half: f64,
    height_at: impl FnMut(Point, EdgeSample) -> f64,
) -> Option<f64> {
    inspect_steps::<true>(surface, a, b, dry, limit, half, height_at)
}

fn inspect_steps<const CHECK_HEIGHT: bool>(
    surface: Surface<'_>, a: Point, b: Point, dry: bool, limit: f64, half: f64,
    mut height_at: impl FnMut(Point, EdgeSample) -> f64,
) -> Option<f64> {
    if !on_map(surface, a) || !on_map(surface, b) {
        return None;
    }
    if dry && surface.geometry.is_some_and(|g| !g.segment_dry(a, b)) {
        return None;
    }
    let distance = distance(a, b);
    if distance < 1e-8 {
        return (!dry || !surface.wet(a)).then_some(0.0);
    }
    let crossing = |origin: f64, delta: f64| {
        if delta.abs() < 1e-12 {
            return (f64::INFINITY, f64::INFINITY);
        }
        let k = if delta > 0.0 {
            (origin / half).floor() + 1.0
        } else {
            (origin / half).ceil() - 1.0
        };
        ((k * half - origin) / delta, half / delta.abs())
    };
    let (mut tx, sx) = crossing(a.x, b.x - a.x);
    let (mut ty, sy) = crossing(a.y, b.y - a.y);
    let mut t0 = 0.0;
    let mut h0 = if CHECK_HEIGHT { height_at(a, EdgeSample::Start) } else { 0.0 };
    let mut steepest = 0.0_f64;
    while t0 < 1.0 {
        let t1 = tx.min(ty).min(1.0);
        let mid = lerp(a, b, (t0 + t1) * 0.5);
        if dry && surface.wet(mid) {
            return None;
        }
        if CHECK_HEIGHT {
            let point = lerp(a, b, t1);
            let sample = if t1 == 1.0 && point.x.to_bits() == b.x.to_bits() && point.y.to_bits() == b.y.to_bits() {
                EdgeSample::End
            } else {
                EdgeSample::Interior
            };
            let h1 = height_at(point, sample);
            let hm = height_at(mid, EdgeSample::Interior);
            let run = (t1 - t0) * distance;
            if run > 1e-8 {
                let entry = (4.0 * hm - 3.0 * h0 - h1) / run;
                let exit = (3.0 * h1 + h0 - 4.0 * hm) / run;
                steepest = steepest.max(entry.abs()).max(exit.abs());
                if steepest > limit {
                    return None;
                }
            }
            if !h0.is_finite() || !h1.is_finite() || !hm.is_finite() {
                return None;
            }
            h0 = h1;
        }
        if tx <= t1 + 1e-12 {
            tx += sx;
        }
        if ty <= t1 + 1e-12 {
            ty += sy;
        }
        t0 = t1;
    }
    Some(steepest)
}

/// Greatest rise/run on the physical bilinear surface, not an endpoint average.
pub(super) fn segment_grade(surface: Surface<'_>, a: Point, b: Point) -> f64 {
    inspect_segment(surface, a, b, false).unwrap_or(f64::INFINITY)
}

/// Dry interiors and a hard longitudinal grade limit. Boundary endpoints may
/// touch a wet raster cell, but no positive-length interval may run inside it.
pub(super) fn segment_clear(surface: Surface<'_>, a: Point, b: Point, max_grade: f64) -> bool {
    let limit = max_grade + 1e-8;
    if limit == f64::INFINITY
        && let super::HeightInterpolation::PreparedBSpline(spline) = surface.interpolation
        && std::ptr::eq(spline.height(), surface.height)
        && spline.floor().is_finite()
        && (1.0..=1e7).contains(&surface.width)
        && valid_surface(surface)
    {
        let side = surface.height_resolution();
        if side <= 8192 {
            // The prepared field owns validated finite f32 controls. In this
            // world range the cubic weights and shoreline arithmetic on
            // those controls stay finite in f64. An infinite limit then
            // only tests water, on exactly the same half-cell walk. `wet`
            // still reads physical heights when its own shoreline test does.
            let half = surface.width / side as f64 * 0.5;
            return inspect_steps::<false>(surface, a, b, true, limit, half, |_, _| 0.0).is_some();
        }
    }
    inspect_until(surface, a, b, true, limit).is_some_and(|g| g <= limit)
}

/// Dry and within the grade limit all along. A hairpin bend is a levelled platform: it is held to the ground it can be
/// built on instead.
pub(super) fn path_clear(surface: Surface<'_>, path: &[Point], max_grade: f64) -> bool {
    use crate::hairpins;
    if path.len() < 2 {
        return false;
    }
    let mut bends: Option<Vec<bool>> = None;
    path.windows(2).enumerate().all(|(k, w)| {
        let Some(grade) = inspect_segment(surface, w[0], w[1], true) else {
            return false;
        };
        grade <= max_grade + 1e-8 || grade <= hairpins::PLATFORM && bends.get_or_insert_with(|| hairpins::bends(path))[k]
    })
}

/// Wet intervals, including water between two dry vertices. Keep the exact
/// raster-cell boundaries; vector channels are sampled then bisected.
pub(super) fn water_intervals(surface: Surface<'_>, a: Point, b: Point) -> Vec<(f64, f64)> {
    if segment_clear(surface, a, b, f64::INFINITY) { return vec![]; }
    let len = distance(a, b);
    if len < 1e-8 { return vec![]; }
    let mut cuts = vec![0.0, 1.0];
    let cell = surface.width / surface.n as f64;
    for (start, delta) in [(a.x, b.x - a.x), (a.y, b.y - a.y)] {
        if delta.abs() < 1e-9 { continue; }
        let lo = start.min(start + delta); let hi = start.max(start + delta);
        for k in (lo / cell).floor() as i64 + 1..=(hi / cell).floor() as i64 {
            let t = (k as f64 * cell - start) / delta;
            if t > 0.0 && t < 1.0 { cuts.push(t); }
        }
    }
    if surface.geometry.is_some() {
        let steps = (len / (cell * 0.1).clamp(0.25, 0.5)).ceil() as usize;
        let mut last = surface.wet(a);
        for k in 1..=steps {
            let t = k as f64 / steps as f64;
            let wet = surface.wet(lerp(a, b, t));
            if wet != last {
                let (mut lo, mut hi) = ((k - 1) as f64 / steps as f64, t);
                for _ in 0..16 { let m = (lo + hi) * 0.5;
                    if surface.wet(lerp(a, b, m)) == last { lo = m; } else { hi = m; }
                }
                cuts.push((lo + hi) * 0.5);
            }
            last = wet;
        }
    }
    cuts.sort_by(f64::total_cmp); cuts.dedup_by(|a, b| (*a - *b).abs() < 1e-10);
    let mut runs: Vec<(f64, f64)> = vec![];
    for w in cuts.windows(2) {
        if surface.wet(lerp(a, b, (w[0] + w[1]) * 0.5)) {
            if let Some(last) = runs.last_mut().filter(|last| (last.1 - w[0]).abs() < 1e-9) { last.1 = w[1]; }
            else { runs.push((w[0], w[1])); }
        }
    }
    runs
}

/// Closed polygon membership lets existing road ends lie exactly on a town edge.
/// Intervals between crossings also catch thin holes and non-convex indentations.
/// The ring edges are binned once per shape; every test visits nearby edges only.
struct InsideIndex<'s> {
    shape: &'s Shape,
    /// Outer-ring edges, then each hole's, in ring order.
    edges: Vec<(Point, Point)>,
    x0: f64,
    y0: f64,
    cell: f64,
    n: usize,
    cells: Vec<Vec<u32>>,
    /// Per-ring parity indexes (outer first, then holes), exact like `g::contains`.
    rings: Vec<g::ContainmentIndex>,
}
impl<'s> InsideIndex<'s> {
    const PAD: f64 = 1e-3;
    fn new(shape: &'s Shape) -> Self {
        let mut edges = vec![];
        for ring in std::iter::once(&shape.outer).chain(shape.holes.iter()) {
            edges.extend(
                ring.iter()
                    .zip(ring.iter().cycle().skip(1))
                    .take(ring.len())
                    .map(|(&a, &b)| (a, b)),
            );
        }
        let (mut x0, mut y0, mut x1, mut y1) =
            (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for &(a, b) in &edges {
            x0 = x0.min(a.x.min(b.x));
            y0 = y0.min(a.y.min(b.y));
            x1 = x1.max(a.x.max(b.x));
            y1 = y1.max(a.y.max(b.y));
        }
        if edges.is_empty() {
            (x0, y0, x1, y1) = (0.0, 0.0, 0.0, 0.0);
        }
        let n = ((edges.len() as f64).sqrt() as usize).clamp(1, 48);
        let (x0, y0) = (x0 - Self::PAD, y0 - Self::PAD);
        let cell = ((x1 + Self::PAD - x0).max(y1 + Self::PAD - y0) / n as f64).max(1e-6);
        let mut me = Self {
            shape,
            edges,
            x0,
            y0,
            cell,
            n,
            cells: vec![vec![]; n * n],
            rings: std::iter::once(&shape.outer)
                .chain(shape.holes.iter())
                .map(|r| {
                    g::ContainmentIndex::new(&Shape {
                        outer: r.clone(),
                        holes: vec![],
                    })
                })
                .collect(),
        };
        for i in 0..me.edges.len() {
            let (a, b) = me.edges[i];
            let (cx0, cx1, cy0, cy1) = me.range(a, b);
            for cy in cy0..=cy1 {
                for cx in cx0..=cx1 {
                    me.cells[cy * n + cx].push(i as u32);
                }
            }
        }
        me
    }
    fn range(&self, a: Point, b: Point) -> (usize, usize, usize, usize) {
        let c = |v: f64, o: f64| (((v - o) / self.cell).floor().max(0.0) as usize).min(self.n - 1);
        (
            c(a.x.min(b.x) - Self::PAD, self.x0),
            c(a.x.max(b.x) + Self::PAD, self.x0),
            c(a.y.min(b.y) - Self::PAD, self.y0),
            c(a.y.max(b.y) + Self::PAD, self.y0),
        )
    }
    fn near(&self, a: Point, b: Point, out: &mut Vec<u32>) {
        out.clear();
        let (cx0, cx1, cy0, cy1) = self.range(a, b);
        for cy in cy0..=cy1 {
            for cx in cx0..=cx1 {
                out.extend_from_slice(&self.cells[cy * self.n + cx]);
            }
        }
        out.sort_unstable();
        out.dedup();
    }
    fn strictly(&self, p: Point) -> bool {
        self.rings[0].contains(p) && !self.rings[1..].iter().any(|h| h.contains(p))
    }
    fn contains(&self, p: Point, scratch: &mut Vec<u32>) -> bool {
        if self.strictly(p) {
            return true;
        }
        self.near(p, p, scratch);
        scratch.iter().any(|&i| {
            let (a, b) = self.edges[i as usize];
            g::distance(p, a, b).0 < 1e-6
        })
    }
    fn inside(&self, a: Point, b: Point) -> bool {
        let mut scratch = vec![];
        if !self.contains(a, &mut scratch) || !self.contains(b, &mut scratch) {
            return false;
        }
        let mut cuts = vec![0.0, 1.0];
        self.near(a, b, &mut scratch);
        for &i in &scratch {
            let (c, d) = self.edges[i as usize];
            if let Some((t, _)) = g::segment_hit(a, b, c, d) {
                cuts.push(t.clamp(0.0, 1.0));
            }
        }
        cuts.sort_by(f64::total_cmp);
        let mut scratch = scratch;
        cuts.windows(2)
            .all(|t| self.contains(lerp(a, b, (t[0] + t[1]) * 0.5), &mut scratch))
    }
}
#[cfg(test)]
fn inside(shape: &Shape, a: Point, b: Point) -> bool {
    InsideIndex::new(shape).inside(a, b)
}

/// Best arrival at a state (cell and incoming heading) in the search of `epoch`.
#[derive(Clone, Copy)]
struct Slot {
    cost: f64,
    /// The state arrived from, `ROOT` at an origin.
    parent: u32,
    /// Single-use indexed searches store the queue position here instead.
    epoch: u32,
}
const ROOT: u32 = u32::MAX;

#[derive(Clone, Copy)]
struct Entry {
    estimate: f64,
    cost: f64,
    state: usize,
}

#[derive(Clone, Copy)]
struct ExpandedArrival {
    cost: f64,
    heading: usize,
}

struct LatticeHeights {
    half: f64,
    values: Vec<f64>,
}
impl PartialEq for Entry {
    fn eq(&self, rhs: &Self) -> bool {
        self.estimate == rhs.estimate && self.state == rhs.state
    }
}
impl Eq for Entry {}
impl PartialOrd for Entry {
    fn partial_cmp(&self, rhs: &Self) -> Option<Ordering> {
        Some(self.cmp(rhs))
    }
}
impl Ord for Entry {
    fn cmp(&self, rhs: &Self) -> Ordering {
        rhs.estimate
            .total_cmp(&self.estimate)
            .then_with(|| rhs.state.cmp(&self.state))
    }
}

// Zero is unseen, QUEUE_POPPED is seen but absent, and any other mark
// is a one-based heap position. The lattice has fewer than u32::MAX states.
const QUEUE_POPPED: u32 = u32::MAX;
const HEAP_ARITY: usize = 4;
const MIN_INDEXED_CELLS: usize = 65_536;
const MIN_BRIDGE_HEIGHT_CELLS: usize = 512;

/// What is left of the way from each cell to the end of a search, turns not counted: the exact
/// cost of the cheapest chain of lattice edges. It never exceeds the cost of a route with its
/// bends, and unlike the straight distance it knows the slopes and the water, so the search over
/// the sixteen headings goes to its end instead of trying the whole lattice. It grows from the
/// end towards the start, only as far as the search asks (reverse resumable A*).
struct Remaining {
    cost: Vec<f64>,
    settled: Vec<bool>,
    queue: BinaryHeap<Entry>,
}

/// What both directions of one search share: its grade limit, its corridor with the edges already
/// tested against it (1 inside, 2 outside), and the steps of the lattice.
struct Lattice<'s, 'p> {
    max_grade: f64,
    shape: Option<&'s InsideIndex<'p>>,
    inside: Vec<u8>,
    lengths: [f64; HEADINGS],
    offsets: [isize; HEADINGS],
    x_moves: Vec<u16>,
    y_moves: Vec<u16>,
}

#[derive(Default)]
struct IndexedHeap {
    entries: Vec<Entry>,
    decreases: u64,
}

impl IndexedHeap {
    fn place(&mut self, slots: &mut [Slot], at: usize, entry: Entry) {
        self.entries[at] = entry;
        slots[entry.state].epoch = (at + 1) as u32;
    }

    fn push(&mut self, slots: &mut [Slot], mut entry: Entry) {
        let mark = slots[entry.state].epoch;
        let mut at = if mark == 0 || mark == QUEUE_POPPED {
            let at = self.entries.len();
            self.entries.push(entry);
            at
        } else {
            self.decreases += 1;
            let at = mark as usize - 1;
            debug_assert_eq!(self.entries[at].state, entry.state);
            // The new cost is strictly smaller, but the way left may have been settled since the
            // old entry. The lower of the two estimates stays a lower bound, and the search
            // completes it when the entry comes out.
            entry.estimate = entry.estimate.min(self.entries[at].estimate);
            debug_assert!(entry >= self.entries[at]);
            at
        };
        while at > 0 {
            let parent = (at - 1) / HEAP_ARITY;
            let above = self.entries[parent];
            if entry <= above {
                break;
            }
            self.place(slots, at, above);
            at = parent;
        }
        self.place(slots, at, entry);
    }

    fn pop(&mut self, slots: &mut [Slot]) -> Option<Entry> {
        let top = *self.entries.first()?;
        let last = self.entries.pop().unwrap();
        slots[top.state].epoch = QUEUE_POPPED;
        let len = self.entries.len();
        if len > 0 {
            let mut at = 0;
            loop {
                let first = at * HEAP_ARITY + 1;
                if first >= len {
                    break;
                }
                let mut child = first;
                for other in first + 1..(first + HEAP_ARITY).min(len) {
                    if self.entries[other] > self.entries[child] {
                        child = other;
                    }
                }
                let below = self.entries[child];
                if last >= below {
                    break;
                }
                self.place(slots, at, below);
                at = child;
            }
            self.place(slots, at, last);
        }
        Some(top)
    }
}

#[derive(Default)]
struct SearchHeap<const INDEXED: bool> {
    regular: BinaryHeap<Entry>,
    indexed: IndexedHeap,
}

impl<const INDEXED: bool> SearchHeap<INDEXED> {
    #[inline]
    fn reached(&self, slot: &Slot, epoch: u32) -> bool {
        if INDEXED { slot.epoch != 0 } else { slot.epoch == epoch }
    }

    #[inline]
    fn push(&mut self, slots: &mut [Slot], entry: Entry, parent: u32, epoch: u32) {
        let slot = &mut slots[entry.state];
        slot.cost = entry.cost;
        slot.parent = parent;
        if INDEXED {
            self.indexed.push(slots, entry);
        } else {
            slot.epoch = epoch;
            self.regular.push(entry);
        }
    }

    #[inline]
    fn pop(&mut self, slots: &mut [Slot]) -> Option<Entry> {
        if INDEXED { self.indexed.pop(slots) } else { self.regular.pop() }
    }

    fn len(&self) -> usize {
        if INDEXED { self.indexed.entries.len() } else { self.regular.len() }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum RouteStart {
    Invalid,
    Direct,
    Lattice,
}

/// A bounded local lattice; bank connectors refine below city-block scale.
/// Edge grades and obstacles are cached across routes and connector searches.
pub(super) struct RoutePlanner<'a> {
    adaptation: f64,
    seam: f64,
    bank: bool,
    /// The highest grade threshold this private planner will use. Lattice
    /// inspections can reject an edge as soon as they exceed it.
    edge_limit: Option<f64>,
    surface: Surface<'a>,
    x0: f64,
    y0: f64,
    step: f64,
    nx: usize,
    ny: usize,
    /// Grade of each lattice edge, the same for both of its directions: the value inspected from
    /// the end a search first read it from. Large single-use bank searches
    /// keep one canonical slot for the two directions of each edge.
    grades: Vec<f64>,
    /// Heights of exact lattice vertices for private spring and bridge searches.
    lattice_heights: Option<LatticeHeights>,
    /// Grade of each lattice edge inspected from its own cell towards the next (the two
    /// directions of an edge can differ in their last bits). Filled by the reachability flood
    /// and read by `edge_grade`; empty until a flood runs.
    directed: Vec<f64>,
    slots: Vec<Slot>,
    epoch: u32,
    /// Cells the last reachability flood reached, marked with `flood_stamp`.
    flood_seen: Vec<u32>,
    flood_stamp: u32,
    /// Bridge approaches and quarter feeders have a fixed pair of endpoints. Other callers often
    /// reuse one start.
    two_fronts: bool,
    /// Start and grade limit of a flood that ran out of cells: its marks are every cell that
    /// start can reach.
    flood_whole: Option<([u64; 3], u32)>,
    /// Searches the flood proved fruitless and that have not run. A search fills `grades` in its
    /// own order, so they run, in the order asked, before the next search that does run; a
    /// planner dropped before that never pays for them.
    put_off: Vec<(Point, Point, f64)>,
    rerunning: bool,
    /// Test reference: every search runs when asked, with no flood and no remembered answer.
    #[cfg(test)]
    plain: bool,
    #[cfg(test)]
    dominated_moves: u64,
    /// Answers given for (start, end, grade limit) without a corridor. A repeated query takes the
    /// same steps over edges the first one already cached, so it returns the same route.
    answers: HashMap<[u64; 5], Option<Vec<Point>>>,
    /// Set on a planner that is one of several trials run together (`stop_when`): its search
    /// gives up once the counter holds less than the trial's own place.
    stop: Option<(&'a AtomicUsize, usize)>,
}
impl<'a> RoutePlanner<'a> {
    pub(super) fn new(surface: Surface<'a>, bounds: (f64, f64, f64, f64)) -> Self {
        let limit = (surface.width - 1e-6).max(0.0);
        let x0 = bounds.0.clamp(0.0, limit);
        let y0 = bounds.1.clamp(0.0, limit);
        let x1 = bounds.2.clamp(x0, limit);
        let y1 = bounds.3.clamp(y0, limit);
        let step = (surface.width / surface.n.max(1) as f64 * 0.4)
            .clamp(3.0, 8.0)
            .max(((x1 - x0).max(y1 - y0)) / 160.0);
        let nx = ((x1 - x0) / step).floor() as usize + 1;
        let ny = ((y1 - y0) / step).floor() as usize + 1;
        Self {
            adaptation: 0.0,
            seam: 0.0,
            bank: false,
            edge_limit: None,
            surface,
            x0,
            y0,
            step,
            nx,
            ny,
            grades: vec![],
            lattice_heights: None,
            directed: vec![],
            slots: vec![],
            epoch: 0,
            flood_seen: vec![],
            flood_stamp: 0,
            two_fronts: false,
            flood_whole: None,
            put_off: vec![],
            rerunning: false,
            #[cfg(test)]
            plain: false,
            #[cfg(test)]
            dominated_moves: 0,
            answers: HashMap::new(),
            stop: None,
        }
    }

    /// For trials run together, of which the first accepted, in their order, is the only one
    /// read: `first` holds the lowest place accepted so far, `own` is the place of this planner's
    /// trial. Once a lower place is accepted the search gives up and answers no route, an answer
    /// nobody reads. A planner without this runs every search to its end.
    pub(super) fn stop_when(&mut self, first: &'a AtomicUsize, own: usize) {
        self.stop = Some((first, own));
    }

    pub(super) fn spring_start(
        surface: Surface<'a>, bounds: (f64, f64, f64, f64), start: Point, end: Point,
        max_grade: f64,
    ) -> RouteStart {
        Self::bank(surface, bounds).start_kind(start, end, max_grade, None)
    }

    pub(super) fn spring_route(
        surface: Surface<'a>, bounds: (f64, f64, f64, f64), start: Point, end: Point,
        max_grade: f64, first: &'a AtomicUsize, own: usize, prepared: Option<RouteStart>,
    ) -> Option<Vec<Point>> {
        let mut planner = Self::bank(surface, bounds);
        match prepared.unwrap_or_else(|| planner.start_kind(start, end, max_grade, None)) {
            RouteStart::Invalid => return None,
            RouteStart::Direct => return Some(vec![start, end]),
            RouteStart::Lattice => {}
        }
        planner.stop_when(first, own);
        planner.edge_limit = Some(max_grade + 1e-8);
        // This planner lives for one search, so it does not need the route cache.
        if planner.nx.saturating_mul(planner.ny) >= MIN_INDEXED_CELLS {
            planner.search_lattice::<true>(start, end, max_grade, None)
        } else {
            planner.search_lattice::<false>(start, end, max_grade, None)
        }
    }

    /// Narrow bank paths and quay access need a finer lattice than city blocks.
    pub(super) fn bank(surface: Surface<'a>, bounds: (f64, f64, f64, f64)) -> Self {
        let mut route = Self::new(surface, bounds);
        route.bank = true;
        route.step = (surface.width / surface.n as f64 * 0.2).clamp(0.5, 1.5)
            .max((bounds.2 - bounds.0).max(bounds.3 - bounds.1) / 384.0);
        route.nx = ((bounds.2.min(surface.width) - route.x0) / route.step).floor() as usize + 1;
        route.ny = ((bounds.3.min(surface.width) - route.y0) / route.step).floor() as usize + 1;
        route
    }

    /// A private planner for the routes of one start and end at rising grade limits up to
    /// `top_grade` (a quarter feeder: street, lane, stairs). Its flood grows from whichever end
    /// has the smaller frontier, and its edge inspections give up above `top_grade`: neither
    /// changes a route at any limit up to `top_grade`.
    pub(super) fn feeder(surface: Surface<'a>, bounds: (f64, f64, f64, f64), top_grade: f64) -> Self {
        let mut route = Self::new(surface, bounds);
        route.two_fronts = true;
        route.edge_limit = Some(top_grade + 1e-8);
        route
    }

    /// Constructed bank ramps may span sub-cell vector seams, never a channel.
    pub(super) fn raised_bank(surface: Surface<'a>, bounds: (f64, f64, f64, f64)) -> Self {
        let mut route = Self::bank(surface, bounds);
        route.seam = (surface.width / surface.n as f64 * 0.25).min(1.0);
        route
    }

    fn inspect(&self, a: Point, b: Point) -> Option<f64> {
        inspect_segment(self.surface, a, b, true).or_else(|| {
            if self.seam <= 0.0 || self.surface.wet(a) || self.surface.wet(b) { return None; }
            let wet: f64 = water_intervals(self.surface, a, b).iter().map(|&(lo, hi)| (hi - lo) * distance(a, b)).sum();
            (wet <= self.seam).then(|| inspect_segment(self.surface, a, b, false)).flatten()
        })
    }

    fn cost(&self, length: f64, grade: f64, max_grade: f64) -> f64 {
        route_cost(length, grade, max_grade)
            + length * self.adaptation * 6.0 * (grade / max_grade).powi(2)
    }
    fn position(&self, cell: usize) -> Point {
        Point {
            x: self.x0 + (cell % self.nx) as f64 * self.step,
            y: self.y0 + (cell / self.nx) as f64 * self.step,
        }
    }

    /// Grade of the lattice edge from `cell` to `next`, inspected in that direction.
    fn directed_grade(&mut self, cell: usize, next: usize, dir: usize) -> f64 {
        if self.directed.is_empty() {
            return self.inspect_lattice_edge(cell, next);
        }
        let edge = cell * HEADINGS + dir;
        if self.directed[edge].is_nan() {
            self.directed[edge] = self.inspect_lattice_edge(cell, next);
        }
        self.directed[edge]
    }

    fn inspect_lattice_edge(&mut self, cell: usize, next: usize) -> f64 {
        let (a, b) = (self.position(cell), self.position(next));
        let Some(limit) = self.edge_limit else {
            return self.inspect(a, b).unwrap_or(f64::INFINITY);
        };
        let surface = self.surface;
        let Some(cache) = self.lattice_heights.as_mut() else {
            return inspect_until(surface, a, b, true, limit).unwrap_or(f64::INFINITY);
        };
        inspect_samples(surface, a, b, true, limit, cache.half, |point, sample| {
            let index = match sample {
                EdgeSample::Start => cell,
                EdgeSample::End => next,
                EdgeSample::Interior => return surface.height_at(point),
            };
            let height = &mut cache.values[index];
            if height.is_nan() {
                *height = surface.height_at(point);
            }
            *height
        }).unwrap_or(f64::INFINITY)
    }

    fn edge_grade<const COMPACT: bool>(&mut self, cell: usize, next: usize, dir: usize) -> f64 {
        let edge = grade_slot::<COMPACT>(cell, next, dir);
        let cached = self.grades[edge];
        if !cached.is_nan() {
            return cached;
        }
        // The canonical owner is a storage choice. Inspect from whichever
        // end the connectivity check or search reached first.
        let grade = self.directed_grade(cell, next, dir);
        self.grades[edge] = grade;
        if !COMPACT {
            self.grades[next * HEADINGS + (dir + HALF_HEADINGS) % HEADINGS] = grade;
        }
        grade
    }

    /// Cost of a lattice step without its bend, or none beyond the grade limit or the corridor.
    #[inline]
    fn step_cost<const COMPACT: bool>(&mut self, cell: usize, next: usize, dir: usize, lattice: &mut Lattice<'_, '_>) -> Option<f64> {
        if let Some(shape) = lattice.shape {
            let edge = cell * HEADINGS + dir;
            if lattice.inside[edge] == 0 {
                let value = if shape.inside(self.position(cell), self.position(next)) { 1 } else { 2 };
                lattice.inside[edge] = value;
                lattice.inside[next * HEADINGS + (dir + HALF_HEADINGS) % HEADINGS] = value;
            }
            if lattice.inside[edge] == 2 {
                return None;
            }
        }
        let grade = self.edge_grade::<COMPACT>(cell, next, dir);
        (grade <= lattice.max_grade + 1e-8).then(|| self.cost(lattice.lengths[dir], grade, lattice.max_grade))
    }

    fn remaining(&self, start: Point, goals: &[(usize, f64)]) -> Remaining {
        let cells = self.nx * self.ny;
        let mut left = Remaining { cost: vec![f64::INFINITY; cells], settled: vec![false; cells], queue: BinaryHeap::new() };
        for &(cell, cost) in goals {
            left.cost[cell] = cost;
            left.queue.push(Entry { estimate: cost + distance(self.position(cell), start), cost, state: cell });
        }
        left
    }

    /// The way left from `cell`, infinite when no chain of edges joins it to the end.
    fn settle<const COMPACT: bool>(&mut self, left: &mut Remaining, cell: usize, start: Point, lattice: &mut Lattice<'_, '_>) -> f64 {
        while !left.settled[cell] {
            // A stopped trial has no answer to give.
            if self.stop.is_some_and(|(first, own)| first.load(Relaxed) < own) {
                return f64::INFINITY;
            }
            let Some(entry) = left.queue.pop() else { return f64::INFINITY };
            let at = entry.state;
            if left.settled[at] {
                continue;
            }
            left.settled[at] = true;
            let mut moves = lattice.x_moves[at % self.nx] & lattice.y_moves[at / self.nx];
            while moves != 0 {
                let dir = moves.trailing_zeros() as usize;
                moves &= moves - 1;
                let next = (at as isize + lattice.offsets[dir]) as usize;
                if left.settled[next] {
                    continue;
                }
                let Some(step) = self.step_cost::<COMPACT>(at, next, dir, lattice) else { continue };
                let cost = entry.cost + step;
                if cost < left.cost[next] {
                    left.cost[next] = cost;
                    left.queue.push(Entry { estimate: cost + distance(self.position(next), start), cost, state: next });
                }
            }
        }
        left.cost[cell]
    }

    /// Whether no chain of passable lattice edges joins an origin to a goal. An edge is passable
    /// here when either of its directions is within the limit; a search reads one of the two
    /// (`edge_grade`), so every step a search can take is a step of this flood, and a goal the
    /// flood misses is one no search reaches. Turn limits are ignored, which only admits more.
    /// The flood writes `directed` only: `grades` keeps the order the searches fill it in.
    fn unreachable(
        &mut self,
        start: Point,
        end: Point,
        origins: &[(usize, f64)],
        goals: &[(usize, f64)],
        max_grade: f64,
    ) -> bool {
        let root = |p: Point| [p.x.to_bits(), p.y.to_bits(), max_grade.to_bits()];
        if let Some((key, stamp)) = self.flood_whole {
            if key == root(start) {
                return !goals.iter().any(|&(cell, _)| self.flood_seen[cell] == stamp);
            }
            if key == root(end) {
                return !origins.iter().any(|&(cell, _)| self.flood_seen[cell] == stamp);
            }
        }
        self.flood_whole = None;
        let cells = self.nx * self.ny;
        if self.flood_seen.is_empty() {
            self.flood_seen.resize(cells, 0);
        }
        if self.directed.is_empty() {
            self.directed.resize(cells * HEADINGS, f64::NAN);
        }
        if self.flood_stamp >= u32::MAX - 2 {
            self.flood_seen.fill(0);
            self.flood_stamp = 0;
        }
        let stamps = [self.flood_stamp + 1, self.flood_stamp + 2];
        self.flood_stamp += 2;
        let mut fronts = [BinaryHeap::new(), BinaryHeap::new()];
        let targets = [end, start];
        for (side, anchors) in [origins, goals].into_iter().enumerate() {
            for &(cell, _) in anchors {
                if self.flood_seen[cell] == stamps[1 - side] { return false; }
                self.flood_seen[cell] = stamps[side];
                if side == 0 || self.two_fronts {
                    fronts[side].push((std::cmp::Reverse(distance(self.position(cell), targets[side]).to_bits()), cell));
                }
            }
        }
        // Either exhausted frontier proves disconnection. The union of the two
        // directed grade tests defines an undirected graph, so growing inward
        // from a small landing preserves even the last-bit threshold cases.
        let limit = max_grade + 1e-8;
        loop {
            let side = usize::from(self.two_fronts && fronts[1].len() < fronts[0].len());
            let Some((_, cell)) = fronts[side].pop() else {
                self.flood_whole = Some((root(targets[1 - side]), stamps[side]));
                break;
            };
            let (x, y) = ((cell % self.nx) as isize, (cell / self.nx) as isize);
            for (dir, &(dx, dy)) in DIRS.iter().enumerate() {
                let (xx, yy) = (x + dx, y + dy);
                if xx < 0 || yy < 0 || xx >= self.nx as isize || yy >= self.ny as isize { continue; }
                let next = yy as usize * self.nx + xx as usize;
                if self.flood_seen[next] == stamps[side] { continue; }
                if self.directed_grade(cell, next, dir) > limit
                    && self.directed_grade(next, cell, (dir + HALF_HEADINGS) % HEADINGS) > limit
                { continue; }
                if self.flood_seen[next] == stamps[1 - side] { return false; }
                self.flood_seen[next] = stamps[side];
                fronts[side].push((std::cmp::Reverse(distance(self.position(next), targets[side]).to_bits()), next));
            }
        }
        true
    }

    /// Run the searches put off so far, for the edge grades they cache: the next search must
    /// find `grades` as if each had run when it was asked.
    fn run_put_off(&mut self) {
        if self.put_off.is_empty() {
            return;
        }
        let pending = std::mem::take(&mut self.put_off);
        self.rerunning = true;
        for (start, end, max_grade) in pending {
            TALLY[RERUN].fetch_add(1, Relaxed);
            let found = self.search(start, end, max_grade, None);
            debug_assert!(found.is_none(), "the flood rejected a goal the search reaches");
        }
        self.rerunning = false;
    }

    // A wrong-bank ramp has no path. Prove that on cells before expanding
    // sixteen incoming headings at every reachable cell. Ignoring turns is
    // conservative: it can admit a search, never reject a possible route.
    fn connected<const COMPACT: bool>(&mut self, origins: &[(usize, f64)], goals: &[(usize, f64)], max_grade: f64) -> bool {
        let mut seen = vec![0_u8; self.nx * self.ny];
        for &(cell, _) in goals { seen[cell] = 2; }
        let mut stack = vec![];
        for &(cell, _) in origins {
            if seen[cell] == 2 { return true; }
            seen[cell] = 1; stack.push(cell);
        }
        while let Some(cell) = stack.pop() {
            // A stopped trial has no answer to give: its search ends here.
            if self.stop.is_some_and(|(first, own)| first.load(Relaxed) < own) { return false; }
            let (x, y) = ((cell % self.nx) as isize, (cell / self.nx) as isize);
            for (dir, &(dx, dy)) in DIRS.iter().enumerate() {
                let (xx, yy) = (x + dx, y + dy);
                if xx < 0 || yy < 0 || xx >= self.nx as isize || yy >= self.ny as isize { continue; }
                let next = yy as usize * self.nx + xx as usize;
                if seen[next] == 1 || self.edge_grade::<COMPACT>(cell, next, dir) > max_grade + 1e-8 { continue; }
                if seen[next] == 2 { return true; }
                seen[next] = 1; stack.push(next);
            }
        }
        false
    }

    fn anchors(&self, point: Point, max_grade: f64, shape: Option<&InsideIndex<'_>>) -> Vec<(usize, f64)> {
        let x = ((point.x - self.x0) / self.step).round() as isize;
        let y = ((point.y - self.y0) / self.step).round() as isize;
        let mut out = vec![];
        for dy in -2..=2 {
            for dx in -2..=2 {
                let xx = x + dx;
                let yy = y + dy;
                if xx < 0 || yy < 0 || xx >= self.nx as isize || yy >= self.ny as isize {
                    continue;
                }
                let cell = yy as usize * self.nx + xx as usize;
                let p = self.position(cell);
                if shape.is_some_and(|shape| !shape.inside(point, p)) {
                    continue;
                }
                if let Some(grade) = self.inspect(point, p)
                    && grade <= max_grade + 1e-8
                {
                    out.push((cell, route_cost(distance(point, p), grade, max_grade)));
                }
            }
        }
        out
    }

    /// Connect exact endpoints over dry land. A failed search returns no road;
    /// callers may explicitly try a separate stair limit and tag that result.
    pub(super) fn set_adaptation(&mut self, value: f64) {
        if value != self.adaptation {
            // Put-off searches and remembered answers belong to the cost in force so far.
            self.run_put_off();
            self.answers.clear();
        }
        self.adaptation = value;
    }

    pub(super) fn bridge_approach(&mut self, start: Point, end: Point, max_grade: f64) -> Option<Vec<Point>> {
        self.two_fronts = true;
        self.route(start, end, max_grade)
    }

    /// Try both grade limits on a fresh dry bridge planner and consume it, so
    /// a later ungraded or raised fallback cannot see the capped edge cache.
    pub(super) fn graded_bridge_approach(mut self, start: Point, end: Point, max_grade: f64) -> Option<Vec<Point>> {
        debug_assert!(self.seam == 0.0 && self.grades.is_empty() && self.directed.is_empty());
        let relaxed = 2.0 * max_grade;
        if relaxed.is_finite() && relaxed > 0.0 {
            self.edge_limit = Some(relaxed + 1e-8);
        }
        self.bridge_approach(start, end, max_grade)
            .or_else(|| self.bridge_approach(start, end, relaxed))
    }

    pub(super) fn route(&mut self, start: Point, end: Point, max_grade: f64) -> Option<Vec<Point>> {
        self.route_inner(start, end, max_grade, None)
    }

    /// False only when `route(start, end, g)` has no answer for any `g <= max_grade`: an end has
    /// no landing, or the flood finds no chain of passable edges between them. A lower limit has
    /// fewer landings and fewer passable edges, and a search steps only on edges the flood
    /// crosses (`unreachable`). Only the flood's own caches are written: the routes asked
    /// afterwards are the ones they would be without this test.
    pub(super) fn reachable(&mut self, start: Point, end: Point, max_grade: f64) -> bool {
        match self.start_kind(start, end, max_grade, None) {
            RouteStart::Invalid => false,
            RouteStart::Direct => true,
            RouteStart::Lattice => {
                let origins = self.anchors(start, max_grade, None);
                let goals = self.anchors(end, max_grade, None);
                if origins.is_empty() || goals.is_empty() {
                    return false;
                }
                self.prepare_heights(false);
                !self.unreachable(start, end, &origins, &goals, max_grade)
            }
        }
    }

    /// Exact vertex heights for the private searches that read many edges per vertex.
    fn prepare_heights(&mut self, indexed: bool) {
        let cells = self.nx * self.ny;
        if self.edge_limit.is_some() && self.lattice_heights.is_none()
            && (indexed || self.two_fronts && cells >= MIN_BRIDGE_HEIGHT_CELLS)
        {
            self.lattice_heights = Some(LatticeHeights {
                half: self.surface.width / self.surface.height_resolution() as f64 * 0.5,
                values: vec![f64::NAN; cells],
            });
        }
    }

    /// Reroute an existing urban corridor without searching outside its footprint.
    /// Water/grade caches are reusable; polygon-edge validity belongs to this call.
    pub(super) fn route_within(
        &mut self,
        start: Point,
        end: Point,
        max_grade: f64,
        shape: &Shape,
    ) -> Option<Vec<Point>> {
        self.route_inner(start, end, max_grade, Some(shape))
    }

    fn route_inner(
        &mut self,
        start: Point,
        end: Point,
        max_grade: f64,
        shape: Option<&Shape>,
    ) -> Option<Vec<Point>> {
        #[cfg(test)]
        if self.plain {
            return self.search(start, end, max_grade, shape);
        }
        if shape.is_some() || self.rerunning {
            return self.search(start, end, max_grade, shape);
        }
        let key = [
            start.x.to_bits(),
            start.y.to_bits(),
            end.x.to_bits(),
            end.y.to_bits(),
            max_grade.to_bits(),
        ];
        if let Some(known) = self.answers.get(&key) {
            TALLY[REPEATED].fetch_add(1, Relaxed);
            return known.clone();
        }
        let answer = self.search(start, end, max_grade, None);
        self.answers.insert(key, answer.clone());
        answer
    }

    fn search(
        &mut self,
        start: Point,
        end: Point,
        max_grade: f64,
        shape: Option<&Shape>,
    ) -> Option<Vec<Point>> {
        self.search_with_heap::<false>(start, end, max_grade, shape)
    }

    fn search_with_heap<const INDEXED: bool>(
        &mut self,
        start: Point,
        end: Point,
        max_grade: f64,
        shape: Option<&Shape>,
    ) -> Option<Vec<Point>> {
        let index = shape.map(InsideIndex::new);
        let shape = index.as_ref();
        match self.start_kind(start, end, max_grade, shape) {
            RouteStart::Invalid => None,
            RouteStart::Direct => Some(vec![start, end]),
            RouteStart::Lattice => self.search_lattice::<INDEXED>(start, end, max_grade, shape),
        }
    }

    fn start_kind(
        &self,
        start: Point,
        end: Point,
        max_grade: f64,
        shape: Option<&InsideIndex<'_>>,
    ) -> RouteStart {
        if !valid_surface(self.surface)
            || !on_map(self.surface, start)
            || !on_map(self.surface, end)
            || !max_grade.is_finite()
            || max_grade <= 0.0
        {
            return RouteStart::Invalid;
        }
        if (self.adaptation == 0.0 || segment_grade(self.surface, start, end) < 0.015)
            && self.inspect(start, end).is_some_and(|g| g <= max_grade)
            && shape.is_none_or(|shape| shape.inside(start, end))
        {
            return RouteStart::Direct;
        }
        RouteStart::Lattice
    }

    fn search_lattice<const INDEXED: bool>(
        &mut self,
        start: Point,
        end: Point,
        max_grade: f64,
        shape: Option<&InsideIndex<'_>>,
    ) -> Option<Vec<Point>> {
        debug_assert!(!INDEXED || self.bank && shape.is_none() && self.grades.is_empty() && self.slots.is_empty());
        let origins = self.anchors(start, max_grade, shape);
        if origins.is_empty() { return None; }
        let goals = self.anchors(end, max_grade, shape);
        if goals.is_empty() {
            return None;
        }
        self.prepare_heights(INDEXED);
        // A goal across water or beyond a slope has no route, and the search would expand every
        // state it can reach to find that out. The flood settles it on cells; the search itself
        // is put off (`put_off`). Bank lattices keep their own check below, corridors run as asked.
        #[cfg(test)]
        let flood = !self.plain;
        #[cfg(not(test))]
        let flood = true;
        if flood
            && !self.bank
            && shape.is_none()
            && !self.rerunning
            && self.unreachable(start, end, &origins, &goals, max_grade)
        {
            TALLY[PUT_OFF].fetch_add(1, Relaxed);
            self.put_off.push((start, end, max_grade));
            return None;
        }
        self.run_put_off();
        TALLY[SEARCHED].fetch_add(1, Relaxed);
        if self.grades.is_empty() {
            let stride = if INDEXED { HALF_HEADINGS } else { HEADINGS };
            self.grades.resize(self.nx * self.ny * stride, f64::NAN);
        }
        if self.bank && !self.connected::<INDEXED>(&origins, &goals, max_grade) { return None; }
        if self.slots.is_empty() {
            // Most streets on level ground use the direct fast path and never
            // need the search lattice or its per-heading cache.
            let size = self.nx * self.ny * HEADINGS;
            assert!(size < ROOT as usize, "route lattice too large");
            self.slots.resize(
                size,
                Slot {
                    epoch: 0,
                    cost: f64::INFINITY,
                    parent: ROOT,
                },
            );
        }
        if !INDEXED {
            self.epoch = self.epoch.wrapping_add(1);
            if self.epoch == 0 {
                for slot in &mut self.slots {
                    slot.epoch = 0;
                }
                self.epoch = 1;
            }
        }
        let epoch = self.epoch;
        // The allowed turns, their bend costs, and the lattice step lengths
        // are fixed throughout a search.
        let mut allowed = [0_u16; HEADINGS];
        let mut bends = [[0.0_f64; HEADINGS]; HEADINGS];
        let mut lengths = [0.0_f64; HEADINGS];
        for (dir, &(dx, dy)) in DIRS.iter().enumerate() {
            lengths[dir] = self.step * ((dx * dx + dy * dy) as f64).sqrt();
            for (from, &incoming) in DIRS.iter().enumerate() {
                let cosine = (incoming.0 * dx + incoming.1 * dy) as f64
                    / (((incoming.0 * incoming.0 + incoming.1 * incoming.1) * (dx * dx + dy * dy))
                        as f64)
                        .sqrt();
                // A hairpin is a built structure (retaining wall, turning
                // space): it costs a fixed run of road, so a climb uses few
                // hairpins and long legs instead of a lattice-sized sawtooth.
                let hairpin = if cosine < -0.1 { HAIRPIN } else { 0.0 };
                bends[from][dir] = self.step * 0.35 * (1.0 - cosine).powi(2) + hairpin;
                // A tight switchback can be necessary on a uniformly steep flank.
                if cosine >= -0.71 {
                    allowed[from] |= 1 << dir;
                }
            }
        }
        let mut dominated = [[0_u16; HEADINGS]; HEADINGS];
        let mut expanded = Vec::new();
        if INDEXED {
            expanded.resize(self.nx * self.ny, ExpandedArrival { cost: f64::INFINITY, heading: 0 });
            for earlier in 0..HEADINGS {
                for later in 0..HEADINGS {
                    let shared = allowed[earlier] & allowed[later];
                    for dir in 0..HEADINGS {
                        if shared & (1 << dir) != 0 && bends[earlier][dir] <= bends[later][dir] {
                            dominated[earlier][later] |= 1 << dir;
                        }
                    }
                }
            }
        }
        let axis_moves = |side: usize, axis: fn((isize, isize)) -> isize| -> Vec<u16> {
            (0..side).map(|coord| {
                DIRS.iter().copied().enumerate().fold(0, |mask, (dir, delta)| {
                    let next = coord as isize + axis(delta);
                    mask | (u16::from(next >= 0 && next < side as isize) << dir)
                })
            }).collect()
        };
        let x_moves = axis_moves(self.nx, |(x, _)| x);
        let y_moves = axis_moves(self.ny, |(_, y)| y);
        let mut lattice = Lattice {
            max_grade,
            shape,
            inside: if shape.is_some() { vec![0; self.grades.len()] } else { vec![] },
            lengths,
            offsets: DIRS.map(|(x, y)| y * self.nx as isize + x),
            x_moves,
            y_moves,
        };
        let mut left = self.remaining(start, &goals);
        let mut heap = SearchHeap::<INDEXED>::default();
        // Initial directions are unconstrained at a junction. Subsequent states
        // retain incoming heading, so bend costs do not erase cheaper arrivals.
        for (cell, cost) in origins {
            let ahead = distance(self.position(cell), end);
            for dir in 0..HEADINGS {
                let state = cell * HEADINGS + dir;
                let entry = Entry { estimate: cost + ahead, cost, state };
                heap.push(&mut self.slots, entry, ROOT, epoch);
            }
        }
        let mut tails = vec![f64::INFINITY; self.nx * self.ny];
        for (cell, cost) in goals {
            tails[cell] = cost;
        }
        let mut best = (f64::INFINITY, NONE);
        let profile = std::env::var_os("URBAN_PROFILE").is_some();
        let (mut popped, mut stale, mut omitted) = (0_u64, 0_u64, 0_u64);
        let mut cancelled = false;
        while let Some(entry) = heap.pop(&mut self.slots) {
            popped += 1;
            if self.stop.is_some_and(|(first, own)| first.load(Relaxed) < own) {
                cancelled = true;
                break;
            }
            if entry.estimate >= best.0 {
                break;
            }
            if !INDEXED && entry.cost > self.slots[entry.state].cost {
                stale += 1;
                continue;
            }
            let cell = entry.state / HEADINGS;
            // An entry waits with the straight distance; the way left is settled only for those
            // that come out, which then wait again at their true place.
            let estimate = entry.cost + self.settle::<INDEXED>(&mut left, cell, start, &mut lattice);
            if estimate > entry.estimate {
                if estimate < best.0 {
                    let parent = self.slots[entry.state].parent;
                    heap.push(&mut self.slots, Entry { estimate, ..entry }, parent, epoch);
                }
                continue;
            }
            if entry.cost + tails[cell] < best.0 {
                best = (entry.cost + tails[cell], entry.state);
            }
            let heading = entry.state % HEADINGS;
            let mut moves = allowed[heading] & lattice.x_moves[cell % self.nx] & lattice.y_moves[cell / self.nx];
            if INDEXED && entry.cost.is_finite() {
                let earlier = &mut expanded[cell];
                if entry.cost < earlier.cost {
                    *earlier = ExpandedArrival { cost: entry.cost, heading };
                } else {
                    // Each of these moves has the same edge and successor as
                    // the earlier arrival. Its grade was already read, and
                    // monotonicity of the two additions makes its candidate
                    // no cheaper. The original strict relaxation would do
                    // nothing, including on a rounded tie.
                    let dominated = moves & dominated[earlier.heading][heading];
                    moves &= !dominated;
                    if profile || cfg!(test) {
                        omitted += u64::from(dominated.count_ones());
                    }
                }
            }
            // The least set bit visits surviving edges in their original order.
            while moves != 0 {
                let dir = moves.trailing_zeros() as usize;
                moves &= moves - 1;
                let next = (cell as isize + lattice.offsets[dir]) as usize;
                let Some(step) = self.step_cost::<INDEXED>(cell, next, dir, &mut lattice) else {
                    continue;
                };
                let cost = entry.cost + step + bends[heading][dir];
                let state = next * HEADINGS + dir;
                if !heap.reached(&self.slots[state], epoch) || cost < self.slots[state].cost {
                    let ahead = if left.settled[next] { left.cost[next] } else { distance(self.position(next), end) };
                    let next = Entry { estimate: cost + ahead, cost, state };
                    heap.push(&mut self.slots, next, entry.state as u32, epoch);
                }
            }
        }
        if profile {
            eprintln!("  route.heap grid={}x{} bank={} from={},{} to={},{} popped={} stale={} remaining={} cancelled={} goal_seen={} indexed={} decreases={} dominated={}",
                self.nx, self.ny, self.bank, start.x, start.y, end.x, end.y, popped, stale, heap.len(), cancelled, best.1 != NONE, INDEXED, heap.indexed.decreases, omitted);
        }
        #[cfg(test)]
        {
            self.dominated_moves = omitted;
        }
        if cancelled || best.1 == NONE {
            return None;
        }
        let mut path = vec![end];
        let mut state = best.1;
        while state != NONE {
            path.push(self.position(state / HEADINGS));
            state = match self.slots[state].parent {
                ROOT => NONE,
                parent => parent as usize,
            };
        }
        path.push(start);
        path.reverse();
        path.dedup_by(|a, b| distance(*a, *b) < 1e-8);
        let mut simplified = vec![start];
        let mut i = 0;
        while i + 1 < path.len() {
            let mut j = (i + 24).min(path.len() - 1);
            while j > i + 1
                && (!segment_clear(self.surface, path[i], path[j], max_grade)
                    || shape.is_some_and(|shape| !shape.inside(path[i], path[j]))
                    || self.adaptation > 0.0
                        && self.cost(
                            distance(path[i], path[j]),
                            segment_grade(self.surface, path[i], path[j]),
                            max_grade,
                        ) > path[i..=j]
                            .windows(2)
                            .map(|p| {
                                self.cost(
                                    distance(p[0], p[1]),
                                    segment_grade(self.surface, p[0], p[1]),
                                    max_grade,
                                )
                            })
                            .sum::<f64>()
                            * 1.05)
            {
                j -= 1;
            }
            simplified.push(path[j]);
            i = j;
        }
        // Round the lattice corners (staircase steps, 45° kinks) by corner
        // cutting, keeping each cut only where the new legs stay dry, within
        // the grade limit and inside the corridor. Hairpins keep their apex
        // here; their legs and tip are curved next.
        for _ in 0..2 {
            let mut rounded = vec![simplified[0]];
            for k in 1..simplified.len().saturating_sub(1) {
                let (a, v, b) = (simplified[k - 1], simplified[k], simplified[k + 1]);
                let (la, lb) = (distance(a, v), distance(v, b));
                let cosine =
                    ((v.x - a.x) * (b.x - v.x) + (v.y - a.y) * (b.y - v.y)) / (la * lb).max(1e-9);
                let cut = (la.min(lb) * 0.3).min(25.0);
                let p = lerp(v, a, cut / la.max(1e-9));
                let q = lerp(v, b, cut / lb.max(1e-9));
                let last = *rounded.last().unwrap();
                let valid = cosine < 0.97
                    && cosine > -0.1
                    && cut > 1.0
                    && [(last, p), (p, q), (q, b)].iter().all(|&(x, y)| {
                        segment_clear(self.surface, x, y, max_grade)
                            && shape.is_none_or(|shape| shape.inside(x, y))
                    });
                if valid {
                    rounded.push(p);
                    rounded.push(q);
                } else {
                    rounded.push(v);
                }
            }
            if let Some(&end) = simplified.last() {
                rounded.push(end);
            }
            simplified = rounded;
        }
        debug_assert!(simplified.windows(2).all(|p| self.inspect(p[0], p[1]).is_some_and(|g| g <= max_grade + 1e-8)));
        let simplified = self.curve_hairpins(simplified, max_grade, shape);
        debug_assert!(
            shape.is_none_or(|shape| simplified.windows(2).all(|p| shape.inside(p[0], p[1])))
        );
        Some(simplified)
    }

    /// The legs of a hairpin curve gently with the slope (towards an even climb between their ends, and open
    /// at the bend) wherever the curve holds the grade, the water and the corridor, and its tip becomes a bend.
    /// A path without a hairpin is returned as it is.
    fn curve_hairpins(&self, path: Vec<Point>, max_grade: f64, shape: Option<&InsideIndex<'_>>) -> Vec<Point> {
        // Shortest leg that curves, largest offset from its chord and length of one piece of the curve (m).
        const LEG: f64 = 24.0;
        const REACH: f64 = 9.0;
        const PIECE: f64 = 8.0;
        // Width a bend is sized for: the street has none yet (m).
        const NOMINAL: f64 = 7.0;
        let n = path.len();
        let hairpin = |k: usize| {
            k > 0 && k + 1 < n && {
                let (a, v, b) = (path[k - 1], path[k], path[k + 1]);
                (v.x - a.x) * (b.x - v.x) + (v.y - a.y) * (b.y - v.y) < -0.1 * distance(a, v) * distance(v, b)
            }
        };
        if !(1..n.saturating_sub(1)).any(hairpin) {
            return path;
        }
        let clear = |points: &[Point]| {
            points.windows(2).all(|w| {
                segment_clear(self.surface, w[0], w[1], max_grade) && shape.is_none_or(|shape| shape.inside(w[0], w[1]))
            })
        };
        let mut out = vec![path[0]];
        for k in 0..n - 1 {
            let (a, b) = (path[k], path[k + 1]);
            let l = distance(a, b);
            let (start, end) = (hairpin(k), hairpin(k + 1));
            if l >= LEG && (start || end) {
                let normal = Point { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
                // Away from the other leg of each hairpin.
                let outward = |from: Point, other: Point| -((other.x - from.x) * normal.x + (other.y - from.y) * normal.y).signum();
                let at_start = if start { outward(a, path[k - 1]) } else { 0.0 };
                let at_end = if end { outward(b, path[k + 2]) } else { 0.0 };
                let reach = (0.1 * l).min(REACH);
                let pieces = (l / PIECE).ceil().clamp(4.0, 16.0) as usize;
                let (ha, hb) = (self.surface.height_at(a), self.surface.height_at(b));
                let moved = |p: Point, d: f64| Point { x: p.x + normal.x * d, y: p.y + normal.y * d };
                let curve = |scale: f64, side: f64| -> Vec<Point> {
                    let mut leg = vec![a];
                    for i in 1..pieces {
                        let t = i as f64 / pieces as f64;
                        let p = lerp(a, b, t);
                        let across = (self.surface.height_at(moved(p, 2.0)) - self.surface.height_at(moved(p, -2.0))) / 4.0;
                        let above = self.surface.height_at(p) - (ha + (hb - ha) * t);
                        let level = if across.abs() > 0.02 { (-above / across).clamp(-reach, reach) } else { 0.0 };
                        // Level with the leg at both ends: the tip keeps its angle.
                        let swell = (std::f64::consts::PI * t).sin().powi(2);
                        let bow = 1.3 * reach * swell * (at_start * (1.0 - t) + at_end * t);
                        leg.push(moved(p, scale * (level * swell + side * bow)));
                    }
                    leg.push(b);
                    leg
                };
                let found = [(1.0, 1.0), (1.0, -1.0), (0.5, 1.0), (0.5, -1.0), (0.5, 0.0)]
                    .into_iter()
                    .map(|(scale, side)| curve(scale, side))
                    .find(|leg| clear(leg));
                out.extend(found.unwrap_or_else(|| vec![a, b]).into_iter().skip(1));
            } else {
                out.push(b);
            }
        }
        // The bends are levelled platforms, for a road that keeps to a grade.
        if max_grade > crate::hairpins::PLATFORM {
            return out;
        }
        let level = |line: &[Point]| {
            line.windows(2).all(|w| {
                self.inspect(w[0], w[1]).is_some_and(|g| g <= crate::hairpins::PLATFORM) && shape.is_none_or(|shape| shape.inside(w[0], w[1]))
            })
        };
        crate::hairpins::round(&out, NOMINAL, &[], |_, bend| level(bend)).unwrap_or(out)
    }
}

fn route_cost(length: f64, grade: f64, max_grade: f64) -> f64 {
    length * (1.0 + 3.0 * (grade / max_grade).powi(2))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unlimited_grade_walk_keeps_vector_and_raster_water_at_half_cell_boundaries() {
        use crate::urban::{Geography, HeightInterpolation, PreparedSpline, VectorGeography};

        let (width, n, side) = (128.0, 4, 8);
        let p = |x, y| Point { x, y };
        let water = [0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0];
        let geography = Geography::new(VectorGeography {
            land: vec![g::rectangle(0.0, 0.0, width, width).outer],
            water: vec![vec![g::rectangle(61.7, 12.0, 62.2, 100.0).outer]],
            ..Default::default()
        }, width).unwrap();
        let points = [p(-0.0, 0.0), p(0.001, 0.0), p(7.0, 7.0), p(8.0_f64.next_down(), 15.0),
            p(8.0, 15.0), p(8.0_f64.next_up(), 15.0), p(31.999, 64.0), p(32.0, 32.0),
            p(61.67, 50.0), p(61.8, 50.0), p(62.25, 50.0), p(104.0, 85.0),
            p(128.0_f64.next_down(), 127.0), p(width, 85.0), p(f64::NAN, 1.0), p(-0.01, 33.0)];
        for shore in [false, true] {
            let heights: Vec<f32> = (0..side * side).map(|i| match i % 9 {
                0 => f32::MAX, 1 => -f32::MAX, _ => (i % side) as f32 - 4.0,
            }).collect();
            let spline = PreparedSpline::new(heights, width, side, -4.0, shore);
            for geometry in [None, Some(&geography)] {
                let surface = Surface { geometry, width, n, water: &water,
                    height: spline.height(), interpolation: HeightInterpolation::PreparedBSpline(&spline) };
                let mut decisions = [0, 0];
                for a in points {
                    for b in points {
                        let expected = inspect_until(surface, a, b, true, f64::INFINITY).is_some();
                        assert_eq!(segment_clear(surface, a, b, f64::INFINITY), expected, "{a:?}, {b:?}");
                        decisions[usize::from(expected)] += 1;
                    }
                }
                assert!(decisions.into_iter().all(|n| n > 0));
            }
        }
    }

    #[test]
    fn unlimited_grade_still_rejects_invalid_unprepared_or_unmatched_heights() {
        use crate::urban::{HeightInterpolation, PreparedSpline};

        let a = Point { x: 15.0, y: 18.0 };
        let b = Point { x: 23.0, y: 24.0 };
        let water = [0; 16];
        let spline = PreparedSpline::new(vec![0.0; 16], 128.0, 4, -10.0, false);
        let unusable_floor = PreparedSpline::new(vec![0.0; 16], 128.0, 4, f32::INFINITY, false);
        let infinite = [f32::INFINITY; 16];
        let nan = [f32::NAN; 16];
        let short = [0.0; 15];
        for (height, interpolation) in [
            (&nan[..], HeightInterpolation::Bilinear),
            (&infinite[..], HeightInterpolation::PreparedBSpline(&spline)),
            (&short[..], HeightInterpolation::PhysicalBilinear),
            (unusable_floor.height(), HeightInterpolation::PreparedBSpline(&unusable_floor)),
        ] {
            let surface = Surface { geometry: None, width: 128.0, n: 4, height, water: &water, interpolation };
            assert!(!inspect_until(surface, a, b, true, f64::INFINITY).is_some());
            assert!(!segment_clear(surface, a, b, f64::INFINITY));
            assert_eq!(segment_clear(surface, a, a, f64::INFINITY), inspect_until(surface, a, a, true, f64::INFINITY).is_some());
        }
    }

    #[test]
    fn indexed_heap_matches_useful_pops_through_ties_and_reinsertion() {
        let mut regular = SearchHeap::<false>::default();
        let mut indexed = SearchHeap::<true>::default();
        let empty = Slot { cost: f64::INFINITY, parent: ROOT, epoch: 0 };
        let mut regular_slots = [empty; 10];
        let mut indexed_slots = [empty; 10];
        let first: &[(usize, f64, f64)] = &[
            (5, 9.0, 10.0), (4, 3.0, 8.0), (2, 1.25, 8.0), (1, 7.0, 9.0),
            (3, 7.0, 9.0), (6, 8.0, 10.0), (7, 9.0, 11.0), (8, 5.5, 8.0),
            (9, 6.0, 11.0), (5, 4.0, 5.0), (3, 6.9, 9.0),
        ];
        let second: &[(usize, f64, f64)] = &[(5, 3.0, 4.0), (2, 1.0, 8.0)];
        let exchanges = [
            (first, Some(5)), (second, Some(5)), (&[], Some(2)), (&[], Some(4)),
            (&[], Some(8)), (&[], Some(1)), (&[], Some(3)), (&[], Some(6)),
            (&[], Some(7)), (&[], Some(9)), (&[], None),
        ];
        let read = |e: Entry| (e.state, e.estimate.to_bits(), e.cost.to_bits());
        for (arrivals, state_expected) in exchanges {
            for &(state, cost, estimate) in arrivals {
                let entry = Entry { estimate, cost, state };
                regular.push(&mut regular_slots, entry, ROOT, 1);
                indexed.push(&mut indexed_slots, entry, ROOT, 0);
            }
            let baseline = loop {
                let Some(entry) = regular.pop(&mut regular_slots) else { break None };
                if entry.cost > regular_slots[entry.state].cost {
                    continue;
                }
                break Some(entry);
            };
            let actual = indexed.pop(&mut indexed_slots);
            assert_eq!(actual.map(read), baseline.map(read));
            assert_eq!(actual.map(|e| e.state), state_expected);
            if let Some(e) = actual {
                assert_eq!(indexed_slots[e.state].epoch, QUEUE_POPPED);
            }
            for (position, e) in indexed.indexed.entries.iter().enumerate() {
                assert_eq!(indexed_slots[e.state].epoch as usize, position + 1);
            }
        }
        assert_eq!(indexed.indexed.decreases, 3);
    }

    #[test]
    fn indexed_spring_heap_preserves_route_and_grade_bits() {
        let n = 72;
        let width = 144.0;
        let height: Vec<f32> = (0..n * n)
            .map(|i| {
                let x = (i % n) as f64 * 2.0;
                let y = (i / n) as f64 * 2.0;
                (0.01 * x + 0.35 * (x / 9.0).sin() + 0.3 * (y / 13.0).cos()) as f32
            })
            .collect();
        let water: Vec<_> = (0..n * n)
            .map(|i| u8::from((32..38).contains(&(i % n)) && (14..47).contains(&(i / n))))
            .collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let bounds = (8.0, 8.0, 136.0, 136.0);
        let west = Point { x: 36.3, y: 70.2 };
        let east = Point { x: 108.8, y: 72.8 };
        let grade = 0.2;
        let bits = |p: &Point| (p.x.to_bits(), p.y.to_bits());
        for (a, b) in [(west, east), (east, west)] {
            let mut regular = RoutePlanner::bank(surface, bounds);
            regular.edge_limit = Some(grade + 1e-8);
            let mut indexed = RoutePlanner::bank(surface, bounds);
            indexed.edge_limit = regular.edge_limit;
            assert!(indexed.nx * indexed.ny >= MIN_INDEXED_CELLS);
            let expected = regular.route(a, b, grade).unwrap();
            let actual = indexed.search_with_heap::<true>(a, b, grade, None).unwrap();
            assert!(expected.len() > 2);
            assert!(actual.iter().map(bits).eq(expected.iter().map(bits)));
            assert!(indexed.dominated_moves > 0);
            assert!(indexed.lattice_heights.as_ref().unwrap().values.iter().any(|v| v.is_finite()));
            assert!(regular.grades.iter().any(|g| g.is_finite() && *g > 0.0));
            assert_eq!(indexed.grades.len() * 2, regular.grades.len());
            for y in 0..indexed.ny {
                for x in 0..indexed.nx {
                    let cell = y * indexed.nx + x;
                    for (dir, &(dx, dy)) in DIRS.iter().enumerate() {
                        let (xx, yy) = (x as isize + dx, y as isize + dy);
                        if xx < 0 || yy < 0 || xx >= indexed.nx as isize || yy >= indexed.ny as isize {
                            continue;
                        }
                        let next = yy as usize * indexed.nx + xx as usize;
                        let packed = indexed.grades[grade_slot::<true>(cell, next, dir)];
                        let plain = regular.grades[grade_slot::<false>(cell, next, dir)];
                        assert_eq!(packed.to_bits(), plain.to_bits(), "edge {cell}–{next}");
                    }
                }
            }
            assert_eq!(indexed.slots.len(), regular.slots.len());
            for (a, b) in indexed.slots.iter().zip(&regular.slots) {
                assert_eq!((a.epoch != 0, a.parent, a.cost.to_bits()), (b.epoch != 0, b.parent, b.cost.to_bits()));
            }
        }
    }

    #[test]
    fn an_inexact_lerp_endpoint_is_read_at_its_original_coordinate() {
        let n = 4;
        let width = 128.0;
        let height: Vec<_> = (0..n*n).map(|i| (i % n + i / n) as f32).collect();
        let water = vec![0; n*n];
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let a = Point { x: 100.0, y: 36.0 };
        let b = Point { x: 0.001, y: 72.0 };
        let end = lerp(a, b, 1.0);
        assert_ne!(end.x.to_bits(), b.x.to_bits());
        for (origin, destination) in [(a, b), (b, a)] {
            let mut cached_end = false;
            let mut rounded_end = false;
            let grade = inspect_samples(surface, origin, destination, true, f64::INFINITY, 16.0, |p, sample| {
                if matches!(sample, EdgeSample::End) { cached_end = true; }
                let rounded = lerp(origin, destination, 1.0);
                if matches!(sample, EdgeSample::Interior) && p.x.to_bits() == rounded.x.to_bits()
                    && p.y.to_bits() == rounded.y.to_bits()
                {
                    rounded_end = true;
                }
                surface.height_at(p)
            });
            assert_eq!(grade.map(f64::to_bits), inspect_segment(surface, origin, destination, true).map(f64::to_bits));
            assert_eq!(cached_end, origin.x == b.x);
            assert_eq!(rounded_end, origin.x == a.x);
        }
    }

    #[test]
    fn bounded_inspection_keeps_the_exact_accepted_grade_in_both_directions() {
        let n = 12;
        let height: Vec<f32> = (0..n*n).map(|i| (i % n).min(5) as f32).collect();
        let mut water = vec![0; n*n];
        water[7*n+7] = 3;
        let surface = Surface { geometry: None, width: 36.0, n, height: &height, water: &water, interpolation: Default::default() };
        let a = Point { x: 1.5, y: 4.5 };
        let b = Point { x: 27.0, y: 4.5 };
        let c = Point { x: 22.5, y: 22.5 };
        for (from, to) in [(a, b), (b, a), (a, a), (b, c), (c, b)] {
            let full = inspect_segment(surface, from, to, true);
            let grade = full.unwrap_or(0.0);
            for limit in [0.0, grade.next_down(), grade, grade.next_up(), f64::INFINITY, f64::NAN] {
                let expected = full.filter(|g| *g <= limit).map(f64::to_bits);
                let actual = inspect_until(surface, from, to, true, limit).filter(|g| *g <= limit).map(f64::to_bits);
                assert_eq!(actual, expected);
            }
        }
    }

    #[test]
    fn bank_connectivity_preserves_routes_and_rejects_barriers_before_heading_search() {
        let n = 48;
        let height = vec![0.0; n * n];
        let (a, b) = (Point { x: 24.0, y: 48.0 }, Point { x: 68.0, y: 48.0 });
        for closed in [false, true] {
            let water: Vec<_> = (0..n * n).map(|i| u8::from((22..26).contains(&(i % n)) && (closed || i / n < 34))).collect();
            let surface = Surface { geometry: None, width: 96.0, n, height: &height, water: &water, interpolation: Default::default(),};
            for raised in [false, true] {
                let mut planner = if raised { RoutePlanner::raised_bank(surface, (8.0, 8.0, 88.0, 88.0)) }
                    else { RoutePlanner::bank(surface, (8.0, 8.0, 88.0, 88.0)) };
                let mut original = if raised { RoutePlanner::raised_bank(surface, (8.0, 8.0, 88.0, 88.0)) }
                    else { RoutePlanner::bank(surface, (8.0, 8.0, 88.0, 88.0)) };
                original.bank = false;
                for grade in [0.12, 1e6] {
                    let path = planner.route(a, b, grade);
                    assert_eq!(path, original.route(a, b, grade));
                    assert_eq!(path.is_none(), closed);
                    if closed { assert!(planner.slots.is_empty(), "disconnected banks expanded heading states"); }
                }
            }
        }
    }

    #[test]
    fn graded_bridge_retries_keep_paths_and_usable_directed_grades() {
        let n = 40;
        let width = 160.0;
        let height: Vec<f32> = (0..n * n)
            .map(|i| {
                let (x, y) = ((i % n) as f64 * 4.0, (i / n) as f64 * 4.0);
                (0.02 * x + 5.0 * (x / 13.0).sin() + 1.6 * (y / 9.0).cos()) as f32
            })
            .collect();
        let water: Vec<u8> = (0..n * n)
            .map(|i| {
                let (x, y) = (i % n, i / n);
                u8::from((27..30).contains(&x) || (13..17).contains(&x) && (12..22).contains(&y))
            })
            .collect();
        let surface = Surface {
            geometry: None, width, n, height: &height, water: &water,
            interpolation: Default::default(),
        };
        let bounds = (4.3, 5.1, 147.2, 140.8);
        let p = |x, y| Point { x, y };
        let west = p(33.1, 60.7);
        let pairs = [
            (west, p(91.7, 64.2)), // route must go around the pond
            (west, p(131.1, 66.8)), // disconnected across the river
            (p(81.1, 85.4), p(89.3, 103.3)), // dry slope
        ];
        let max_grade = 0.17;
        let relaxed = 2.0 * max_grade;
        let limit = relaxed + 1e-8;
        let path_bits = |path: Option<Vec<Point>>| {
            path.map(|points| points.into_iter().map(|p| (p.x.to_bits(), p.y.to_bits())).collect::<Vec<_>>())
        };
        let mut cached_heights = false;
        let mut clipped_edge = false;
        for planner in [RoutePlanner::new, RoutePlanner::bank] {
            for (start, end) in pairs {
                for (a, b) in [(start, end), (end, start)] {
                    let mut exact = planner(surface, bounds);
                    let mut clipped = planner(surface, bounds);
                    clipped.edge_limit = Some(limit);
                    for grade in [max_grade, relaxed, max_grade] {
                        assert_eq!(
                            path_bits(clipped.bridge_approach(a, b, grade)),
                            path_bits(exact.bridge_approach(a, b, grade)),
                            "{a:?} to {b:?} at {grade}",
                        );
                        cached_heights |= clipped.lattice_heights.as_ref()
                            .is_some_and(|cache| cache.values.iter().any(|height| height.is_finite()));
                        for (candidate, reference) in [(&clipped.grades, &exact.grades), (&clipped.directed, &exact.directed)] {
                            assert_eq!(candidate.len(), reference.len());
                            for (&got, &expected) in candidate.iter().zip(reference) {
                                clipped_edge |= expected.is_finite() && expected > limit;
                                let expected = if expected > limit { f64::INFINITY } else { expected };
                                assert_eq!(got.to_bits(), expected.to_bits());
                            }
                        }
                    }
                    let mut reference = planner(surface, bounds);
                    let expected = reference.bridge_approach(a, b, max_grade)
                        .or_else(|| reference.bridge_approach(a, b, relaxed));
                    assert_eq!(
                        path_bits(planner(surface, bounds).graded_bridge_approach(a, b, max_grade)),
                        path_bits(expected),
                    );
                }
            }
        }
        assert!(cached_heights);
        assert!(clipped_edge);
    }

    #[test]
    fn put_off_searches_leave_the_routes_and_grade_cache_of_running_them() {
        let n = 64;
        let width = 320.0;
        // A slope with ripples: the two directions of an edge differ in their last bits.
        let height: Vec<f32> = (0..n * n)
            .map(|i| {
                let x = (i % n) as f64 * 5.0 + 2.5;
                let y = (i / n) as f64 * 5.0 + 2.5;
                (0.02 * x + 1.5 * (x / 17.0).sin() + (y / 11.0).cos()) as f32
            })
            .collect();
        // A river from edge to edge and a pond on its west bank.
        let water: Vec<u8> = (0..n * n)
            .map(|i| {
                let (x, y) = (i % n, i / n);
                u8::from((30..32).contains(&x) || (18..22).contains(&x) && (26..36).contains(&y))
            })
            .collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let bounds = (10.0, 10.0, 310.0, 310.0);
        let mut planner = RoutePlanner::new(surface, bounds);
        // The reference runs every search when asked: no flood, no remembered answer.
        let mut reference = RoutePlanner::new(surface, bounds);
        reference.plain = true;
        let west = Point { x: 60.3, y: 150.2 };
        let south = Point { x: 40.7, y: 250.3 };
        let far = [Point { x: 250.1, y: 160.4 }, Point { x: 251.7, y: 120.9 }];
        let behind_pond = Point { x: 130.6, y: 151.3 };
        let queries = [
            (west, far[0]),
            (west, far[1]),
            (west, behind_pond),
            (west, far[0]),
            (south, far[1]),
            (west, Point { x: 70.5, y: 100.4 }),
            (south, behind_pond),
        ];
        for (k, &(a, b)) in queries.iter().enumerate() {
            assert_eq!(planner.route(a, b, 0.5), reference.route(a, b, 0.5), "query {k}");
            if k == 1 {
                assert_eq!(planner.put_off.len(), 2);
                assert!(planner.slots.is_empty(), "a fruitless search ran");
            }
            if k == 2 {
                assert!(planner.put_off.is_empty(), "the search ran before the ones put off");
                assert!(planner.route(a, b, 0.5).is_some_and(|path| path.len() > 2));
            }
        }
        planner.run_put_off();
        assert!(reference.route(west, far[0], 0.5).is_none());
        assert!(
            planner.grades.iter().map(|g| g.to_bits()).eq(reference.grades.iter().map(|g| g.to_bits())),
            "edge grades differ from those of a planner that ran every search"
        );
    }

    #[test]
    fn feeder_planner_and_its_reachability_test_keep_the_routes_of_a_plain_planner() {
        let n = 64;
        let width = 320.0;
        let height: Vec<f32> = (0..n * n)
            .map(|i| {
                let x = (i % n) as f64 * 5.0 + 2.5;
                let y = (i / n) as f64 * 5.0 + 2.5;
                (0.02 * x + 1.5 * (x / 17.0).sin() + (y / 11.0).cos()) as f32
            })
            .collect();
        // A river from edge to edge and a pond on its west bank.
        let water: Vec<u8> = (0..n * n)
            .map(|i| {
                let (x, y) = (i % n, i / n);
                u8::from((30..32).contains(&x) || (18..22).contains(&x) && (26..36).contains(&y))
            })
            .collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let bounds = (10.0, 10.0, 310.0, 310.0);
        let west = Point { x: 60.3, y: 150.2 };
        let bits = |path: Option<Vec<Point>>| path.map(|p| p.iter().map(|q| (q.x.to_bits(), q.y.to_bits())).collect::<Vec<_>>());
        let top = 0.5;
        let mut found = [false, false];
        for end in [Point { x: 250.1, y: 160.4 }, Point { x: 130.6, y: 151.3 }, Point { x: 70.5, y: 100.4 }] {
            let mut feeder = RoutePlanner::feeder(surface, bounds, top);
            let mut plain = RoutePlanner::new(surface, bounds);
            let reachable = feeder.reachable(end, west, top);
            found[usize::from(reachable)] = true;
            for grade in [0.04, 0.12, top] {
                let route = feeder.route(end, west, grade);
                assert!(reachable || route.is_none(), "a route the reachability test ruled out");
                assert_eq!(bits(route), bits(plain.route(end, west, grade)), "{end:?} at {grade}");
            }
        }
        assert_eq!(found, [true, true]);
    }

    #[test]
    fn adaptation_keeps_a_cheaper_contour_detour_even_when_direct_grade_is_legal() {
        let n = 65;
        let width = 520.0;
        let height: Vec<_> = (0..n * n)
            .map(|i| {
                let x = (i % n) as f64 * width / n as f64 + 4.0 - 260.0;
                let y = (i / n) as f64 * width / n as f64 + 4.0 - 260.0;
                (20.0 + 30.0 * (-(x * x + y * y) / 10000.0).exp()) as f32
            })
            .collect();
        let water = vec![0; height.len()];
        let surface = Surface {
            geometry: None,
            width,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let a = Point { x: 70.0, y: 260.0 };
        let b = Point { x: 450.0, y: 260.0 };
        let mut planner = RoutePlanner::new(surface, (30.0, 30.0, 490.0, 490.0));
        assert_eq!(planner.route(a, b, 0.3).unwrap().len(), 2);
        planner.set_adaptation(1.0);
        let path = planner.route(a, b, 0.3).unwrap();
        assert!(path.iter().any(|p| (p.y - 260.0).abs() > 40.0), "{path:?}");
        let cost: f64 = path
            .windows(2)
            .map(|p| {
                planner.cost(
                    distance(p[0], p[1]),
                    segment_grade(surface, p[0], p[1]),
                    0.3,
                )
            })
            .sum();
        assert!(cost < planner.cost(distance(a, b), segment_grade(surface, a, b), 0.3));
        assert!(path_clear(surface, &path, 0.3));
    }

    #[test]
    fn grade_detects_crest_and_bilinear_derivative() {
        let height = [0.0, 10.0, 0.0, 0.0, 10.0, 0.0, 0.0, 10.0, 0.0];
        let surface = Surface {
            geometry: None,
            width: 30.0,
            n: 3,
            height: &height,
            water: &[0; 9],
            interpolation: Default::default(),
        };
        let a = Point { x: 5.0, y: 15.0 };
        let b = Point { x: 25.0, y: 15.0 };
        assert!((segment_grade(surface, a, b) - 1.0).abs() < 1e-9);
        assert!(!segment_clear(surface, a, b, 0.15));

        let surface = Surface {
            geometry: None,
            width: 20.0,
            n: 2,
            height: &[0.0, 0.0, 0.0, 10.0],
            water: &[0; 4],
            interpolation: Default::default(),
        };
        let a = Point { x: 5.0, y: 5.0 };
        let b = Point { x: 15.0, y: 15.0 };
        assert!((segment_grade(surface, a, b) - 2.0_f64.sqrt()).abs() < 1e-9);
    }

    #[test]
    fn routes_around_water_without_corner_cutting_and_keeps_endpoints() {
        let n = 40;
        let height = vec![0.0; n * n];
        let mut water = vec![0; n * n];
        for y in 12..28 {
            for x in 18..22 {
                water[y * n + x] = 1;
            }
        }
        let surface = Surface {
            geometry: None,
            width: 200.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let a = Point { x: 50.3, y: 100.2 };
        let b = Point { x: 149.1, y: 101.7 };
        let mut planner = RoutePlanner::new(surface, (0.0, 0.0, 200.0, 200.0));
        let route = planner.route(a, b, 0.12).unwrap();
        assert!(route.len() > 2);
        assert_eq!(route[0].x, a.x);
        assert_eq!(route[0].y, a.y);
        assert_eq!(route.last().unwrap().x, b.x);
        assert_eq!(route.last().unwrap().y, b.y);
        assert!(path_clear(surface, &route, 0.12));
        assert_eq!(
            serde_json::to_string(&route).unwrap(),
            serde_json::to_string(&planner.route(a, b, 0.12).unwrap()).unwrap()
        );
        // A long diagonal barely entering a wet corner must also be rejected.
        assert!(!segment_clear(
            surface,
            Point { x: 80.0, y: 50.0 },
            Point { x: 110.1, y: 80.0 },
            0.12
        ));
    }

    #[test]
    fn steep_terrain_needs_a_longer_route_or_explicit_stair_limit() {
        let n = 48;
        let height: Vec<_> = (0..n * n).map(|i| (i % n) as f32 * 5.0 * 0.24).collect();
        let water = vec![0; n * n];
        let surface = Surface {
            geometry: None,
            width: 240.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let a = Point { x: 80.0, y: 120.0 };
        let b = Point { x: 120.0, y: 120.0 };
        let mut planner = RoutePlanner::new(surface, (20.0, 20.0, 220.0, 220.0));
        let road = planner.route(a, b, 0.12).unwrap();
        assert!(path_clear(surface, &road, 0.12));
        assert!(road.windows(2).map(|p| distance(p[0], p[1])).sum::<f64>() > 80.0);
        let stairs = planner.route(a, b, 0.5).unwrap();
        assert_eq!(stairs.len(), 2);
        assert!(!path_clear(surface, &stairs, 0.12));
    }

    #[test]
    fn hairpin_legs_curve_and_their_tip_is_rounded() {
        let n = 48;
        let (height, water) = (vec![0.0; n * n], vec![0; n * n]);
        let surface = Surface { geometry: None, width: 240.0, n, height: &height, water: &water, interpolation: Default::default() };
        let planner = RoutePlanner::new(surface, (20.0, 20.0, 220.0, 220.0));
        let path: Vec<Point> = [(40.0, 60.0), (140.0, 80.0), (40.0, 110.0)].iter().map(|&(x, y)| Point { x, y }).collect();
        let curved = planner.curve_hairpins(path.clone(), 0.12, None);
        assert_eq!((curved[0], curved[curved.len() - 1]), (path[0], path[2]));
        let turn = |w: &[Point]| ((w[2].y - w[1].y).atan2(w[2].x - w[1].x) - (w[1].y - w[0].y).atan2(w[1].x - w[0].x)).cos();
        assert!(curved.windows(3).all(|w| turn(w) > 0.6), "the tip stayed sharp");
        assert!(path_clear(surface, &curved, 0.12));
        let off = |p: Point| g::distance(p, path[0], path[1]).0.min(g::distance(p, path[1], path[2]).0);
        assert!(curved.iter().map(|&p| off(p)).fold(0.0, f64::max) > 2.0, "the legs stayed straight");
        // A path without a hairpin is untouched.
        let plain = vec![path[0], path[1], Point { x: 200.0, y: 120.0 }];
        assert_eq!(planner.curve_hairpins(plain.clone(), 0.12, None), plain);
    }

    #[test]
    fn continuous_water_barrier_has_no_dry_route() {
        let n = 32;
        let height = vec![0.0; n * n];
        let mut water = vec![0; n * n];
        for y in 0..n {
            water[y * n + 16] = 3;
        }
        let surface = Surface {
            geometry: None,
            width: 160.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let mut planner = RoutePlanner::new(surface, (30.0, 30.0, 130.0, 130.0));
        assert!(
            planner
                .route(Point { x: 60.0, y: 80.0 }, Point { x: 100.0, y: 80.0 }, 0.2)
                .is_none()
        );
    }

    #[test]
    fn constrained_route_respects_holes_concavity_and_boundary_endpoints() {
        let n = 64;
        let height = vec![0.0; n * n];
        let water = vec![0; n * n];
        let surface = Surface {
            geometry: None,
            width: 256.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let mut planner = RoutePlanner::new(surface, (0.0, 0.0, 256.0, 256.0));
        let mut region = g::rectangle(20.0, 20.0, 220.0, 220.0);
        region
            .holes
            .push(g::rectangle(90.0, 40.0, 110.0, 150.0).outer);
        let a = Point { x: 20.0, y: 80.0 };
        let b = Point { x: 220.0, y: 80.0 };
        assert_eq!(planner.route(a, b, 0.12).unwrap().len(), 2);
        let path = planner.route_within(a, b, 0.12, &region).unwrap();
        assert!(path.len() > 2);
        assert!(path.windows(2).all(|p| inside(&region, p[0], p[1])));
        assert_eq!(path[0].x, a.x);
        assert_eq!(path.last().unwrap().x, b.x);
        // Shape validity is per query and never poisons physical edge caches.
        assert_eq!(planner.route(a, b, 0.12).unwrap().len(), 2);
        let concave = Shape {
            outer: vec![
                Point { x: 20.0, y: 20.0 },
                Point { x: 220.0, y: 20.0 },
                Point { x: 220.0, y: 220.0 },
                Point { x: 140.0, y: 220.0 },
                Point { x: 140.0, y: 70.0 },
                Point { x: 100.0, y: 70.0 },
                Point { x: 100.0, y: 220.0 },
                Point { x: 20.0, y: 220.0 },
            ],
            holes: vec![],
        };
        let path = planner
            .route_within(
                Point { x: 60.0, y: 180.0 },
                Point { x: 180.0, y: 180.0 },
                0.12,
                &concave,
            )
            .unwrap();
        assert!(path.iter().any(|p| p.y <= 70.0));
        assert!(path.windows(2).all(|p| inside(&concave, p[0], p[1])));

        let mut water = water.clone();
        for y in 0..50 {
            for x in 23..28 {
                water[y * n + x] = 3;
            }
        }
        let surface = Surface {
            water: &water,
            ..surface
        };
        let mut planner = RoutePlanner::new(surface, (0.0, 0.0, 256.0, 256.0));
        let limited = g::rectangle(20.0, 20.0, 220.0, 180.0);
        assert!(
            planner.route(a, b, 0.12).is_some(),
            "dry detour exists below the river end"
        );
        assert!(
            planner.route_within(a, b, 0.12, &limited).is_none(),
            "detour must not leave the footprint"
        );
    }
}
