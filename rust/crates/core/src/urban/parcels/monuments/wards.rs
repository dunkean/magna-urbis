//! The public buildings of a quarter, on the small lots a quarter has: the parish church with its nave and its bell, the neighbourhood
//! mosque under its dome or behind its square minaret, the covered market, the baths, the playhouse, the gaol. Each takes the plan its
//! people gave it, down to a lot of nine metres; the great ones of a town are in the other families.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
use super::utility::{edges, end, laid};
use super::{Brief, Site};
use crate::rng::Rng;

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    // A people with a market house of its own builds that one.
    if q.any(&["commerce.market.hall", "commerce.fishmarket"]) && super::plates::build(x, q, rng) {
        return true;
    }
    laid(x, |x| {
        if q.any(&["worship.parish", "worship.church", "worship.chapel"]) {
            church(x, q, rng)
        } else if q.is("worship.masjid") {
            masjid(x, q, rng)
        } else if q.is("worship.synagogue") && q.family == "western" {
            synagogue(x, rng)
        } else if q.any(&["worship.temple", "worship.capitolium"]) && q.culture == "roman-core" {
            podium(x, q, rng)
        } else if q.any(&["worship.temple", "worship.pyramid-precinct", "worship.huaca"]) && q.culture == "inca" {
            sun(x, q, rng)
        } else if q.any(&["commerce.market.hall", "commerce.fishmarket", "commerce.macellum"]) {
            market(x, q, rng)
        } else if q.is("civic.hammam") {
            hammam(x, rng)
        } else if q.is("civic.bathhouse") && q.culture == "japanese-jokamachi" {
            sento(x, rng)
        } else if q.is("civic.theatre") && q.culture == "japanese-jokamachi" {
            kabuki(x, rng)
        } else if q.is("civic.prison") && super::plates_table::plates(super::plates_table::Purpose::Confine, q.culture).is_empty() {
            gaol(x, q, rng)
        } else {
            false
        }
    })
}

const LATIN: [&str; 14] = [
    "european-organic", "bastide", "hanseatic", "flemish-cloth-town", "rynek-town", "italian-comune", "venetian-lagoon", "latin-american-grid", "halfling", "mediterranean-modern", "industrial-victorian", "haussmannian", "belle-epoque", "garden-city",
];
const EASTERN: [&str; 4] = ["byzantine-greek", "russian-kremlin", "slavic-gord", "caucasian-highland"];

/// A parish church of a small lot. West: nave, apse and a bell, in a tower at the front or the side, apart from the church or in a
/// cote over the gable. East: a square under a dome, its porch before it.
fn church(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d) = (b - a, e - c);
    // The great lots keep the churches with aisles and transepts.
    if w < 7.5 || d < 9.0 || w.min(d) >= 24.0 && !q.is("worship.chapel") {
        return false;
    }
    let fore = (0.08 * d).min(2.5);
    if EASTERN.contains(&q.culture) {
        let s = ((0.72 * w).min(0.56 * d).min(12.5) * rng.range(0.78, 1.0)).max(5.5);
        let t = c + fore + 0.3 * s;
        let m = x.mid();
        x.bar(m, 0.62 * s, t - 0.3 * s, t, "ward-porch");
        x.bar(m, s, t, t + s, "ward-dome");
        let far = (t + s + 0.26 * s).min(e);
        for k in [-0.3, 0.0, 0.3] {
            x.apse(m + k * s, t + s, (0.5 - k.abs()) * 0.42 * s, "ward-apse");
        }
        let bell = (0.36 * s).max(2.8);
        if q.culture != "byzantine-greek" && far + bell + 0.8 <= e && rng.chance(0.6) {
            x.bar(m, bell, far + 0.8, far + 0.8 + bell, "ward-bell");
        }
        return true;
    }
    if !LATIN.contains(&q.culture) {
        return false;
    }
    let tower = (0.3 * w).clamp(2.6, 4.6);
    let italian = matches!(q.culture, "italian-comune" | "venetian-lagoon" | "latin-american-grid" | "mediterranean-modern");
    // 0 tower before the nave, 1 beside it, 2 apart from it, 3 a cote over the gable.
    let form = match rng.int(0, 9) {
        0..=3 if !italian => 0,
        0..=5 if w > tower + 7.0 => if italian { 2 } else { 1 },
        6..=7 if w > tower + 7.0 => 1,
        _ if italian || q.wealth < 0.35 => 3,
        _ => 0,
    };
    let beside = matches!(form, 1 | 2);
    let gap = if form == 2 { 1.2 } else { 0.0 };
    let left = rng.chance(0.5);
    let nw = (if beside { w - tower - gap } else { 0.8 * w }).clamp(5.0, 10.5).min(0.62 * d);
    let all = nw + if beside { tower + gap } else { 0.0 };
    let (p, r) = (x.mid() - 0.5 * all, x.mid() + 0.5 * all);
    let (n0, n1) = if beside { if left { (p + tower + gap, r) } else { (p, r - tower - gap) } } else { (p, r) };
    let m = 0.5 * (n0 + n1);
    let apse = 0.36 * nw;
    let start = c + fore + if form == 0 { 0.8 * tower } else { 0.0 };
    let nave = (rng.range(1.5, 2.3) * nw).min(e - start - apse - 0.3);
    if nave < 4.5 {
        return false;
    }
    if form == 0 {
        x.bar(m, tower, c + fore, start, "ward-tower");
    }
    x.rect(n0, n1, start, start + nave, "ward-nave");
    x.apse(m, start + nave, apse, "ward-apse");
    match form {
        1 | 2 => {
            let t = start + if form == 2 { 0.0 } else { rng.range(0.0, 0.7) * (nave - tower) };
            let (s0, s1) = end(p, r, tower, left);
            x.rect(s0, s1, t, t + tower, "ward-tower");
        }
        3 => {
            x.small(m - 1.1, m + 1.1, start - 1.0, start, "ward-cote");
        }
        _ => {}
    }
    if !beside && w > nw + 4.0 && rng.chance(0.5) {
        // A chapel or a vestry against one side.
        let t = start + 0.5 * nave;
        if left { x.rect(n0 - 2.6, n0, t, t + 0.36 * nave, "ward-chapel"); } else { x.rect(n1, n1 + 2.6, t, t + 0.36 * nave, "ward-chapel"); }
    }
    true
}

