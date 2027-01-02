//! Roof forms and division of large bodies along their ridge.

use super::*;

#[derive(Clone, Copy)]
pub(super) struct Frontage {
    pub(super) axis: Point,
    pub(super) outward: Point,
}

fn dot(a: Point, b: Point) -> f64 {
    a.x * b.x + a.y * b.y
}

fn wall(a: Point, b: Point) -> Option<(Point, f64)> {
    let d = Point { x: b.x - a.x, y: b.y - a.y };
    let length = d.x.hypot(d.y);
    (length > 1e-6).then(|| (Point { x: d.x / length, y: d.y / length }, length))
}

/// Match a wall to the public access that actually runs beside it. Crossing
/// segments, incidental corner contacts and accesses serving other wings do
/// not define a façade. A corner body uses its strongest frontage.
pub(super) fn frontage(ring: &[Point], fronts: &[[Point; 2]], tolerance: f64) -> Option<Frontage> {
    let winding = orient(ring);
    let mut best = None::<(f64, usize, Frontage)>;
    for &street in fronts {
        for (index, (&p, &q)) in ring.iter().zip(ring.iter().cycle().skip(1)).enumerate() {
            let Some((_, score, front)) = beside([p, q], winding, street, tolerance) else { continue };
            if best.is_none_or(|(weight, edge, _)| score > weight || (score == weight && index < edge)) {
                best = Some((score, index, front));
            }
        }
    }
    best.map(|(_, _, front)| front)
}

/// A wall of a ring wound `winding` along one street: the length it shares
/// with it, how good a front it makes, and that front.
fn beside([p, q]: [Point; 2], winding: f64, [a, b]: [Point; 2], tolerance: f64) -> Option<(f64, f64, Frontage)> {
    let (street, length) = wall(a, b)?;
    let (axis, wall_length) = wall(p, q)?;
    let normal = perp(street);
    let alignment = dot(axis, street).abs();
    if alignment < 0.90 {
        return None;
    }
    let p = Point { x: p.x - a.x, y: p.y - a.y };
    let q = Point { x: q.x - a.x, y: q.y - a.y };
    let (s0, s1) = (dot(p, street), dot(q, street));
    let (lo, hi) = (s0.min(s1).max(0.0), s0.max(s1).min(length));
    let overlap = hi - lo;
    if overlap < 0.35_f64.min(0.25 * wall_length).max(0.15) {
        return None;
    }
    let (t0, t1) = (dot(p, normal), dot(q, normal));
    let gap = |s: f64| (t0 + (s - s0) / (s1 - s0) * (t1 - t0)).abs();
    if gap(lo).max(gap(hi)) > tolerance {
        return None;
    }
    let midpoint = (lo + hi) / 2.0;
    let outward = Point { x: winding * axis.y, y: -winding * axis.x };
    let t_midpoint = t0 + (midpoint - s0) / (s1 - s0) * (t1 - t0);
    if -t_midpoint * dot(normal, outward) < -0.15 {
        return None;
    }
    let score = (overlap * alignment / (1.0 + t_midpoint.abs() / tolerance) * 1e8).round();
    Some((overlap, score, Frontage { axis, outward }))
}

/// The walls of a body that stand on a street for at least half of their length.
pub(super) fn street_walls(ring: &[Point], fronts: &[[Point; 2]], tolerance: f64) -> Vec<[Point; 2]> {
    let winding = orient(ring);
    ring.iter().zip(ring.iter().cycle().skip(1)).map(|(&p, &q)| [p, q]).filter(|&[p, q]| {
        let shared: f64 = fronts.iter().filter_map(|&s| beside([p, q], winding, s, tolerance)).map(|(overlap, ..)| overlap).sum();
        shared >= 0.5 * (q.x - p.x).hypot(q.y - p.y)
    }).collect()
}

/// Legacy ridges describe a rectangular roof exactly when its eaves and ends
/// follow the local frame.
pub(super) fn rectangular_eaves(ring: &[Point], axis: Point) -> bool {
    ring.len() == 4 && ring.iter().zip(ring.iter().cycle().skip(1)).all(|(&p, &q)| {
        wall(p, q).is_some_and(|(edge, _)| dot(edge, axis).abs().max(dot(edge, perp(axis)).abs()) >= 0.99985)
    })
}

