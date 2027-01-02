//! Where a people keeps its grain and its goods: the tall gabled loft, the ranges of a horreum, the cells of an agadir, mud jars under
//! their caps, white kura side by side, long halls and round bins in a walled yard, cribs on posts, the one great dome, silos in rows.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
//! The parts are raised by the `store-*` rules of `forms/roles_public.json`.
use super::utility::{edges, end, laid};
use super::{Brief, Site};
use crate::rng::Rng;

#[derive(Clone, Copy, PartialEq)]
enum Way {
    /// A deep house of five floors under a steep roof, its hoist in the gable.
    Loft,
    /// Ranges round a court behind a gate.
    Court,
    /// Vaulted cells either side of a lane, a tower at its mouth.
    Cells,
    /// Round clay bins gathered before a store room.
    Jars,
    /// Thick white storehouses standing apart.
    Kura,
    /// Long halls and round bins in a walled yard.
    Yard,
    /// Cribs on posts, this wide and this deep.
    Cribs(f64, f64),
    /// One great dome and the long sheds beside it.
    Dome,
    /// One tapered block of many floors.
    Keep,
    /// Beehive silos in rows within a wall.
    Rows,
    /// Low vaults cut side by side.
    Vaults,
    /// Round tents.
    Tents,
    /// A large plain box, its docks and its office.
    Box,
    /// High bays with their handling tower.
    Bays,
    /// Steel boxes stacked about a yard.
    Crates,
}

fn way(culture: &str) -> Option<Way> {
    Some(match culture {
        "european-organic" | "hanseatic" | "flemish-cloth-town" | "rynek-town" | "bastide" => Way::Loft,
        "italian-comune" | "venetian-lagoon" | "byzantine-greek" | "roman-core" | "ottoman" => Way::Court,
        "medina" | "al-andalus" | "ksar-oasis" | "oasis-caravan" | "persian" | "hadhrami-tower" | "swahili-stone-town" => Way::Cells,
        "sahel" | "hausa-kano" | "yoruba" | "kraal" | "great-zimbabwe" | "ethiopian-highland" | "aztec" | "maya" | "goblin-warren" | "myconid-colony" | "merfolk-tidal" | "drow-enclave" => Way::Jars,
        "japanese-jokamachi" => Way::Kura,
        "chinese" | "korean" | "vietnamese-citadel" => Way::Yard,
        "khmer" | "bagan" => Way::Cribs(5.4, 9.0),
        "javanese-courts" | "stilt-town" | "guarani-village" => Way::Cribs(5.0, 6.4),
        "maori-pa" | "siberian-camp" | "budj-bim" => Way::Cribs(3.6, 5.0),
        "pnw-plank-village" | "native-iroquoian" | "mississippian" | "lizardfolk-swamp" => Way::Cribs(4.4, 7.4),
        "slavic-gord" | "russian-kremlin" | "barbarian" | "barbarian-norse" | "norse-ringfort" | "barbarian-celtic" | "celtic-oppidum" | "orcish" | "elven" => Way::Cribs(4.6, 4.8),
        "indian-temple" | "rajput-fort" | "dravidian-temple" => Way::Dome,
        "newar" | "himalayan-terraces" | "tibetan-monastery" | "caucasian-highland" | "wizard-city" | "giant-hold" => Way::Keep,
        "egyptian-planned" | "mesopotamian" | "levantine-tell" | "indus-planned" | "nubian-fortified" | "gnomish" | "native-pueblo" => Way::Rows,
        "dwarven" | "duergar-hold" | "halfling" => Way::Vaults,
        "nomad-camp" | "mongol-ordu" | "inuit-camp" | "native-plains" => Way::Tents,
        "american-suburbia" | "european-contemporary" | "global-high-rise" | "gulf-contemporary" | "japanese-contemporary" | "chinese-megacity" | "korean-high-rise" | "australian-suburban" | "middle-eastern-contemporary"
        | "north-african-contemporary" | "south-asian-metropolis" | "southeast-asian-tropical" | "post-socialist-european" | "soviet-socialist" | "modernist-functionalist" | "eco-city" | "solarpunk" => Way::Box,
        "cyberpunk" | "corporate-arcology" | "futuristic-space-colony" | "dystopian-brutalism" | "atompunk-retrofuturist" => Way::Bays,
        "informal-urban-expansion" | "latin-american-hillside" | "sub-saharan-african-metropolis" | "post-apocalyptic-ruins" => Way::Crates,
        _ => return None,
    })
}

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let grain = q.any(&["storage.granary", "storage.barn"]);
    let goods = q.is("commerce.warehouse");
    if !(grain || goods) {
        return false;
    }
    let Some(way) = way(q.culture) else { return false };
    laid(x, |x| match way {
        // A merchants' quay keeps its row of sheds (`utility::warehouse`).
        Way::Loft => grain && lofts(x, rng),
        Way::Court => court(x, rng),
        Way::Cells => cells(x, rng),
        Way::Jars => jars(x, if grain { 0.0 } else { 0.5 }, rng),
        Way::Kura => kura(x, rng),
        Way::Yard => yard(x, grain, rng),
        Way::Cribs(w, d) => cribs(x, (w, d), !grain, rng),
        Way::Dome => dome(x, grain, rng),
        Way::Keep => keep(x, rng),
        Way::Rows => rows(x, rng),
        Way::Vaults => vaults(x, rng),
        Way::Tents => tents(x, rng),
        Way::Box => dock(x, rng),
        Way::Bays => bays(x, rng),
        Way::Crates => crates(x, rng),
    })
}

