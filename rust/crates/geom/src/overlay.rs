use crate::{Point, Shape, normalized, polygon, signed};
use geo::bool_ops::{FillRule, OpType};
use geo::{Area, BooleanOps, Coord, LineString, Polygon};
use i_overlay::float::overlay::{FloatOverlay, OverlayOptions};
use std::cell::{Cell, OnceCell};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

pub fn shapes(p: geo::MultiPolygon<f64>) -> Vec<Shape> {
    fn ring(l: &LineString<f64>, approximate: &mut bool) -> Vec<Point> {
        let mut r: Vec<_> = l.0.iter().map(|p| Point { x: p.x, y: p.y }).collect();
        if r.len() > 1
            && (r[0].x - r[r.len() - 1].x).abs() + (r[0].y - r[r.len() - 1].y).abs() < 1e-8
        {
            *approximate |= r[0].x != r[r.len() - 1].x || r[0].y != r[r.len() - 1].y;
            r.pop();
        }
        r.dedup_by(|a, b| {
            let close = (a.x - b.x).hypot(a.y - b.y) < 1e-7;
            *approximate |= close && (a.x != b.x || a.y != b.y);
            close
        });
        r
    }
    fn exact_ring(l: &LineString<f64>) -> Vec<Point> {
        let mut r: Vec<_> = l.0.iter().map(|p| Point { x: p.x, y: p.y }).collect();
        if r.len() > 1 && r[0].x == r[r.len() - 1].x && r[0].y == r[r.len() - 1].y {
            r.pop();
        }
        r
    }
    p.0.into_iter()
        .filter(|p| p.unsigned_area() > 0.01)
        .map(|p| {
            #[cfg(any(test, feature = "test-support"))]
            crate::test_support::record_conversion(0);
            let mut approximate = false;
            let converted = normalized(Shape {
                outer: ring(p.exterior(), &mut approximate),
                holes: p
                    .interiors()
                    .iter()
                    .map(|h| ring(h, &mut approximate))
                    .collect(),
            });
            // Removing a distinct, near-coincident vertex can turn a valid raw
            // overlay ring into a crossing. Check only approximated rings and
            // keep the raw boundary if simplification would invalidate it.
            if approximate {
                use geo::Validation;
                #[cfg(any(test, feature = "test-support"))]
                crate::test_support::record_conversion(1);
                if !polygon(&converted).is_valid() {
                    #[cfg(any(test, feature = "test-support"))]
                    crate::test_support::record_conversion(2);
                    if p.is_valid() {
                        #[cfg(any(test, feature = "test-support"))]
                        crate::test_support::record_conversion(3);
                        return normalized(Shape {
                            outer: exact_ring(p.exterior()),
                            holes: p.interiors().iter().map(exact_ring).collect(),
                        });
                    }
                }
            }
            converted
        })
        .filter(|p| p.outer.len() >= 3)
        .collect()
}

pub fn intersection(a: &Shape, b: &Shape) -> Vec<Shape> {
    overlay(
        || vec![a.clone(), b.clone()],
        || span([a, b]),
        |r| intersect_operands(operand(a, r).as_ref(), operand(b, r).as_ref()),
        // Conservative: an unresolvable piece claims no area.
        Vec::new,
    )
}
pub fn difference(a: &Shape, b: &Shape) -> Vec<Shape> {
    overlay(
        || vec![a.clone(), b.clone()],
        || span([a, b]),
        |r| subtract_operands(operand(a, r), operand(b, r).as_ref()),
        // Conservative: never claim area that may lie inside `b`.
        Vec::new,
    )
}

// Most cadastral cuts intersect two small exterior rings. Keep the split,
// graph and extraction buffers for the next cut on this worker. Complex
// outlines continue through geo so a coastline cannot size the worker cache.
const SMALL_RING_POINTS: usize = 64;
struct SmallOverlay {
    solver: FloatOverlay<[f64; 2], f64>,
    subject: Vec<[f64; 2]>,
    clip: Vec<[f64; 2]>,
}
thread_local! {
    static SMALL_OVERLAY: Cell<Option<Box<SmallOverlay>>> = const { Cell::new(None) };
}

fn binary_overlay(subject: &Polygon<f64>, clip: &Polygon<f64>, op: OpType) -> Vec<Shape> {
    let small = |p: &Polygon<f64>| {
        p.interiors().is_empty() && (4..=SMALL_RING_POINTS + 1).contains(&p.exterior().0.len())
    };
    if !small(subject) || !small(clip) {
        return shapes(subject.boolean_op(clip, op));
    }
    let contours = SMALL_OVERLAY.with(|slot| {
        // A panic drops this solver. The retry starts with fresh buffers.
        let mut scratch = slot.take().unwrap_or_else(|| {
            Box::new(SmallOverlay {
                solver: FloatOverlay::new_empty(OverlayOptions::ogc(), Default::default(), 0),
                subject: Vec::new(),
                clip: Vec::new(),
            })
        });
        let copy_path = |p: &Polygon<f64>, to: &mut Vec<[f64; 2]>| {
            // geo passes the implicitly closed path to i_overlay.
            let ring = &p.exterior().0;
            to.clear();
            to.extend(ring[..ring.len() - 1].iter().map(|c| [c.x, c.y]));
        };
        let SmallOverlay {
            solver,
            subject: a,
            clip: b,
        } = scratch.as_mut();
        copy_path(subject, a);
        copy_path(clip, b);
        // reinit derives the adapter from both current paths, in the same
        // order as geo. OGC has a zero area threshold on every adapter.
        solver.reinit_with_subj_and_clip(a.as_slice(), b.as_slice());
        let out = solver.overlay(op.into(), FillRule::EvenOdd);
        slot.set(Some(scratch));
        out
    });
    polygons(contours)
}

