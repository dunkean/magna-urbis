//! Seats of government, each on the plan its people gave them: the palace with its slender tower, the cloth town's belfry rising from
//! a long hall, show gables over an arcade, the konak's jutting rooms, the walled court behind a great portal, the cabildo's galleries,
//! the capitol, the mansard with its corner pavilions, the slab over a low podium.
//!
//! One composer lays them all: a main hall along the street and what stands before, beside, over and behind it. Which of these a culture
//! has is its line in `SEATS`; how they are raised, and of what, is its override in `roles_seats.json`.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
use super::utility::{edges, laid};
use super::{Brief, Site};
use crate::rng::Rng;

/// What rises from the hall, and its width as a share of the frontage.
#[derive(Clone, Copy)]
enum Mark {
    None,
    /// A tower flush with the front at one end.
    Side(f64),
    /// A tower, a portal or a great room in the middle of the hall, standing a little before it.
    Mid(f64, &'static str),
}

struct Seat {
    /// Longest front and deepest hall.
    wide: f64,
    deep: f64,
    /// Depth of the arcade before the hall, 0 without.
    arcade: f64,
    mark: Mark,
    /// Pavilions at both ends, as a share of the front.
    ends: f64,
    /// Steep gables side by side on the street in place of one long roof.
    gables: usize,
    /// Columns before the middle, as a share of the front.
    portico: f64,
    /// Ranges round a court behind the hall.
    court: bool,
    /// Ward wings behind the hall, side by side and open at their ends, in place of that court.
    comb: bool,
}

const PLAIN: Seat = Seat { wide: 26.0, deep: 10.0, arcade: 0.0, mark: Mark::None, ends: 0.0, gables: 0, portico: 0.0, court: false, comb: false };

fn seat(culture: &str) -> Option<Seat> {
    use Mark::{Mid, Side};
    Some(match culture {
        "european-organic" => Seat { wide: 24.0, arcade: 3.0, mark: Mid(0.2, "seat-tower"), ..PLAIN },
        "bastide" => Seat { wide: 20.0, deep: 9.0, arcade: 3.6, mark: Side(0.22), ..PLAIN },
        "italian-comune" => Seat { wide: 30.0, deep: 11.0, arcade: 4.0, mark: Side(0.17), court: true, ..PLAIN },
        "venetian-lagoon" => Seat { wide: 34.0, deep: 10.0, arcade: 3.6, court: true, ..PLAIN },
        "hanseatic" => Seat { wide: 27.0, deep: 15.0, arcade: 3.4, gables: 3, ..PLAIN },
        "flemish-cloth-town" => Seat { wide: 42.0, deep: 12.0, mark: Mid(0.19, "seat-tower"), ends: 0.1, ..PLAIN },
        "rynek-town" => Seat { wide: 26.0, deep: 14.0, arcade: 3.0, mark: Side(0.24), ..PLAIN },
        "russian-kremlin" => Seat { wide: 26.0, deep: 12.0, mark: Side(0.26), portico: 0.2, ..PLAIN },
        "slavic-gord" | "barbarian" => Seat { wide: 24.0, deep: 9.0, mark: Side(0.26), portico: 0.22, ..PLAIN },
        "byzantine-greek" => Seat { wide: 30.0, deep: 11.0, arcade: 3.4, mark: Mid(0.34, "seat-dome"), ..PLAIN },
        "caucasian-highland" => Seat { wide: 20.0, deep: 9.0, mark: Side(0.28), ..PLAIN },
        "ottoman" => Seat { wide: 28.0, deep: 12.0, mark: Mid(0.26, "seat-room"), ends: 0.24, ..PLAIN },
        "persian" | "medina" | "al-andalus" | "oasis-caravan" | "levantine-tell" => Seat { wide: 34.0, deep: 8.0, mark: Mid(0.26, "seat-portal"), court: true, ..PLAIN },
        "mesopotamian" | "egyptian-planned" | "nubian-fortified" => Seat { wide: 32.0, deep: 8.0, mark: Mid(0.3, "seat-portal"), ends: 0.18, court: true, ..PLAIN },
        "swahili-stone-town" => Seat { wide: 24.0, deep: 8.0, arcade: 2.8, court: true, ..PLAIN },
        "indian-temple" | "rajput-fort" => Seat { wide: 32.0, deep: 9.0, arcade: 3.4, mark: Mid(0.2, "seat-portal"), ends: 0.16, court: true, ..PLAIN },
        "dravidian-temple" => Seat { wide: 28.0, deep: 9.0, arcade: 2.8, court: true, ..PLAIN },
        "newar" => Seat { wide: 26.0, deep: 8.0, mark: Side(0.28), court: true, ..PLAIN },
        "aztec" | "maya" => Seat { wide: 32.0, deep: 8.0, arcade: 3.2, court: true, ..PLAIN },
        "latin-american-grid" => Seat { wide: 40.0, deep: 9.0, arcade: 4.0, mark: Mid(0.13, "seat-tower"), court: true, ..PLAIN },
        "industrial-victorian" => Seat { wide: 44.0, deep: 15.0, mark: Mid(0.19, "seat-tower"), ends: 0.16, ..PLAIN },
        "haussmannian" => Seat { wide: 52.0, deep: 14.0, mark: Mid(0.22, "seat-pavilion"), ends: 0.15, court: true, ..PLAIN },
        "belle-epoque" => Seat { wide: 44.0, deep: 14.0, mark: Mid(0.24, "seat-dome"), ends: 0.16, ..PLAIN },
        "garden-city" => Seat { wide: 32.0, deep: 10.0, mark: Mid(0.15, "seat-tower"), ends: 0.2, ..PLAIN },
        "american-grid" => Seat { wide: 54.0, deep: 16.0, mark: Mid(0.3, "seat-dome"), portico: 0.26, ends: 0.16, ..PLAIN },
        "american-suburbia" => Seat { wide: 30.0, deep: 11.0, mark: Mid(0.17, "seat-tower"), portico: 0.3, ..PLAIN },
        "australian-suburban" => Seat { wide: 30.0, deep: 11.0, arcade: 3.2, mark: Mid(0.16, "seat-tower"), ..PLAIN },
        "art-deco-metropolis" => Seat { wide: 46.0, deep: 20.0, mark: Mid(0.4, "seat-tower"), ends: 0.14, ..PLAIN },
        "modernist-functionalist" => Seat { wide: 48.0, deep: 16.0, mark: Side(0.3), ..PLAIN },
        "soviet-socialist" => Seat { wide: 56.0, deep: 16.0, mark: Mid(0.2, "seat-tower"), ends: 0.16, portico: 0.3, ..PLAIN },
        "post-socialist-european" => Seat { wide: 40.0, deep: 14.0, mark: Side(0.22), portico: 0.3, ..PLAIN },
        "mediterranean-modern" => Seat { wide: 34.0, deep: 11.0, arcade: 3.8, mark: Side(0.16), ..PLAIN },
        "european-contemporary" => Seat { wide: 44.0, deep: 15.0, mark: Mid(0.3, "seat-atrium"), ..PLAIN },
        "eco-city" => Seat { wide: 44.0, deep: 13.0, arcade: 4.0, mark: Mid(0.26, "seat-atrium"), court: true, ..PLAIN },
        "japanese-contemporary" => Seat { wide: 44.0, deep: 15.0, mark: Side(0.3), arcade: 3.4, ..PLAIN },
        "global-high-rise" | "chinese-megacity" | "korean-high-rise" => Seat { wide: 56.0, deep: 22.0, mark: Mid(0.42, "seat-tower"), ends: 0.14, ..PLAIN },
        "gulf-contemporary" => Seat { wide: 50.0, deep: 14.0, arcade: 4.2, mark: Mid(0.28, "seat-dome"), ends: 0.14, court: true, ..PLAIN },
        "north-african-contemporary" | "middle-eastern-contemporary" => Seat { wide: 38.0, deep: 12.0, arcade: 3.8, mark: Side(0.15), court: true, ..PLAIN },
        "south-asian-metropolis" => Seat { wide: 50.0, deep: 13.0, arcade: 3.8, mark: Mid(0.24, "seat-dome"), ends: 0.14, court: true, ..PLAIN },
        "sub-saharan-african-metropolis" => Seat { wide: 36.0, deep: 12.0, arcade: 3.6, mark: Side(0.18), ..PLAIN },
        "southeast-asian-tropical" => Seat { wide: 36.0, deep: 12.0, arcade: 3.8, mark: Mid(0.3, "seat-room"), ..PLAIN },
        "cyberpunk" => Seat { wide: 46.0, deep: 22.0, arcade: 3.6, mark: Side(0.34), ends: 0.16, ..PLAIN },
        "corporate-arcology" => Seat { wide: 58.0, deep: 24.0, mark: Mid(0.46, "seat-tower"), ends: 0.12, court: true, ..PLAIN },
        "solarpunk" => Seat { wide: 40.0, deep: 13.0, arcade: 4.2, mark: Mid(0.34, "seat-dome"), court: true, ..PLAIN },
        "dieselpunk" => Seat { wide: 52.0, deep: 18.0, mark: Mid(0.26, "seat-tower"), ends: 0.18, portico: 0.4, ..PLAIN },
        "dystopian-brutalism" => Seat { wide: 60.0, deep: 22.0, mark: Mid(0.24, "seat-pavilion"), ends: 0.2, court: true, ..PLAIN },
        "atompunk-retrofuturist" => Seat { wide: 44.0, deep: 14.0, arcade: 4.4, mark: Mid(0.42, "seat-dome"), ..PLAIN },
        "post-apocalyptic-ruins" => Seat { wide: 24.0, deep: 9.0, mark: Side(0.24), court: true, ..PLAIN },
        "futuristic-space-colony" => Seat { wide: 42.0, deep: 12.0, mark: Mid(0.4, "seat-dome"), ends: 0.2, ..PLAIN },
        "informal-urban-expansion" | "latin-american-hillside" => Seat { wide: 20.0, deep: 9.0, arcade: 2.8, ..PLAIN },
        _ => return None,
    })
}

/// The other civil buildings of a town, in the manner of its seat and lower in rank.
#[derive(Clone, Copy)]
enum Civil {
    /// Guilds, exchanges, customs: a hall over its arcade.
    Trade,
    /// Courts of justice: the portal or the columns, no arcade.
    Law,
    /// Schools, hospitals, barracks: ranges round a court.
    Rooms,
    /// A library: one tall hall.
    Books,
    /// A modern hospital: wards behind the front.
    Wards,
}

/// What a station, a theatre or a market puts behind its front.
#[derive(Clone, Copy)]
enum Behind {
    Trains,
    Stage,
    Stalls,
    Floors,
}

fn behind(q: &Brief) -> Option<Behind> {
    Some(if q.is("civic.station") {
        Behind::Trains
    } else if q.is("civic.theatre") {
        Behind::Stage
    } else if q.is("commerce.market.hall") {
        Behind::Stalls
    } else if q.is("commerce.department-store") {
        Behind::Floors
    } else {
        return None;
    })
}

fn civil(q: &Brief, modern: bool) -> Option<Civil> {
    if q.is("civic.guildhall") { return Some(Civil::Trade); }
    if q.family == "indic" && q.any(&["civic.hospital", "civic.hospice"]) { return Some(Civil::Rooms); }
    // The grid city of America keeps the temple fronts of `modern.rs`.
    if q.culture == "american-grid" { return None; }
    if modern && q.any(&["civic.hospital", "civic.clinic"]) { return Some(Civil::Wards); }
    if q.any(&["commerce.exchange", "commerce.bank", "civic.customs"]) { return Some(Civil::Trade); }
    if q.is("civic.courthouse") { return Some(Civil::Law); }
    if q.any(&["civic.university", "civic.academy", "civic.school", "civic.hospital", "civic.hospice", "civic.maristan", "civic.calmecac", "defence.barracks", "defence.arsenal"]) { return Some(Civil::Rooms); }
    (q.is("civic.library") && q.culture != "roman-core").then_some(Civil::Books)
}

impl Civil {
    fn of(self, s: Seat, rng: &mut Rng) -> Seat {
        let portal = matches!(s.mark, Mark::Mid(_, "seat-portal"));
        match self {
            Civil::Trade => Seat { mark: Mark::None, wide: 0.7 * s.wide, portico: 0.0, court: s.court && rng.chance(0.5), ..s },
            Civil::Law => Seat { mark: if portal { s.mark } else { Mark::None }, wide: 0.74 * s.wide, arcade: 0.0, portico: if portal { 0.0 } else { 0.3 }, gables: 0, court: false, ..s },
            Civil::Rooms => Seat { mark: if portal { s.mark } else { Mark::None }, wide: 1.1 * s.wide, deep: 0.8 * s.deep, arcade: if rng.chance(0.3) { s.arcade } else { 0.0 }, portico: 0.0, gables: 0, ends: if rng.chance(0.4) { s.ends.max(0.16) } else { 0.0 }, court: true, comb: false },
            Civil::Wards => Seat { mark: Mark::None, wide: 1.1 * s.wide, deep: 0.8 * s.deep, arcade: 0.0, portico: if rng.chance(0.5) { 0.2 } else { 0.0 }, gables: 0, ends: 0.0, court: false, comb: true },
            Civil::Books => Seat { mark: Mark::None, wide: 0.6 * s.wide, ends: 0.0, gables: 0, court: false, ..s },
        }
    }
}

impl Seat {
    /// This town's own: a front longer or shorter, its tower nearer or wider, its ends and its court there or not.
    fn drawn(self, rng: &mut Rng) -> Seat {
        let wide = self.wide * rng.range(0.74, 1.14);
        let mark = match self.mark {
            Mark::Side(k) => Mark::Side(k * rng.range(0.85, 1.25)),
            Mark::Mid(k, label) => Mark::Mid(k * rng.range(0.82, 1.2), label),
            Mark::None => Mark::None,
        };
        Seat {
            wide,
            deep: self.deep * rng.range(0.86, 1.14),
            arcade: if self.arcade > 0.0 && rng.chance(0.14) { 0.0 } else { self.arcade * rng.range(0.9, 1.12) },
            mark,
            ends: if self.ends > 0.0 && rng.chance(0.2) { 0.0 } else { self.ends * rng.range(0.85, 1.2) },
            gables: if self.gables > 0 { (self.gables as i32 + rng.int(0, 2) as i32 - 1).max(2) as usize } else { 0 },
            portico: self.portico * rng.range(0.85, 1.2),
            court: !self.comb && if self.court { rng.chance(0.82) } else { rng.chance(0.16) },
            comb: self.comb,
        }
    }
}

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    let first = q.any(&["civic.townhall", "civic.hall", "civic.council-house"]);
    let modern = !crate::urban::forms::kit::traits(q.culture).era.is_empty();
    let second = civil(q, modern);
    let third = if modern && q.culture != "american-grid" { behind(q) } else { None };
    if !first && second.is_none() && third.is_none() {
        return false;
    }
    if matches!(q.culture, "celtic-oppidum" | "mississippian") {
        return laid(x, |x| roundhouse(x));
    }
    let Some(mut s) = seat(q.culture) else { return false };
    if let Some(civil) = second {
        s = civil.of(s, rng);
    }
    s = s.drawn(rng);
    if let Some(what) = third {
        // The front is the people's own; a market has no tower over it.
        let mark = if matches!(what, Behind::Trains) { s.mark } else { Mark::None };
        s = Seat { mark, court: false, gables: 0, deep: s.deep.min(13.0), ..s };
        return laid(x, |x| fronted(x, &s, what, rng));
    }
    laid(x, |x| compose(x, &s, rng).is_some())
}

