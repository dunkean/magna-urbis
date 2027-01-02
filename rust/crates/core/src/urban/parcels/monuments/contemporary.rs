//! Churches, offices, arches and tombs that the last century's styles, China and the lands of Islam raise on plans of their own.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
//! The parts are raised by `forms/roles_public.json`.
use super::utility::{edges, end, laid};
use super::{Brief, Site};
use crate::rng::Rng;

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    if q.is("funerary.mausoleum") {
        return laid(x, |x| tomb(x, q, rng));
    }
    if q.is("civic.arch") && matches!(q.culture, "chinese" | "korean" | "vietnamese-citadel") {
        return laid(x, |x| paifang(x, rng));
    }
    if crate::urban::forms::kit::traits(q.culture).era.is_empty() {
        return false;
    }
    if q.any(&["worship.parish", "worship.church", "worship.chapel"]) && !revival(q.culture) {
        return laid(x, |x| church(x, rng));
    }
    q.any(&["commerce.office-block", "commerce.skyscraper"]) && laid(x, |x| office(x, q.culture, q.is("commerce.skyscraper"), rng))
}

/// The styles that still build Gothic and Baroque churches (`modern::church`).
fn revival(culture: &str) -> bool {
    matches!(culture, "american-grid" | "industrial-victorian" | "haussmannian" | "belle-epoque" | "garden-city" | "latin-american-grid" | "mediterranean-modern" | "dieselpunk" | "art-deco-metropolis")
}

/// A church of the last century: the roof that comes down to the ground, the round nave, or the plain box; its bell tower stands apart.
fn church(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    if span < 9.0 || room < 12.0 {
        return false;
    }
    let left = rng.chance(0.5);
    let bell = rng.range(2.2, 3.4);
    let (t0, t1) = end(a, b, bell, left);
    let (n0, n1) = if left { (t1 + 1.6, b) } else { (a, t0 - 1.6) };
    let at = c + rng.range(0.0, 3.0);
    x.rect(t0, t1, at, at + bell, "bell-slab");
    let w = n1 - n0;
    match rng.int(0, 2) {
        0 => {
            let w = w.min(13.0);
            x.rect(n0, n0 + w, c + 1.0, c + 1.0 + (room - 1.0).min(2.2 * w), "church-tent")
        }
        1 => {
            let r = (0.47 * w).min(0.34 * room).min(10.0);
            let t = c + 3.4 + 1.04 * r;
            x.bar(0.5 * (n0 + n1), 0.9 * r, c + 0.6, t - 0.93 * r, "church-porch");
            let ok = x.disk(0.5 * (n0 + n1), t, r, "church-drum");
            if e - t - 1.04 * r >= 5.0 {
                x.bar(0.5 * (n0 + n1), 1.5 * r, t + 1.04 * r + 0.5, (t + 1.04 * r + 7.5).min(e), "parish-rooms");
            }
            ok
        }
        _ => {
            let w = w.min(15.0);
            let d = (room * rng.range(0.5, 0.7)).min(26.0);
            x.rect(n0, n0 + w, c + 1.0, c + 1.0 + d, "church-box");
            if room - d >= 7.0 {
                x.rect(n0, n0 + (0.6 * w).max(4.0), c + 1.0 + d, (c + 8.0 + d).min(e), "parish-rooms");
            }
            true
        }
    }
}