fn lofts(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let w = (span * rng.range(0.55, 0.95)).clamp(6.5, 13.0).min(span);
    let d = (room * rng.range(0.6, 0.95)).clamp(8.0, 30.0).min(room);
    let (s0, s1) = end(a, b, w, rng.chance(0.5));
    let ok = x.rect(s0, s1, c, c + d, "store-loft");
    // The older, lower one beside it, set back behind its carts.
    let (f0, f1) = if s0 - a > b - s1 { (a, s0 - 0.6) } else { (s1 + 0.6, b) };
    if f1 - f0 >= 5.0 {
        let back = rng.range(0.0, 0.25) * d;
        x.rect(f0, f1.min(f0 + 11.0), c + back, c + back + (d * rng.range(0.5, 0.75)).max(6.0).min(room - back), "store-loft-low");
    }
    ok
}

fn court(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let r = (0.24 * span).clamp(3.6, 7.5);
    if span < 2.0 * r + 5.0 || room < r + 9.0 {
        return x.rect(a, b, c, c + room.min(1.8 * span), "store-range");
    }
    let d = (room * rng.range(0.75, 1.0)).min(1.7 * span);
    let (m, g) = (a + span * if rng.chance(0.6) { 0.5 } else { rng.range(0.36, 0.64) }, 2.0);
    let front = (0.85 * r).max(3.4);
    x.rect(a, m - g, c, c + front, "store-range");
    x.rect(m + g, b, c, c + front, "store-range");
    if rng.chance(0.5) {
        x.rect(m - g, m + g, c, c + front, "store-gate");
    }
    let far = if d >= 2.0 * r + 8.0 && rng.chance(0.75) { r } else { 0.0 };
    x.rect(a, a + r, c + front, c + d - far, "store-range");
    x.rect(b - r, b, c + front, c + d - far, "store-range");
    if far > 0.0 {
        x.rect(a, b, c + d - far, c + d, "store-range");
    }
    // A wide court holds one more range down its middle.
    let free = span - 2.0 * r;
    if free >= r + 8.0 && d - far - front >= 14.0 {
        let s = a + r + (free - r) * 0.5;
        x.rect(s, s + r, c + front + 4.0, c + d - far - 4.0, "store-range");
    }
    true
}

fn cells(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let lane = rng.range(2.4, 3.4);
    let sides = if span >= 2.0 * 3.6 + lane { 2 } else { 1 };
    let r = ((span - lane) / sides as f64).clamp(3.2, 6.5);
    let w = sides as f64 * r + lane;
    let (a, b) = (x.mid() - 0.5 * w, x.mid() + 0.5 * w);
    let d = (room * rng.range(0.78, 1.0)).min(36.0);
    let tower = (0.8 * r).clamp(3.2, 4.8);
    let left = rng.chance(0.5);
    let back = if d >= 16.0 { r.min(5.0) } else { 0.0 };
    for side in 0..sides {
        let (s0, s1) = if (side == 0) == left { (a, a + r) } else { (b - r, b) };
        // Each side is built in lengths, one cell higher here and there.
        let from = if side == 0 { c + tower } else { c };
        if side == 0 {
            x.rect(s0, s1, c, c + tower, "store-tower");
        }
        let n = (((c + d - back - from) / 8.0).round() as usize).clamp(1, 4);
        let step = (c + d - back - from) / n as f64;
        for k in 0..n {
            x.rect(s0, s1, from + k as f64 * step, from + (k + 1) as f64 * step, if rng.chance(0.35) { "store-cells-high" } else { "store-cells" });
        }
    }
    if back > 0.0 {
        x.rect(a, b, c + d - back, c + d, "store-cells");
    }
    true
}

