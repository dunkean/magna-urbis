//! Temples of South and South-East Asia and of the Himalaya, each on the plan of its own tradition: the curved spire of the north,
//! the gate towers and walls of the south, Khmer towers in quincunx, the stepped cube of Bagan, Javanese candi behind a split gate,
//! the wat and its bell, Newar tiers, Tibetan assembly halls and the pillared hall of the Indus.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
use super::utility::{edges, holed, laid};
use super::{Brief, Site};
use crate::rng::Rng;

/// The parts that only these temples have.
#[cfg(test)]
pub(super) const PARTS: &[&str] = &[
    "bagan-lower", "bagan-middle", "bagan-porch", "bagan-spire", "bagan-upper", "candi",
    "chedi", "dega", "dega-great", "dega-step-high", "dega-step-low", "dega-step-mid",
    "gompa-hall", "gompa-porch", "gompa-red", "gopura-porch", "gopuram", "half-spire",
    "khmer-gallery", "khmer-library", "khmer-terrace", "mandapa", "meru", "monks-rooms",
    "pendopo", "pillared-hall", "prasat", "prasat-great", "shikhara", "shikhara-small",
    "split-gate", "temple-plinth", "temple-porch", "viharn", "viharn-porch", "vimana",
    "zedi",
];

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let shrine = q.is("worship.shrine");
    if !(shrine || q.any(&["worship.temple", "worship.pagoda"]) || q.is("worship.monastery") && matches!(q.culture, "tibetan-monastery" | "himalayan-terraces")) {
        return false;
    }
    let major = q.landmark || q.role.ends_with(".major");
    laid(x, |x| match q.culture {
        "indian-temple" | "rajput-fort" | "south-asian-metropolis" => nagara(x, major, shrine, rng),
        "dravidian-temple" => dravida(x, major, shrine),
        "khmer" => khmer(x, major, shrine),
        "bagan" => bagan(x, shrine, rng),
        "javanese-courts" => candi(x, major, shrine),
        "southeast-asian-tropical" => wat(x, shrine),
        "newar" => dega(x, major),
        "tibetan-monastery" | "himalayan-terraces" => gompa(x, major, shrine),
        "indus-planned" => pillared(x),
        _ => false,
    })
}

/// A square tower on `(s, t)`, `p` wide.
fn square(x: &mut Site, s: f64, t: f64, p: f64, label: &'static str) -> bool {
    x.bar(s, p, t - 0.5 * p, t + 0.5 * p, label)
}

/// The wall of a precinct, as high as a man or two, with its gap in front.
fn precinct(x: &mut Site, [a, b, c, e]: [f64; 4], gap: f64) {
    x.court([a, b, c, e], 1.1, gap, "temple-wall");
}

