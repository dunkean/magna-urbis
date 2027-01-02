//! Roof solids and their union.
//!
//! A pitched roof over a convex mass is the lower envelope of a few planes
//! (two for a gable, one per wall for a hip, a steep and a shallow one per
//! side for a gambrel or a mansard…). The roof of a lot is the upper envelope
//! of its masses' roofs: a pan is kept where no other mass stands above it.
//! Both envelopes only need half-plane clipping of convex polygons, so the
//! cost is a few dozen clips per building and there is no general boolean.
//!
//! A wing whose gable end stands against a body at least as high runs into
//! that body's roof up to its ridge (an *extension* solid with the wing's own
//! planes): the union then draws the valleys. Flat and curved roofs (drawn by
//! the renderers from their kind) only occlude.
//!
//! Heights are metres above the building ground; rings are plan coordinates.
use super::super::Point;

pub(in crate::urban) type P3 = [f64; 3];

/// Pieces under this area (m²) are dropped.
const MIN_AREA: f64 = 0.02;
/// Roof above the wall top by less than this is no gable wall.
const MIN_GABLE: f64 = 0.12;
/// Tolerance for matching outlines separated by the height tie in clipping.
const EDGE_EPS: f64 = 1e-4;

#[derive(Clone, Copy, Debug)]
pub(in crate::urban) struct Plane {
    a: f64,
    b: f64,
    c: f64,
}
impl Plane {
    fn z(&self, p: Point) -> f64 {
        self.a * p.x + self.b * p.y + self.c
    }
    /// Height `h` on the line through `q` with inward unit normal `n`, rising
    /// `slope` metres per metre inwards.
    fn rising(q: Point, n: Point, h: f64, slope: f64) -> Self {
        Plane { a: slope * n.x, b: slope * n.y, c: h - slope * (n.x * q.x + n.y * q.y) }
    }
    fn level(h: f64) -> Self {
        Plane { a: 0.0, b: 0.0, c: h }
    }
}

struct Solid {
    /// Convex footprint of the roof, counter-clockwise.
    ring: Vec<Point>,
    planes: Vec<Plane>,
    owner: usize,
    /// False: occludes only (flat and curved roofs, drawn from their kind).
    emit: bool,
    bbox: [f64; 4],
    /// A second solid of its owner (the gable over a gablet's hips): wall
    /// faces stand on its ring above this height.
    gable_base: Option<f64>,
}

/// One mass of a lot, as the roof pass reads it.
pub(in crate::urban) struct Mass<'a> {
    /// Wall ring (convex for a pitched roof).
    pub ring: &'a [Point],
    /// `gable | hip | shed | pyramid | halfhip | gambrel | mansard | mansardgable | saltbox`
    /// are composed here; any other kind (flat, dome, cone, tent, barrel…) only
    /// occludes.
    pub kind: &'a str,
    /// Ridge axis (unit).
    pub axis: Point,
    /// Wall top and roof rise above it (m).
    pub eave: f64,
    pub rise: f64,
    /// Eaves past the walls (m).
    pub overhang: f64,
    /// Towards the high side of a shed, the low rear side of a saltbox.
    pub high: Point,
}

/// The composed roof of one mass.
#[derive(Default)]
pub(in crate::urban) struct Roofed {
    /// Visible roof pans (already clipped by the other masses).
    pub pans: Vec<Vec<P3>>,
    /// Architectural outline, as (edge, from, to) in normalized side coordinates.
    /// None draws the full perimeter.
    pub lines: Vec<Option<Vec<(usize, f64, f64)>>>,
    /// Original slopes for the snow mantle on clipped fragments.
    pub snow_sources: Vec<Option<Vec<P3>>>,
    /// Wall faces above the wall top (gable ends, the high wall of a shed).
    pub gables: Vec<Vec<P3>>,
    /// Lowest roof height along the walls: the wall top to extrude to.
    pub eave: f64,
    /// Highest roof point above `eave`.
    pub rise: f64,
}

pub(in crate::urban) fn composed(kind: &str) -> bool {
    matches!(kind, "gable" | "hip" | "shed" | "pyramid" | "halfhip" | "gablet" | "gambrel" | "mansard" | "mansardgable" | "saltbox")
}

/// Width and height of the steep part of a mansard roof, from half the width it spans and its whole rise (m).
pub(in crate::urban) fn brisis(half: f64, rise: f64) -> [f64; 2] { [(0.24 * half).min(1.8), 0.72 * rise] }

