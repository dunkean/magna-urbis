//! Walls and moats first: the streets near a circuit obey its final works, wherever the circuit got
//! them (first build, `settle` and every rebuild, the late passes). A gate street passes the passage of
//! its gate (`seat_gate_streets`) and runs on beyond the ditch; every other street keeps out of the moat
//! band (`obey_moats`).

use crate::urban::{Block, Enclosure, Point, Shape, Street, Surface, geometry as g, network};
use super::gate_budget;
use super::geometry::{Box2, add, dir, dist, normals, pt, ribbon_half};
use super::wall_index::{Curtain, CurtainOpenings, Near, WallIndex, tol};
use tol::{GATE_PASS, SEAT_REACH};

/// The envelope of a moat: its band (berm and ditch) and this margin (m) beyond the outer lip.
const ENVELOPE: f64 = 2.0;
/// A gate street carried over the ditch ends this far (m) beyond the outer lip, and links to a street
/// outside within `LINK_OUT` m of that end.
const BEYOND_LIP: f64 = 3.0;
/// The least ground (m) beyond the outer lip a carried street lands on.
const LANDING: f64 = 0.5;
const LINK_OUT: f64 = 40.0;
/// A stretch of street in the envelope is a gate's when the street passes within `GATE_PASS` m of the
/// gate point or its passage, within `GATE_WINDOW` m along the street of the stretch.
const GATE_WINDOW: f64 = 30.0;
/// A street moved out of a band is redrawn every `PUSH_STEP` m, `PUSH_CLEAR` m beyond the envelope.
const PUSH_STEP: f64 = 3.0;
const PUSH_CLEAR: f64 = 0.5;
/// Sampling step (m) along a street near a curtain, and the shortest piece (m) a cut keeps.
const STEP: f64 = 1.0;
const MIN_PIECE: f64 = 4.0;

pub(super) fn cumulated(path: &[Point]) -> Vec<f64> {
    std::iter::once(0.0).chain(path.windows(2).scan(0.0, |acc, w| { *acc += dist(w[0], w[1]); Some(*acc) })).collect()
}

/// The point `s` m along `path` (clamped) and its width on `widths`.
pub(super) fn at(path: &[Point], widths: &[f64], cum: &[f64], s: f64) -> (Point, f64) {
    let n = path.len();
    let s = s.clamp(0.0, cum[n - 1]);
    let i = (0..n - 1).find(|&i| cum[i + 1] >= s).unwrap_or(n - 2);
    let t = ((s - cum[i]) / (cum[i + 1] - cum[i]).max(1e-12)).clamp(0.0, 1.0);
    let (p, q) = (path[i], path[i + 1]);
    (pt(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t), widths[i] + (widths[i + 1] - widths[i]) * t)
}

/// Nearest point of the polyline `line` to `p`.
pub(super) fn project(line: &[Point], p: Point) -> Point {
    line.windows(2).map(|w| g::distance(p, w[0], w[1])).min_by(|a, b| a.0.total_cmp(&b.0)).map_or(p, |d| d.2)
}

fn to_line(line: &[Point], p: Point) -> f64 {
    line.windows(2).map(|w| g::distance(p, w[0], w[1]).0).fold(f64::INFINITY, f64::min)
}

/// Make `p`, a point on `s`, a vertex of it: streets that meet share a vertex.
pub(super) fn insert_vertex(s: &mut Street, p: Point) {
    even_widths(s);
    if s.path.len() < 2 || s.path.iter().any(|&q| dist(q, p) < 1e-6) {
        return;
    }
    let (k, (d, t, _)) = (0..s.path.len() - 1).map(|k| (k, g::distance(p, s.path[k], s.path[k + 1]))).min_by(|a, b| a.1.0.total_cmp(&b.1.0)).unwrap();
    if d < 1e-3 {
        let w = s.widths[k] + (s.widths[k + 1] - s.widths[k]) * t;
        s.path.insert(k + 1, p);
        s.widths.insert(k + 1, w);
    }
}

fn even_widths(s: &mut Street) {
    if s.widths.len() != s.path.len() {
        let last = s.widths.last().copied().unwrap_or(4.0);
        s.widths.resize(s.path.len(), last);
    }
}

/// The land gates of `e` with their passage axis (inner end, outer end): the gatehouse passage, else
/// the curtain normal through the gate point.
pub(super) fn land_axes(e: &Enclosure) -> Vec<(usize, Point, Point)> {
    let ns = normals(&e.path);
    let half = ribbon_half(&e.kind).max(e.curtain_width_m * 0.5) + 1.0;
    (0..e.gates.len())
        .filter_map(|gi| {
            let house = e.gatehouses.iter().find(|gh| gh.gate == gi);
            if house.is_some_and(|gh| matches!(gh.kind.as_str(), "water" | "shore")) {
                return None;
            }
            if let Some(gh) = house.filter(|gh| dist(gh.passage[0], gh.passage[1]) > 0.5) {
                return Some((gi, gh.passage[0], gh.passage[1]));
            }
            let q = e.gates[gi];
            let k = e.path.windows(2).enumerate().min_by(|a, b| g::distance(q, a.1[0], a.1[1]).0.total_cmp(&g::distance(q, b.1[0], b.1[1]).0)).map_or(0, |(k, _)| k);
            Some((gi, add(q, ns[k], -half), add(q, ns[k], half)))
        })
        .collect()
}