/// North: porch, hall and sanctum on one axis over a plinth, the spire flanked by half spires; a great temple has four lesser shrines.
fn nagara(x: &mut Site, major: bool, shrine: bool, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 13.0 || d < 20.0 {
        let p = (0.6 * w.min(0.6 * d)).clamp(2.6, 6.0);
        let t = c + 0.5 * d;
        square(x, m, t, p, "shikhara-small");
        return x.bar(m, 0.72 * p, t - 0.5 * p - (0.5 * p).max(1.4), t - 0.5 * p, "temple-porch");
    }
    let corners = major && w >= 30.0 && d >= 42.0;
    // A dancing hall stands before the temple, a tank beside it, or neither.
    let (apart, tank) = (d >= 26.0 && !corners && rng.chance(0.45), !corners && rng.chance(0.4));
    // The sanctum gives its measure to all the rest.
    let p = (rng.range(0.28, 0.36) * w).min(if apart { 0.155 } else { 0.2 } * d).clamp(5.0, if corners { 13.0 } else { 9.5 });
    let (wing, hall, porch) = (rng.range(0.16, 0.24) * p, if apart { 0.9 } else { rng.range(0.8, 1.25) } * p, rng.range(0.42, 0.6) * p);
    let deep = porch + hall + p + wing;
    let front = if apart { e - deep - 2.8 } else { c + rng.range(0.4, 0.6) * (d - deep) };
    let (h0, s0) = (front + porch, front + porch + hall);
    let pad = (0.22 * p).clamp(1.2, 2.6);
    holed(x, [m - 0.5 * p - wing - pad, m + 0.5 * p + wing + pad, front - pad, front + deep + pad], [m - 0.5 * p - wing, m + 0.5 * p + wing, front, front + deep], "temple-plinth");
    x.bar(m, 0.62 * p, front, h0, "temple-porch");
    x.bar(m, 1.15 * p, h0, s0, "mandapa");
    x.bar(m, p, s0, s0 + p, "shikhara");
    x.rect(m - 0.5 * p - wing, m - 0.5 * p, s0 + 0.22 * p, s0 + 0.78 * p, "half-spire");
    x.rect(m + 0.5 * p, m + 0.5 * p + wing, s0 + 0.22 * p, s0 + 0.78 * p, "half-spire");
    x.bar(m, 0.56 * p, s0 + p, s0 + p + wing, "half-spire");
    if apart && front - pad - 1.4 - c >= 4.0 {
        let r = (0.55 * p).min(0.5 * (front - pad - 1.4 - c));
        square(x, m, front - pad - 1.4 - r, 2.0 * r, "mandapa");
    }
    let side = 0.5 * w - (0.5 * p + wing + pad) - 1.2;
    if tank && side >= 3.0 {
        let r = side.min(6.0);
        x.rect(a, a + r, e - 1.3 * r, e, "folk-pool");
    }
    if corners {
        let k = 0.42 * p;
        let out = (0.5 * p + wing + pad + 0.5 * k + 2.0).max(0.34 * w).min(0.5 * w - k);
        for (s, t) in [(m - out, front + 0.5 * k), (m + out, front + 0.5 * k), (m - out, front + deep - 0.5 * k), (m + out, front + deep - 0.5 * k)] {
            square(x, s, t, k.max(3.0), "shikhara-small");
        }
    }
    true
}

/// South: a walled court entered under a gate tower that outgrows the sanctum, pillared halls with flat roofs, the stepped vimana.
fn dravida(x: &mut Site, major: bool, shrine: bool) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 15.0 || d < 24.0 {
        let p = (0.55 * w.min(0.6 * d)).clamp(2.6, 6.0);
        let t = c + 0.55 * d;
        square(x, m, t, p, "vimana");
        return x.bar(m, 0.9 * p, t - 0.5 * p - (0.6 * p).max(1.6), t - 0.5 * p, "pillared-hall");
    }
    let (cw, cd) = (w.min(if major { 90.0 } else { 40.0 }), d.min(if major { 140.0 } else { 60.0 }));
    let (a, b, c, e) = (m - 0.5 * cw, m + 0.5 * cw, c + 0.3 * (d - cd), c + 0.3 * (d - cd) + cd);
    let gw = (0.26 * cw).clamp(6.0, 18.0);
    let gd = 0.62 * gw;
    precinct(x, [a, b, c, e], gw);
    x.bar(m, gw, c, c + gd, "gopuram");
    let rear = major && cd >= 70.0;
    if rear {
        // The lesser gate stands inside the back wall.
        x.bar(m, 0.7 * gw, e - 1.1 - 0.45 * gw, e - 1.1, "gopuram");
    }
    let back = e - 1.1 - if rear { 0.45 * gw + 3.0 } else { 2.5 };
    let front = c + gd + (0.07 * cd).clamp(2.5, 10.0);
    let p = (0.24 * cw).min(0.3 * (back - front)).clamp(4.5, 11.0);
    x.bar(m, p, back - p, back, "vimana");
    let hall = (0.3 * cw).clamp(1.15 * p, 16.0);
    x.bar(m, hall, front, back - p, "pillared-hall");
    let side = (0.11 * cw).clamp(3.0, 7.0);
    if 0.5 * (cw - hall) - side >= 4.0 {
        x.rect(a + 1.1, a + 1.1 + side, c + 0.35 * cd, e - 2.5, "pillared-hall");
        if major {
            x.rect(b - 1.1 - side, b - 1.1, c + 0.35 * cd, e - 2.5, "pillared-hall");
        }
    }
    true
}