fn jars(x: &mut Site, room_share: f64, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let share: f64 = room_share + if rng.chance(0.6) { 0.28 } else { 0.0 };
    let mut from = c;
    if share > 0.0 && room >= 12.0 {
        let d = (share * room).clamp(4.0, 9.0);
        let w = (span * rng.range(0.6, 1.0)).min(18.0).max(5.0).min(span);
        let (s0, s1) = end(a, b, w, rng.chance(0.5));
        x.rect(s0, s1, c, c + d, "store-house");
        from = c + d + 1.6;
    }
    // Bins of different ages and sizes, never on a grid.
    let r = (0.16 * span.min(e - from)).clamp(1.3, 2.5);
    let step = 2.0 * r * 1.04 + 0.9;
    let (cols, lines) = ((((span + 0.9) / step).floor() as usize).clamp(1, 5), (((e - from + 0.9) / step).floor() as usize).clamp(0, 3));
    let (ox, oy) = (x.mid() - 0.5 * (cols as f64 - 1.0) * step, from + 0.5 * step);
    let mut any = from > c;
    for j in 0..lines {
        for i in 0..cols {
            if lines * cols > 2 && rng.chance(0.25) {
                continue;
            }
            let small = rng.range(0.74, 1.0);
            let free = r * (1.0 - small);
            any |= x.disk(ox + i as f64 * step + rng.range(-free, free), oy + j as f64 * step + rng.range(-free, free), (r * small).max(1.1), "store-jar");
        }
    }
    any
}

fn kura(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let w = rng.range(5.2, 6.8).min(span);
    let n = (((span + 1.4) / (w + 1.4)).floor() as usize).clamp(1, 5);
    let gap = if n > 1 { ((span - n as f64 * w) / (n as f64 - 1.0)).min(2.4) } else { 0.0 };
    let total = n as f64 * w + (n as f64 - 1.0) * gap;
    let s = x.mid() - 0.5 * total;
    let d = (1.35 * w).min(room);
    for k in 0..n {
        let s = s + k as f64 * (w + gap);
        let back = rng.range(0.0, 1.2).min(room - d);
        x.rect(s, s + w, c + back, c + back + d, "store-kura");
    }
    // The second row faces the first over the working yard.
    if room >= 2.0 * d + 6.0 {
        for k in 0..n {
            if n == 1 || rng.chance(0.7) {
                let s = s + k as f64 * (w + gap);
                x.rect(s, s + w, c + d + 5.0, c + 2.0 * d + 5.0, "store-kura");
            }
        }
    }
    true
}

fn yard(x: &mut Site, grain: bool, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    if span < 11.0 || room < 13.0 {
        return x.rect(a, b, c, c + room.min(9.0), "store-hall");
    }
    let d = (room * rng.range(0.8, 1.0)).min(40.0);
    let (m, gate) = (x.mid(), 3.4);
    let wall = 1.1;
    x.rect(a, m - 0.5 * gate, c, c + wall, "store-wall");
    x.rect(m + 0.5 * gate, b, c, c + wall, "store-wall");
    let hall = (0.26 * d).clamp(4.6, 7.5);
    x.rect(a, b, c + d - hall, c + d, "store-hall");
    let (top, bottom) = (c + wall + 1.4, c + d - hall - 1.4);
    let side = (0.26 * span).clamp(3.8, 6.0);
    if bottom - top < 5.0 {
        return true;
    }
    let bins = grain || rng.chance(0.35);
    if bins {
        let r = (0.2 * span.min(bottom - top)).clamp(1.5, 2.8);
        let step = 2.08 * r + 0.9;
        let (cols, lines) = ((((span + 0.9) / step).floor() as usize).clamp(1, 4), (((bottom - top + 0.9) / step).floor() as usize).clamp(1, 3));
        for j in 0..lines {
            for i in 0..cols {
                x.disk(m + (i as f64 - 0.5 * (cols as f64 - 1.0)) * step, top + (j as f64 + 0.5) * step, r, "store-jar");
            }
        }
    } else {
        x.rect(a, a + side, top, bottom, "store-hall");
        if span >= 2.0 * side + 5.0 {
            x.rect(b - side, b, top, bottom, "store-hall");
        }
    }
    true
}