#[derive(Clone, Copy)]
struct GateCrossing {
    point: Point,
    arc: f64,
    street_segment: usize,
    curtain_segment: usize,
}

/// Preserve street-segment order and `Near`'s curtain-segment order: ties
/// between crossings of the same street keep their first occurrence.
fn gate_crossings(street: &Street, curtain: &[Point], near: &Near) -> Vec<GateCrossing> {
    if street.path.len() < 2 || gate_budget::water_way(street, false) {
        return Vec::new();
    }
    let mut crossings = Vec::new();
    let cum = std::cell::OnceCell::new();
    for (j, w) in street.path.windows(2).enumerate() {
        for k in near.crossed(w[0], w[1]) {
            let Some((t, point)) = g::segment_hit(w[0], w[1], curtain[k], curtain[k + 1]) else { continue };
            let cum = cum.get_or_init(|| cumulated(&street.path));
            crossings.push(GateCrossing { point, arc: cum[j] + t * (cum[j + 1] - cum[j]), street_segment: j, curtain_segment: k });
        }
    }
    crossings
}

/// A gate street passes its gate: the most important street crossing the curtain within `SEAT_REACH` m
/// of a land gate (and nearer to it than to any other gate) that runs off its passage (through the
/// gatehouse masses, or a few metres beside a gate point a rebuilt circuit kept) is moved onto the passage
/// axis over its gate throat, the ends tapered back to its line. Over a ditch it crosses straight: a
/// street that strays from the axis inside the band runs along the axis to beyond the outer lip and
/// meets its old line again outside the works. Streets joined to the moved stretch follow it. A V where
/// the passage meets the old line is opened (`network::open_vees`; a seeded share `improvisation` stays
/// as drawn).
pub(super) fn seat_gate_streets(streets: &mut [Street], walls: &WallIndex, enclosures: &[Enclosure], surface: Surface<'_>, improvisation: f64, built: bool) -> bool {
    seat_gate_streets_with::<true>(streets, walls, enclosures, surface, improvisation, built)
}