/// Khmer: five towers in quincunx joined by galleries on a terrace, in a galleried enclosure with its gate pavilion, two libraries.
fn khmer(x: &mut Site, major: bool, shrine: bool) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 20.0 || d < 24.0 {
        let p = (0.5 * w.min(0.7 * d)).clamp(2.6, 6.5);
        let t = c + 0.55 * d;
        square(x, m, t, p, "prasat");
        return x.bar(m, 0.6 * p, t - 0.5 * p - (0.45 * p).max(1.4), t - 0.5 * p, "gopura-porch");
    }
    let outer = major && w >= 44.0 && d >= 52.0;
    let q = if outer { (0.5 * w).min(0.42 * d).min(46.0) } else { (0.86 * w).min(0.72 * d).min(34.0) };
    let (o, t) = (0.5 * q, if outer { c + 0.58 * d } else { c + 0.54 * d });
    let (k, g, p) = ((0.2 * q).clamp(3.6, 7.0), (0.11 * q).clamp(2.2, 4.0), (0.28 * q).clamp(4.5, 11.0));
    for (u, v) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
        square(x, m + u * (o - 0.5 * k), t + v * (o - 0.5 * k), k, "prasat");
    }
    for v in [-1.0, 1.0] {
        let (s, along) = (m + v * (o - 0.5 * k), t + v * (o - 0.5 * k));
        x.bar(s, g, t - o + k, t + o - k, "khmer-gallery");
        x.rect(m - o + k, m + o - k, along - 0.5 * g, along + 0.5 * g, "khmer-gallery");
    }
    let i = (o - 0.5 * k - 0.5 * g).min(o - k);
    holed(x, [m - i, m + i, t - i, t + i], [m - 0.5 * p, m + 0.5 * p, t - 0.5 * p, t + 0.5 * p], "khmer-terrace");
    square(x, m, t, p, "prasat-great");
    x.bar(m, 0.6 * k + 1.4, t - o - 0.7 * k, t - o + 0.5 * k - 0.5 * g, "gopura-porch");
    if outer {
        let (cw, cd) = (w.min(1.9 * q), d.min(2.1 * q));
        let (a, b, c, e) = (m - 0.5 * cw, m + 0.5 * cw, (t - 0.58 * cd).max(c), (t + 0.5 * cd).min(e));
        let gate = (0.13 * cw).clamp(5.0, 9.0);
        x.court([a, b, c, e], g, gate, "khmer-gallery");
        x.bar(m, gate, c, c + 1.3 * g, "prasat");
        let library = (c + g + 3.0, t - o - 0.7 * k - 3.0);
        if library.1 - library.0 >= 5.0 {
            let deep = (library.1 - library.0).min(9.0);
            for v in [-1.0, 1.0] {
                x.bar(m + v * 0.27 * cw, 0.55 * deep, library.0, library.0 + deep, "khmer-library");
            }
        }
    }
    true
}

/// Bagan: a brick cube whose terraces step up to a ribbed spire, a deep vaulted porch to the east.
fn bagan(x: &mut Site, shrine: bool, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 10.0 || d < 14.0 {
        return square(x, m, c + 0.5 * d, (0.6 * w.min(d)).clamp(2.6, 6.0), "zedi");
    }
    let q = (rng.range(0.54, 0.7) * w).min(0.56 * d).min(38.0);
    let porch = rng.range(0.2, 0.36) * q;
    let t = c + rng.range(0.3, 0.7) * (d - q - porch) + porch + 0.5 * q;
    let ring = |x: &mut Site, k: f64, j: f64, label| holed(x, [m - 0.5 * k, m + 0.5 * k, t - 0.5 * k, t + 0.5 * k], [m - 0.5 * j, m + 0.5 * j, t - 0.5 * j, t + 0.5 * j], label);
    // Steep and narrow above, or broad terraces under a slim spire.
    let (one, two, top) = if rng.chance(0.5) { (0.8, 0.62, 0.46) } else { (0.74, 0.5, 0.3) };
    ring(x, q, one * q, "bagan-lower");
    ring(x, one * q, two * q, "bagan-middle");
    ring(x, two * q, top * q, "bagan-upper");
    square(x, m, t, top * q, "bagan-spire");
    // Lesser stupas at the corners of some platforms.
    let free = 0.5 * (w - q) - 0.8;
    if free >= 2.2 && rng.chance(0.5) {
        let k = free.min(3.6);
        for (s, v) in [(m - 0.5 * (q + k) - 0.6, t - 0.4 * q), (m + 0.5 * (q + k) + 0.6, t - 0.4 * q), (m - 0.5 * (q + k) - 0.6, t + 0.4 * q), (m + 0.5 * (q + k) + 0.6, t + 0.4 * q)] {
            square(x, s, v, k, "zedi");
        }
    }
    x.bar(m, 0.44 * q, t - 0.5 * q - porch, t - 0.5 * q, "bagan-porch")
}