fn cribs(x: &mut Site, (w, d): (f64, f64), goods: bool, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, mut from) = (b - a, c);
    if goods && e - c >= d + 8.0 {
        // Goods are kept in a long house; the cribs stand behind it.
        let deep = (0.34 * (e - c)).clamp(5.0, 8.0);
        x.bar(x.mid(), (span * rng.range(0.7, 1.0)).min(24.0), c, c + deep, "store-house");
        from = c + deep + 2.0;
    }
    let (w, d) = (w * rng.range(0.92, 1.1), d * rng.range(0.92, 1.1));
    let (w, d) = (w.min(span), d.min(e - from));
    let gap = rng.range(1.6, 2.6);
    let (cols, lines) = ((((span + gap) / (w + gap)).floor() as usize).clamp(1, 4), (((e - from + gap) / (d + gap)).floor() as usize).clamp(1, 3));
    let s = x.mid() - 0.5 * (cols as f64 * w + (cols as f64 - 1.0) * gap);
    let mut any = false;
    for j in 0..lines {
        for i in 0..cols {
            if any && rng.chance(0.25) {
                continue;
            }
            let (p, t) = (s + i as f64 * (w + gap), from + j as f64 * (d + gap));
            any |= x.rect(p, p + w, t, t + d, "store-crib");
        }
    }
    any
}

fn dome(x: &mut Site, grain: bool, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let r = (0.42 * span.min(0.62 * room)).clamp(2.6, if grain { 9.0 } else { 5.0 });
    let shed = (room - 2.1 * r - 1.6).min(7.0);
    if !grain {
        // Godowns along the street with their gallery, the dome over the spices at the back.
        let front = (0.4 * room).clamp(5.0, 11.0);
        x.rect(a, b, c + 2.4, c + front, "store-house");
        x.rect(a, b, c, c + 2.4, "store-gallery");
        if room - front >= 2.1 * r + 1.0 {
            x.disk(a + span * rng.range(0.3, 0.7), c + front + 0.8 + 1.04 * r, r, "store-dome");
        }
        return true;
    }
    let at = (x.mid() + rng.range(-0.5, 0.5) * (span - 2.1 * r).max(0.0)).clamp(a + 1.04 * r, (b - 1.04 * r).max(a + 1.04 * r));
    let ahead = rng.chance(0.5) && shed >= 4.0;
    let t = if ahead { c + 1.04 * r } else { e.min(c + shed.max(0.0) + 1.6 + 2.08 * r) - 1.04 * r };
    x.disk(at, t, r, "store-dome");
    if shed >= 4.0 {
        let (t0, t1) = if ahead { (t + 1.04 * r + 1.2, t + 1.04 * r + 1.2 + shed) } else { (c, c + shed) };
        x.rect(a, b, t0, t1.min(e), "store-house");
    }
    true
}

fn keep(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let w = (span * rng.range(0.55, 0.85)).clamp(6.0, 15.0).min(span);
    let d = (room * rng.range(0.4, 0.6)).clamp(6.0, 15.0).min(room);
    let (s0, s1) = end(a, b, w, rng.chance(0.5));
    let ok = x.rect(s0, s1, c, c + d, "store-keep");
    if room - d >= 5.0 {
        x.rect(a, b, c + d, c + d + (room - d).min(rng.range(4.5, 8.0)), "store-house");
    }
    ok
}

fn rows(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    if span < 9.0 || room < 12.0 {
        return jars(x, 0.0, rng);
    }
    let d = (room * rng.range(0.8, 1.0)).min(36.0);
    let (wall, gate) = (1.1, 2.6);
    let office = (0.3 * span).clamp(3.6, 7.0);
    let left = rng.chance(0.5);
    let (o0, o1) = end(a, b, office, left);
    x.rect(o0, o1, c, c + office.min(5.5), "store-house");
    let (w0, w1) = if left { (o1 + gate, b) } else { (a, o0 - gate) };
    x.rect(w0, w1, c, c + wall, "store-wall");
    x.rect(a, b, c + d - wall, c + d, "store-wall");
    let (top, bottom) = (c + office.min(5.5) + 1.0, c + d - wall - 0.5);
    x.rect(a, a + wall, top - 1.0, c + d - wall, "store-wall");
    x.rect(b - wall, b, top - 1.0, c + d - wall, "store-wall");
    let (i0, i1) = (a + wall + 0.5, b - wall - 0.5);
    let want = rng.range(1.5, 2.3);
    let cols = (((i1 - i0) / (2.3 * want)).floor() as usize).max(1);
    let step = (i1 - i0) / cols as f64;
    let r = (step / 2.16).min(2.6).min((bottom - top) / 2.16);
    let lines = (((bottom - top) / (2.16 * r)).floor() as usize).clamp(1, 4);
    let mut any = false;
    for j in 0..lines {
        for i in 0..cols {
            any |= x.disk(i0 + (i as f64 + 0.5) * step, top + (j as f64 + 0.5) * 2.16 * r, r, "store-jar");
        }
    }
    any
}