/// The contours of an overlay as shapes, closed as geo closes them.
fn polygons(contours: Vec<Vec<Path>>) -> Vec<Shape> {
    let polygons = contours
        .into_iter()
        .map(|shape| {
            let mut rings = shape.into_iter().map(|path| {
                let mut line = LineString(path.into_iter().map(|[x, y]| Coord { x, y }).collect());
                line.close();
                line
            });
            Polygon::new(
                rings.next().unwrap_or_else(LineString::empty),
                rings.collect(),
            )
        })
        .collect();
    shapes(geo::MultiPolygon(polygons))
}

fn intersect_operands(p: Option<&Polygon<f64>>, q: Option<&Polygon<f64>>) -> Vec<Shape> {
    match (p, q) {
        (Some(p), Some(q)) => binary_overlay(p, q, OpType::Intersection),
        _ => Vec::new(),
    }
}

fn subtract_operands(p: Option<Polygon<f64>>, q: Option<&Polygon<f64>>) -> Vec<Shape> {
    match (p, q) {
        (Some(p), Some(q)) => binary_overlay(&p, q, OpType::Difference),
        (Some(p), None) => shapes(geo::MultiPolygon(vec![p])),
        (None, _) => Vec::new(),
    }
}

/// Fixed second operand for repeated intersections or differences.
/// The first overlay attempt reuses its exactly reduced polygon. Retries
/// reduce the original shape at the tolerance of the current operation.
///
/// A long outline (a region's coast or river network) is cut into tiles: a subject meets the part
/// around it, on the integer grid of the whole operation, so it is cut where the whole outline cuts it.
pub struct PreparedClip {
    shape: Shape,
    bounds: OperandBounds,
    exact: OnceLock<Option<Polygon<f64>>>,
    tiles: ClipTiles,
}

impl PreparedClip {
    pub fn new(shape: Shape) -> Self {
        Self {
            bounds: OperandBounds::EMPTY.include(&shape),
            shape,
            exact: OnceLock::new(),
            tiles: ClipTiles::default(),
        }
    }

    pub fn shape(&self) -> &Shape {
        &self.shape
    }

    pub fn intersection(&self, subject: &Shape) -> Vec<Shape> {
        self.apply(subject, OpType::Intersection)
    }

    pub fn difference(&self, subject: &Shape) -> Vec<Shape> {
        self.apply(subject, OpType::Difference)
    }

    fn apply(&self, subject: &Shape, op: OpType) -> Vec<Shape> {
        self.reduced(subject, |p, q, whole| match (&p, q) {
            (Some(near), Some(clip)) if whole => match self.tiles.near(clip, near) {
                Some(part) => tiled_overlay(near, &part, self.tiles.corners(clip), op),
                None => binary_overlay(near, clip, op),
            },
            _ if matches!(op, OpType::Difference) => subtract_operands(p, q),
            _ => intersect_operands(p.as_ref(), q),
        })
    }

    /// Runs `op` on the reduced operands; its last argument tells the exact attempt from the retries.
    fn reduced(
        &self,
        subject: &Shape,
        op: impl Fn(Option<Polygon<f64>>, Option<&Polygon<f64>>, bool) -> Vec<Shape>,
    ) -> Vec<Shape> {
        overlay(
            || vec![subject.clone(), self.shape.clone()],
            || self.bounds.include(subject).unit(),
            |reduce| {
                let subject = operand(subject, reduce);
                if matches!(reduce, Reduce::Exact) {
                    let clip = self.exact.get_or_init(|| operand(&self.shape, reduce));
                    op(subject, clip.as_ref(), true)
                } else {
                    op(subject, operand(&self.shape, reduce).as_ref(), false)
                }
            },
            Vec::new,
        )
    }
}

type Path = Vec<[f64; 2]>;
/// Outlines with fewer vertices are used whole.
const TILED_POINTS: usize = 256;
/// Tile sides (m), each level cut from the one before.
const TILE_SIDES: [f64; 2] = [8192.0, 512.0];

/// Parts of a long outline around the tiles its subjects lie in, cut on demand.
#[derive(Default)]
struct ClipTiles {
    /// The outline's opposite corners; `None` for a short outline.
    corners: OnceLock<Option<[[f64; 2]; 2]>>,
    /// By level and tile; `None`: the outline cannot be cut there, the whole of it is used.
    parts: Mutex<HashMap<(usize, i64, i64), Option<Arc<Vec<Path>>>>>,
}

impl ClipTiles {
    fn corners(&self, clip: &Polygon<f64>) -> Option<[[f64; 2]; 2]> {
        *self.corners.get_or_init(|| {
            let points = || std::iter::once(clip.exterior()).chain(clip.interiors()).flat_map(|r| &r.0);
            (points().count() >= TILED_POINTS).then(|| {
                points().fold([[f64::INFINITY; 2], [f64::NEG_INFINITY; 2]], |[lo, hi], c| {
                    [[lo[0].min(c.x), lo[1].min(c.y)], [hi[0].max(c.x), hi[1].max(c.y)]]
                })
            })
        })
    }