/// Offices by style: the stepped tower between its wings, the glass pair and its hall, the pavilions of a park, the slab on its podium,
/// the block round a light court, the walk-up, the stack of concrete trays.
fn office(x: &mut Site, culture: &str, tall: bool, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    if span < 10.0 || room < 12.0 {
        return false;
    }
    let m = x.mid();
    match culture {
        "art-deco-metropolis" | "dieselpunk" | "soviet-socialist" => {
            let w = span.min(44.0);
            let d = room.min(34.0);
            let t = (rng.range(0.38, 0.52) * w).clamp(5.0, 20.0);
            let (l, r) = (m - 0.5 * w, m + 0.5 * w);
            x.rect(l, m - 0.5 * t, c + 1.4, c + d, "office-wing");
            x.rect(m + 0.5 * t, r, c + 1.4, c + d, "office-wing");
            x.bar(m, t, c, c + d.min(1.3 * t), "office-setback");
            if d > 1.3 * t + 2.0 {
                x.bar(m, t, c + 1.3 * t, c + d, "office-wing");
            }
            true
        }
        "haussmannian" | "belle-epoque" | "mediterranean-modern" | "latin-american-grid" | "industrial-victorian" | "garden-city" => {
            let (w, d) = (span.min(36.0), room.min(34.0));
            let r = (0.3 * w.min(d)).clamp(5.0, 11.0);
            let (l, h) = (m - 0.5 * w, m + 0.5 * w);
            let wells = w >= 2.0 * r + 3.0 && d >= 2.0 * r + 3.0;
            if wells {
                x.ring([l, h, c, c + d], [l + r, h - r, c + r, c + d - r], "office-stone")
            } else {
                x.rect(l, h, c, c + d.min(16.0), "office-stone")
            }
        }
        "american-suburbia" | "australian-suburban" | "eco-city" | "solarpunk" => {
            // Low bars staggered in their park about a glazed hall.
            let (w, d) = ((0.36 * span).clamp(4.0, 15.0), room.min(40.0));
            let slip = rng.range(0.16, 0.34) * d;
            let (l, r) = (m - 0.5 * span.min(44.0), m + 0.5 * span.min(44.0));
            let (near, far) = if rng.chance(0.5) { (0.0, slip) } else { (slip, 0.0) };
            x.rect(l, l + w, c + near, c + near + d - slip, "office-park");
            x.rect(r - w, r, c + far, c + far + d - slip, "office-park");
            if r - l - 2.0 * w >= 3.0 {
                x.rect(l + w, r - w, c + slip + 1.0, c + d - slip - 1.0, "office-hall");
            }
            true
        }
        "informal-urban-expansion" | "latin-american-hillside" | "sub-saharan-african-metropolis" | "post-apocalyptic-ruins" => {
            let n = ((span / rng.range(6.0, 9.0)).round() as usize).clamp(1, 4);
            let w = span.min(34.0) / n as f64;
            let s = m - 0.5 * n as f64 * w;
            for k in 0..n {
                let d = (room * rng.range(0.45, 0.85)).clamp(8.0, 22.0).min(room);
                x.rect(s + k as f64 * w, s + (k + 1) as f64 * w, c, c + d, if rng.chance(0.4) { "walkup-high" } else { "walkup" });
            }
            true
        }
        "dystopian-brutalism" | "modernist-functionalist" | "post-socialist-european" => {
            let core = (0.14 * span).clamp(3.0, 7.0);
            let w = span.min(56.0);
            let (l, r) = (m - 0.5 * w, m + 0.5 * w);
            let d = (room * rng.range(0.34, 0.5)).clamp(8.0, 17.0);
            let low = rng.range(2.0, 5.0);
            let (k0, k1) = end(l, r, core, rng.chance(0.5));
            x.rect(k0, k1, c + low, c + low + d, "office-core");
            let (f0, f1) = if k0 > l { (l, k0) } else { (k1, r) };
            x.rect(f0, f1, c + low, c + low + d, "office-slab");
            if room - low - d >= 6.0 {
                x.rect(l + rng.range(0.0, 0.4) * w, r, c + low + d, (c + low + d + 14.0).min(e), "office-podium");
            }
            true
        }
        _ => {
            // Two glass towers of unequal height over their hall.
            let (w, d) = (span.min(60.0), room.min(50.0));
            let (l, r) = (m - 0.5 * w, m + 0.5 * w);
            let pair = w >= 24.0 && (tall || rng.chance(0.5));
            let share = rng.range(0.34, 0.46);
            let t = (share * w).clamp(8.0, 24.0).min(d);
            let front = rng.range(1.0, 4.0);
            if pair {
                x.rect(l, l + t, c + front, c + front + t, "glass-tower");
                x.rect(r - t, r, (c + d - t).max(c + front), c + d.max(front + t).min(room), "glass-tower-low");
                let (i0, i1) = (l + t, r - t);
                if i1 - i0 >= 3.0 {
                    x.rect(i0, i1, c, c + d, "office-hall");
                }
            } else {
                let (s0, s1) = end(l, r, t, rng.chance(0.5));
                x.rect(s0, s1, c + front, c + front + t, "glass-tower");
                let (f0, f1) = if s0 > l { (l, s0) } else { (s1, r) };
                x.rect(f0, f1, c, c + front + t, "office-hall");
                if room - front - t >= 5.0 {
                    x.rect(l, r, c + front + t, (c + front + t + 16.0).min(e), "office-hall");
                }
            }
            true
        }
    }
}