/// Enough of each side of the frame must be a real wall for a gabled roof.
/// Short chamfers may interrupt the corners. A deeply splayed end or a missing
/// opposite eave (a triangle, for example) calls for hips along the actual walls.
fn supports_gable(ring: &[Point], axis: Point) -> bool {
    if rectangular_eaves(ring, axis) {
        return true;
    }
    let frame = frame_along(ring, axis);
    let along = frame.half_l;
    let across = frame.half_w;
    if along.min(across) < 1e-6 {
        return false;
    }
    let normal = perp(axis);
    let mut eaves = [0.0; 2];
    let mut ends = [0.0; 2];
    for (&p, &q) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        let Some((edge, length)) = wall(p, q) else { continue };
        let midpoint = Point { x: (p.x + q.x) / 2.0 - frame.c.x, y: (p.y + q.y) / 2.0 - frame.c.y };
        let side = dot(midpoint, normal);
        let end = dot(midpoint, axis);
        let parallel = dot(edge, axis).abs();
        let perpendicular = dot(edge, normal).abs();
        if parallel >= 0.97 && side.abs() >= 0.80 * across {
            eaves[usize::from(side > 0.0)] += length * parallel;
        } else if perpendicular >= 0.96 && end.abs() >= 0.78 * along {
            ends[usize::from(end > 0.0)] += length * perpendicular;
        }
    }
    eaves.into_iter().all(|length| length >= along)
        && ends.into_iter().all(|length| length >= across)
}

pub(super) fn roof_axis(ring: &[Point], kind: &str, front: Option<Frontage>, gable_to_street: bool) -> Point {
    let feasible = |axis| {
        let fit = frame_along(ring, axis);
        fit.half_l * 2.0 + 1e-8 >= fit.half_w && supports_gable(ring, axis)
    };
    // At equal pitch the shorter span closes first. Running a hip ridge
    // across a rectangular body's short side would collapse it to a point.
    // A broad-fronted plan already turns this ridge along the street.
    if let Some(front) = front.filter(|_| kind == "gable") {
        let preferred = if gable_to_street { perp(front.axis) } else { front.axis };
        if feasible(preferred) {
            return preferred;
        }
        if let Some(frame) = min_frame(ring) {
            // A splayed façade may point slightly away from the rest of the
            // building. The other walls still define its two roof directions.
            let mut candidates = [perp(preferred), frame.u, perp(frame.u)];
            candidates.sort_by(|&a, &b| dot(b, preferred).abs().total_cmp(&dot(a, preferred).abs()));
            return candidates.into_iter().find(|&axis| feasible(axis)).unwrap_or(frame.u);
        }
    }
    min_frame(ring).map_or(Point { x: 1.0, y: 0.0 }, |frame| frame.u)
}

