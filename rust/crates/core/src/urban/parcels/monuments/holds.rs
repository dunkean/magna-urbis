//! Strongholds, each as its people fortified them: the kasbah's crowded towers, the ring of round bastions of an Indian fort, the
//! dzong's single battered block, the saw-toothed terraces of the Inca, the Khmer square with a tower over each gate, the Japanese
//! keep rising in tiers from its stone base, the Italian rocca. The Gothic castle of `landmark` serves the peoples left out here.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
use super::utility::{edges, holed, laid};
use super::{Brief, Site};
use crate::rng::Rng;

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    if !q.any(&["defence.castle", "defence.keep", "defence.kasbah", "defence.fort", "defence.fortress"]) {
        return false;
    }
    laid(x, |x| match q.culture {
        "japanese-jokamachi" => tenshu(x, rng),
        "inca" => terraces(x, rng),
        "khmer" | "bagan" => gates(x, rng),
        "himalayan-terraces" | "tibetan-monastery" | "newar" => dzong(x, rng),
        "indian-temple" | "rajput-fort" | "dravidian-temple" => walled(x, rng, &INDIA),
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "sahel" | "hausa-kano" | "hadhrami-tower" => walled(x, rng, &KASBAH),
        "persian" | "swahili-stone-town" => walled(x, rng, &ARG),
        "ottoman" => walled(x, rng, &HISAR),
        "italian-comune" | "venetian-lagoon" => walled(x, rng, &ROCCA),
        "byzantine-greek" => walled(x, rng, &KASTRON),
        _ => false,
    })
}