    /// The rings of `clip` around `subject`: every one of its edges that comes near the subject, whole.
    fn near(&self, clip: &Polygon<f64>, subject: &Polygon<f64>) -> Option<Arc<Vec<Path>>> {
        self.corners(clip)?;
        let (lo, hi) = subject.exterior().0.iter().fold(([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]), |(lo, hi), c| {
            ([lo[0].min(c.x), lo[1].min(c.y)], [hi[0].max(c.x), hi[1].max(c.y)])
        });
        let extent = (hi[0] - lo[0]).max(hi[1] - lo[1]);
        let level = TILE_SIDES.iter().rposition(|side| extent <= *side)?;
        self.tile(clip, level, lo)
    }

    /// The part around the tile holding `p`; it serves every subject up to one tile side long starting there.
    fn tile(&self, clip: &Polygon<f64>, level: usize, p: [f64; 2]) -> Option<Arc<Vec<Path>>> {
        let side = TILE_SIDES[level];
        let (tx, ty) = ((p[0] / side).floor(), (p[1] / side).floor());
        let key = (level, tx as i64, ty as i64);
        let lock = || self.parts.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(known) = lock().get(&key) {
            return known.clone();
        }
        let corner = [tx * side, ty * side];
        let coarse = (level > 0).then(|| self.tile(clip, level - 1, corner)).flatten();
        let reach = [corner, [corner[0] + 2.0 * side, corner[1] + 2.0 * side]];
        let part = match coarse {
            Some(rings) => clipped_rings(rings.iter().cloned(), reach, side * 0.5),
            None => clipped_rings(
                std::iter::once(clip.exterior())
                    .chain(clip.interiors())
                    .map(|r| r.0[..r.0.len().saturating_sub(1)].iter().map(|c| [c.x, c.y]).collect()),
                reach,
                side * 0.5,
            ),
        }
        .map(Arc::new);
        lock().insert(key, part.clone());
        part
    }
}

/// The rings cut to the box `reach` grown by `margin`, when no edge within 1 m of `reach` is
/// shortened by it.
fn clipped_rings(rings: impl Iterator<Item = Path>, reach: [[f64; 2]; 2], margin: f64) -> Option<Vec<Path>> {
    let ([x0, y0], [x1, y1]) = (reach[0], reach[1]);
    let (cx0, cy0, cx1, cy1) = (x0 - margin, y0 - margin, x1 + margin, y1 + margin);
    let mut out = Vec::new();
    for mut ring in rings {
        let held = |p: &[f64; 2]| p[0] >= cx0 && p[0] <= cx1 && p[1] >= cy0 && p[1] <= cy1;
        if !ring.iter().all(held) {
            for (i, a) in ring.iter().enumerate() {
                let b = &ring[(i + 1) % ring.len()];
                let near = a[0].max(b[0]) >= x0 - 1.0 && a[0].min(b[0]) <= x1 + 1.0
                    && a[1].max(b[1]) >= y0 - 1.0 && a[1].min(b[1]) <= y1 + 1.0;
                if near && !(held(a) && held(b)) {
                    return None;
                }
            }
            for (axis, sign, limit) in [(0, 1.0, cx0), (0, -1.0, cx1), (1, 1.0, cy0), (1, -1.0, cy1)] {
                let depth = |p: &[f64; 2]| sign * (p[axis] - limit);
                let mut cut: Path = Vec::with_capacity(ring.len().min(1024));
                for (i, p) in ring.iter().enumerate() {
                    let q = &ring[(i + 1) % ring.len()];
                    let (dp, dq) = (depth(p), depth(q));
                    if dp >= 0.0 {
                        cut.push(*p);
                    }
                    if (dp >= 0.0) != (dq >= 0.0) {
                        let t = dp / (dp - dq);
                        cut.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
                    }
                }
                ring = cut;
            }
            ring.dedup();
        }
        if ring.len() >= 3 {
            out.push(ring);
        }
    }
    Some(out)
}

/// `binary_overlay` of a subject with the tile of a long outline. The outline's corners, as
/// one-point paths without any edge, keep the integer grid of the overlay with the whole outline.
fn tiled_overlay(subject: &Polygon<f64>, part: &[Path], corners: Option<[[f64; 2]; 2]>, op: OpType) -> Vec<Shape> {
    let open = |r: &LineString<f64>| r.0[..r.0.len().saturating_sub(1)].iter().map(|c| [c.x, c.y]).collect::<Path>();
    let paths: Vec<Path> = std::iter::once(subject.exterior()).chain(subject.interiors()).map(open).collect();
    let clip: Vec<Path> = part.iter().cloned().chain(corners.into_iter().flatten().map(|p| vec![p])).collect();
    let contours = FloatOverlay::with_subj_and_clip_custom(&paths, &clip, OverlayOptions::ogc(), Default::default())
        .overlay(op.into(), FillRule::EvenOdd);
    polygons(contours)
}

/// A borrowed first operand for several intersections with simple rings.
/// The exact preparation is local to the caller and survives across cuts.
/// Each operation keeps its joint bounds and prepares both originals again
/// if the solver retries with a different tolerance.
pub struct PreparedSubject<'a> {
    shape: &'a Shape,
    exact: OnceCell<Option<Polygon<f64>>>,
}

impl<'a> PreparedSubject<'a> {
    pub fn new(shape: &'a Shape) -> Self {
        Self {
            shape,
            exact: OnceCell::new(),
        }
    }