pub(super) fn fitted_kind(ring: &[Point], kind: &'static str, axis: Point) -> &'static str {
    if matches!(kind, "gable" | "halfhip" | "gambrel" | "mansardgable" | "saltbox" | "gablet")
        && !supports_gable(ring, axis)
    {
        "hip"
    } else {
        kind
    }
}

pub(super) struct Roof {
    pub(super) kind: &'static str,
    pub(super) rise: f64,
    pub(super) ridges: Vec<Value>,
}
/// Roof of one convex volume: ridges strictly inside the ring, along axis `u`
/// (gable, hip, barrel, shed). `high` points to the shed's high side.
pub(super) fn roof_of(ring: &[Point], kind: &'static str, pitch: f64, u: Point, high: Point) -> Roof {
    fit_roof(ring, kind, pitch, u, high, true)
}

pub(super) fn fit_roof(ring: &[Point], mut kind: &'static str, mut pitch: f64, u: Point, high: Point, allow_shed: bool) -> Roof {
    let flat = Roof { kind: "flat", rise: 0.0, ridges: vec![] };
    if kind == "flat" || ring.len() < 3 || reflex_count(ring) > 0 {
        return flat;
    }
    let area = ring_area(ring);
    let g = ring_centroid(ring);
    if matches!(kind, "pyramid" | "cone" | "tent" | "dome") {
        let Some(f) = min_frame(ring) else { return flat };
        let reach = f.half_w.max(f.half_l.min(f.half_w * 1.4));
        let rise = match kind {
            "dome" => f.half_w.min(f.half_l) * 0.9,
            "tent" => reach * pitch.max(30.0).to_radians().tan().min(0.75),
            _ => reach * pitch.to_radians().tan(),
        };
        return Roof { kind, rise, ridges: vec![seg(g, g)] };
    }
    let fr = frame_along(ring, u);
    if fr.half_l < 1e-6 {
        return flat;
    }
    let half = area / (4.0 * fr.half_l);
    if allow_shed && half < 1.4 && matches!(kind, "gable" | "hip" | "barrel") {
        kind = "shed";
        pitch = pitch.min(20.0);
    }
    let tan = pitch.to_radians().tan();
    let n = perp(u);
    let tg = if matches!(kind, "gable" | "barrel") { dot(fr.c, n) } else { dot(g, n) };
    let Some((s0, s1)) = chord(ring, u, tg) else { return flat };
    let e = 0.05;
    let ridge = |a: f64, b: f64, t: f64| {
        if b - a < 0.1 {
            let m = at_st(u, (a + b) / 2.0, t);
            seg(m, m)
        } else {
            seg(at_st(u, a, t), at_st(u, b, t))
        }
    };
    match kind {
        "gable" => Roof { kind, rise: half * tan, ridges: vec![ridge(s0 + e, s1 - e, tg)] },
        "barrel" => Roof { kind, rise: half * 0.8, ridges: vec![ridge(s0 + e, s1 - e, tg)] },
        "hip" => {
            let inset = half.min((s1 - s0) / 2.0 - e).max(e);
            Roof { kind, rise: half * tan, ridges: vec![ridge(s0 + inset, s1 - inset, tg)] }
        }
        _ => {
            let sign = if high.x * n.x + high.y * n.y >= 0.0 { 1.0 } else { -1.0 };
            let ts = ring.iter().map(|p| p.x * n.x + p.y * n.y);
            let ext = if sign > 0.0 { ts.fold(f64::MIN, f64::max) } else { ts.fold(f64::MAX, f64::min) };
            let full = s1 - s0;
            let mut r = None;
            for k in 0..8 {
                let t = ext - sign * (0.05 + k as f64 * 0.24 * half);
                if let Some((a, b)) = chord(ring, u, t) {
                    if b - a >= 0.5 * full {
                        r = Some(ridge(a + e, b - e, t));
                        break;
                    }
                }
            }
            Roof { kind: "shed", rise: 2.0 * half * tan, ridges: vec![r.unwrap_or_else(|| ridge(s0 + e, s1 - e, tg))] }
        }
    }
}

/// A long or large convex body splits along its ridge axis into volumes of
/// different heights (segments with a raised part or a cross-gable, or two
/// side strips). A shorter one may have grown by an `addition` (its chance): a
/// lower end, or the upper room of a flat-roofed house.
/// Returns (ring, storey delta, ridge turned across, eave against a full one).
pub(super) fn split_body(ring: &[Point], u: Point, n: u32, kind: &str, addition: f64, rng: &mut Rng) -> Vec<(Vec<Point>, i32, bool, f64)> {
    let single = || vec![(ring.to_vec(), 0, false, 1.0)];
    if !matches!(kind, "gable" | "hip" | "flat") || reflex_count(ring) > 0 {
        return single();
    }
    let f = frame_along(ring, u);
    let (l, w) = (2.0 * f.half_l, 2.0 * f.half_w);
    let area = ring_area(ring);
    let s_lo = f.c.x * u.x + f.c.y * u.y - f.half_l;
    let nrm = perp(u);
    let t_lo = f.c.x * nrm.x + f.c.y * nrm.y - f.half_w;
    let long = l >= 15.0 || (area >= 150.0 && l >= 11.0);
    let mut out: Vec<(Vec<Point>, i32, bool, f64)> = Vec::new();
    if long && rng.chance(0.85) {
        let cuts: Vec<f64> = if l >= 26.0 { vec![rng.range(0.28, 0.38), rng.range(0.62, 0.72)] } else { vec![rng.range(0.4, 0.6)] };
        let mut edges = vec![0.0];
        edges.extend(cuts);
        edges.push(1.0);
        let mut raised = false;
        for k in 0..edges.len() - 1 {
            let (a, b) = (s_lo + edges[k] * l, s_lo + edges[k + 1] * l);
            let part = clip_band(ring, u, a - 1e-9, b + 1e-9);
            let delta = if k == 0 {
                0
            } else if n <= 1 {
                i32::from(rng.chance(0.6))
            } else if rng.chance(0.5) {
                1
            } else {
                -1
            };
            raised |= delta != 0;
            let cross = kind != "flat" && (b - a) <= 1.5 * w && w >= 5.0 && rng.chance(0.5);
            out.push((part, delta, cross, 1.0));
        }
        if !raised {
            if let Some(last) = out.last_mut() {
                last.1 = 1;
            }
        }
    } else if w >= 10.0 && area >= 110.0 && n >= 2 && rng.chance(0.5) {
        let cut = t_lo + w * rng.range(0.5, 0.62);
        out.push((clip_half(ring, nrm, cut), 0, false, 1.0));
        out.push((clip_half(ring, Point { x: -nrm.x, y: -nrm.y }, -cut), -1, false, 1.0));
    } else if !long && l >= 7.5 && w >= 3.4 && supports_gable(ring, u) && rng.chance(addition) {
        // The older body keeps the larger share; what was added stands at either end.
        let (share, last) = (rng.range(0.52, 0.68), rng.chance(0.5));
        let cut = s_lo + l * if last { share } else { 1.0 - share };
        let (far, near) = (clip_half(ring, u, cut), clip_half(ring, Point { x: -u.x, y: -u.y }, -cut));
        let (old, new) = if last { (near, far) } else { (far, near) };
        let (delta, end) = match (kind, n) {
            ("flat", 1) => (1, 1.0),
            (_, 1) => (0, rng.range(0.74, 0.88)),
            _ => (-1, 1.0),
        };
        out.push((old, 0, false, 1.0));
        out.push((new, delta, false, end));
    } else {
        return single();
    }
    if out.iter().any(|(p, ..)| p.len() < 3 || ring_area(p) < 4.0) {
        return single();
    }
    out
}