/// A curtain between towers, and what stands in its yard.
struct Walled {
    /// Towers round, and how far apart they stand.
    round: bool,
    every: f64,
    /// The gate stands between two towers of its own.
    twin: bool,
    /// The great tower: its share of the yard, 0 without one.
    keep: f64,
    /// Ranges of rooms against the curtain, and a palace of state in the yard.
    rooms: bool,
    hall: bool,
    labels: [&'static str; 4],
}
const WALL: [&str; 4] = ["hold-wall", "hold-tower", "hold-keep", "hold-gate"];
const KASBAH: Walled = Walled { round: false, every: 17.0, twin: true, keep: 0.3, rooms: true, hall: false, labels: WALL };
const ARG: Walled = Walled { round: true, every: 16.0, twin: true, keep: 0.0, rooms: true, hall: true, labels: WALL };
const HISAR: Walled = Walled { round: true, every: 30.0, twin: false, keep: 0.34, rooms: false, hall: false, labels: WALL };
const INDIA: Walled = Walled { round: true, every: 15.0, twin: true, keep: 0.0, rooms: false, hall: true, labels: WALL };
const ROCCA: Walled = Walled { round: false, every: 60.0, twin: false, keep: 0.26, rooms: true, hall: false, labels: WALL };
const KASTRON: Walled = Walled { round: false, every: 20.0, twin: false, keep: 0.3, rooms: false, hall: false, labels: WALL };

fn walled(x: &mut Site, rng: &mut Rng, p: &Walled) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d) = (b - a, e - c);
    let [wall, tower, keep, gate] = p.labels;
    let short = w.min(d);
    if short < 9.0 {
        return false;
    }
    if short < 18.0 {
        // No room for a yard: the great tower alone, one lower block against it.
        let k = (0.62 * short).clamp(5.5, 9.0);
        let left = rng.chance(0.5);
        let t = c + 0.5 * (d - k);
        let s = if left { a } else { b - k };
        x.rect(s, s + k, t, t + k, keep);
        let (p0, p1) = if left { (a + k, b) } else { (a, b - k) };
        return x.rect(p0, p1, t + 0.18 * k, t + k, "hold-rooms");
    }
    let tw = (0.11 * short).clamp(3.4, 7.5) * rng.range(0.9, 1.12);
    let thick = (0.34 * tw).clamp(1.3, 2.4);
    let out = 0.5 * (tw - thick);
    let (wa, wb, wc, we) = (a + out, b - out, c + out, e - out);
    let gw = (0.9 * tw).clamp(3.6, 6.0);
    // Off the middle as often as on it.
    let g = x.mid() + if w > 34.0 { [0.0, -0.16, 0.16][rng.int(0, 2) as usize] * w } else { 0.0 };
    let stand = |x: &mut Site, s: f64, t: f64| if p.round { x.disk(s, t, 0.5 * tw / 1.04, tower) } else { x.bar(s, tw, t - 0.5 * tw, t + 0.5 * tw, tower) };
    // One side of the curtain: towers at both ends already stand, those between are laid with it.
    let along = |len: f64| ((len / p.every).floor() as usize).max(1);
    let half = 0.5 * tw;
    for back in [false, true] {
        let t = if back { we - 0.5 * thick } else { wc + 0.5 * thick };
        let stretches: Vec<(f64, f64)> = if back { vec![(a + tw, b - tw)] } else if p.twin { vec![(a + tw, g - 0.5 * gw - tw), (g + 0.5 * gw + tw, b - tw)] } else { vec![(a + tw, g - 0.5 * gw), (g + 0.5 * gw, b - tw)] };
        for (s0, s1) in stretches {
            let n = along(s1 - s0);
            let step = (s1 - s0) / n as f64;
            for i in 0..n {
                let (q0, q1) = (s0 + i as f64 * step + if i > 0 { half } else { 0.0 }, s0 + (i + 1) as f64 * step - if i + 1 < n { half } else { 0.0 });
                x.rect(q0, q1, t - 0.5 * thick, t + 0.5 * thick, wall);
                if i > 0 {
                    stand(x, s0 + i as f64 * step, t);
                }
            }
        }
    }
    for s in [wa + 0.5 * thick, wb - 0.5 * thick] {
        let n = along(d - 2.0 * tw);
        let step = (d - 2.0 * tw) / n as f64;
        for i in 0..n {
            let (q0, q1) = (c + tw + i as f64 * step + if i > 0 { half } else { 0.0 }, c + tw + (i + 1) as f64 * step - if i + 1 < n { half } else { 0.0 });
            x.rect(s - 0.5 * thick, s + 0.5 * thick, q0, q1, wall);
            if i > 0 {
                stand(x, s, c + tw + i as f64 * step);
            }
        }
    }
    for (s, t) in [(a + half, c + half), (b - half, c + half), (a + half, e - half), (b - half, e - half)] {
        stand(x, s, t);
    }
    if p.twin {
        stand(x, g - 0.5 * gw - half, c + half);
        stand(x, g + 0.5 * gw + half, c + half);
    }
    x.bar(g, gw, c + 0.25 * tw, c + tw, gate);
    // ---- the yard
    // Towers along a side reach into the yard; what leans on that side stands clear of them.
    let reach = |len: f64| if along(len) > 1 { out } else { 0.0 };
    let (sides, rear) = (reach(d - 2.0 * tw), reach(w - 2.0 * tw));
    let (ya, yb, yc, ye) = (wa + thick + sides, wb - thick - sides, c + tw + 2.0, we - thick - rear);
    let (yw, yd) = (yb - ya, ye - yc);
    let room = (0.16 * yw.min(yd)).clamp(3.4, 6.5);
    // Corner towers reach into the yard by half their width.
    let clear = half + 0.6;
    let mut free = [ya + 1.5, yb - 1.5, yc + 1.0, ye - 1.5];
    if p.keep > 0.0 {
        let k = (p.keep * yw.min(yd)).clamp(6.0, 14.0);
        let s = match rng.int(0, 2) { 0 => ya + clear, 1 => yb - clear - k, _ => 0.5 * (ya + yb) - 0.5 * k };
        x.rect(s, s + k, ye - k, ye, keep);
        if p.rooms && yw > k + 2.0 * clear + 7.0 {
            // Rooms on either side of the great tower, along the back.
            x.rect(ya + clear, s, ye - room, ye, "hold-rooms");
            x.rect(s + k, yb - clear, ye - room, ye, "hold-rooms");
        }
        free[3] = ye - k - 2.0;
    } else if p.rooms && yw > 12.0 {
        x.rect(ya + clear, yb - clear, ye - room, ye, "hold-rooms");
        free[3] = ye - room - 2.5;
    }
    if p.rooms && yw > 4.0 * room && free[3] - free[2] > 9.0 {
        for left in [true, false] {
            if rng.chance(0.75) {
                let t0 = yc + rng.range(0.0, 0.25) * (free[3] - yc);
                if left { x.rect(ya, ya + room, t0.max(c + tw + clear), free[3], "hold-rooms"); free[0] = ya + room + 2.0; } else { x.rect(yb - room, yb, t0.max(c + tw + clear), free[3], "hold-rooms"); free[1] = yb - room - 2.0; }
            }
        }
    }
    let [fa, fb, fc, fe] = free;
    if p.hall && fb - fa > 9.0 && fe - fc > 9.0 {
        let hw = (0.62 * (fb - fa)).clamp(7.0, 26.0);
        let hd = (0.42 * (fe - fc)).clamp(5.5, 13.0);
        let m = 0.5 * (fa + fb);
        x.bar(m, hw, fe - hd, fe, "hold-hall");
        if fe - hd - fc > 11.0 {
            x.bar(m, 0.34 * hw + 2.0, fc + 2.0, fc + 2.0 + 0.3 * hw + 2.0, "seat-kiosk");
        }
    }
    true
}