/// A great hall behind the front of a seat.
fn fronted(x: &mut Site, s: &Seat, what: Behind, rng: &mut Rng) -> bool {
    let (all, depth) = (x.t1, x.depth());
    if depth < 22.0 {
        return false;
    }
    x.t1 = x.ta + (0.36 * depth).clamp(12.0, 22.0);
    let front = compose(x, s, rng);
    x.t1 = all;
    let Some([a, b, c]) = front else { return false };
    let (w, m, e) = (b - a, 0.5 * (a + b), all - 0.4);
    match what {
        Behind::Trains => {
            let bays = ((w / rng.range(13.0, 24.0)).round() as usize).clamp(1, 4);
            let bay = w / bays as f64;
            for k in 0..bays {
                x.rect(a + k as f64 * bay, a + (k + 1) as f64 * bay, c, e.min(c + 140.0), "train-shed");
            }
        }
        Behind::Stage => {
            let stage = (0.3 * (e - c)).clamp(4.0, 12.0);
            let w = w.min(34.0);
            let back = e.min(c + 46.0);
            x.bar(m, rng.range(0.8, 1.0) * w, c, back - stage, "auditorium");
            x.bar(m, rng.range(0.6, 0.9) * w, back - stage, back, "fly-tower");
        }
        Behind::Stalls => {
            let back = e.min(c + 70.0);
            let nave = (rng.range(0.42, 0.6) * w).max(6.0).min(w);
            let aisle = 0.5 * (w - nave);
            x.bar(m, nave, c, back, "market-nave");
            if aisle >= 2.0 {
                x.rect(a, a + aisle, c, back, "market-aisle");
                x.rect(b - aisle, b, c, back, "market-aisle");
            }
        }
        Behind::Floors => {
            let back = e.min(c + 50.0);
            let well = w >= 26.0 && back - c >= 20.0;
            if well {
                let r = (0.28 * w).clamp(7.0, 12.0);
                x.rect(a, b, c, c + 0.5 * r, "store-block");
                x.rect(a, a + r, c + 0.5 * r, back - r, "store-block");
                x.rect(b - r, b, c + 0.5 * r, back - r, "store-block");
                x.rect(a + r, b - r, c + 0.5 * r, back - r, "store-atrium");
                x.rect(a, b, back - r, back, "store-block");
            } else {
                x.rect(a, b, c, back, "store-block");
            }
        }
    }
    true
}