fn seat_gate_streets_with<const REUSE: bool>(streets: &mut [Street], walls: &WallIndex, enclosures: &[Enclosure], surface: Surface<'_>, improvisation: f64, built: bool) -> bool {
    let profile = std::env::var("URBAN_PROFILE").is_ok();
    let mut changed = false;
    let landings: Vec<_> = streets.iter().filter(|s| matches!(s.role.as_str(), "bridge" | "ford"))
        .flat_map(|s| s.path.first().into_iter().chain(s.path.last()).copied()).collect();
    for c in &walls.curtains {
        let e = &enclosures[c.enclosure];
        let axes = land_axes(e);
        if axes.is_empty() { continue; }
        let ring = &c.ring;
        let band = 3.0 * e.moat.as_ref().map_or(0.0, |m| m.width_m) + 30.0;
        let near = c.near(tol::CROSSING_CELL);
        let openings = CurtainOpenings::new(e);
        let through = |s: &Street, x: GateCrossing| {
            openings.fitting_gate(x.curtain_segment, e.path[x.curtain_segment], x.point, &s.path, &s.widths, x.street_segment)
        };
        let mut crossings = if REUSE && streets.len() >= 64 {
            crate::urban::par::map(streets, |_, s| Some(gate_crossings(s, &e.path, &near)))
        } else {
            vec![None; streets.len()]
        };
        for (gi, a, b) in axes {
            let Some(opening) = openings.land(gi) else { continue };
            let q = e.gates[gi];
            // A lead ending on the trace can fit perfectly from one side while the actual
            // entrance still needs to turn. Seat the through street first, then prefer fit.
            let mut best: Option<((bool, bool, u8), f64, usize, GateCrossing)> = None;
            for (si, (s, previous)) in streets.iter().zip(&mut crossings).enumerate() {
                if !REUSE { *previous = None; }
                let pr = gate_budget::priority(s);
                for &x in previous.get_or_insert_with(|| gate_crossings(s, &e.path, &near)).iter() {
                    let d = dist(x.point, q);
                    if d >= SEAT_REACH || e.gates.iter().any(|&o| dist(x.point, o) < d) {
                        continue;
                    }
                    let terminal = (x.street_segment == 0 && dist(s.path[0], x.point) < tol::VERTEX_JOIN)
                        || (x.street_segment + 2 == s.path.len() && dist(s.path[x.street_segment + 1], x.point) < tol::VERTEX_JOIN);
                    let score = (built && !terminal, built && through(s, x) == Some(gi), pr);
                    if best.is_none_or(|(prev, bd, _, _)| score > prev || score == prev && d < bd) {
                        best = Some((score, d, si, x));
                    }
                }
            }
            let Some(((_, fitted, _), off, si, crossing)) = best else { continue };
            let cross_at = crossing.arc;
            let s = &streets[si];
            let mut widths = s.widths.clone();
            if widths.len() != s.path.len() {
                let last = widths.last().copied().unwrap_or(4.0);
                widths.resize(s.path.len(), last);
            }
            let cum = cumulated(&s.path);
            let total = cum[cum.len() - 1];
            let (_, width) = at(&s.path, &widths, &cum, cross_at);
            let throat = (2.0 * width).max(12.0);
            let u = dir(a, b);
            let inward_first = g::contains(ring, at(&s.path, &widths, &cum, (cross_at - 1.0).max(0.0)).0);
            let out = if inward_first { 1.0 } else { -1.0 };
            // Over a ditch: how far the outer lip lies along the axis, and how far the street strays from
            // the axis while it is in the band.
            let across = across(c, b, u, band);
            let stray = across.map_or(0.0, |d| {
                let mut worst = 0.0_f64;
                let mut x = 0.0;
                while x < 4.0 * d {
                    x += 2.0;
                    let arc = cross_at + out * x;
                    if !(0.0..=total).contains(&arc) {
                        break;
                    }
                    let p = at(&s.path, &widths, &cum, arc).0;
                    if x > 4.0 && !c.envelope(p, ENVELOPE) {
                        break;
                    }
                    worst = worst.max(((p.x - a.x) * u.1 - (p.y - a.y) * u.0).abs());
                }
                worst
            });
            let straighten = across.is_some_and(|d| stray > (0.2 * d).max(4.0));
            let provisional = !built && ((to_line(&s.path, a) <= tol::GATE_LINE && to_line(&s.path, b) <= tol::GATE_LINE)
                || (off <= tol::GATE_LINE && !e.gatehouses.iter().any(|gh| gh.gate == gi)));
            if !straighten && (fitted || provisional) {
                continue;
            }
            // A centred road can flare before it clears the outer face, even when it fits
            // at the gate point. Keep bridge landings and junctions in place. Find the
            // widest local taper that fits the full passage, down to a single cart lane.
            if built && !straighten && off < tol::VERTEX_JOIN
                && (width > opening.width || e.gatehouses.iter().any(|gh| gh.gate == gi))
            {
                let mut tapered = s.clone();
                tapered.widths = widths.clone();
                let span = dist(a, b) + width.max(opening.width);
                let lo = cum.partition_point(|&d| d < cross_at - span).min(crossing.street_segment);
                let hi = cum.partition_point(|&d| d <= cross_at + span).max(crossing.street_segment + 2);
                let mut fits = |cap: f64| {
                    for i in lo..hi {
                        tapered.widths[i] = widths[i].min(cap);
                    }
                    through(&tapered, crossing) == Some(gi)
                };
                let mut upper = opening.width;
                let mut lower = 2.4_f64.min(upper);
                let full = fits(upper);
                if full || fits(lower) {
                    if !full {
                        while upper - lower > 0.02 {
                            let mid = (lower + upper) * 0.5;
                            if fits(mid) { lower = mid; } else { upper = mid; }
                        }
                        fits(lower);
                    }
                    streets[si] = tapered;
                    changed = true;
                    continue;
                }
            }
            let reach = across.filter(|_| straighten).map_or(throat, |d| d.max(throat));
            let (start, end) = (s.path[0], s.path[s.path.len() - 1]);
            let (near_landing, far_landing) = if inward_first { (start, end) } else { (end, start) };
            let landing = |p: Point| landings.iter().any(|&q| dist(p, q) < 1e-3);
            let along = |p: Point, q: Point| (p.x - q.x) * u.0 + (p.y - q.y) * u.1;
            let inner = add(a, u, if landing(near_landing) { (-throat).max(along(near_landing, a) + 1.0) } else { -throat });
            let outer = add(b, u, if landing(far_landing) { reach.min(along(far_landing, b) - 1.0) } else { reach });
            if surface.wet(inner) || surface.wet(outer) || !g::contains(ring, inner) || g::contains(ring, outer) {
                continue;
            }
            // Outside, the street is met again after its throat, or, straight across a ditch, where a straight
            // link from the far end of the crossing clears the works.
            let rejoin = if straighten {
                let clear = |p: Point| {
                    let n = dist(outer, p).ceil().max(1.0) as usize;
                    (1..=n).all(|k| {
                        let t = k as f64 / n as f64;
                        let x = pt(outer.x + (p.x - outer.x) * t, outer.y + (p.y - outer.y) * t);
                        !c.envelope(x, 0.5) && !g::contains(ring, x) && !surface.wet(x)
                    })
                };
                let mut x = reach;
                let mut found = None;
                while found.is_none() && x < reach + 250.0 {
                    x += 4.0;
                    let arc = cross_at + out * x;
                    if !(0.0..=total).contains(&arc) {
                        break;
                    }
                    found = clear(at(&s.path, &widths, &cum, arc).0).then_some(x);
                }
                let Some(x) = found else { continue };
                x
            } else {
                2.0 * throat
            };
            let (lo, hi) = if inward_first { ((cross_at - 2.0 * throat).max(0.0), (cross_at + rejoin).min(total)) } else { ((cross_at - rejoin).max(0.0), (cross_at + 2.0 * throat).min(total)) };
            let mut mid: Vec<Point> = vec![];
            if lo > 0.0 || landing(start) {
                mid.push(at(&s.path, &widths, &cum, lo).0);
            }
            mid.extend(if inward_first { [inner, outer] } else { [outer, inner] });
            if hi < total || landing(end) {
                mid.push(at(&s.path, &widths, &cum, hi).0);
            }
            // The stretch replaced, and the vertices other streets may share with it.
            let mut old: Vec<Point> = vec![at(&s.path, &widths, &cum, lo).0];
            old.extend((0..s.path.len()).filter(|&i| cum[i] > lo && cum[i] < hi).map(|i| s.path[i]));
            old.push(at(&s.path, &widths, &cum, hi).0);
            let removed: Vec<Point> = (0..s.path.len()).filter(|&i| cum[i] >= lo - 1e-6 && cum[i] <= hi + 1e-6).map(|i| s.path[i]).collect();
            let mut path: Vec<Point> = vec![];
            let mut ws: Vec<f64> = vec![];
            for i in (0..s.path.len()).filter(|&i| cum[i] < lo - 1e-6) {
                path.push(s.path[i]);
                ws.push(widths[i]);
            }
            let start = path.len();
            ws.extend(std::iter::repeat_n(if built { width.min(opening.width) } else { width }, mid.len()));
            path.extend(mid.iter().copied());
            for i in (0..s.path.len()).filter(|&i| cum[i] > hi + 1e-6) {
                path.push(s.path[i]);
                ws.push(widths[i]);
            }
            // The street keeps its ends; the streets joined to the stretch meet it where it now runs.
            let ends = (path[0], path[path.len() - 1]);
            if network::open_vees(&mut path, &mut ws, start, start + mid.len() - 1, improvisation, |p| p != ends.0 && p != ends.1) > 0 {
                mid = path.clone();
            }
            let seated = Street { path, widths: ws, rank: s.rank, role: s.role.clone() };
            if built && !gate_crossings(&seated, &e.path, &near).into_iter().any(|x| through(&seated, x) == Some(gi)) {
                continue;
            }
            if profile {
                eprintln!("  seat: gate ({:.0},{:.0}) of {}: {} moved onto its passage{}", q.x, q.y, e.edit_key, s.role, if straighten { ", straight across the ditch" } else { "" });
            }
            let mut joints: Vec<Point> = vec![];
            for (j, (t, previous)) in streets.iter_mut().zip(&mut crossings).enumerate() {
                if j == si || matches!(t.role.as_str(), "bridge" | "ford") {
                    continue;
                }
                let n = t.path.len();
                for (k, v) in t.path.iter_mut().enumerate() {
                    let end = k == 0 || k + 1 == n;
                    if removed.iter().any(|&r| dist(r, *v) < 1e-3) || (end && to_line(&old, *v) < 0.5) {
                        *v = project(&mid, *v);
                        *previous = None;
                        joints.push(*v);
                    }
                }
            }
            streets[si] = seated;
            changed = true;
            crossings[si] = None;
            for p in joints {
                insert_vertex(&mut streets[si], p);
            }
        }
    }
    changed
}