/// A neighbourhood mosque: a cube under a dome and a pencil minaret (Ottoman), a flat hall behind a court and a square minaret
/// (the west), an iwan before a domed room (Persia), a low earthen hall.
fn masjid(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if w < 7.5 || d < 8.0 {
        return false;
    }
    let left = rng.chance(0.5);
    match q.culture {
        "ottoman" => {
            let s = ((0.7 * w).min(0.6 * d).min(13.0) * rng.range(0.78, 1.0)).max(5.0);
            let porch = (0.3 * s).clamp(1.9, 3.2);
            let t = c + (0.5 * (d - s - porch)).min(4.0);
            x.bar(m, s, t, t + porch, "ward-arcade");
            x.bar(m, s, t + porch, t + porch + s, "ward-dome");
            let r = (0.11 * s).clamp(1.05, 1.3);
            let side = m + if left { -1.0 } else { 1.0 } * (0.5 * s + 1.06 * r);
            x.disk(side, t + porch + 1.06 * r, r, "ward-minaret");
        }
        "persian" | "oasis-caravan" | "middle-eastern-contemporary" => {
            let s = ((0.6 * w).min(0.46 * d).min(12.0) * rng.range(0.78, 1.0)).max(4.6);
            let iwan = (0.42 * s).clamp(2.2, 4.0);
            x.bar(m, s, e - s, e, "ward-dome");
            x.bar(m, 0.72 * s, e - s - iwan, e - s, "ward-iwan");
            let wing = 0.5 * (w - s);
            if wing > 2.4 {
                x.rect(m - 0.5 * s - wing.min(5.0), m - 0.5 * s, e - s, e, "ward-hall");
                x.rect(m + 0.5 * s, m + 0.5 * s + wing.min(5.0), e - s, e, "ward-hall");
            }
            let yard = e - s - iwan;
            if yard - c > 6.0 {
                x.court([m - 0.5 * s - wing.min(5.0), m + 0.5 * s + wing.min(5.0), c, yard - 0.1], 1.1, 2.4, "ward-wall");
            }
        }
        _ => {
            // The earthen mosques of the savannah have a plan of their own (`african`).
            if !(matches!(q.family, "maghreb" | "persian") || q.culture == "swahili-stone-town") {
                return false;
            }
            let hall = (rng.range(0.42, 0.58) * d).clamp(4.6, 15.0);
            x.rect(a, b, e - hall, e, "ward-hall");
            let tall = (0.15 * w).clamp(2.4, 3.6);
            let (s0, s1) = end(a, b, tall, left);
            let yard = d - hall;
            // The minaret keeps a corner of the court; without one it stands on the corner of the hall's front.
            if yard > tall + 1.0 && q.culture != "swahili-stone-town" {
                let t = if rng.chance(0.5) { c } else { e - hall - tall };
                x.rect(s0, s1, t, t + tall, "ward-minaret");
                if yard > 5.0 {
                    let (p, r) = if left { (s1, b) } else { (a, s0) };
                    let door = 0.5 * (p + r) + rng.range(-0.2, 0.2) * (r - p);
                    x.rect(p, door - 0.9, c, c + 1.1, "ward-wall");
                    x.rect(door + 0.9, r, c, c + 1.1, "ward-wall");
                    let (o0, o1) = end(a, b, 1.1, !left);
                    x.rect(o0, o1, c + 1.1, e - hall, "ward-wall");
                }
            }
        }
    }
    true
}