    pub fn intersect_ring(&self, clip: &[Point]) -> Vec<Shape> {
        overlay(
            || vec![self.shape.clone(), Shape { outer: clip.to_vec(), holes: vec![] }],
            || {
                OperandBounds::EMPTY
                    .include(self.shape)
                    .include_ring(clip)
                    .unit()
            },
            |reduce| {
                let reduced_subject;
                let subject = if matches!(reduce, Reduce::Exact) {
                    self.exact.get_or_init(|| operand(self.shape, reduce))
                } else {
                    reduced_subject = operand(self.shape, reduce);
                    &reduced_subject
                };
                let clip = operand_rings(clip, &[], reduce);
                intersect_operands(subject.as_ref(), clip.as_ref())
            },
            Vec::new,
        )
    }
}

/// Subtract a region of already unioned polygons in a single overlay.
pub fn difference_many(subject: &Shape, clips: &[Shape]) -> Vec<Shape> {
    overlay(
        || std::iter::once(subject).chain(clips).cloned().collect(),
        || span(std::iter::once(subject).chain(clips.iter())),
        |r| {
            let Some(p) = operand(subject, r) else {
                return Vec::new();
            };
            let clips = geo::MultiPolygon(clips.iter().filter_map(|w| operand(w, r)).collect());
            shapes(p.difference(&clips))
        },
        // Conservative: do not claim area that may lie inside any clip.
        Vec::new,
    )
}

/// i_overlay maps operands to an integer grid with a unit set by their extent.
/// Thin spikes and slivers can collapse and produce self-overlapping rings
/// that the hole binder cannot handle. Reduce operands exactly first, keeping
/// surviving coordinates fixed. On panic, retry with sub-grid sliver removal,
/// then with snapped operands, before returning a conservative result.
const SLIVER_UNITS: f64 = 4.0;
/// Retry grid (m): operands snapped to 1 mm (then 1 cm) and reduced exactly.
const GRID: f64 = 1e-3;
// Match the overlay output cutoff: rings below 0.01 m² reserve no land.
const MIN_RING_AREA: f64 = 0.01;
/// Overlays that still failed and returned their documented conservative result.
static FALLBACKS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
pub fn overlay_fallbacks() -> usize {
    FALLBACKS.load(std::sync::atomic::Ordering::Relaxed)
}
thread_local! {
    static RETRIES: Cell<usize> = const { Cell::new(0) };
}
/// Overlays on this thread whose exact attempt panicked and went to the retry ladder.
pub fn overlay_retries() -> usize {
    RETRIES.with(Cell::get)
}
#[derive(Clone, Copy)]
enum Reduce {
    Exact,
    /// Tolerance in metres; coordinates are otherwise untouched.
    Within(f64),
    /// Snap to this grid (m) and reduce exactly.
    Grid(f64),
}

#[derive(Clone, Copy)]
struct OperandBounds {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

impl OperandBounds {
    const EMPTY: Self = Self {
        min_x: f64::MAX,
        min_y: f64::MAX,
        max_x: f64::MIN,
        max_y: f64::MIN,
    };

    fn include(self, shape: &Shape) -> Self {
        self.include_ring(&shape.outer)
    }

    fn include_ring(mut self, outer: &[Point]) -> Self {
        for p in outer {
            if p.x.is_finite() && p.y.is_finite() {
                self.min_x = self.min_x.min(p.x);
                self.min_y = self.min_y.min(p.y);
                self.max_x = self.max_x.max(p.x);
                self.max_y = self.max_y.max(p.y);
            }
        }
        self
    }

    /// i_overlay's integer unit (m) over the original operand bounds.
    fn unit(self) -> f64 {
        let half = (self.max_x - self.min_x).max(self.max_y - self.min_y) * 0.5;
        if half > 0.0 && half.is_finite() {
            (half.log2().floor() - 29.0).exp2()
        } else {
            0.0
        }
    }
}

/// i_overlay's integer unit (m) for an operation over these shapes.
fn span<'s>(shapes: impl IntoIterator<Item = &'s Shape>) -> f64 {
    shapes
        .into_iter()
        .fold(OperandBounds::EMPTY, OperandBounds::include)
        .unit()
}

/// Run `op` on exactly reduced operands; if i_overlay panics, retry with the
/// sub-resolution reduction, then on 1 mm and 1 cm snapped operands, then
/// return `conservative()` (counted by `overlay_fallbacks`). Only the overlay
/// itself is guarded; with panic=abort (wasm) it is a plain call.
fn overlay<T>(
    inputs: impl FnOnce() -> Vec<Shape>,
    unit: impl FnOnce() -> f64,
    op: impl Fn(Reduce) -> T,
    conservative: impl FnOnce() -> T,
) -> T {
    if let Ok(out) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| op(Reduce::Exact))) {
        return out;
    }
    RETRIES.with(|n| n.set(n.get() + 1));
    #[cfg(not(target_arch = "wasm32"))]
    if std::env::var("URBAN_PROFILE").is_ok() {
        report_panic(&inputs());
    }
    #[cfg(target_arch = "wasm32")]
    let _ = inputs;
    // Only the retry tolerance needs a scan of the original operand bounds.
    let ladder = [
        Reduce::Within(SLIVER_UNITS * unit()),
        Reduce::Grid(GRID),
        Reduce::Grid(GRID * 10.0),
    ];
    for r in ladder {
        if let Ok(out) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| op(r))) {
            return out;
        }
    }
    FALLBACKS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    conservative()
}

