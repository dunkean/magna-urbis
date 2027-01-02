//! Public places a people lays out on its own plan, written as short plates: a playhouse of galleries round its yard, a cockpit under one
//! great roof, a mound and the temple on it, a banya by its pool, a stockade with its watch towers. `plates_table.rs` holds one or more
//! plates for a people and a purpose; the composer below sets them on a lot of any size, each seed in its own proportions.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
//! The parts are raised by the `folk-*` rules of `forms/roles_public.json`.
use super::plates_table::{Purpose, plates};
use super::utility::{edges, holed, laid};
use super::{Brief, Site};
use crate::rng::Rng;
use std::f64::consts::{FRAC_PI_2, TAU};

type L = &'static str;
/// One piece of a plate. A size up to 1 is a share of the free ground, above it metres; a place runs from 0 to 1 along the street and
/// from the street to the back. What is laid against a side, or round the whole, leaves the ground inside to the pieces after it.
pub(super) enum P {
    /// A wall all round: thickness, width of its gate.
    Yard(f64, f64, L),
    /// Wedges round the middle: size, thickness, number, opening in degrees (towards the street, or the back when negative).
    Ring(f64, f64, usize, f64, L),
    /// Stones or posts standing apart in a circle: size of the circle, number, opening, width of each.
    Circle(f64, usize, f64, f64, L),
    /// Two towers at the corners of the front, their gate between them: width, depth of each.
    Towers(f64, f64, L),
    /// Walls down both sides and along the back, behind towers or a front.
    Arms(f64, L),
    /// Along the back, along the street: width, depth.
    Back(f64, f64, L),
    Front(f64, f64, L),
    /// Down both sides: width.
    Sides(f64, L),
    /// Two blocks at the corners of the front, what comes next standing between them, wall to wall: width, depth.
    Flank(f64, f64, L),
    /// A wing joined to the back of the range laid before: place, width, length.
    Wing(f64, f64, f64, L),
    /// What follows on the axis, joined to the back of the piece before it: width, length.
    Next(f64, f64, L),
    /// A step all round, this wide, flush with what it carries.
    Step(f64, L),
    /// All that is left, at most this long for its width.
    Fill(f64, L),
    /// Place, then width and depth, or radius.
    Box(f64, f64, f64, f64, L),
    Round(f64, f64, f64, L),
    /// Place from the street, number, width and depth of each.
    Row(f64, usize, f64, f64, L),
    /// Up to so many, scattered over the free ground: width and depth of each, or the width of a round one.
    Scatter(usize, f64, f64, L),
    /// Laid by some seeds only.
    May(f64, &'static P),
}

const GAP: f64 = 1.3;

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let Some(purpose) = Purpose::of(q) else { return false };
    let all = plates(purpose, q.culture);
    if all.is_empty() {
        return false;
    }
    let plate = all[rng.int(0, all.len() as u32 - 1) as usize];
    laid(x, |x| compose(x, plate, rng))
}

struct Ground {
    /// The free ground: along the street, then into the lot.
    free: [f64; 4],
    /// What already stands on it.
    held: Vec<[f64; 4]>,
    mirrored: bool,
}
impl Ground {
    fn size(&self) -> (f64, f64) {
        (self.free[1] - self.free[0], self.free[3] - self.free[2])
    }
    fn mid(&self) -> f64 {
        0.5 * (self.free[0] + self.free[1])
    }
    fn takes(&mut self, r: [f64; 4]) -> bool {
        let f = self.free;
        let inside = r[0] >= f[0] - 1e-6 && r[1] <= f[1] + 1e-6 && r[2] >= f[2] - 1e-6 && r[3] <= f[3] + 1e-6;
        let clear = self.held.iter().all(|h| r[1] + 0.5 <= h[0] || r[0] >= h[1] + 0.5 || r[3] + 0.5 <= h[2] || r[2] >= h[3] + 0.5);
        if inside && clear {
            self.held.push(r);
        }
        inside && clear
    }
}

fn metres(v: f64, whole: f64, rng: &mut Rng) -> f64 {
    (if v <= 1.0 { v * whole * rng.range(0.9, 1.0) } else { v * rng.range(0.86, 1.14) }).min(whole)
}
fn part(x: &mut Site, [a, b, c, d]: [f64; 4], label: L) -> bool {
    match (b - a) * (d - c) {
        s if s < 1.3 => x.post(a, b, c, d, label),
        s if s < 4.5 => x.small(a, b, c, d, label),
        _ => x.rect(a, b, c, d, label),
    }
}

fn compose(x: &mut Site, plate: &[P], rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let mut g = Ground { free: [a, b, c, e], held: vec![], mirrored: rng.chance(0.5) };
    for piece in plate {
        lay(x, &mut g, piece, rng);
    }
    !x.out.is_empty()
}