/// A synagogue: a tall square hall with its lower women's room, no tower.
fn synagogue(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d) = (b - a, e - c);
    let s = (0.66 * w).min(0.7 * d).clamp(6.0, 14.0);
    if w < 8.0 || d < 9.0 {
        return false;
    }
    let low = (0.34 * s).clamp(2.2, 4.0).min(w - s);
    let t = c + 0.25 * (d - s);
    let (m, left) = (x.mid(), rng.chance(0.5));
    let p = m - 0.5 * (s + low);
    let (h0, h1, l0, l1) = if left { (p + low, p + low + s, p, p + low) } else { (p, p + s, p + s, p + s + low) };
    x.rect(h0, h1, t, t + s, "ward-nave");
    x.rect(l0, l1, t, t + s, "ward-chapel");
    true
}

/// A Roman temple: steps, a deep porch of columns and the room of the god on one podium.
fn podium(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    let wide = (0.7 * w).clamp(5.0, if q.is("worship.capitolium") { 26.0 } else { 16.0 }).min(0.66 * d);
    if wide < 5.0 || d < 9.0 {
        return false;
    }
    let long = (rng.range(1.45, 1.8) * wide).min(d - 3.4);
    let stair = (0.16 * wide).clamp(1.6, 3.0);
    let t = c + stair + (0.4 * (d - stair - long)).min(8.0);
    let porch = rng.range(0.3, 0.42) * long;
    x.bar(m, 0.8 * wide, t - stair, t, "ward-steps");
    x.bar(m, wide, t, t + porch, "ward-pronaos");
    x.bar(m, wide, t + porch, t + long, "ward-cella")
}

/// The temple of the Sun: finely cut halls with trapezoid doors round a court, its great hall at the back, a curved wall at one end.
fn sun(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = ((b - a).min(46.0), (e - c).min(46.0), x.mid());
    if w < 12.0 || d < 12.0 || q.is("worship.huaca") {
        // A huaca: a carved outcrop in its ring of cut stone, or the house of its keeper beside it.
        let r = (0.34 * w.min(d)).clamp(2.6, 7.0);
        x.ellipse(m, c + 0.5 * (e - c), r, rng.range(0.7, 0.95) * r, "hold-step-high");
        return true;
    }
    let (a, b) = (m - 0.5 * w, m + 0.5 * w);
    let e = c + d;
    let h = (0.19 * w.min(d)).clamp(3.6, 6.5);
    let gap = (0.05 * w).clamp(1.2, 3.0);
    let great = rng.range(1.15, 1.35) * h;
    let bow = rng.chance(0.6) && e - great - 2.0 * (0.5 * h + 1.4) - gap > c + h;
    let r = 0.5 * h + 1.4;
    let (l, back) = (a + if bow { r } else { 0.0 }, e - great);
    x.rect(l, b, back, e, "kancha-hall");
    if bow {
        x.disk(a + r, back - r - 0.6, r - 0.2, "hold-muyuq");
    }
    let side0 = c + h + gap;
    let left1 = back - gap - if bow { 2.0 * r } else { 0.0 };
    x.rect(a, a + h, side0, left1, "kancha-hall");
    x.rect(b - h, b, side0, back - gap, "kancha-hall");
    x.rect(a, m - 1.4, c, c + h, "kancha-hall");
    x.rect(m + 1.4, b, c, c + h, "kancha-hall");
    true
}