/// How far (m) from `from` along `u` the ground lies `BEYOND_LIP` m beyond the outer lip of the band of
/// `c` that faces `from`, within `max` m; none when no band stands there.
pub(super) fn across(c: &Curtain, from: Point, u: (f64, f64), max: f64) -> Option<f64> {
    let mut met = false;
    let mut t = 0.0;
    while t < max {
        t += STEP;
        let p = add(from, u, t);
        if c.contains(p) {
            return None;
        }
        let inside = c.in_fill(p);
        met |= inside;
        if met && !inside && c.lip_gap(p) >= BEYOND_LIP {
            return Some(t);
        }
    }
    None
}

/// No street but a gate street stands in a moat band. On the final wall and moat of each circuit:
/// - a street that runs along the band without reaching the wall (a road led round to a gate) is no
///   crossing: where it stands in the berm or the ditch it moves out beyond the outer lip, the streets
///   joined to it following; within the margin of the lip it stays;
/// - a gate street (one passing within `GATE_PASS` m of a land gate or its passage) that ends inside
///   the envelope (outer lip + `ENVELOPE` m) runs straight on to `BEYOND_LIP` m beyond the outer lip,
///   and on to the nearest street outside within `LINK_OUT` m; it is not carried into water, another
///   circuit or a built block;
/// - every other stretch of street in the envelope goes: the street is cut where it enters it (at the
///   outer lip from outside, at the curtain from inside), the dead ends left follow the wall-end rules
///   (`stop_at_curtains`), and a street running along the band leaves it.
pub(super) fn obey_moats(streets: &mut Vec<Street>, walls: &WallIndex, enclosures: &[Enclosure], blocks: &[Block], surface: Surface<'_>) {
    obey_moats_with::<true>(streets, walls, enclosures, blocks, surface);
}