/// Java: a low wall with a split gate, a tiered candi on its plinth, thatched meru towers beside it.
fn candi(x: &mut Site, major: bool, shrine: bool) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 14.0 || d < 18.0 {
        return square(x, m, c + 0.5 * d, (0.55 * w.min(d)).clamp(2.6, 5.5), "candi");
    }
    let (cw, cd) = (w.min(if major { 60.0 } else { 30.0 }), d.min(if major { 80.0 } else { 40.0 }));
    let (a, b, c, e) = (m - 0.5 * cw, m + 0.5 * cw, c + 0.5 * (d - cd), c + 0.5 * (d - cd) + cd);
    // Two halves of one tower with the way between them.
    let (half, way) = ((0.1 * cw).clamp(2.0, 4.0), (0.07 * cw).clamp(1.6, 3.0));
    precinct(x, [a, b, c, e], 2.0 * half + way);
    x.rect(m - 0.5 * way - half, m - 0.5 * way, c, c + 0.8 * half, "split-gate");
    x.rect(m + 0.5 * way, m + 0.5 * way + half, c, c + 0.8 * half, "split-gate");
    let p = (0.28 * cw).min(0.26 * cd).clamp(4.5, 13.0);
    let (t, pad) = (c + 0.58 * cd, (0.2 * p).clamp(1.2, 2.5));
    holed(x, [m - 0.5 * p - pad, m + 0.5 * p + pad, t - 0.5 * p - pad, t + 0.5 * p + pad], [m - 0.5 * p, m + 0.5 * p, t - 0.5 * p, t + 0.5 * p], "temple-plinth");
    square(x, m, t, p, "candi");
    let (k, side) = ((0.55 * p).clamp(3.0, 5.5), 0.5 * p + pad);
    if 0.5 * cw - 1.1 - side >= k + 3.0 {
        let s = 0.5 * (side + 0.5 * cw - 1.1);
        square(x, m - s, t + 0.1 * cd, k, "meru");
        square(x, m + s, t + 0.1 * cd, k, if major { "meru" } else { "candi" });
        // An open pavilion on posts in the fore court.
        x.bar(m - s, k + 1.0, c + 0.2 * cd, c + 0.2 * cd + 0.8 * k, "pendopo");
    }
    true
}

/// The wat: a long hall under steep stacked roofs, its gilt bell behind, a library pavilion beside.
fn wat(x: &mut Site, shrine: bool) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 12.0 || d < 20.0 {
        return square(x, m, c + 0.5 * d, (0.55 * w.min(d)).clamp(2.6, 5.5), "chedi");
    }
    let hw = (0.42 * w).clamp(6.5, 14.0);
    let long = (2.0 * hw).min(0.58 * d);
    let r = (0.34 * w).min(0.3 * d).min(d - long - 4.0).clamp(4.0, 13.0);
    let front = c + 0.4 * (d - long - r - 2.5).max(0.0);
    x.bar(m, 0.62 * hw, front, front + 0.16 * long, "viharn-porch");
    x.bar(m, hw, front + 0.16 * long, front + long, "viharn");
    square(x, m, (front + long + 2.5 + 0.5 * r).min(e - 0.5 * r), r, "chedi");
    if 0.5 * (w - hw) >= 6.0 {
        x.rect(b - 4.4, b, front + 0.5 * long, front + 0.5 * long + 5.0, "sala");
    }
    true
}