fn vaults(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let n = ((span / rng.range(5.4, 7.6)).round() as usize).clamp(1, 5);
    let w = (span / n as f64).min(8.0);
    let s = x.mid() - 0.5 * n as f64 * w;
    for k in 0..n {
        // The middle vault is the longest and comes forward.
        let off = (k as f64 - 0.5 * (n as f64 - 1.0)).abs() / n as f64;
        let d = (room * (1.0 - 0.5 * off) * rng.range(0.82, 0.96)).clamp(6.0_f64.min(room), 30.0);
        let t = c + (3.0 * off * 2.0).min(room - d).max(0.0);
        x.rect(s + k as f64 * w, s + (k + 1) as f64 * w, t, t + d, "store-vault");
    }
    true
}

fn tents(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let r = rng.range(2.3, 3.2).min(0.48 * span).min(0.48 * room);
    let step = 2.08 * r + 1.4;
    let (cols, lines) = ((((span + 1.4) / step).floor() as usize).clamp(1, 3), (((room + 1.4) / step).floor() as usize).clamp(1, 3));
    let s = x.mid() - 0.5 * (cols as f64 - 1.0) * step;
    let mut any = false;
    for j in 0..lines {
        for i in 0..cols {
            if any && rng.chance(0.35) {
                continue;
            }
            any |= x.disk(s + i as f64 * step, c + (j as f64 + 0.5) * step, r, "store-tent");
        }
    }
    any
}

fn dock(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    if span < 10.0 || room < 12.0 {
        return x.rect(a, b, c, e.min(c + 20.0), "logi-box");
    }
    let left = rng.chance(0.5);
    let (w, d) = ((0.28 * span).clamp(5.0, 14.0), (0.2 * room).clamp(4.5, 9.0));
    let dock = rng.range(2.6, 4.0);
    let (o0, o1) = end(a, b, w, left);
    x.rect(o0, o1, c, c + d, "logi-office");
    let (f0, f1) = if left { (o1, b) } else { (a, o0) };
    x.rect(f0, f1, c + d - dock, c + d, "logi-dock");
    let back = e.min(c + d + 90.0);
    let halls = if span >= 30.0 || rng.chance(0.3) { 2 } else { 1 };
    let bay = span / halls as f64;
    for k in 0..halls {
        let cut = if k > 0 { rng.range(0.0, 0.3) * (back - c - d) } else { 0.0 };
        x.rect(a + k as f64 * bay, a + (k + 1) as f64 * bay, c + d, back - cut, "logi-box");
    }
    true
}

fn bays(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let tower = (0.24 * span.min(room)).clamp(4.0, 9.0);
    let n = ((span / rng.range(8.0, 12.0)).round() as usize).clamp(1, 5);
    let bay = span / n as f64;
    let d = room.min(70.0);
    let (t0, t1) = end(a, b, tower, rng.chance(0.5));
    x.rect(t0, t1, c, c + tower, "bay-tower");
    for k in 0..n {
        let cut = rng.range(0.0, 0.16) * d;
        x.rect(a + k as f64 * bay, a + (k + 1) as f64 * bay, c + tower, c + d.max(tower + 5.0).min(room) - cut, if rng.chance(0.4) { "bay-high" } else { "bay-low" });
    }
    true
}

fn crates(x: &mut Site, rng: &mut Rng) -> bool {
    let (a, b, c, e) = edges(x);
    let (span, room) = (b - a, e - c);
    let (w, l) = (2.5, 6.1);
    let mut any = false;
    // Two stacks along the sides, one across the back, the yard between them.
    let lines = (((room - w - 1.0) / (l + 0.5)).floor() as usize).clamp(1, 4);
    for side in [a, b - w] {
        for j in 0..lines {
            if rng.chance(0.78) {
                let t = c + j as f64 * (l + 0.5);
                any |= x.rect(side, side + w, t, (t + l).min(e), if rng.chance(0.45) { "crate-high" } else { "crate-low" });
            }
        }
    }
    if room >= l + w + 2.0 {
        let n = (((span + 0.4) / (l + 0.4)).floor() as usize).clamp(1, 4);
        let s = x.mid() - 0.5 * (n as f64 * l + (n as f64 - 1.0) * 0.4);
        for k in 0..n {
            any |= x.rect(s + k as f64 * (l + 0.4), s + k as f64 * (l + 0.4) + l, e - w, e, if rng.chance(0.45) { "crate-high" } else { "crate-low" });
        }
    }
    let free = span - 2.0 * w - 3.0;
    if free >= 4.0 {
        any |= x.bar(x.mid(), free.min(9.0), c, c + 5.0, "store-house");
    }
    any
}