/// A market: a timber hall open on all sides (north), a loggia round a small court (Italy, Rome), long roofs side by side (Asia and the
/// south), a vaulted row.
fn market(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    // An iron hall or a cloth hall has its own plan once the lot can hold it.
    if w < 7.0 || d < 7.0 || !crate::urban::forms::kit::traits(q.culture).era.is_empty() && w.min(d) >= 16.0 || q.family == "western" && q.is("commerce.market.hall") && w.min(d) >= 22.0 {
        return false;
    }
    let fore = (0.08 * d).min(3.0);
    let court = q.is("commerce.macellum") || matches!(q.culture, "italian-comune" | "venetian-lagoon" | "roman-core" | "byzantine-greek" | "levantine-tell");
    if court && w.min(d) >= 17.0 {
        let s = w.min(d - fore).min(44.0);
        let r = (0.17 * s).clamp(3.2, 6.0);
        x.court([m - 0.5 * s, m + 0.5 * s, c + fore, c + fore + (rng.range(0.85, 1.15) * s).min(d - fore)], r, 4.0, "market-loggia");
        if s > 24.0 {
            x.disk(m, c + fore + 0.5 * s, 0.11 * s, "market-tholos");
        }
        return true;
    }
    if matches!(q.family, "chinese" | "japanese" | "indic" | "african" | "american" | "maghreb" | "persian") {
        // Two to four long sheds with lanes between them, across the lot or along it.
        let deep = d > w;
        let (wide, long) = if deep { (w, d - fore) } else { (d - fore, w) };
        let n = ((wide / rng.range(7.0, 10.0)).round() as usize).clamp(1, 4);
        let lane = if n > 1 { 2.2 } else { 0.0 };
        let shed = ((wide - lane * (n - 1) as f64) / n as f64).min(9.0);
        let all = shed * n as f64 + lane * (n - 1) as f64;
        for i in 0..n {
            let o = i as f64 * (shed + lane) + 0.5 * (wide - all);
            let cut = rng.range(0.0, 0.16) * long;
            if deep { x.rect(a + o, a + o + shed, c + fore + cut, e, "market-shed"); } else { x.rect(a + cut, b, c + fore + o, c + fore + o + shed, "market-shed"); }
        }
        return true;
    }
    let (hw, hd) = ((rng.range(0.72, 0.96) * w).min(20.0), (rng.range(0.6, 0.9) * (d - fore)).min(32.0));
    let t = c + fore;
    let aisle = (0.2 * hw).clamp(1.6, 3.4);
    if hw > 9.0 {
        x.bar(m - 0.5 * (hw - aisle), aisle, t, t + hd, "market-lean");
        x.bar(m + 0.5 * (hw - aisle), aisle, t, t + hd, "market-lean");
        x.bar(m, hw - 2.0 * aisle, t, t + hd, "market-timber")
    } else {
        x.bar(m, hw, t, t + hd, "market-timber")
    }
}

/// Baths of the Islamic lands on a small lot: the changing room under its great dome, then the warm and hot rooms under low ones.
fn hammam(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d) = (b - a, e - c);
    if w < 7.0 || d < 9.0 || w >= 13.0 && d >= 22.0 && rng.chance(0.5) {
        return false;
    }
    let s = (0.78 * w).min(0.46 * d).clamp(4.6, 11.0);
    let left = rng.chance(0.5);
    let wide = w.min(1.5 * s);
    let (p, r) = (x.mid() - 0.5 * wide, x.mid() + 0.5 * wide);
    let (h0, h1) = end(p, r, s, left);
    x.rect(h0, h1, c, c + s, "ward-bath");
    if wide - s > 2.2 {
        let (l0, l1) = end(p, r, wide - s, !left);
        x.rect(l0, l1, c + 0.3 * s, c + s, "ward-hall");
    }
    let t0 = c + s;
    let back = (t0 + 1.05 * wide).min(e - 1.8);
    let rows = (((back - t0) / 3.6).round() as usize).clamp(1, 3);
    let cols = ((wide / 3.6).round() as usize).clamp(2, 4);
    let (cw, cd) = (wide / cols as f64, (back - t0) / rows as f64);
    for i in 0..cols {
        for j in 0..rows {
            x.rect(p + i as f64 * cw, p + (i + 1) as f64 * cw, t0 + j as f64 * cd, t0 + (j + 1) as f64 * cd, "ward-cell");
        }
    }
    x.bar(x.mid(), 0.5 * wide, back, back + 1.7, "ward-furnace");
    true
}