fn obey_moats_with<const REUSE: bool>(streets: &mut Vec<Street>, walls: &WallIndex, enclosures: &[Enclosure], blocks: &[Block], surface: Surface<'_>) {
    let profile = std::env::var("URBAN_PROFILE").is_ok();
    let rings: Vec<Shape> = enclosures
        .iter()
        .filter(|e| e.path.len() >= 4)
        .map(|e| g::normalized(Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] }))
        .collect();
    let built: Vec<(Box2, &Shape)> = blocks.iter().filter(|b| matches!(b.kind.as_str(), "block" | "place")).map(|b| (g::bbox(&b.shape), &b.shape)).collect();
    let in_box = |b: &Box2, p: Point| p.x >= b.0 && p.x <= b.2 && p.y >= b.1 && p.y <= b.3;
    let on_block = |p: Point| built.iter().any(|(b, s)| in_box(b, p) && g::contains(s, p));
    for c in &walls.curtains {
        let e = &enclosures[c.enclosure];
        let Some(m) = e.moat.as_ref().filter(|m| !m.runs.is_empty()) else { continue };
        if c.bands().is_empty() {
            continue;
        }
        let ring = &c.ring;
        let from_wall = |p: Point| e.path.windows(2).map(|w| g::distance(p, w[0], w[1]).0).fold(f64::INFINITY, f64::min);
        let reach = m.runs.iter().flat_map(|r| r.outer.iter()).map(|&p| from_wall(p)).fold(0.0, f64::max) + ENVELOPE + 1.0;
        let close = c.near(reach);
        let in_fill = |p: Point| c.in_fill(p);
        let lip_gap = |p: Point| c.lip_gap(p);
        let envelope = |p: Point| c.envelope(p, ENVELOPE);
        let others: Vec<&Shape> = rings.iter().filter(|r| *r != ring).collect();
        let foreign = |p: Point| others.iter().any(|r| g::contains(r, p));
        let half = ribbon_half(&e.kind).max(e.curtain_width_m * 0.5);
        let axes = land_axes(e);
        let by_gate = |path: &[Point], cum: &[f64], a: f64, b: f64| {
            axes.iter().any(|&(gi, pa, pb)| {
                path.windows(2).enumerate().any(|(j, w)| {
                    cum[j + 1] >= a - GATE_WINDOW
                        && cum[j] <= b + GATE_WINDOW
                        && [e.gates[gi], pa, pb].iter().any(|&q| g::distance(q, w[0], w[1]).0 <= GATE_PASS)
                })
            })
        };
        let max_carry = 3.0 * m.width_m + 30.0;
        // A street near the works: its cumulated arcs and (arc, in the envelope, in a band) every `STEP` m
        // along its segments near the curtain; none when it keeps out of the envelope.
        let survey = |s: &Street| -> Option<(Vec<f64>, Vec<(f64, bool, bool)>)> {
            if s.path.len() < 2 || gate_budget::water_way(s, false) || s.role == "causeway" {
                return None;
            }
            let cum = cumulated(&s.path);
            let mut samples: Vec<(f64, bool, bool)> = vec![];
            let mut sample = |arc: f64, near: bool, p: Point| {
                let inside = near && envelope(p);
                samples.push((arc, inside, inside && in_fill(p)));
            };
            for (j, w) in s.path.windows(2).enumerate() {
                let l = cum[j + 1] - cum[j];
                let near = close.distance(w[0], w[1]).is_finite();
                let n = if near { (l / STEP).ceil().max(1.0) as usize } else { 1 };
                for k in 0..n {
                    let t = k as f64 / n as f64;
                    sample(cum[j] + l * t, near, pt(w[0].x + (w[1].x - w[0].x) * t, w[0].y + (w[1].y - w[0].y) * t));
                }
            }
            let last = s.path[s.path.len() - 1];
            sample(cum[cum.len() - 1], close.distance(last, last).is_finite(), last);
            samples.iter().any(|x| x.1).then_some((cum, samples))
        };
        // A stretch `first..k` of samples in the envelope that the street enters and leaves on the far side
        // from the wall (both ways out lie outside the circuit and farther from the curtain than the stretch
        // comes): it runs along the band there, in front of a gate too. A street that crosses comes from
        // the wall or its berm.
        let alongside = |s: &Street, cum: &[f64], samples: &[(f64, bool, bool)], first: usize, k: usize| {
            first > 0 && k < samples.len() && s.widths.len() == s.path.len() && {
                let point = |arc: f64| at(&s.path, &s.widths, cum, arc).0;
                let (before, after) = (point(samples[first - 1].0), point(samples[k].0));
                let nearest = samples[first..k].iter().map(|x| from_wall(point(x.0))).fold(f64::INFINITY, f64::min);
                !g::contains(ring, before) && !g::contains(ring, after) && from_wall(before) > nearest - 0.5 && from_wall(after) > nearest - 0.5
            }
        };
        // The point beyond the envelope straight out from the curtain through `p`, on free ground.
        let outward = |p: Point| -> Option<Point> {
            let foot = e.path.windows(2).map(|w| g::distance(p, w[0], w[1])).min_by(|a, b| a.0.total_cmp(&b.0)).map(|d| d.2)?;
            let d = dist(foot, p);
            if d < 1e-6 {
                return None;
            }
            let u = ((p.x - foot.x) / d, (p.y - foot.y) / d);
            let mut t = 0.0;
            while t < max_carry {
                t += 0.5;
                let q = add(p, u, t);
                if !in_fill(q) && lip_gap(q) >= ENVELOPE + PUSH_CLEAR {
                    return (!g::contains(ring, q) && !foreign(q) && !surface.wet(q) && !on_block(q)).then_some(q);
                }
            }
            None
        };
        // Streets along the band move out of it; the streets joined to a moved vertex follow.
        let mut moved: Vec<(Point, Point)> = vec![];
        // A surveyed path has either its samples or a known absence from the
        // band. Both can be replayed on the second pass until a vertex moves.
        let mut surveys = if REUSE && streets.len() >= 64 {
            crate::urban::par::map(streets, |_, s| Some(survey(s)))
        } else {
            vec![None; streets.len()]
        };
        for i in 0..streets.len() {
            even_widths(&mut streets[i]);
            let s = &streets[i];
            let Some((cum, samples)) = surveys[i].get_or_insert_with(|| survey(s)).as_ref() else { continue };
            // (from, to, [(arc, old point, new point)]) per stretch moved out.
            let mut pushes: Vec<(f64, f64, Vec<(f64, Point, Point)>)> = vec![];
            let mut k = 0;
            while k < samples.len() {
                if !samples[k].1 {
                    k += 1;
                    continue;
                }
                let first = k;
                while k < samples.len() && samples[k].1 {
                    k += 1;
                }
                if !alongside(s, cum, samples, first, k) || !samples[first..k].iter().any(|x| x.2) {
                    continue;
                }
                let (from, to) = (samples[first - 1].0, samples[k].0);
                let mut arcs: Vec<f64> = cum.iter().copied().filter(|&c| c > from + 1e-6 && c < to - 1e-6).collect();
                let knots = arcs.clone();
                let mut c = from + PUSH_STEP;
                while c < to - 0.5 * PUSH_STEP {
                    if knots.iter().all(|&v| (v - c).abs() > 0.5 * PUSH_STEP) {
                        arcs.push(c);
                    }
                    c += PUSH_STEP;
                }
                arcs.sort_by(f64::total_cmp);
                let points: Option<Vec<(f64, Point, Point)>> = arcs
                    .iter()
                    .map(|&c| {
                        let old = at(&s.path, &s.widths, cum, c).0;
                        // In the margin already clear of the band, a point stays.
                        if !envelope(old) { Some((c, old, old)) } else { outward(old).map(|new| (c, old, new)) }
                    })
                    .collect();
                if let Some(points) = points {
                    pushes.push((from, to, points));
                }
            }
            if pushes.is_empty() {
                continue;
            }
            if profile {
                let p = at(&s.path, &s.widths, cum, 0.5 * (pushes[0].0 + pushes[0].1)).0;
                eprintln!("  moat streets: {} moved out of the band of {} at ({:.0},{:.0}) ({:.0} m)", s.role, e.edit_key, p.x, p.y, pushes.iter().map(|x| x.1 - x.0).sum::<f64>());
            }
            let (mut path, mut ws): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
            let mut j = 0;
            for (from, to, points) in &pushes {
                while j < s.path.len() && cum[j] <= from + 1e-6 {
                    path.push(s.path[j]);
                    ws.push(s.widths[j]);
                    j += 1;
                }
                for arc in std::iter::once(*from).chain(points.iter().map(|x| x.0)).chain(std::iter::once(*to)) {
                    let (old, w) = at(&s.path, &s.widths, cum, arc);
                    let new = points.iter().find(|x| x.0 == arc).map_or(old, |x| x.2);
                    if path.last().is_none_or(|&q| dist(q, new) > 1e-6) {
                        path.push(new);
                        ws.push(w);
                    }
                }
                while j < s.path.len() && cum[j] <= to + 1e-6 {
                    if cum[j] > from + 1e-6 && cum[j] < to - 1e-6 && let Some(x) = points.iter().find(|x| (x.0 - cum[j]).abs() < 1e-9) {
                        moved.push((x.1, x.2));
                    }
                    j += 1;
                }
            }
            path.extend_from_slice(&s.path[j..]);
            ws.extend_from_slice(&s.widths[j..]);
            streets[i].path = path;
            streets[i].widths = ws;
            surveys[i] = None;
        }
        for &(old, new) in &moved {
            for (street, previous) in streets.iter_mut().zip(&mut surveys) {
                for v in &mut street.path {
                    if dist(*v, old) < 1e-3 {
                        *v = new;
                        *previous = None;
                    }
                }
            }
        }
        // Per street: stretches to remove, and the points a gate street is carried on by at its start
        // and its end (from the end outward); links: (street, point) vertices to insert.
        let mut cuts: Vec<(usize, Vec<(f64, f64)>)> = vec![];
        let mut carry: Vec<(usize, bool, Vec<Point>)> = vec![];
        let mut links: Vec<(usize, Point)> = vec![];
        for (i, (s, previous)) in streets.iter().zip(surveys).enumerate() {
            let samples = if REUSE { previous.unwrap_or_else(|| survey(s)) } else { survey(s) };
            let Some((cum, samples)) = samples else { continue };
            let total = cum[cum.len() - 1];
            let last = s.path[s.path.len() - 1];
            let mut remove: Vec<(f64, f64)> = vec![];
            let mut k = 0;
            while k < samples.len() {
                if !samples[k].1 {
                    k += 1;
                    continue;
                }
                let first = k;
                while k < samples.len() && samples[k].1 {
                    k += 1;
                }
                let (from, to) = (if first == 0 { 0.0 } else { samples[first - 1].0 }, if k == samples.len() { total } else { samples[k].0 });
                let (at_start, at_end) = (first == 0, k == samples.len());
                // Along the band: within the margin of the lip it stays; in the berm or the ditch, where it
                // could not be moved out (a block or water right behind the bank), it is cut.
                if alongside(s, &cum, &samples, first, k) {
                    if samples[first..k].iter().any(|x| x.2) {
                        remove.push((from, to));
                    }
                    continue;
                }
                if !by_gate(&s.path, &cum, from, to) {
                    remove.push((from, to));
                    continue;
                }
                if !(at_start || at_end) {
                    continue;
                }
                // A gate street ending in the band: carried on from inside, kept where it ends at the
                // gate itself (the other half of a street parted at the gate point).
                let (end, back) = if at_end { (last, s.path[s.path.len() - 2]) } else { (s.path[0], s.path[1]) };
                if from_wall(end) <= half + 1.0 {
                    continue;
                }
                // It comes from the wall side: from inside the circuit or across the berm of an open run.
                let body = if at_end { from - 1.0 } else { to + 1.0 };
                let widths: Vec<f64> = if s.widths.len() == s.path.len() { s.widths.clone() } else { vec![s.widths.first().copied().unwrap_or(4.0); s.path.len()] };
                let inward = (0.0..=total).contains(&body) && {
                    let p = at(&s.path, &widths, &cum, body).0;
                    g::contains(ring, p) || from_wall(p) < from_wall(end)
                };
                if !inward {
                    remove.push((from, to));
                    continue;
                }
                // Straight over the ditch: along the axis of its gate when the street ends at it, else on its
                // own line.
                let u = axes
                    .iter()
                    .map(|&(gi, pa, pb)| (dist(e.gates[gi], end), dir(pa, pb)))
                    .filter(|&(d, _)| d < gate_budget::STRAIGHT)
                    .min_by(|a, b| a.0.total_cmp(&b.0))
                    .map_or(dir(back, end), |(_, axis)| axis);
                // `BEYOND_LIP` m beyond the outer lip, or the last free point of the far bank where a block or
                // water stands right behind it.
                let mut out = None;
                let mut t = 0.0;
                while t < max_carry {
                    t += STEP;
                    let p = add(end, u, t);
                    if g::contains(ring, p) || foreign(p) {
                        break;
                    }
                    let inside = in_fill(p);
                    if !inside && (surface.wet(p) || on_block(p)) {
                        break;
                    }
                    if !inside && lip_gap(p) >= LANDING {
                        out = Some(p);
                        if lip_gap(p) >= BEYOND_LIP {
                            break;
                        }
                    }
                }
                let Some(beyond) = out else {
                    // No way over: the stub in the band goes, and the gate, left without a street, closes.
                    if profile {
                        eprintln!("  moat streets: gate street of {} ending at ({:.0},{:.0}) cannot be carried over the ditch", e.edit_key, end.x, end.y);
                    }
                    remove.push((from, to));
                    continue;
                };
                let mut added = vec![beyond];
                // The nearest street outside within `LINK_OUT` m, by a straight link clear of the works.
                let clear = |a: Point, b: Point| {
                    let n = (dist(a, b) / 0.5).ceil().max(1.0) as usize;
                    (0..=n).all(|k| {
                        let t = k as f64 / n as f64;
                        let p = pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
                        !envelope(p) && !g::contains(ring, p) && !foreign(p) && !surface.wet(p) && !on_block(p)
                    })
                };
                let target = streets
                    .iter()
                    .enumerate()
                    .filter(|&(j, t)| j != i && t.role != "wall-lane" && t.path.len() >= 2)
                    .flat_map(|(j, t)| t.path.windows(2).map(move |w| (j, g::distance(beyond, w[0], w[1]))))
                    .filter(|(_, d)| d.0 <= LINK_OUT)
                    .filter(|(_, d)| clear(beyond, d.2))
                    .min_by(|a, b| a.1.0.total_cmp(&b.1.0));
                if let Some((j, (d, _, p))) = target {
                    if d > 1e-3 {
                        added.push(p);
                    }
                    links.push((j, p));
                }
                if profile {
                    eprintln!("  moat streets: gate street of {} carried over the ditch from ({:.0},{:.0}){}", e.edit_key, end.x, end.y, if target.is_some() { ", linked" } else { "" });
                }
                carry.push((i, at_end, added));
            }
            if !remove.is_empty() {
                if profile {
                    let p = at(&s.path, &s.widths, &cum, 0.5 * (remove[0].0 + remove[0].1)).0;
                    eprintln!("  moat streets: {} cut out of the band of {} at ({:.0},{:.0}) ({:.0} m)", s.role, e.edit_key, p.x, p.y, remove.iter().map(|r| r.1 - r.0).sum::<f64>());
                }
                cuts.push((i, remove));
            }
        }
        if cuts.is_empty() && carry.is_empty() {
            continue;
        }
        // Carry the gate streets on; a street carried at its start shifts its stretches to cut.
        for (i, at_end, added) in carry {
            let s = &mut streets[i];
            even_widths(s);
            if at_end {
                let w = *s.widths.last().unwrap();
                s.path.extend(added.iter().copied());
                s.widths.extend(std::iter::repeat_n(w, added.len()));
            } else {
                let w = s.widths[0];
                let shift = added.iter().fold((s.path[0], 0.0), |(p, l), &q| (q, l + dist(p, q))).1;
                for &q in &added {
                    s.path.insert(0, q);
                    s.widths.insert(0, w);
                }
                for (_, list) in cuts.iter_mut().filter(|c| c.0 == i) {
                    for r in list.iter_mut() {
                        *r = (r.0 + shift, r.1 + shift);
                    }
                }
            }
        }
        // A link ends on a vertex of its target.
        for (j, p) in links {
            insert_vertex(&mut streets[j], p);
        }
        // Cut the stretches out of the band.
        let mut gone: Vec<Option<Vec<(f64, f64)>>> = vec![None; streets.len()];
        for (i, list) in cuts {
            gone[i] = Some(list);
        }
        let mut out: Vec<Street> = Vec::with_capacity(streets.len());
        for (i, mut s) in std::mem::take(streets).into_iter().enumerate() {
            let Some(mut list) = gone[i].take() else {
                out.push(s);
                continue;
            };
            even_widths(&mut s);
            let cum = cumulated(&s.path);
            let total = cum[cum.len() - 1];
            list.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut keep: Vec<(f64, f64)> = vec![];
            let mut from = 0.0_f64;
            for (a, b) in list {
                if a > from {
                    keep.push((from, a));
                }
                from = from.max(b);
            }
            if from < total {
                keep.push((from, total));
            }
            for (a, b) in keep.into_iter().filter(|(a, b)| b - a >= MIN_PIECE) {
                let (p0, w0) = at(&s.path, &s.widths, &cum, a);
                let (p1, w1) = at(&s.path, &s.widths, &cum, b);
                let mut path = vec![p0];
                let mut widths = vec![w0];
                for k in 1..s.path.len() - 1 {
                    if cum[k] > a + 1e-6 && cum[k] < b - 1e-6 {
                        path.push(s.path[k]);
                        widths.push(s.widths[k]);
                    }
                }
                path.push(p1);
                widths.push(w1);
                out.push(Street { path, widths, rank: s.rank, role: s.role.clone() });
            }
        }
        *streets = out;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::{MoatSpec, types::MoatRun};

    fn square(offset: f64) -> Vec<Point> {
        let (lo, hi) = (20.0 - offset, 220.0 + offset);
        vec![pt(lo, lo), pt(hi, lo), pt(hi, hi), pt(lo, hi)]
    }

    fn curtain(gates: Vec<Point>) -> Enclosure {
        let mut path = square(0.0);
        path.push(path[0]);
        Enclosure { path, gates, kind: "wall".into(), style: "curtain".into(), ..Default::default() }
    }

    fn street(points: &[(f64, f64)], rank: usize) -> Street {
        Street {
            path: points.iter().map(|&(x, y)| pt(x, y)).collect(),
            widths: vec![6.0; points.len()],
            rank,
            role: "street".into(),
        }
    }

    fn ground<'a>(height: &'a [f32], water: &'a [u8]) -> Surface<'a> {
        Surface { geometry: None, width: 1000.0, n: 32, height, water, interpolation: Default::default() }
    }

    // Exercise both the large-layout preparation and the recomputation of
    // a later gate's crossings after its street has been moved at a joint.
    #[test]
    fn seated_gate_crossings_replay_after_street_and_joint_moves() {
        let enclosures = [curtain(vec![pt(220.0, 100.0), pt(220.0, 122.0), pt(115.0, 220.0)])];
        let mut streets = vec![
            street(&[(100.0, 104.0), (210.0, 104.0), (300.0, 104.0)], 1),
            street(&[(210.0, 104.0), (255.0, 170.0)], 2),
            street(&[(110.0, 150.0), (108.0, 280.0)], 1),
        ];
        streets.extend((0..70).map(|i| street(&[(350.0 + f64::from(i), 300.0), (400.0, 340.0)], 3)));
        let (h, w) = (vec![10.0; 1024], vec![0; 1024]);
        let ground = ground(&h, &w);
        let mut direct = streets.clone();
        let before = serde_json::to_vec(&streets).unwrap();
        let walls = WallIndex::new(&enclosures, &[]);
        seat_gate_streets_with::<false>(&mut direct, &walls, &enclosures, ground, 0.0, true);
        seat_gate_streets(&mut streets, &walls, &enclosures, ground, 0.0, true);
        let replay = serde_json::to_vec(&streets).unwrap();
        assert_ne!(replay, before);
        assert_eq!(replay, serde_json::to_vec(&direct).unwrap());
    }

    #[test]
    fn moat_surveys_replay_after_band_pushes_and_at_unmodified_paths() {
        let mut enclosure = curtain(vec![pt(220.0, 145.0)]);
        enclosure.moat = Some(MoatSpec {
            form: "earth".into(), width_m: 10.0, depth_m: 3.0,
            runs: vec![MoatRun {
                closed: true, inner: square(10.0), outer: square(20.0),
                rim: vec![0.0; 4], bed: vec![-3.0; 4],
                ends: ["closed".into(), "closed".into()], reaches: Vec::new(),
            }],
            ..Default::default()
        });
        let enclosures = [enclosure];
        let mut streets = vec![
            street(&[(260.0, 55.0), (235.0, 58.0), (232.0, 70.0), (234.0, 90.0), (260.0, 94.0)], 1),
            street(&[(232.0, 70.0), (255.0, 73.0), (260.0, 65.0)], 2),
            street(&[(130.0, 145.0), (232.0, 145.0)], 1),
            street(&[(265.0, 120.0), (265.0, 165.0)], 2),
        ];
        streets.extend((0..70).map(|i| street(&[(350.0 + f64::from(i), 340.0), (420.0, 350.0)], 3)));
        let (h, w) = (vec![10.0; 1024], vec![0; 1024]);
        let ground = ground(&h, &w);
        let mut direct = streets.clone();
        let before = serde_json::to_vec(&streets).unwrap();
        let walls = WallIndex::new(&enclosures, &[]);
        obey_moats_with::<false>(&mut direct, &walls, &enclosures, &[], ground);
        obey_moats(&mut streets, &walls, &enclosures, &[], ground);
        let replay = serde_json::to_vec(&streets).unwrap();
        assert_ne!(replay, before);
        assert_eq!(replay, serde_json::to_vec(&direct).unwrap());
    }
}