fn lay(x: &mut Site, g: &mut Ground, piece: &P, rng: &mut Rng) {
    let [a, b, c, e] = g.free;
    let (span, room) = g.size();
    if span < 1.2 || room < 1.2 {
        return;
    }
    match *piece {
        P::May(odds, piece) => {
            if rng.chance(odds) {
                lay(x, g, piece, rng);
            }
        }
        P::Yard(thick, gate, label) => {
            if span < 8.0 || room < 8.0 {
                return;
            }
            let m = g.mid();
            let half = 0.5 * gate.min(0.5 * span);
            for r in [[a, m - half, c, c + thick], [m + half, b, c, c + thick], [a, a + thick, c + thick, e - thick], [b - thick, b, c + thick, e - thick], [a, b, e - thick, e]] {
                part(x, r, label);
            }
            g.free = [a + thick + 0.8, b - thick - 0.8, c + thick + 0.8, e - thick - 0.8];
        }
        P::Ring(share, thick, n, gap, label) => {
            let share = share * rng.range(0.9, 1.0);
            let (rs, rt) = ((0.5 * share * span).min(26.0), (0.5 * share * room).min(26.0));
            let (rs, rt) = (rs.min(1.35 * rt), rt.min(1.35 * rs));
            let thick = metres(thick, span, rng).min(0.42 * rs.min(rt));
            let t = c + rt + (room - 2.0 * rt) * 0.5 * rng.range(0.0, 1.0);
            let half = 0.5 * gap.abs().to_radians();
            // No wedge under the least area of a part: a small ring has fewer of them.
            let n = n.min((0.5 * (TAU - 2.0 * half) * (rs + rt - thick) * thick / 5.0).floor() as usize);
            if n < 5 {
                return;
            }
            let from = if gap < 0.0 { FRAC_PI_2 } else { -FRAC_PI_2 } + half;
            if x.wedges((g.mid(), t), (rs, rt), thick, (from, from + TAU - 2.0 * half), n, label) {
                // The square that stands clear of the sides of a ring of few wedges.
                let k = 0.7 * (std::f64::consts::PI / n as f64).cos();
                g.free = [g.mid() - k * (rs - thick), g.mid() + k * (rs - thick), t - k * (rt - thick), t + k * (rt - thick)];
            }
        }
        P::Circle(share, n, gap, size, label) => {
            let (rs, rt) = ((0.5 * share * span).min(14.0) - 0.5 * size, (0.5 * share * room).min(14.0) - 0.5 * size);
            let (rs, rt) = (rs.min(1.2 * rt), rt.min(1.2 * rs));
            let half = 0.5 * gap.to_radians();
            let n = n.min((TAU * rs.min(rt) / (1.9 * size)).floor() as usize);
            if n < 5 {
                return;
            }
            let t = c + 0.5 * room;
            for k in 0..n {
                let a = -FRAC_PI_2 + half + (TAU - 2.0 * half) * k as f64 / (n - 1) as f64;
                let (s, t, h) = (g.mid() + rs * a.cos(), t + rt * a.sin(), 0.5 * size * rng.range(0.8, 1.0));
                x.post(s - h, s + h, t - h, t + h, label);
            }
            let k = 0.68;
            g.free = [g.mid() - k * (rs - size), g.mid() + k * (rs - size), t - k * (rt - size), t + k * (rt - size)];
        }
        P::Towers(w, d, label) => {
            let (w, d) = (metres(w, span, rng), metres(d, room, rng));
            let w = w.min(0.5 * span - 1.2);
            if w < 1.5 || room < d + 3.0 {
                return;
            }
            part(x, [a, a + w, c, c + d], label);
            part(x, [b - w, b, c, c + d], label);
            g.free[2] = c + d;
        }
        P::Flank(w, d, label) => {
            let (w, d) = (metres(w, span, rng), metres(d, room, rng));
            if span < 2.0 * w + 4.0 || room < d {
                return;
            }
            part(x, [a, a + w, c, c + d], label);
            part(x, [b - w, b, c, c + d], label);
            (g.free[0], g.free[1]) = (a + w, b - w);
        }
        P::Next(w, long, label) => {
            let (w, long) = (metres(w, span, rng), metres(long, room, rng));
            let r = [g.mid() - 0.5 * w, g.mid() + 0.5 * w, c - GAP, c + long];
            if part(x, r, label) {
                g.held.push(r);
                g.free[2] = r[3] + GAP;
            }
        }
        P::Wing(s, w, long, label) => {
            let (w, long) = (metres(w, span, rng), metres(long, room, rng));
            let s = if g.mirrored { 1.0 - s } else { s };
            let l = a + s * (span - w);
            // Behind a front the free ground starts a gap away: a wing closes it.
            let r = [l, l + w, c - GAP, c + long];
            if w <= span && g.held.iter().all(|h| r[1] <= h[0] + 1e-6 || r[0] >= h[1] - 1e-6 || r[3] <= h[2] + 1e-6 || r[2] >= h[3] - 1e-6) && part(x, r, label) {
                g.held.push(r);
            }
        }
        P::Arms(thick, label) => {
            if span < 6.0 || room < 6.0 {
                return;
            }
            part(x, [a, a + thick, c, e - thick], label);
            part(x, [b - thick, b, c, e - thick], label);
            part(x, [a, b, e - thick, e], label);
            g.free = [a + thick + 0.8, b - thick - 0.8, c + 0.8, e - thick - 0.8];
        }
        P::Back(w, d, label) | P::Front(w, d, label) => {
            let back = matches!(piece, P::Back(..));
            // A whole front goes from side to side.
            let (w, d) = (if w == 1.0 { span } else { metres(w, span, rng) }, metres(d, room, rng));
            let (l, r) = (g.mid() - 0.5 * w, g.mid() + 0.5 * w);
            // It gives way to what stands before it, down to half its depth.
            let near = g.held.iter().filter(|h| h[0] < r + 0.5 && h[1] > l - 0.5);
            let clear = if back { e - near.map(|h| h[3] + 0.9).fold(c, f64::max) } else { near.map(|h| h[2] - 0.9).fold(e, f64::min) - c };
            let need = if x.out.is_empty() { 0.0 } else { 2.0 };
            let deep = d.min(clear).min((room - need).max(0.0));
            if deep < 0.5 * d {
                return;
            }
            let t = if back { [e - deep, e] } else { [c, c + deep] };
            if part(x, [l, r, t[0], t[1]], label) {
                if back { g.free[3] = t[0] - GAP } else { g.free[2] = t[1] + GAP }
            }
        }
        P::Scatter(n, w, d, label) => {
            for _ in 0..n {
                let (w, d) = (w * rng.range(0.82, 1.15), d * rng.range(0.82, 1.15));
                for _ in 0..6 {
                    if w > span || d > room {
                        break;
                    }
                    let (s, t) = (rng.range(a, b - w), rng.range(c, e - d));
                    // Room to walk between two houses.
                    if g.held.iter().all(|h| s + w + 1.6 <= h[0] || s >= h[1] + 1.6 || t + d + 1.6 <= h[2] || t >= h[3] + 1.6) && g.takes([s, s + w, t, t + d]) {
                        part(x, [s, s + w, t, t + d], label);
                        break;
                    }
                }
            }
        }
        P::Sides(w, label) => {
            let w = metres(w, span, rng);
            if span < 2.0 * w + 3.0 || room < 3.0 {
                return;
            }
            part(x, [a, a + w, c, e], label);
            part(x, [b - w, b, c, e], label);
            (g.free[0], g.free[1]) = (a + w + GAP, b - w - GAP);
        }
        P::Step(wide, label) => {
            let wide = metres(wide, span.min(room), rng).max(0.95);
            if span < 2.0 * wide + 3.2 || room < 2.0 * wide + 3.2 {
                return;
            }
            let inner = [a + wide, b - wide, c + wide, e - wide];
            if holed(x, [a, b, c, e], inner, label) {
                g.free = inner;
            }
        }
        P::Fill(long, label) => {
            if !g.held.is_empty() {
                return;
            }
            let (w, d) = (span.min(long * room), room.min(long * span));
            let t = c + 0.5 * (room - d);
            part(x, [g.mid() - 0.5 * w, g.mid() + 0.5 * w, t, t + d], label);
            g.free[2] = t + d + GAP;
        }
        P::Box(s, t, w, d, label) => {
            // A post or a standing stone is measured in metres, however thin.
            let (w, d) = if matches!(label, "folk-pole" | "folk-stone") { (w, d) } else { (metres(w, span, rng), metres(d, room, rng)) };
            let (s, t) = place(g, s, t, rng);
            let (s, t) = (a + s * (span - w), c + t * (room - d));
            if g.takes([s, s + w, t, t + d]) {
                part(x, [s, s + w, t, t + d], label);
            }
        }
        P::Round(s, t, r, label) => {
            let r = metres(r, 0.5 * span.min(room), rng);
            let (s, t) = place(g, s, t, rng);
            let (s, t) = (a + r + s * (span - 2.0 * r), c + r + t * (room - 2.0 * r));
            // The drawn circle has its corners a little outside its radius.
            if g.takes([s - r, s + r, t - r, t + r]) {
                x.disk(s, t, 0.96 * r, label);
            }
        }
        P::Row(t, n, w, d, label) => {
            let (w, d) = (metres(w, span, rng), metres(d, room, rng));
            let n = n.min(((span + 1.0) / (w + 1.0)).floor() as usize).max(1);
            let t = c + t * (room - d);
            for k in 0..n {
                let s = if n == 1 { g.mid() - 0.5 * w } else { a + (span - w) * k as f64 / (n - 1) as f64 };
                if g.takes([s, s + w, t, t + d]) {
                    part(x, [s, s + w, t, t + d], label);
                }
            }
        }
    }
}

/// Where a piece stands: what the plate puts on an axis or against a side stays there, the rest moves a little with the seed.
fn place(g: &Ground, s: f64, t: f64, rng: &mut Rng) -> (f64, f64) {
    let mut free = |v: f64| if v == 0.0 || v == 0.5 || v == 1.0 { v } else { (v + rng.range(-0.1, 0.1)).clamp(0.0, 1.0) };
    let (s, t) = (free(s), free(t));
    (if g.mirrored { 1.0 - s } else { s }, t)
}