/// A sento: the two changing halls behind their gabled porch, the tall bath room across the back.
fn sento(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = ((b - a).min(17.0), (e - c).min(26.0), x.mid());
    if w < 7.5 || d < 11.0 {
        return false;
    }
    let porch = (0.14 * d).clamp(1.9, 3.0);
    let front = rng.range(0.42, 0.54) * d;
    x.bar(m, (0.42 * w).max(3.2), c, c + porch, "gate-hall");
    x.bar(m, w, c + porch, c + porch + front, "main-hall");
    x.bar(m, 0.86 * w, c + porch + front, c + d, "axis-hall")
}

/// A kabuki house: the long tiled hall with its drum turret over the street front, the dressing rooms behind.
fn kabuki(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = ((b - a).min(28.0), (e - c).min(46.0), x.mid());
    if w < 9.0 || d < 13.0 {
        return false;
    }
    let front = (0.16 * d).clamp(2.6, 4.5);
    let rear = (rng.range(0.18, 0.26) * d).clamp(3.5, 9.0);
    x.bar(m, w, c, c + front, "axis-hall");
    x.bar(m, w, c + front, c + d - rear, "play-hall");
    x.bar(m, rng.range(0.7, 0.95) * w, c + d - rear, c + d, "axis-hall")
}

/// A gaol: cells round a small yard behind one door (the old towns), or wings that meet under a lantern inside a ring of wall (the age
/// of reform). A tower over the gate where the town is strong.
fn gaol(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (w, d, m) = (b - a, e - c, x.mid());
    if w < 8.0 || d < 9.0 {
        return false;
    }
    let modern = !crate::urban::forms::kit::traits(q.culture).era.is_empty();
    if modern && w.min(d) >= 30.0 {
        let (w, d) = (w.min(90.0), d.min(90.0));
        let (a, b, e) = (m - 0.5 * w, m + 0.5 * w, c + d);
        x.court([a, b, c, e], 1.2, 5.0, "gaol-wall");
        let hub = (0.1 * w.min(d)).clamp(3.2, 6.0);
        let wing = (0.1 * w.min(d)).clamp(5.0, 9.0);
        let t = c + 0.56 * d;
        x.bar(m, 2.0 * hub, t - hub, t + hub, "gaol-hub");
        x.rect(a + 4.0, m - hub, t - 0.5 * wing, t + 0.5 * wing, "gaol-wing");
        x.rect(m + hub, b - 4.0, t - 0.5 * wing, t + 0.5 * wing, "gaol-wing");
        x.bar(m, wing, t + hub, e - 4.0, "gaol-wing");
        x.bar(m, 1.5 * wing, c + 1.6, t - hub, "gaol-front");
        return true;
    }
    let (w, d) = (w.min(34.0), d.min(38.0));
    let (a, b, e) = (m - 0.5 * w, m + 0.5 * w, c + d);
    if w.min(d) < 15.0 {
        // One strong house, the gaoler's rooms lower beside it.
        let k = (rng.range(0.56, 0.74) * w).max(4.6);
        let left = rng.chance(0.5);
        let (s0, s1) = end(a, b, k, left);
        let deep = (rng.range(0.75, 1.0) * d).min(1.6 * k);
        x.rect(s0, s1, c, c + deep, "gaol-block");
        let (l0, l1) = end(a, b, w - k, !left);
        x.rect(l0, l1, c + 0.12 * d, c + 0.8 * deep, "gaol-rooms");
        return true;
    }
    let r = (0.2 * w.min(d)).clamp(3.6, 6.5);
    let gate = (0.2 * w).clamp(3.6, 5.5);
    let g = m + [-0.2, 0.0, 0.2][rng.int(0, 2) as usize] * w;
    x.bar(g, gate, c, c + r, "gaol-gate");
    x.rect(a, g - 0.5 * gate, c, c + r, "gaol-rooms");
    x.rect(g + 0.5 * gate, b, c, c + r, "gaol-rooms");
    let open = rng.chance(0.5);
    let left = rng.chance(0.5);
    let (s0, s1) = end(a, b, r, left);
    x.rect(s0, s1, c + r, e - r, "gaol-block");
    let (o0, o1) = end(a, b, if open { 1.2 } else { r }, !left);
    x.rect(o0, o1, c + r, e - r, if open { "gaol-wall" } else { "gaol-block" });
    x.rect(a, b, e - r, e, "gaol-block")
}