/// A memorial gate: three or five bays of posts under their stepped roofs, a little court behind it.
fn paifang(x: &mut Site, rng: &mut Rng) -> bool {
    let (w, m) = (x.width() - 0.8, x.mid());
    let bays = if w >= 15.0 && rng.chance(0.4) { 5 } else { 3 };
    let mid = (w / (bays as f64 - 0.6)).clamp(2.6, 5.2);
    let t = x.ta + (0.3 * x.depth()).min(6.0);
    x.bar(m, mid, t, t + 2.2, "paifang-mid");
    let side = 0.78 * mid;
    for k in 0..(bays - 1) / 2 {
        let s = 0.5 * mid + k as f64 * side;
        let label = if k == 0 { "paifang-side" } else { "paifang-end" };
        x.rect(m - s - side, m - s, t, t + 2.2, label);
        x.rect(m + s, m + s + side, t, t + 2.2, label);
    }
    true
}

/// The tomb of a ruler or a saint: a dome over its cube, with an iwan and minarets where the people build them; a mound behind its hall of offerings; a pillared chapel.
fn tomb(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room, m) = (b - a, e - c, x.mid());
    if span < 7.0 || room < 7.0 {
        return false;
    }
    match q.culture {
        "chinese" | "korean" | "vietnamese-citadel" | "japanese-jokamachi" => {
            let r = (0.36 * span.min(0.7 * room)).clamp(2.6, 11.0);
            let hall = (0.2 * room).clamp(4.0, 8.0);
            x.bar(m, (0.55 * span).clamp(5.0, 18.0), c, c + hall, "main-hall");
            x.disk(m, (c + hall + 1.5 + 1.04 * r).min(e - 1.04 * r), r, "tomb-mound")
        }
        _ => {
            let tall = matches!(q.family, "persian" | "indic") || matches!(q.culture, "ottoman");
            let s = (span.min(room) * rng.range(0.42, 0.6)).clamp(5.0, 20.0);
            let plinth = s >= 9.0 && tall;
            let t = c + (room - s) * if rng.chance(0.5) { 0.5 } else { 0.25 };
            x.bar(m, s, t, t + s, "tomb-dome");
            let porch = (0.24 * s).clamp(1.8, 4.5);
            if t - porch > c {
                x.bar(m, (0.5 * s).max(3.0), t - porch, t, if tall { "tomb-iwan" } else { "ward-porch" });
            }
            // Four slender towers at the corners of its terrace.
            if plinth && span >= 1.5 * s + 6.0 && room >= 1.5 * s + 6.0 {
                let o = 0.5 * s + 2.6;
                let w = 2.4;
                for (i, j) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
                    let (p, z) = (m + i * o, t + 0.5 * s + j * o);
                    if z - w > c && z + w < e {
                        x.rect(p - 0.5 * w, p + 0.5 * w, z - 0.5 * w, z + 0.5 * w, "tomb-minaret");
                    }
                }
            } else if room - (t - c) - s >= 5.0 && rng.chance(0.6) {
                x.bar(m, (1.5 * s).min(span), t + s + 1.2, (t + s + 6.2).min(e), "ward-hall");
            }
            true
        }
    }
}