/// The dzong: one battered block round a paved court, the tower of its lords and gods in the middle.
fn dzong(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d) = ((b - a).min(58.0), (e - c).min(74.0));
    if w < 9.0 || d < 9.0 {
        return false;
    }
    let m = x.mid();
    let c = c + 0.4 * (e - c - d);
    let (a, b, e) = (m - 0.5 * w, m + 0.5 * w, c + d);
    if w < 20.0 || d < 20.0 {
        let k = (0.6 * w.min(d)).max(5.5);
        x.bar(m, k, e - k, e, "dzong-utse");
        return x.bar(m, w, c + 0.16 * d, e - k, "dzong-range");
    }
    let r = (0.17 * w).clamp(4.4, 8.5);
    let gate = (0.2 * w).clamp(4.5, 9.0);
    x.bar(m, gate, c, c + r + 1.0, "dzong-gate");
    x.rect(a, m - 0.5 * gate, c + 0.6, c + r, "dzong-range");
    x.rect(m + 0.5 * gate, b, c + 0.6, c + r, "dzong-range");
    let utse = (0.3 * w).clamp(6.0, 14.0);
    // The tower stands free in the court, or closes it at the back.
    let back = rng.chance(0.5) || d - 2.0 * r < utse + 7.0;
    let t = if back { e - utse } else { c + r + 0.56 * (d - 2.0 * r) - 0.5 * utse };
    x.rect(a, a + r, c + r, e - r, "dzong-range");
    x.rect(b - r, b, c + r, e - r, "dzong-range");
    if back {
        x.rect(a, m - 0.5 * utse, e - r, e, "dzong-range");
        x.rect(m + 0.5 * utse, b, e - r, e, "dzong-range");
    } else {
        x.rect(a, b, e - r, e, "dzong-range");
    }
    x.bar(m, utse, t, t + utse, "dzong-utse")
}

/// The Khmer and Burmese square: a wall, a tower over the gate of each side, a timber hall on its terrace.
fn gates(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let side = (b - a).min(e - c);
    if side < 12.0 {
        return false;
    }
    let (w, d) = ((b - a).min(1.3 * side), (e - c).min(1.3 * side));
    let m = x.mid();
    let c = c + 0.5 * (e - c - d);
    let (a, b, e) = (m - 0.5 * w, m + 0.5 * w, c + d);
    let g = (0.16 * side).clamp(3.4, 8.0);
    let (th, n) = (1.3, 0.5 * (c + e));
    let i = 0.5 * (g - th);
    x.bar(m, g, c, c + g, "prasat");
    x.bar(m, g, e - g, e, "prasat");
    x.rect(a, a + g, n - 0.5 * g, n + 0.5 * g, "prasat");
    x.rect(b - g, b, n - 0.5 * g, n + 0.5 * g, "prasat");
    for (s0, s1) in [(a + i, m - 0.5 * g), (m + 0.5 * g, b - i)] {
        x.rect(s0, s1, c + i, c + i + th, "hold-wall");
        x.rect(s0, s1, e - i - th, e - i, "hold-wall");
    }
    for (t0, t1) in [(c + i + th, n - 0.5 * g), (n + 0.5 * g, e - i - th)] {
        x.rect(a + i, a + i + th, t0, t1, "hold-wall");
        x.rect(b - i - th, b - i, t0, t1, "hold-wall");
    }
    let (iw, id) = (w - 2.0 * g - 4.0, d - 2.0 * g - 4.0);
    if iw > 9.0 && id > 9.0 {
        let (hw, hd) = ((rng.range(0.5, 0.72) * iw).max(7.0), (rng.range(0.28, 0.42) * id).clamp(5.0, 12.0));
        let pad = 1.4;
        let t = n + 0.5 * id - hd - pad;
        holed(x, [m - 0.5 * hw - pad, m + 0.5 * hw + pad, t - pad, t + hd + pad], [m - 0.5 * hw, m + 0.5 * hw, t, t + hd], "khmer-terrace");
        x.bar(m, hw, t, t + hd, "hold-hall");
    }
    true
}