/// The great house of a people of round houses, its ring of posts under one cone.
fn roundhouse(x: &mut Site) -> bool {
    let (_, _, c, e) = edges(x);
    let r = 0.5 * (x.width().min(x.depth()) * 0.8).clamp(8.0, 18.0);
    x.disk(x.mid(), 0.5 * (c + e), r, "seat-round")
}

/// Lays the front and its court; gives the two ends of the front and the back of its hall.
fn compose(x: &mut Site, s: &Seat, rng: &mut Rng) -> Option<[f64; 3]> {
    let (w, d, m) = (x.width() - 0.8, x.depth() - 0.8, x.mid());
    let wide = w.min(s.wide);
    if wide < 9.0 || d < 9.0 {
        return None;
    }
    let (mut a, mut b) = (m - 0.5 * wide, m + 0.5 * wide);
    // A portico, a middle or a tower may stand this far before the hall.
    let fore: f64 = match s.mark {
        Mark::Mid(..) => 1.2,
        _ => 0.0,
    } + if s.portico > 0.0 { 3.4 } else { 0.0 };
    let arcade = if d >= 14.0 { s.arcade } else { 0.0 };
    let c = x.ta + 0.4 + (0.06 * d).min(4.0);
    let front = c + fore.max(arcade);
    let back = x.t1 - 0.4;
    let deep = s.deep.min((back - front) * if s.court { 0.5 } else { 0.9 });
    if deep < 5.0 {
        return None;
    }
    if let Mark::Side(k) = s.mark {
        let t = (k * wide).clamp(3.2, 15.0).min(deep + arcade);
        let left = rng.chance(0.5);
        let (p, q) = if left { (a, a + t) } else { (b - t, b) };
        x.rect(p, q, front - arcade, front - arcade + t, "seat-tower");
        if left { a += t } else { b -= t }
    }
    // The ends step a little forward of the hall between them.
    let end = s.ends * wide;
    if end >= 3.0 {
        let out = front - if arcade > 0.0 { arcade } else { 1.0_f64.min(front - c) };
        x.rect(a, a + end, out, front + deep, "seat-end");
        x.rect(b - end, b, out, front + deep, "seat-end");
        a += end;
        b -= end;
    }
    let inner = |x: &mut Site, p: f64, q: f64| {
        x.rect(p, q, front, front + deep, "seat-hall");
        if arcade > 0.0 {
            x.rect(p, q, front - arcade, front, "seat-arcade");
        }
    };
    let mid = 0.5 * (a + b);
    match s.mark {
        Mark::Mid(k, label) => {
            let t = (k * wide).clamp(3.6, 22.0).min(b - a - 5.0);
            if t >= 3.2 {
                let out = front - 1.2_f64.max(arcade + 0.4).min(front - c);
                // A tower is square and the hall closes behind it; a dome, a portal or a great room goes through.
                let through = label != "seat-tower" || deep - t < 2.0;
                let rear = if through { front + deep } else { out + t };
                x.bar(mid, t, out, rear, label);
                if !through {
                    x.bar(mid, t, rear, front + deep, "seat-hall");
                }
                inner(x, a, mid - 0.5 * t);
                inner(x, mid + 0.5 * t, b);
                if s.portico > 0.0 {
                    x.bar(mid, (s.portico * wide).min(b - a), out - 3.0, out, "seat-portico");
                }
            } else {
                inner(x, a, b);
            }
        }
        _ if s.gables > 0 && (b - a) / s.gables as f64 >= 4.5 => {
            let t = (b - a) / s.gables as f64;
            for i in 0..s.gables {
                x.rect(a + i as f64 * t, a + (i + 1) as f64 * t, front, front + deep, "seat-gable");
            }
            if arcade > 0.0 {
                x.rect(a, b, front - arcade, front, "seat-arcade");
            }
        }
        _ => {
            inner(x, a, b);
            if s.portico > 0.0 {
                x.bar(mid, (s.portico * wide).max(3.2), front - arcade - 3.0, front - arcade, "seat-portico");
            }
        }
    }
    if s.court {
        let (a, b) = (m - 0.5 * wide, m + 0.5 * wide);
        let wing = (0.17 * wide).clamp(3.6, 7.0);
        let (top, end) = (front + deep, back.min(front + deep + 0.8 * wide));
        if end - top >= wing + 5.0 && b - a >= 2.0 * wing + 5.0 {
            x.rect(a, a + wing, top, end - wing, "seat-wing");
            x.rect(b - wing, b, top, end - wing, "seat-wing");
            x.rect(a, b, end - wing, end, "seat-wing");
        }
    }
    let ends = [m - 0.5 * wide, m + 0.5 * wide, front + deep];
    if s.comb {
        let wing = (0.2 * wide).clamp(5.0, 8.5);
        let n = (((wide + 6.0) / (wing + 6.0)).floor() as usize).clamp(1, 5);
        let length = (back - ends[2]).min(34.0);
        if length >= 5.0 {
            for k in 0..n {
                let s = if n == 1 { m - 0.5 * wing } else { ends[0] + (wide - wing) * k as f64 / (n as f64 - 1.0) };
                x.rect(s, s + wing, ends[2], ends[2] + length, "seat-wing");
            }
        }
    }
    Some(ends)
}