/// `URBAN_PROFILE`: the operands of the first overlays whose exact attempt panicked, as JSON
/// `Shape`s in the temporary directory (`urban-overlay-panic-geom-<n>.json`), so they can be
/// replayed in a test.
#[cfg(not(target_arch = "wasm32"))]
fn report_panic(shapes: &[Shape]) {
    static DUMPED: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let n = DUMPED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let ring = |r: &[Point]| format!("[{}]", r.iter().map(|p| format!("{{\"x\":{:?},\"y\":{:?}}}", p.x, p.y)).collect::<Vec<_>>().join(","));
    let json = shapes.iter().map(|s| format!("{{\"outer\":{},\"holes\":[{}]}}", ring(&s.outer), s.holes.iter().map(|h| ring(h)).collect::<Vec<_>>().join(","))).collect::<Vec<_>>().join(",");
    let file = (n < 32).then(|| std::env::temp_dir().join(format!("urban-overlay-panic-geom-{n}.json")));
    let file = file.and_then(|f| std::fs::write(&f, format!("[{json}]")).ok().map(|_| f));
    eprintln!("  overlay panic in geom: {} shapes{}", shapes.len(), file.map(|f| format!(", input in {}", f.display())).unwrap_or_default());
}

#[inline]
fn redundant_edges(u: (f64, f64), v: (f64, f64), eps: f64) -> bool {
    let cross = (u.0 * v.1 - u.1 * v.0).abs();
    if eps == 0.0 {
        // The tolerance product can only be zero or NaN.
        if cross != 0.0 {
            return false;
        }
        // Each norm is bounded by the sum of its absolute components.
        // Outside this range, keep the original test: 0 * infinity is NaN.
        const MAX_COMPONENT: f64 = f64::MAX / 2.0;
        if u.0.abs() <= MAX_COMPONENT
            && u.1.abs() <= MAX_COMPONENT
            && v.0.abs() <= MAX_COMPONENT
            && v.1.abs() <= MAX_COMPONENT
        {
            return true;
        }
    }
    cross <= eps * u.0.hypot(u.1).max(v.0.hypot(v.1))
}

/// A reduced ring, counter-clockwise; `None` when it encloses no area. On a
/// grid the arithmetic is exact (integer-valued f64 in grid units).
fn reduced_ring(r: &[Point], reduce: Reduce) -> Option<Vec<Coord<f64>>> {
    let (unit, eps) = match reduce {
        Reduce::Exact => (1.0, 0.0),
        Reduce::Within(eps) => (1.0, eps),
        Reduce::Grid(g) => (g, 0.0),
    };
    let snap = |v: f64| match reduce {
        Reduce::Exact | Reduce::Within(_) => v,
        Reduce::Grid(g) => (v / g).round(),
    };
    let first = r.iter().find(|p| p.x.is_finite() && p.y.is_finite())?;
    let o = (snap(first.x), snap(first.y));
    let same = |a: (f64, f64), b: (f64, f64)| (a.0 - b.0).abs().max((a.1 - b.1).abs()) <= eps;
    // b is redundant when it lies within eps of the line of its longer edge:
    // a collinear continuation, a spike tip or one side of a thin antenna.
    let redundant = |a: (f64, f64), b: (f64, f64), c: (f64, f64)| {
        let (u, v) = ((b.0 - a.0, b.1 - a.1), (c.0 - b.0, c.1 - b.1));
        redundant_edges(u, v, eps)
    };
    // Keep room to close the ring in operand_rings without growing it.
    let mut q: Vec<(f64, f64)> = Vec::with_capacity(r.len().saturating_add(1));
    for p in r.iter().filter(|p| p.x.is_finite() && p.y.is_finite()) {
        let v = (snap(p.x) - o.0, snap(p.y) - o.1);
        if q.last().is_some_and(|&l| same(l, v)) {
            continue;
        }
        while q.len() >= 2 && redundant(q[q.len() - 2], q[q.len() - 1], v) {
            q.pop();
        }
        if !q.last().is_some_and(|&l| same(l, v)) {
            q.push(v);
        }
    }
    let mut start = 0;
    loop {
        if q.len() < start + 3 {
            return None;
        }
        let n = q.len();
        if same(q[n - 1], q[start]) || redundant(q[n - 2], q[n - 1], q[start]) {
            q.pop();
        } else if redundant(q[n - 1], q[start], q[start + 1]) {
            start += 1;
        } else {
            break;
        }
    }
    if start != 0 {
        drop(q.drain(..start));
    }
    let twice: f64 = q
        .iter()
        .zip(q.iter().cycle().skip(1))
        .map(|(a, b)| a.0 * b.1 - b.0 * a.1)
        .sum();
    if !twice.is_finite() || twice.abs() * unit * unit <= 2.0 * MIN_RING_AREA {
        return None;
    }
    if twice < 0.0 {
        q.reverse();
    }
    Some(
        q.into_iter()
            .map(|(x, y)| Coord {
                x: (x + o.0) * unit,
                y: (y + o.1) * unit,
            })
            .collect(),
    )
}
/// Remove repeated vertices, out-and-back spikes, and holes under 0.02 m².
/// Keep the remaining coordinates fixed. If the outer ring collapses, return
/// the input shape.
pub fn cleaned(s: &Shape) -> Shape {
    let ring = |r: &[Point]| {
        reduced_ring(r, Reduce::Exact).map(|c| {
            c.into_iter()
                .map(|p| Point { x: p.x, y: p.y })
                .collect::<Vec<_>>()
        })
    };
    let Some(outer) = ring(&s.outer) else {
        return s.clone();
    };
    let holes: Vec<Vec<Point>> = s
        .holes
        .iter()
        .filter_map(|h| ring(h))
        .filter(|h| signed(h).abs() >= 0.02)
        .map(|mut h| {
            h.reverse();
            h
        })
        .collect();
    // Nothing dropped: the lot stays bit for bit as it was (its identity is
    // derived from its coordinates).
    if outer.len() == s.outer.len()
        && holes.len() == s.holes.len()
        && holes.iter().zip(&s.holes).all(|(h, o)| h.len() == o.len())
    {
        return s.clone();
    }
    Shape { outer, holes }
}
/// The reduced overlay operand of a shape (holes clockwise); `None` without area.
fn operand(s: &Shape, reduce: Reduce) -> Option<Polygon<f64>> {
    operand_rings(&s.outer, &s.holes, reduce)
}