/// Sacsayhuaman: three terraces, the front of each cut in teeth, two towers and the stores on the summit.
fn terraces(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = ((b - a).min(90.0), (e - c).min(80.0), x.mid());
    if w < 12.0 || d < 14.0 {
        return false;
    }
    let (a, b) = (m - 0.5 * w, m + 0.5 * w);
    let step = (0.09 * d).clamp(1.8, 5.0);
    let n = ((w / (2.4 * step)).round() as usize).clamp(3, 11);
    let tooth = w / n as f64;
    let labels = ["hold-step-low", "hold-step-mid", "hold-step-high"];
    for (k, label) in labels.iter().enumerate() {
        let t = c + step * (1 + 2 * k) as f64;
        // Teeth, one side steep: each terrace bites into the one below it.
        for i in 0..n {
            let s = a + i as f64 * tooth;
            x.poly(&[(s, t), (s + 0.78 * tooth, t - step), (s + tooth, t)], label);
        }
        if k < 2 { x.rect(a, b, t, t + step, label); }
    }
    let top = c + 5.0 * step;
    let back = top + (e - top).min(0.55 * d).max(6.0);
    let r = (0.16 * (back - top)).clamp(2.2, 5.5);
    let at = m + [-0.18, 0.0, 0.18][rng.int(0, 2) as usize] * w;
    let t = 0.5 * (top + back);
    // The summit: a floor in strips round what stands on it is not seen from the ground, so the tower and stores stand on their own walls.
    x.disk(at, t, r, "hold-muyuq");
    let h = (0.2 * (back - top)).clamp(3.4, 5.5);
    for (s0, s1) in [(a + 1.0, at - r - 2.5), (at + r + 2.5, b - 1.0)] {
        if s1 - s0 > 6.0 {
            x.rect(s0, s1, back - h, back, "hold-store");
            if back - top > 2.0 * h + 4.0 {
                x.rect(s0, s0 + 0.7 * (s1 - s0), top + 1.0, top + 1.0 + h, "hold-store");
            }
        }
    }
    true
}

/// The Japanese castle: a white keep in tiers on a battered stone base, lesser turrets on the corners of a low wall, the lord's halls.
fn tenshu(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    let short = w.min(d);
    if short < 10.0 {
        return false;
    }
    if short < 20.0 {
        let k = (0.62 * short).clamp(6.5, 11.0);
        return x.bar(m, k, c + 0.5 * (d - k), c + 0.5 * (d + k), "tenshu");
    }
    let wall = 1.1;
    let t = ((0.13 * short).clamp(4.0, 7.0) * rng.range(0.9, 1.12)).max(4.0);
    let gate = (0.16 * w).clamp(5.0, 9.0);
    let (side, far) = (rng.chance(0.5), rng.chance(0.7));
    let inset = 0.5 * (t - wall);
    x.bar(m, gate, c, c + t, "gate-hall");
    x.rect(a + t, m - 0.5 * gate, c + inset, c + inset + wall, "hold-white");
    x.rect(m + 0.5 * gate, b - t, c + inset, c + inset + wall, "hold-white");
    x.rect(a + inset, a + inset + wall, c + t, e - t, "hold-white");
    x.rect(b - inset - wall, b - inset, c + t, e - t, "hold-white");
    x.rect(a + t, b - t, e - inset - wall, e - inset, "hold-white");
    for (s, q) in [(a, c), (b - t, c), (a, e - t), (b - t, e - t)] {
        x.rect(s, s + t, q, q + t, "yagura");
    }
    let k = (rng.range(0.27, 0.36) * short).clamp(7.0, 16.0);
    let pad = 1.3;
    let (ia, ib, ie) = (a + t + 1.5 + pad, b - t - 1.5 - pad, e - t - 1.0 - pad);
    let s = if side { ia } else { ib - k };
    let q = if far { ie - k } else { (c + t + 0.3 * d).min(ie - k) };
    holed(x, [s - pad, s + k + pad, q - pad, q + k + pad], [s, s + k, q, q + k], "hold-base");
    x.rect(s, s + k, q, q + k, "tenshu");
    let (h0, h1) = if side { (s + k + pad + 2.5, ib + pad) } else { (ia - pad, s - pad - 2.5) };
    if h1 - h0 > 7.0 {
        let hd = (0.17 * d).clamp(5.0, 9.0);
        x.rect(h0, h1, ie - hd, ie, "main-hall");
        if ie - 2.0 * hd - 3.0 > c + t + 3.0 {
            x.rect(h0, h1, ie - 2.0 * hd - 3.0, ie - hd - 3.0, "axis-hall");
        }
    }
    true
}