#[cfg(test)]
pub(super) const CULTURES: &[&str] = &[
    "al-andalus", "american-grid", "american-suburbia", "art-deco-metropolis", "australian-suburban", "aztec",
    "barbarian", "bastide", "belle-epoque", "byzantine-greek", "caucasian-highland", "celtic-oppidum",
    "chinese-megacity", "dravidian-temple", "eco-city", "egyptian-planned", "european-contemporary", "european-organic",
    "flemish-cloth-town", "garden-city", "global-high-rise", "gulf-contemporary", "hanseatic", "haussmannian",
    "indian-temple", "industrial-victorian", "informal-urban-expansion", "italian-comune", "japanese-contemporary", "korean-high-rise",
    "latin-american-grid", "latin-american-hillside", "levantine-tell", "maya", "medina", "mediterranean-modern",
    "mesopotamian", "middle-eastern-contemporary", "mississippian", "modernist-functionalist", "newar", "north-african-contemporary",
    "nubian-fortified", "oasis-caravan", "ottoman", "persian", "post-socialist-european", "rajput-fort",
    "russian-kremlin", "rynek-town", "slavic-gord", "south-asian-metropolis", "southeast-asian-tropical", "soviet-socialist",
    "sub-saharan-african-metropolis", "swahili-stone-town", "venetian-lagoon",
];