/// Newar: the tiered temple alone on its stepped plinth, a pilgrims' shelter beside a great one.
fn dega(x: &mut Site, major: bool) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    let short = w.min(d);
    let p = (0.38 * short).clamp(3.2, 9.0);
    let t = c + 0.5 * d;
    let step = (0.12 * p).clamp(1.1, 1.6);
    for (k, label) in [(0.0, "dega-step-high"), (1.0, "dega-step-mid"), (2.0, "dega-step-low")] {
        let (i, o) = (0.5 * p + k * step, 0.5 * p + (k + 1.0) * step);
        if 2.0 * o > short - 0.4 {
            break;
        }
        holed(x, [m - o, m + o, t - o, t + o], [m - i, m + i, t - i, t + i], label);
    }
    square(x, m, t, p, if major { "dega-great" } else { "dega" });
    let clear = 0.5 * (w - p) - 3.0 * step;
    if clear >= 5.5 {
        x.rect(a, a + 3.6, t - 0.9 * p, t + 0.9 * p, "pati");
    }
    true
}

/// Himalaya: a portico, the white assembly hall with the red upper house rising from it, monks' rooms along the sides, chortens before it.
fn gompa(x: &mut Site, major: bool, shrine: bool) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if shrine || w < 12.0 || d < 16.0 {
        return square(x, m, c + 0.5 * d, (0.5 * w.min(d)).clamp(2.4, 5.0), "chorten");
    }
    let hw = (if major { 0.5 } else { 0.66 } * w).clamp(9.0, 34.0);
    let hd = (0.9 * hw).min(0.56 * d);
    let back = e - 0.06 * d;
    let front = back - hd;
    let (ih, id) = (0.56 * hw, 0.52 * hd);
    // The room behind the red hall is never a mere passage.
    let it = (front + 0.6 * hd).min(back - 2.0 - 0.5 * id);
    holed(x, [m - 0.5 * hw, m + 0.5 * hw, front, back], [m - 0.5 * ih, m + 0.5 * ih, it - 0.5 * id, it + 0.5 * id], "gompa-hall");
    x.bar(m, ih, it - 0.5 * id, it + 0.5 * id, "gompa-red");
    x.bar(m, 0.46 * hw, front - (0.14 * hd).clamp(1.8, 4.0), front, "gompa-porch");
    let side = 0.5 * (w - hw);
    if side >= 7.0 {
        let k = (side - 3.0).min(6.5);
        x.rect(a, a + k, c + 0.18 * d, back, "monks-rooms");
        x.rect(b - k, b, c + 0.18 * d, back, "monks-rooms");
    }
    let k = (0.1 * w).clamp(2.0, 4.0);
    let fore = front - (0.14 * hd).clamp(1.8, 4.0) - 1.5 - c;
    if fore >= k {
        for v in [-1.0, 1.0] {
            square(x, m + v * (0.2 * hw + 0.5 * k), c + 0.5 * k, k, "chorten");
        }
    }
    true
}

/// Indus: no image house is known there; a pillared hall of brick on its platform.
fn pillared(x: &mut Site) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    let (hw, hd) = ((0.62 * w).min(28.0), (0.56 * d).min(28.0));
    let t = c + 0.5 * (d - hd);
    let pad = (0.08 * hw).clamp(1.2, 3.0);
    holed(x, [m - 0.5 * hw - pad, m + 0.5 * hw + pad, t - pad, t + hd + pad], [m - 0.5 * hw, m + 0.5 * hw, t, t + hd], "temple-plinth");
    x.bar(m, hw, t, t + hd, "pillared-hall")
}

#[cfg(test)]
pub(super) const CULTURES: &[&str] = &[
    "indian-temple", "rajput-fort", "south-asian-metropolis", "dravidian-temple", "khmer", "bagan",
    "javanese-courts", "southeast-asian-tropical", "newar", "tibetan-monastery", "himalayan-terraces", "indus-planned",
];