/// The roof kind a renderer without the composed pans falls back to.
pub(in crate::urban) fn plain(kind: &'static str) -> &'static str {
    match kind {
        "halfhip" | "gambrel" | "mansardgable" | "saltbox" => "gable",
        "gablet" | "mansard" => "hip",
        k => k,
    }
}

fn dot(a: Point, b: Point) -> f64 {
    a.x * b.x + a.y * b.y
}
fn perp(u: Point) -> Point {
    Point { x: -u.y, y: u.x }
}
fn signed_area(r: &[Point]) -> f64 {
    (0..r.len()).map(|i| { let (p, q) = (r[i], r[(i + 1) % r.len()]); p.x * q.y - q.x * p.y }).sum::<f64>() * 0.5
}
fn ccw(r: &[Point]) -> Vec<Point> {
    if signed_area(r) < 0.0 { r.iter().rev().copied().collect() } else { r.to_vec() }
}
fn centroid(r: &[Point]) -> Point {
    let (mut a, mut x, mut y) = (0.0, 0.0, 0.0);
    for i in 0..r.len() {
        let (p, q) = (r[i], r[(i + 1) % r.len()]);
        let c = p.x * q.y - q.x * p.y;
        a += c;
        x += (p.x + q.x) * c;
        y += (p.y + q.y) * c;
    }
    if a.abs() < 1e-9 {
        let n = r.len().max(1) as f64;
        return Point { x: r.iter().map(|p| p.x).sum::<f64>() / n, y: r.iter().map(|p| p.y).sum::<f64>() / n };
    }
    Point { x: x / (3.0 * a), y: y / (3.0 * a) }
}
fn bbox(r: &[Point]) -> [f64; 4] {
    r.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)])
}
fn bounds_overlap(a: [f64; 4], b: [f64; 4], margin: f64) -> bool {
    a[0] <= b[2] + margin && b[0] <= a[2] + margin && a[1] <= b[3] + margin && b[1] <= a[3] + margin
}
fn convex(r: &[Point]) -> bool {
    let n = r.len();
    n >= 3 && (0..n).all(|i| {
        let (a, b, c) = (r[i], r[(i + 1) % n], r[(i + 2) % n]);
        (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) >= -1e-6
    })
}
fn inside(r: &[Point], p: Point) -> bool {
    let n = r.len();
    (0..n).all(|i| {
        let (a, b) = (r[i], r[(i + 1) % n]);
        (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-6
    })
}
/// Inward unit normal of edge `i` of a counter-clockwise ring (None: no length).
fn inward(r: &[Point], i: usize) -> Option<(Point, Point)> {
    let (p, q) = (r[i], r[(i + 1) % r.len()]);
    let l = (q.x - p.x).hypot(q.y - p.y);
    (l > 1e-6).then(|| (p, Point { x: -(q.y - p.y) / l, y: (q.x - p.x) / l }))
}
/// The part of a convex polygon where `a x + b y <= d`.
fn clip(poly: &[Point], a: f64, b: f64, d: f64) -> Vec<Point> {
    let n = poly.len();
    let mut out = Vec::with_capacity(n + 1);
    for i in 0..n {
        let (p, q) = (poly[i], poly[(i + 1) % n]);
        let (fp, fq) = (a * p.x + b * p.y - d, a * q.x + b * q.y - d);
        if fp <= 0.0 {
            out.push(p);
        }
        if (fp < 0.0 && fq > 0.0) || (fp > 0.0 && fq < 0.0) {
            let t = fp / (fp - fq);
            out.push(Point { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        }
    }
    out
}
fn kept(poly: &[Point]) -> bool {
    poly.len() >= 3 && signed_area(poly).abs() > MIN_AREA
}
/// Pans of a roof skirt between two tiers: from the eave of `ring` pushed out
/// by `overhang`, at height `z0`, up to `next` (the ring of the tier above,
/// same vertices in the same order) at height `z1`.
pub(in crate::urban) fn skirt(ring: &[Point], next: &[Point], z0: f64, z1: f64, overhang: f64) -> Vec<Vec<P3>> {
    if ring.len() < 3 || ring.len() != next.len() {
        return vec![];
    }
    // `outset` reads a counter-clockwise ring: turn both the same way.
    let turn = signed_area(ring) < 0.0;
    let order = |r: &[Point]| -> Vec<Point> { if turn { r.iter().rev().copied().collect() } else { r.to_vec() } };
    let (outer, inner) = (outset(&order(ring), overhang.max(0.0)), order(next));
    let n = outer.len();
    (0..n)
        .map(|i| {
            let j = (i + 1) % n;
            vec![[outer[i].x, outer[i].y, z0], [outer[j].x, outer[j].y, z0], [inner[j].x, inner[j].y, z1], [inner[i].x, inner[i].y, z1]]
        })
        .collect()
}

/// Convex ring pushed outwards by `d` (mitred).
fn outset(r: &[Point], d: f64) -> Vec<Point> {
    if d <= 0.0 {
        return r.to_vec();
    }
    let n = r.len();
    let lines: Vec<Option<(Point, Point)>> = (0..n).map(|i| inward(r, i)).collect();
    (0..n)
        .map(|i| {
            let (Some((p0, n0)), Some((p1, n1))) = (lines[(i + n - 1) % n], lines[i]) else { return r[i] };
            // Intersection of the two edge lines moved outwards by d.
            let (c0, c1) = (dot(n0, p0) - d, dot(n1, p1) - d);
            let det = n0.x * n1.y - n0.y * n1.x;
            if det.abs() < 1e-6 {
                return Point { x: r[i].x - n1.x * d, y: r[i].y - n1.y * d };
            }
            let q = Point { x: (c0 * n1.y - c1 * n0.y) / det, y: (n0.x * c1 - n1.x * c0) / det };
            // A sharp corner keeps a bounded mitre.
            let (dx, dy) = (q.x - r[i].x, q.y - r[i].y);
            let l = dx.hypot(dy);
            if l > 3.0 * d { Point { x: r[i].x + dx / l * 3.0 * d, y: r[i].y + dy / l * 3.0 * d } } else { q }
        })
        .collect()
}

/// Frame of a ring along `u`: extents along (`s`) and across (`t`).
#[derive(Clone, Copy)]
struct Span {
    u: Point,
    n: Point,
    s0: f64,
    s1: f64,
    t0: f64,
    t1: f64,
}
fn span(r: &[Point], u: Point) -> Span {
    let n = perp(u);
    let (mut s0, mut s1, mut t0, mut t1) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
    for &p in r {
        let (s, t) = (dot(p, u), dot(p, n));
        s0 = s0.min(s);
        s1 = s1.max(s);
        t0 = t0.min(t);
        t1 = t1.max(t);
    }
    Span { u, n, s0, s1, t0, t1 }
}
impl Span {
    fn at(&self, s: f64, t: f64) -> Point {
        Point { x: self.u.x * s + self.n.x * t, y: self.u.y * s + self.n.y * t }
    }
    fn half(&self) -> f64 {
        (self.t1 - self.t0) * 0.5
    }
}

/// Planes of a pitched roof over wall ring `r` (counter-clockwise).
/// `attached[0]` / `attached[1]`: the end at `s0` / `s1` stands against a higher
/// mass (no hip there). None: the kind is not composed, or the mass is degenerate.
fn planes(m: &Mass, r: &[Point], f: Span, attached: [bool; 2]) -> Option<Vec<Plane>> {
    let half = f.half();
    if half < 0.3 || f.s1 - f.s0 < 0.3 || m.rise < 0.05 {
        return None;
    }
    let (e, rise) = (m.eave, m.rise);
    let k = rise / half;
    let neg = Point { x: -f.n.x, y: -f.n.y };
    let back = Point { x: -f.u.x, y: -f.u.y };
    // The two eave lines and the two end lines of the frame.
    let side = |h0: f64, k0: f64, far: bool| if far { Plane::rising(f.at(0.0, f.t1), neg, h0, k0) } else { Plane::rising(f.at(0.0, f.t0), f.n, h0, k0) };
    let end = |h0: f64, k0: f64, far: bool| if far { Plane::rising(f.at(f.s1, 0.0), back, h0, k0) } else { Plane::rising(f.at(f.s0, 0.0), f.u, h0, k0) };
    // Whether wall edge `i` closes an attached end.
    let closes = |i: usize| {
        let (p, q) = (r[i], r[(i + 1) % r.len()]);
        let l = (q.x - p.x).hypot(q.y - p.y).max(1e-9);
        let along = ((q.x - p.x) * f.u.x + (q.y - p.y) * f.u.y).abs() / l;
        let s = dot(Point { x: (p.x + q.x) * 0.5, y: (p.y + q.y) * 0.5 }, f.u);
        along < 0.5 && ((attached[0] && s - f.s0 < 0.25 * (f.s1 - f.s0)) || (attached[1] && f.s1 - s < 0.25 * (f.s1 - f.s0)))
    };
    let per_edge = |h0: f64, slope: &dyn Fn(usize, Point, Point) -> f64| -> Vec<Plane> {
        (0..r.len())
            .filter(|&i| !closes(i))
            .filter_map(|i| inward(r, i).map(|(p, n)| Plane::rising(p, n, h0, slope(i, p, n))))
            .collect()
    };
    Some(match m.kind {
        "gable" => vec![side(e, k, false), side(e, k, true)],
        "shed" => {
            let k = rise / (2.0 * half);
            vec![side(e, k, dot(m.high, f.n) < 0.0)]
        }
        // A gablet is a hip with a gable over its middle (a second solid, see `compose`).
        "hip" | "gablet" => per_edge(e, &|_, _, _| k),
        "pyramid" => {
            let c = centroid(r);
            per_edge(e, &|_, p, n| rise / dot(Point { x: c.x - p.x, y: c.y - p.y }, n).max(0.2))
        }
        "halfhip" => {
            let mut v = vec![side(e, k, false), side(e, k, true)];
            for (far, a) in [(false, attached[0]), (true, attached[1])] {
                if !a {
                    v.push(end(e + 0.55 * rise, k, far));
                }
            }
            v
        }
        "gambrel" => {
            // Steep lower slope, shallow upper slope (a concave profile).
            let db = 0.32 * half;
            let (k1, k2) = (0.62 * rise / db, 0.38 * rise / (half - db));
            let mut v = vec![];
            for far in [false, true] {
                v.push(side(e, k1, far));
                v.push(side(e + 0.62 * rise - k2 * db, k2, far));
            }
            v
        }
        "mansard" => {
            let [db, up] = brisis(half, rise);
            let (k1, k2) = (up / db, (rise - up) / (half - db));
            let mut v = per_edge(e, &|_, _, _| k1);
            v.extend(per_edge(e + up - k2 * db, &|_, _, _| k2));
            v
        }
        "mansardgable" => {
            // The same between two party walls: it slopes to the street and to the yard alone.
            let [db, up] = brisis(half, rise);
            let (k1, k2) = (up / db, (rise - up) / (half - db));
            [false, true].into_iter().flat_map(|far| [side(e, k1, far), side(e + up - k2 * db, k2, far)]).collect()
        }
        "saltbox" => {
            // Ridge off-centre: a short front slope, a long rear one down to a lower wall.
            let rear_far = dot(m.high, f.n) >= 0.0;
            let drop = (0.4 * rise).min(0.35 * e);
            let (front, rear) = (0.7 * half, 1.3 * half);
            vec![side(e, rise / front, !rear_far), side(e - drop, (rise + drop) / rear, rear_far)]
        }
        _ => return None,
    })
}

/// Pans of one solid before occlusion: (plane, polygon where it is the lowest).
fn faces(s: &Solid) -> Vec<(usize, Vec<Point>)> {
    let mut out = vec![];
    for (i, pi) in s.planes.iter().enumerate() {
        let mut poly = s.ring.clone();
        for (j, pj) in s.planes.iter().enumerate() {
            if i == j {
                continue;
            }
            // Keep pi <= pj.
            let (a, b, d) = (pi.a - pj.a, pi.b - pj.b, pj.c - pi.c);
            if a.abs() < 1e-9 && b.abs() < 1e-9 {
                if d < 0.0 || (d == 0.0 && j < i) {
                    poly.clear();
                    break;
                }
                continue;
            }
            poly = clip(&poly, a, b, d);
            if poly.len() < 3 {
                break;
            }
        }
        if kept(&poly) {
            out.push((i, poly));
        }
    }
    out
}

/// The parts of `piece` (on plane `pi`) that solid `b` does not stand above.
/// `tie` breaks coincident surfaces (the lower index stays).
fn visible(piece: Vec<Point>, pi: &Plane, b: &Solid, tie: f64, out: &mut Vec<Vec<Point>>) {
    // Hidden: inside b's ring and under every plane of b.
    let mut hs: Vec<(f64, f64, f64)> = Vec::with_capacity(b.ring.len() + b.planes.len());
    for i in 0..b.ring.len() {
        if let Some((p, n)) = inward(&b.ring, i) {
            hs.push((-n.x, -n.y, -dot(n, p)));
        }
    }
    for pj in &b.planes {
        let (a, bb, d) = (pi.a - pj.a, pi.b - pj.b, pj.c - pi.c + tie);
        if a.abs() < 1e-9 && bb.abs() < 1e-9 {
            if d <= 0.0 {
                out.push(piece);
                return;
            }
            continue;
        }
        hs.push((a, bb, d));
    }
    let mut hidden = piece.clone();
    for &(a, bb, d) in &hs {
        hidden = clip(&hidden, a, bb, d);
        if !kept(&hidden) {
            out.push(piece);
            return;
        }
    }
    let mut rest = piece;
    for (a, bb, d) in hs {
        let outside = clip(&rest, -a, -bb, -d);
        if kept(&outside) {
            out.push(outside);
        }
        rest = clip(&rest, a, bb, d);
        if !kept(&rest) {
            break;
        }
    }
}

struct Pan {
    ring: Vec<Point>,
    bounds: [f64; 4],
    source: Option<usize>,
    plane: Plane,
    owner: usize,
    solid: usize,
}

fn edges(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    ring.iter().copied().zip(ring.iter().copied().cycle().skip(1))
}

/// Ink the original contours, plus the lines where different slopes meet at
/// the same height. A coplanar neighbour can cover part of an original edge.
/// Cutouts and the intermediate cuts used to partition them supply no ink.
fn pan_lines<'a>(pan: &Pan, source: &[Point], others: impl Iterator<Item = &'a Pan> + Clone) -> Option<Vec<(usize, f64, f64)>> {
    let eps = EDGE_EPS;
    let mut lines = vec![];
    let mut spans = vec![];
    for (edge, (p, q)) in edges(&pan.ring).enumerate() {
        let len = (q.x - p.x).hypot(q.y - p.y);
        if len <= eps {
            continue;
        }
        let u = Point { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
        let position = |r: Point| {
            let d = Point { x: r.x - p.x, y: r.y - p.y };
            (dot(d, u) / len, dot(d, perp(u)).abs())
        };
        let original = edges(source).any(|(a, b)| {
            let ((a, da), (b, db)) = (position(a), position(b));
            da < eps && db < eps && a <= eps / len && b >= 1.0 - eps / len
        });
        for other in others.clone() {
            // Slopes of one solid only meet along an original contour.
            if pan.solid == other.solid {
                continue;
            }
            let coplanar = (pan.plane.a - other.plane.a).hypot(pan.plane.b - other.plane.b) < 1e-7;
            if coplanar != original {
                continue;
            }
            for (a, b) in edges(&other.ring) {
                let ((ta, da), (tb, db)) = (position(a), position(b));
                let (from, to) = (tb.max(0.0), ta.min(1.0));
                // CCW rings have opposite directions on their shared boundary.
                if da >= eps || db >= eps || (to - from) * len <= eps {
                    continue;
                }
                let same_height = |t: f64| {
                    let r = Point { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
                    (pan.plane.z(r) - other.plane.z(r)).abs() < eps
                };
                if same_height(from) && same_height(to) {
                    spans.push((from, to));
                }
            }
        }
        spans.sort_by(|a, b| a.0.total_cmp(&b.0));
        let first = lines.len();
        let mut covered = 0.0_f64;
        for (from, to) in spans.drain(..) {
            if original {
                if (from - covered) * len > eps {
                    lines.push((edge, covered, from));
                }
            } else if lines.len() > first && (from - covered) * len <= eps {
                lines.last_mut().unwrap().2 = to.max(covered);
            } else {
                lines.push((edge, from, to));
            }
            covered = covered.max(to);
        }
        if original && (1.0 - covered) * len > eps {
            lines.push((edge, covered, 1.0));
        }
    }
    (!lines.iter().copied().eq((0..pan.ring.len()).map(|i| (i, 0.0, 1.0)))).then_some(lines)
}

/// Roof height of a solid at `p` (inside its ring).
fn height(s: &Solid, p: Point) -> f64 {
    s.planes.iter().map(|pl| pl.z(p)).fold(f64::MAX, f64::min)
}

/// Wall faces above `base` along the wall ring `r` under solid `s`.
fn gables(s: &Solid, r: &[Point], base: f64, skip: &dyn Fn(usize) -> bool) -> Vec<Vec<P3>> {
    let mut out = vec![];
    for i in 0..r.len() {
        if skip(i) {
            continue;
        }
        let (p, q) = (r[i], r[(i + 1) % r.len()]);
        let at = |t: f64| Point { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
        // Breaks of the envelope along the edge.
        let mut ts = vec![0.0, 1.0];
        for a in 0..s.planes.len() {
            for b in a + 1..s.planes.len() {
                let (za0, za1) = (s.planes[a].z(p), s.planes[a].z(q));
                let (zb0, zb1) = (s.planes[b].z(p), s.planes[b].z(q));
                let den = (za1 - za0) - (zb1 - zb0);
                if den.abs() > 1e-9 {
                    let t = (zb0 - za0) / den;
                    if t > 1e-4 && t < 1.0 - 1e-4 {
                        ts.push(t);
                    }
                }
            }
        }
        ts.sort_by(|a, b| a.total_cmp(b));
        ts.dedup_by(|a, b| (*a - *b).abs() < 1e-4);
        // A small gable over a hip starts where the slopes leave its foot, not at the walls under it.
        let (mut from, mut to) = (0.0, 1.0);
        for w in ts.windows(2) {
            let (za, zb) = (height(s, at(w[0])) - base, height(s, at(w[1])) - base);
            if za < -1e-3 && zb > 1e-3 && from == 0.0 { from = w[0] + (w[1] - w[0]) * za / (za - zb); }
            if za > 1e-3 && zb < -1e-3 { to = w[0] + (w[1] - w[0]) * za / (za - zb); }
        }
        let (p, q) = (at(from), at(to));
        let top: Vec<(Point, f64)> = ts.iter().map(|&t| { let x = at(t); (x, height(s, x).max(base)) }).collect();
        if top.iter().map(|v| v.1).fold(f64::MIN, f64::max) - base < MIN_GABLE {
            continue;
        }
        let mut face: Vec<P3> = vec![[p.x, p.y, base], [q.x, q.y, base]];
        for &(x, z) in top.iter().rev() {
            if z - base > 1e-3 {
                face.push([x.x, x.y, z]);
            }
        }
        if face.len() >= 3 {
            out.push(face);
        }
    }
    out
}

/// Composed roofs of a lot's masses (None for a mass that only occludes: its
/// roof stays the renderer's, from its kind).
pub(in crate::urban) fn compose(masses: &[Mass]) -> Vec<Option<Roofed>> {
    let rings: Vec<Vec<Point>> = masses.iter().map(|m| ccw(m.ring)).collect();
    let spans: Vec<Span> = masses.iter().zip(&rings).map(|(m, r)| span(r, m.axis)).collect();
    let pitched: Vec<bool> = masses.iter().zip(&rings).map(|(m, r)| composed(m.kind) && convex(r) && m.rise >= 0.05).collect();
    let top = |i: usize| masses[i].eave + if pitched[i] { masses[i].rise } else { 0.0 };
    let areas: Vec<f64> = rings.iter().map(|r| signed_area(r).abs()).collect();
    // The mass an end of `i` stands against (its wall at least as high as
    // i's): the largest one there, never a chimney or a dormer.
    let against = |i: usize, far: bool| -> Option<usize> {
        let f = spans[i];
        let mid = f.at(if far { f.s1 + 0.5 } else { f.s0 - 0.5 }, (f.t0 + f.t1) * 0.5);
        (0..masses.len())
            .filter(|&j| j != i && areas[j] >= 6.0 && masses[j].eave >= masses[i].eave - 0.3 && inside(&rings[j], mid))
            .max_by(|&a, &b| areas[a].total_cmp(&areas[b]))
    };
    let runs_on = |i: usize, j: usize| pitched[j] && top(i) <= top(j) + 0.05 && dot(masses[i].axis, masses[j].axis).abs() <= 0.5;
    let mut solids: Vec<Solid> = vec![];
    let mut own: Vec<Option<usize>> = vec![None; masses.len()];
    let mut ends: Vec<[Option<usize>; 2]> = vec![[None; 2]; masses.len()];
    for i in 0..masses.len() {
        let m = &masses[i];
        if !pitched[i] {
            // A flat or curved roof stands in the way up to (about) its top.
            let h = m.eave + if m.kind == "flat" { 0.0 } else { 0.5 * m.rise.max(0.0) };
            solids.push(Solid { bbox: bbox(&rings[i]), ring: rings[i].clone(), planes: vec![Plane::level(h)], owner: i, emit: false, gable_base: None });
            continue;
        }
        let f = spans[i];
        let ended = !matches!(m.kind, "shed" | "pyramid");
        let near = [ended.then(|| against(i, false)).flatten(), ended.then(|| against(i, true)).flatten()];
        let attached = [near[0].is_some(), near[1].is_some()];
        let Some(pl) = planes(m, &rings[i], f, attached) else {
            solids.push(Solid { bbox: bbox(&rings[i]), ring: rings[i].clone(), planes: vec![Plane::level(m.eave)], owner: i, emit: false, gable_base: None });
            continue;
        };
        ends[i] = near;
        // Eaves past the walls, never past an attached end.
        let over = outset(&rings[i], m.overhang.max(0.0));
        let mut ring = over;
        for (far, a) in [(false, attached[0]), (true, attached[1])] {
            if a {
                ring = if far { clip(&ring, f.u.x, f.u.y, f.s1) } else { clip(&ring, -f.u.x, -f.u.y, -f.s0) };
            }
        }
        if !kept(&ring) {
            continue;
        }
        own[i] = Some(solids.len());
        solids.push(Solid { bbox: bbox(&ring), ring, planes: pl.clone(), owner: i, emit: true, gable_base: None });
        if m.kind == "gablet" {
            // The gable over the middle of the hip: each hipped end stops under a small gable wall.
            let g = (0.45 * f.half()).min(0.3 * (f.s1 - f.s0));
            let (a, b) = (f.s0 + if attached[0] { 0.0 } else { g }, f.s1 - if attached[1] { 0.0 } else { g });
            if b - a > 0.5 {
                let k = m.rise / f.half();
                let neg = Point { x: -f.n.x, y: -f.n.y };
                let top = clip(&clip(&rings[i], -f.u.x, -f.u.y, -a), f.u.x, f.u.y, b);
                let sides = vec![Plane::rising(f.at(0.0, f.t0), f.n, m.eave, k), Plane::rising(f.at(0.0, f.t1), neg, m.eave, k)];
                if kept(&top) {
                    solids.push(Solid { bbox: bbox(&top), ring: top, planes: sides, owner: i, emit: true, gable_base: Some(m.eave + k * g) });
                }
            }
        }
        // A gabled end against a pitched body at least as high runs into it up to its ridge.
        for (far, j) in [(false, near[0]), (true, near[1])] {
            let Some(j) = j else { continue };
            if !runs_on(i, j) {
                continue;
            }
            let (lo, hi) = rings[j].iter().map(|&p| dot(p, f.u)).fold((f64::MAX, f64::MIN), |(a, b), s| (a.min(s), b.max(s)));
            let reach = (hi - lo) * 0.5 + 0.05;
            let (a, b) = if far { (f.s1, f.s1 + reach) } else { (f.s0 - reach, f.s0) };
            let mut ext = vec![f.at(a, f.t0), f.at(b, f.t0), f.at(b, f.t1), f.at(a, f.t1)];
            for e in 0..rings[j].len() {
                if let Some((p, n)) = inward(&rings[j], e) {
                    ext = clip(&ext, -n.x, -n.y, -dot(n, p));
                }
            }
            if kept(&ext) {
                // Only the wing's own slopes run on: an end plane has no meaning there.
                let sides: Vec<Plane> = pl.iter().copied().filter(|p| (p.a * f.u.x + p.b * f.u.y).abs() < 1e-6).collect();
                if !sides.is_empty() {
                    solids.push(Solid { bbox: bbox(&ext), ring: ccw(&ext), planes: sides, owner: i, emit: true, gable_base: None });
                }
            }
        }
    }
    let mut out: Vec<Option<Roofed>> = masses.iter().enumerate().map(|(i, _)| own[i].map(|_| Roofed::default())).collect();
    let mut neighbours = if solids.len() > 1 { vec![vec![]; solids.len()] } else { vec![] };
    for (ia, a) in solids.iter().enumerate() {
        for (ib, b) in solids.iter().enumerate().skip(ia + 1) {
            if (a.emit || b.emit) && bounds_overlap(a.bbox, b.bbox, EDGE_EPS) {
                neighbours[ia].push(ib);
                neighbours[ib].push(ia);
            }
        }
    }
    let independent = neighbours.iter().all(Vec::is_empty);
    let mut sources = vec![];
    let mut pans = vec![];
    let mut starts = if independent { vec![] } else { Vec::with_capacity(solids.len() + 1) };
    let (mut pieces, mut clipped_pieces) = (vec![], vec![]);
    for (ia, a) in solids.iter().enumerate() {
        if !independent {
            starts.push(pans.len());
        }
        if !a.emit || out[a.owner].is_none() {
            continue;
        }
        for (pi, poly) in faces(a) {
            let plane = a.planes[pi];
            if independent {
                let roof = out[a.owner].as_mut().unwrap();
                roof.pans.push(poly.into_iter().map(|q| [q.x, q.y, plane.z(q)]).collect());
                roof.lines.push(None);
                roof.snow_sources.push(None);
                continue;
            }
            if neighbours[ia].is_empty() {
                // With no neighbouring solid the pan already is its visible outline.
                pans.push(Pan { ring: poly, bounds: a.bbox, source: None, plane, owner: a.owner, solid: ia });
                continue;
            }
            let bounds = bbox(&poly);
            pieces.push(poly.clone());
            for &ib in &neighbours[ia] {
                // A mass's own solids (its extension, a gablet's gable) meet on coincident planes: the tie keeps one.
                let b = &solids[ib];
                if !bounds_overlap(bounds, b.bbox, 0.0) {
                    continue;
                }
                let tie = if ib < ia { 1e-6 } else { -1e-6 };
                for piece in pieces.drain(..) {
                    visible(piece, &plane, b, tie, &mut clipped_pieces);
                }
                std::mem::swap(&mut pieces, &mut clipped_pieces);
                if pieces.is_empty() {
                    break;
                }
            }
            if pieces.is_empty() {
                continue;
            }
            let source = sources.len();
            sources.push(poly);
            pans.extend(pieces.drain(..).map(|ring| Pan { bounds: bbox(&ring), ring, source: Some(source), plane, owner: a.owner, solid: ia }));
        }
    }
    if !independent {
        starts.push(pans.len());
    }
    for pan in &pans {
        let points = |ring: &[Point]| ring.iter().map(|&q| [q.x, q.y, pan.plane.z(q)]).collect::<Vec<_>>();
        let r = out[pan.owner].as_mut().unwrap();
        r.pans.push(points(&pan.ring));
        let (lines, snow_source) = pan.source.map_or((None, None), |source| {
            let source = &sources[source];
            let peers = neighbours[pan.solid].iter()
                .flat_map(|&i| &pans[starts[i]..starts[i + 1]])
                .filter(|other| bounds_overlap(pan.bounds, other.bounds, EDGE_EPS));
            let clipped = pan.ring.len() != source.len() || (signed_area(&pan.ring) - signed_area(source)).abs() > 1e-6;
            (pan_lines(pan, source, peers), clipped.then(|| points(source)))
        });
        r.lines.push(lines);
        r.snow_sources.push(snow_source);
    }
    for i in 0..masses.len() {
        let (Some(si), Some(r)) = (own[i], out[i].as_mut()) else { continue };
        let s = &solids[si];
        let f = spans[i];
        r.eave = rings[i].iter().map(|&p| height(s, p)).fold(f64::MAX, f64::min).min(masses[i].eave);
        let ring = &rings[i];
        // No wall face where the other mass hides the whole end; a lower or a narrower one leaves part of the gable in the open.
        let hidden = |j: Option<usize>, p: Point, q: Point, out: f64| {
            let (dx, dy) = (q.x - p.x, q.y - p.y);
            let l = dx.hypot(dy).max(1e-9);
            let behind = |t: f64| Point { x: p.x + dx / l * t + f.u.x * out, y: p.y + dy / l * t + f.u.y * out };
            // Its wall stands as high as this roof, or this roof runs on into its own.
            j.is_some_and(|j| (masses[j].eave >= masses[i].eave + masses[i].rise - 0.3 || runs_on(i, j)) && inside(&rings[j], behind(0.3)) && inside(&rings[j], behind(l - 0.3)))
        };
        r.gables = gables(s, ring, r.eave, &|e| {
            let (p, q) = (ring[e], ring[(e + 1) % ring.len()]);
            let sm = dot(Point { x: (p.x + q.x) * 0.5, y: (p.y + q.y) * 0.5 }, f.u);
            (sm - f.s0 < 0.05 && hidden(ends[i][0], p, q, -0.5)) || (f.s1 - sm < 0.05 && hidden(ends[i][1], p, q, 0.5))
        });
        for extra in solids.iter().filter(|x| x.owner == i) {
            if let Some(base) = extra.gable_base {
                r.gables.extend(gables(extra, &extra.ring, base, &|_| false));
            }
        }
        let high = r.pans.iter().flatten().map(|p| p[2]).fold(r.eave, f64::max);
        r.rise = high - r.eave;
    }
    out
}

/// Slopes used to seat details on a single roof. All corners sample the same planes.
pub(in crate::urban) fn roof_heights(m: &Mass) -> Option<impl Fn(Point) -> f64 + use<>> {
    let r = ccw(m.ring);
    if !composed(m.kind) || !convex(&r) {
        return None;
    }
    let pl = planes(m, &r, span(&r, m.axis), [false; 2])?;
    Some(move |p| pl.iter().map(|q| q.z(p)).fold(f64::MAX, f64::min))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Point> {
        vec![Point { x: x0, y: y0 }, Point { x: x1, y: y0 }, Point { x: x1, y: y1 }, Point { x: x0, y: y1 }]
    }
    fn area3(p: &[P3]) -> f64 {
        (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>().abs() * 0.5
    }
    const X: Point = Point { x: 1.0, y: 0.0 };
    const Y: Point = Point { x: 0.0, y: 1.0 };

    fn roof_lines(roof: &Roofed) -> Vec<(P3, P3)> {
        roof.pans.iter().zip(&roof.lines).flat_map(|(pan, lines)| {
            let full;
            let lines = if let Some(lines) = lines {
                lines
            } else {
                full = (0..pan.len()).map(|i| (i, 0.0, 1.0)).collect();
                &full
            };
            lines.iter().map(|&(i, a, b)| {
                let (p, q) = (pan[i], pan[(i + 1) % pan.len()]);
                let at = |t| std::array::from_fn(|k| p[k] + (q[k] - p[k]) * t);
                (at(a), at(b))
            }).collect::<Vec<_>>()
        }).collect()
    }

    #[test]
    fn a_gable_has_two_pans_covering_its_footprint_and_two_gable_walls() {
        let ring = rect(0.0, 0.0, 10.0, 6.0);
        let r = compose(&[Mass { ring: &ring, kind: "gable", axis: X, eave: 5.0, rise: 3.0, overhang: 0.0, high: Y }]);
        let r = r[0].as_ref().unwrap();
        assert_eq!(r.pans.len(), 2);
        assert!((r.pans.iter().map(|p| area3(p)).sum::<f64>() - 60.0).abs() < 1e-6);
        assert_eq!(r.gables.len(), 2);
        assert!((r.eave - 5.0).abs() < 1e-9 && (r.rise - 3.0).abs() < 1e-9);
    }

    #[test]
    fn a_hip_has_four_pans_and_no_gable_wall() {
        let ring = rect(0.0, 0.0, 10.0, 6.0);
        let r = compose(&[Mass { ring: &ring, kind: "hip", axis: X, eave: 5.0, rise: 3.0, overhang: 0.0, high: Y }]);
        let r = r[0].as_ref().unwrap();
        assert_eq!(r.pans.len(), 4);
        assert!(r.gables.is_empty());
        assert!((r.pans.iter().map(|p| area3(p)).sum::<f64>() - 60.0).abs() < 1e-6);
    }

    #[test]
    fn a_disjoint_roof_matches_the_same_roof_in_isolation() {
        let body = rect(0.0, 0.0, 12.0, 6.0);
        let shed = rect(20.0, 0.0, 24.0, 5.0);
        let mass = Mass { ring: &body, kind: "gable", axis: X, eave: 5.0, rise: 3.0, overhang: 0.25, high: Y };
        let other = Mass { ring: &shed, kind: "shed", axis: X, eave: 3.0, rise: 1.0, overhang: 0.0, high: Y };
        let alone = compose(std::slice::from_ref(&mass));
        let together = compose(&[mass, other]);
        let (a, b) = (alone[0].as_ref().unwrap(), together[0].as_ref().unwrap());
        assert_eq!(a.pans, b.pans);
        assert_eq!(a.gables, b.gables);
        assert_eq!(a.lines, b.lines);
        assert_eq!(a.snow_sources, b.snow_sources);
    }

    #[test]
    fn a_gablet_cap_stays_inside_a_splayed_footprint() {
        let ring = vec![
            Point { x: 0.0, y: 0.0 }, Point { x: 12.0, y: 1.0 },
            Point { x: 12.0, y: 5.0 }, Point { x: 0.0, y: 7.0 },
        ];
        let result = compose(&[Mass { ring: &ring, kind: "gablet", axis: X, eave: 5.0, rise: 3.0, overhang: 0.0, high: Y }]);
        let roof = result[0].as_ref().unwrap();
        assert!(roof.pans.iter().flatten().all(|p| inside(&ring, Point { x: p[0], y: p[1] })));
        assert!((roof.pans.iter().map(|p| area3(p)).sum::<f64>() - signed_area(&ring)).abs() < 0.03);
    }

    #[test]
    fn a_wing_runs_into_its_body_with_valleys_and_the_plan_stays_covered_once() {
        // Body along x, a lower wing behind it along y: an L.
        let body = rect(0.0, 0.0, 12.0, 6.0);
        let wing = rect(1.0, 6.0, 6.0, 11.0);
        let r = compose(&[
            Mass { ring: &body, kind: "gable", axis: X, eave: 5.0, rise: 3.0, overhang: 0.0, high: Y },
            Mass { ring: &wing, kind: "gable", axis: Y, eave: 5.0, rise: 2.5, overhang: 0.0, high: X },
        ]);
        let (b, w) = (r[0].as_ref().unwrap(), r[1].as_ref().unwrap());
        // The wing's pans reach inside the body (valleys), and the plan is covered exactly once.
        assert!(w.pans.iter().flatten().any(|p| p[1] < 5.9));
        let total: f64 = b.pans.iter().chain(&w.pans).map(|p| area3(p)).sum();
        assert!((total - (72.0 + 25.0)).abs() < 0.05, "covered {total}");
        // The wing keeps its free gable only.
        assert_eq!(w.gables.len(), 1);
        assert!(roof_lines(b).iter().any(|(a, b)| (a[0] - b[0]).abs() > 0.1
            && (a[1] - b[1]).abs() > 0.1 && a[1] <= 6.0 + 1e-4 && b[1] <= 6.0 + 1e-4));
    }

    #[test]
    fn a_tower_hides_the_roof_under_it() {
        let body = rect(0.0, 0.0, 12.0, 6.0);
        let tower = rect(4.0, 1.0, 8.0, 5.0);
        let r = compose(&[
            Mass { ring: &body, kind: "gable", axis: X, eave: 5.0, rise: 3.0, overhang: 0.0, high: Y },
            Mass { ring: &tower, kind: "flat", axis: X, eave: 14.0, rise: 0.0, overhang: 0.0, high: Y },
        ]);
        assert!(r[1].is_none());
        let body = r[0].as_ref().unwrap();
        let total: f64 = body.pans.iter().map(|p| area3(p)).sum();
        assert!((total - (72.0 - 16.0)).abs() < 0.05, "covered {total}");
        let lines = roof_lines(body);
        let along = |a: P3, b: P3, axis: usize, k: f64| (a[axis] - k).abs() < 1e-4 && (b[axis] - k).abs() < 1e-4;
        assert!(lines.iter().all(|&(a, b)| along(a, b, 0, 0.0) || along(a, b, 0, 12.0)
            || [0.0, 3.0, 6.0].iter().any(|&y| along(a, b, 1, y))));
        let ridge_length: f64 = lines.into_iter().filter(|&(a, b)| along(a, b, 1, 3.0)).map(|(a, b)| {
            assert!(a[0].max(b[0]) <= 4.0 + 1e-4 || a[0].min(b[0]) >= 8.0 - 1e-4);
            (a[0] - b[0]).abs()
        }).sum();
        assert!((ridge_length - 16.0).abs() < 1e-4);
        assert!(body.snow_sources.iter().flatten().all(|p| (area3(p) - 36.0).abs() < 1e-4));
    }

    #[test]
    fn a_coplanar_roof_suppresses_only_the_shared_part_of_an_eave() {
        let source = rect(0.0, 0.0, 10.0, 4.0);
        let plane = Plane::rising(Point { x: 0.0, y: 0.0 }, Y, 5.0, 0.5);
        let pans = [
            Pan { ring: source.clone(), bounds: bbox(&source), source: Some(0), plane, owner: 0, solid: 0 },
            Pan { ring: rect(2.0, -2.0, 7.0, 0.0), bounds: [2.0, -2.0, 7.0, 0.0], source: Some(1), plane, owner: 1, solid: 1 },
        ];
        let lines = pan_lines(&pans[0], &source, pans.iter()).unwrap();
        assert_eq!(lines, vec![(0, 0.0, 0.2), (0, 0.7, 1.0), (1, 0.0, 1.0), (2, 0.0, 1.0), (3, 0.0, 1.0)]);
    }

    #[test]
    fn eaves_overhang_the_walls_below_the_wall_top() {
        let ring = rect(0.0, 0.0, 10.0, 6.0);
        let r = compose(&[Mass { ring: &ring, kind: "gable", axis: X, eave: 5.0, rise: 3.0, overhang: 0.4, high: Y }]);
        let r = r[0].as_ref().unwrap();
        let low = r.pans.iter().flatten().map(|p| p[2]).fold(f64::MAX, f64::min);
        assert!(low < 5.0 - 0.3 && (r.eave - 5.0).abs() < 1e-9);
    }
}