fn operand_rings(outer: &[Point], holes: &[Vec<Point>], reduce: Reduce) -> Option<Polygon<f64>> {
    let line = |mut c: Vec<Coord<f64>>, hole: bool| {
        if hole {
            c.reverse();
        }
        c.push(c[0]);
        LineString(c)
    };
    let outer = line(reduced_ring(outer, reduce)?, false);
    let holes = holes
        .iter()
        .filter_map(|h| reduced_ring(h, reduce))
        .map(|h| line(h, true))
        .collect();
    Some(Polygon::new(outer, holes))
}
/// Reduced union; if the overlay cannot resolve it, the conservative result is
/// the (possibly overlapping) inputs themselves, so coverage is never lost.
pub fn union(shapes: &[Shape]) -> Vec<Shape> {
    overlay(
        || shapes.to_vec(),
        || span(shapes),
        |r| {
            let ps: Vec<_> = shapes.iter().filter_map(|s| operand(s, r)).collect();
            self::shapes(geo::algorithm::bool_ops::unary_union(&ps))
        },
        || {
            shapes
                .iter()
                .filter_map(|s| operand(s, Reduce::Exact))
                .flat_map(|p| self::shapes(geo::MultiPolygon(vec![p])))
                .collect()
        },
    )
}

#[cfg(test)]
#[path = "conversion_topology_tests.rs"]
mod conversion_topology_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{area, rectangle};
    use std::cell::RefCell;

    /// A subject cut by the tile around it gets the very result of the whole outline.
    #[test]
    fn a_long_outline_cuts_by_tile_as_it_does_whole() {
        // A winding river 40 km long with an island, off the origin.
        let bank = |i: usize, side: f64| {
            let t = i as f64 * 13.7;
            Point { x: 1234.5 + t, y: 20_000.3 + 900.0 * (t / 1700.0).sin() + 35.0 * (t / 61.0).sin() + side * (40.0 + 11.0 * (t / 230.0).cos()) }
        };
        let mut outer: Vec<Point> = (0..3000).map(|i| bank(i, 1.0)).collect();
        outer.extend((0..3000).rev().map(|i| bank(i, -1.0)));
        let island = bank(1500, 0.0);
        let river = Shape { outer, holes: vec![rectangle(island.x - 6.0, island.y - 5.0, island.x + 6.0, island.y + 5.0).outer] };
        let clip = PreparedClip::new(river.clone());
        let (mut met, mut tiled) = (0, 0);
        for k in 0..400 {
            let at = bank((k * 7) % 2990, 0.0);
            let size = [25.0, 140.0, 500.0, 3000.0][k % 4];
            let turn = k as f64 * 0.37;
            let subject = Shape {
                outer: (0..5).map(|c| {
                    let a = turn + c as f64 * std::f64::consts::TAU / 5.0;
                    Point { x: at.x + size * 0.5 * a.cos(), y: at.y + 60.0 * (k % 3) as f64 + size * 0.5 * a.sin() }
                }).collect(),
                holes: vec![],
            };
            let (near, whole) = (operand(&subject, Reduce::Exact).unwrap(), operand(&river, Reduce::Exact).unwrap());
            tiled += usize::from(clip.tiles.near(&whole, &near).is_some_and(|part| part.iter().map(Vec::len).sum::<usize>() < 3000));
            let expected = binary_overlay(&near, &whole, OpType::Intersection);
            met += usize::from(!expected.is_empty());
            assert_eq!(clip.intersection(&subject), expected, "intersection {k}");
            assert_eq!(clip.difference(&subject), binary_overlay(&near, &whole, OpType::Difference), "difference {k}");
        }
        assert!(met > 200 && tiled > 200, "met {met}, cut by a tile {tiled}");
    }

    #[test]
    fn prepared_clip_reduces_retries_at_the_current_subject_extent() {
        let mut fixed = rectangle(-10.0, -10.0, 60.0034, 60.0);
        fixed.outer.insert(
            1,
            Point {
                x: -2.0,
                y: -10.0 + 5e-5,
            },
        );
        fixed.outer.insert(
            2,
            Point {
                x: f64::INFINITY,
                y: -1e8,
            },
        );
        fixed
            .holes
            .push(rectangle(10.00049, 12.0, 20.0, 15.0).outer);
        let clip = PreparedClip::new(fixed);

        // The fixed near-collinear vertex survives exactly and for the first
        // subject's small retry unit, but is removed for the second subject.
        let mut exact_lengths = Vec::new();
        let mut retry_lengths = Vec::new();
        for (end, expected_unit) in [(128.0, 2f64.powi(-23)), (1e8, 2f64.powi(-4))] {
            let subject = rectangle(-0.0, 0.0, end, end);
            let unit = span([&subject, clip.shape()]);
            assert_eq!(unit.to_bits(), expected_unit.to_bits());
            assert_eq!(
                clip.bounds.include(&subject).unit().to_bits(),
                unit.to_bits()
            );
            let attempts = RefCell::new(Vec::new());
            clip.reduced(&subject, |subject, fixed, _| {
                let mut attempts = attempts.borrow_mut();
                attempts.push((subject, fixed.cloned()));
                if attempts.len() < 4 {
                    panic!("exercise the next reduction");
                }
                Vec::new()
            });
            let attempts = attempts.into_inner();
            let expected = [
                Reduce::Within(0.0),
                Reduce::Within(SLIVER_UNITS * unit),
                Reduce::Grid(GRID),
                Reduce::Grid(GRID * 10.0),
            ]
            .map(|r| (operand(&subject, r), operand(clip.shape(), r)));
            assert_eq!(&attempts[..], &expected[..]);
            exact_lengths.push(attempts[0].1.as_ref().unwrap().exterior().0.len());
            retry_lengths.push(attempts[1].1.as_ref().unwrap().exterior().0.len());
            assert_ne!(attempts[2].1, attempts[3].1);
        }
        assert_eq!(exact_lengths, [6, 6]);
        assert_eq!(retry_lengths, [6, 5]);
    }

    fn assert_small_overlay_matches_geo(subject: &Polygon<f64>, clip: &Polygon<f64>) {
        for op in [OpType::Difference, OpType::Intersection] {
            let fresh = shapes(subject.boolean_op(clip, op));
            let reused = binary_overlay(subject, clip, op);
            assert_eq!(
                serde_json::to_vec(&fresh).unwrap(),
                serde_json::to_vec(&reused).unwrap(),
                "{op:?} with subject {subject:?} and clip {clip:?}",
            );
        }
    }

    #[test]
    fn small_overlay_reuse_matches_geo_across_adapters_and_operations() {
        // Alternate extents in the same worker. Difference can return two
        // exteriors, a hole, an unchanged polygon or an empty result.
        for (x, y, size) in [
            (0.0, -0.0, 5.0),
            (1.0e7, -2.0e6, 0.5),
            (-80.0, 23.0, 2222.0),
        ] {
            let subject = polygon(&rectangle(x, y, x + size, y + size));
            for clip in [
                rectangle(x + size * 0.2, y - size, x + size * 0.7, y + size * 1.5),
                rectangle(
                    x + size * 0.3,
                    y + size * 0.3,
                    x + size * 0.7,
                    y + size * 0.7,
                ),
                rectangle(x + size, y, x + size * 2.0, y + size),
                rectangle(x - size, y - size, x + size * 2.0, y + size * 2.0),
            ] {
                let clip = polygon(&clip);
                assert_small_overlay_matches_geo(&subject, &clip);
            }
        }
    }

    #[test]
    fn small_overlay_reuse_preserves_oblique_notches_and_grid_contacts() {
        use i_overlay::i_float::adapter::FloatPointAdapter;

        // The subject has two prongs. Shear both axes so shared edges and
        // narrow slivers are oblique to the overlay's integer grid.
        for (x, y, scale) in [
            (0.0, 0.0, 1.0),
            (1.0e6, -2.0e6, 0.5),
            (-8.0e6, 3.0e6, 128.0),
        ] {
            let shape = |ring: &[(f64, f64)]| Shape {
                outer: ring
                    .iter()
                    .map(|&(u, v)| Point {
                        x: x + scale * (u + 0.25 * v),
                        y: y + scale * (v - 0.125 * u),
                    })
                    .collect(),
                holes: vec![],
            };
            let subject = polygon(&shape(&[
                (0., 0.),
                (16., 0.),
                (16., 12.),
                (12., 12.),
                (12., 4.),
                (4., 4.),
                (4., 12.),
                (0., 12.),
            ]));
            let mut crossbar = shape(&[
                (-2., 5.),
                (18., 5.),
                (18., 10.),
                (9., 10.),
                (9., 8.),
                (7., 8.),
                (7., 10.),
                (-2., 10.),
            ]);
            // Two separate polygons must keep their order and ring starts,
            // including when the concave clip's own starting vertex changes.
            assert_eq!(subject.intersection(&polygon(&crossbar)).0.len(), 2);
            for _ in 0..2 {
                assert_small_overlay_matches_geo(&subject, &polygon(&crossbar));
                crossbar.outer.reverse();
                crossbar.outer.rotate_left(3);
            }
            for ring in [
                // Touch only the tip of a prong, or share part of its top edge.
                [(4., 12.), (6., 13.), (5., 15.), (3., 14.)],
                [(2., 12.), (4., 12.), (4., 14.), (2., 14.)],
                // A thin through-cut leaves a substantial region on both sides.
                [(1., -1.), (1.03125, -1.), (1.0625, 13.), (1.03125, 13.)],
            ] {
                assert_small_overlay_matches_geo(&subject, &polygon(&shape(&ring)));
            }

            // The bar's lower edge coincides with the bottom of the notch.
            // Its span in x fixes the joint adapter scale as it moves in y.
            // Test offsets on both sides of a half-step and a full step.
            let bar = shape(&[(-2., 4.), (18., 4.), (18., 9.), (-2., 9.)]);
            let extent: Vec<[f64; 2]> = subject
                .exterior()
                .0
                .iter()
                .map(|c| [c.x, c.y])
                .chain(bar.outer.iter().map(|p| [p.x, p.y]))
                .collect();
            let step = FloatPointAdapter::with_iter(extent.iter()).inv_scale;
            for offset in [-1.01, -0.51, -0.49, 0.0, 0.49, 0.51, 1.01] {
                let mut moved = bar.clone();
                for point in &mut moved.outer {
                    point.y += offset * step;
                }
                assert_small_overlay_matches_geo(&subject, &polygon(&moved));
            }
        }
    }

    #[test]
    fn ring_redundancy_matches_length_based_test() {
        let tiny = f64::from_bits(1);
        let max_component = f64::MAX / 2.0;
        let cases = [
            ((1.0, 0.0), (2.0, -0.0)),
            ((1.0, 0.0), (1.0, 1e-12)),
            ((1.0, 2.0), (-2.0, -4.0)),
            ((tiny, tiny), (tiny, -tiny)),
            ((max_component, max_component), (tiny, tiny)),
            ((max_component.next_up(), max_component), (0.0, -0.0)),
            ((1.4e308, 1.4e308), (tiny, tiny)),
            ((1.4e308, 1.4e308), (1.4e308, 1.4e308)),
            ((f64::INFINITY, 0.0), (1.0, 0.0)),
            ((f64::INFINITY, 0.0), (0.0, 1.0)),
            ((f64::NAN, 0.0), (1.0, 0.0)),
        ];
        for eps in [0.0, -0.0, 1e-12, 1e-6] {
            for (u, v) in cases {
                let legacy =
                    (u.0 * v.1 - u.1 * v.0).abs() <= eps * u.0.hypot(u.1).max(v.0.hypot(v.1));
                assert_eq!(
                    redundant_edges(u, v, eps),
                    legacy,
                    "{u:?}, {v:?}, eps={eps}"
                );
            }
        }
    }

    #[test]
    fn overlay_operands_drop_collapsed_and_sub_area_rings_before_boolean_work() {
        let mut subject = rectangle(0.0, 0.0, 100.0, 100.0);
        subject.outer.insert(1, subject.outer[0]);
        subject.outer.insert(
            2,
            Point {
                x: f64::NAN,
                y: 0.0,
            },
        );
        subject.holes.push(vec![Point { x: 1.0, y: 1.0 }; 4]);
        subject
            .holes
            .push(rectangle(20.0, 20.0, 20.001, 20.001).outer);
        let reduced = operand(&subject, Reduce::Within(0.0)).unwrap();
        assert_eq!(reduced.exterior().0.len(), 5);
        assert!(reduced.interiors().is_empty());
        assert_eq!(reduced.unsigned_area(), 10_000.0);
        let cut = rectangle(40.0, 40.0, 60.0, 60.0);
        let rest = difference(&subject, &cut);
        assert!((rest.iter().map(area).sum::<f64>() - 9_600.0).abs() < 1e-6);
        assert!(operand(&rectangle(0.0, 0.0, 0.0001, 1.0), Reduce::Within(0.0)).is_none());
        assert!(operand(&rectangle(0.0, 0.0, 0.0001, 1000.0), Reduce::Grid(GRID)).is_none());
    }
    /// Sanitized operands with sub-grid slivers resolve without falling back,
    /// and the intersection never exceeds the subject.
    #[test]
    fn sub_grid_sliver_overlays_without_panic() {
        #[derive(serde::Deserialize)]
        struct Case {
            subject: Shape,
            clip: Shape,
        }
        let case: Case =
            serde_json::from_str(include_str!("../tests/fixtures/overlay_sliver_panic.json"))
                .unwrap();
        let before = overlay_fallbacks();
        let out = intersection(&case.subject, &case.clip);
        let rest = difference(&case.subject, &case.clip);
        let both = union(&[case.subject.clone(), case.clip.clone()]);
        assert_eq!(overlay_fallbacks(), before);
        let total: f64 = out.iter().map(area).sum();
        assert!(total <= area(&case.subject) + 1e-3);
        let rest: f64 = rest.iter().map(area).sum();
        assert!((total + rest - area(&case.subject)).abs() < 0.05);
        assert!((both.iter().map(area).sum::<f64>() - area(&case.clip) - rest).abs() < 0.05);
        // Ring reduction: NaN, duplicates, collinear runs and spikes vanish; CCW out.
        let p = |x: f64, y: f64| Point { x, y };
        let ring = [
            p(0.0, 0.0),
            p(f64::NAN, 1.0),
            p(5.0, 0.0),
            p(5.0, 0.0),
            p(10.0, 0.0),
            p(10.0, 10.0),
            p(10.0, 20.0),
            p(10.0, 10.0),
            p(0.0, 10.0),
            p(0.0, 5.0),
        ];
        for r in [
            Reduce::Within(0.0),
            Reduce::Within(1e-6),
            Reduce::Grid(GRID),
        ] {
            let mut q: Vec<_> = reduced_ring(&ring, r)
                .unwrap()
                .iter()
                .map(|c| ((c.x * 1e3).round() as i64, (c.y * 1e3).round() as i64))
                .collect();
            assert!(
                signed(
                    &q.iter()
                        .map(|&(x, y)| p(x as f64, y as f64))
                        .collect::<Vec<_>>()
                ) > 0.0
            );
            q.sort();
            assert_eq!(q, vec![(0, 0), (0, 10_000), (10_000, 0), (10_000, 10_000)]);
            assert!(reduced_ring(&[p(0.0, 0.0), p(1.0, 1.0), p(2.0, 2.0)], r).is_none());
        }
    }
}
