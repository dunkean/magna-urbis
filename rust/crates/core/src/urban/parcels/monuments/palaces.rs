//! Palaces, each on the plan its people gave them: ranges round one court or two behind a gate, and the hall where the ruler
//! receives, across the first of them. What closes the street, what stands at the corners and before the great hall is the
//! culture's line in `palace`; how it is raised, and of what, is its override in `roles_seats.json`.
//!
//! See `mod.rs` for the contract: lay labelled, non-overlapping parts on the site and return true for a role this family builds.
use super::utility::laid;
use super::{Brief, Site};
use crate::rng::Rng;

/// What the palace shows to the street.
#[derive(Clone, Copy, PartialEq)]
enum Gate {
    /// A range pierced by a great portal.
    Portal,
    /// The portal between two towers.
    Towers,
    /// A low wall before an open court of honour.
    Wall,
}
#[derive(Clone, Copy)]
struct Palace {
    wide: f64,
    long: f64,
    /// Depth of the great hall.
    deep: f64,
    gate: Gate,
    /// Its middle: a dome, a taller room, a pavilion; `seat-hall` where the hall is one.
    heart: &'static str,
    /// What stands before the great hall: an arcade all along, or columns before its middle.
    porch: Option<&'static str>,
    /// Arcades along the sides of the first court.
    galleries: bool,
    /// Towers or pavilions at the corners.
    corners: bool,
    /// A private court behind the great hall.
    inner: bool,
    /// A kiosk in the middle of the inner court.
    kiosk: bool,
}
const COURTS: Palace = Palace { wide: 52.0, long: 78.0, deep: 11.0, gate: Gate::Portal, heart: "seat-hall", porch: None, galleries: false, corners: false, inner: true, kiosk: false };

fn palace(culture: &str) -> Option<Palace> {
    let arcade = Some("seat-arcade");
    let portico = Some("seat-portico");
    Some(match culture {
        // Europe: the court of honour, its wings, the great range at the back.
        "european-organic" | "bastide" => Palace { wide: 46.0, long: 44.0, gate: Gate::Wall, heart: "seat-tower", corners: true, inner: false, ..COURTS },
        "hanseatic" | "flemish-cloth-town" | "rynek-town" => Palace { wide: 40.0, long: 42.0, galleries: true, inner: false, corners: culture == "flemish-cloth-town", ..COURTS },
        "italian-comune" | "venetian-lagoon" => Palace { wide: 40.0, long: 44.0, deep: 12.0, galleries: true, inner: false, ..COURTS },
        "byzantine-greek" => Palace { wide: 48.0, heart: "seat-dome", porch: arcade, galleries: true, ..COURTS },
        "russian-kremlin" | "slavic-gord" => Palace { wide: 46.0, long: 48.0, gate: Gate::Wall, porch: portico, corners: true, inner: false, ..COURTS },
        "caucasian-highland" => Palace { wide: 36.0, long: 48.0, porch: arcade, corners: true, inner: false, ..COURTS },
        // The Islamic lands: an audience court, the throne room, then the house of the family.
        "medina" | "oasis-caravan" | "swahili-stone-town" => Palace { heart: "seat-dome", porch: arcade, galleries: true, kiosk: culture == "medina", ..COURTS },
        "al-andalus" => Palace { wide: 44.0, heart: "seat-tower", porch: arcade, kiosk: true, ..COURTS },
        "persian" => Palace { heart: "seat-dome", porch: portico, galleries: true, kiosk: true, ..COURTS },
        "ottoman" => Palace { wide: 56.0, gate: Gate::Towers, heart: "seat-dome", porch: arcade, galleries: true, kiosk: true, ..COURTS },
        "levantine-tell" | "mesopotamian" | "indus-planned" => Palace { gate: Gate::Towers, corners: culture == "mesopotamian", ..COURTS },
        "sahel" | "hausa-kano" => Palace { wide: 50.0, corners: true, heart: "seat-room", ..COURTS },
        "egyptian-planned" | "nubian-fortified" => Palace { wide: 48.0, gate: Gate::Towers, porch: arcade, galleries: true, ..COURTS },
        // India: the hall of public audience open on the court, the towers of the women's court behind.
        "rajput-fort" | "indian-temple" => Palace { wide: 54.0, porch: arcade, heart: "seat-portal", corners: true, galleries: culture == "indian-temple", kiosk: true, ..COURTS },
        "dravidian-temple" => Palace { wide: 48.0, heart: "seat-room", porch: arcade, galleries: true, ..COURTS },
        "newar" => Palace { wide: 44.0, long: 56.0, heart: "seat-tower", ..COURTS },
        "aztec" | "maya" => Palace { wide: 52.0, long: 64.0, porch: arcade, galleries: true, heart: "seat-room", ..COURTS },
        "ethiopian-highland" => Palace { wide: 34.0, long: 42.0, gate: Gate::Wall, heart: "seat-tower", corners: true, inner: false, ..COURTS },
        _ => return None,
    })
}

pub(super) fn build(x: &mut Site, q: &Brief, rng: &mut Rng) -> bool {
    if !q.any(&["elite.palace", "civic.palace"]) {
        return false;
    }
    let Some(p) = palace(q.culture) else { return false };
    laid(x, |x| compose(x, &p, rng))
}

fn compose(x: &mut Site, p: &Palace, rng: &mut Rng) -> bool {
    let (w, m) = (x.width() - 0.8, x.mid());
    let wide = w.min(p.wide);
    let c = x.ta + 0.4;
    let e = (x.t1 - 0.4).min(c + p.long);
    if wide < 20.0 || e - c < 22.0 {
        return false;
    }
    let (a, b) = (m - 0.5 * wide, m + 0.5 * wide);
    let range = (rng.range(0.12, 0.165) * wide).clamp(3.8, 7.5);
    let corner = if p.corners { (range + 0.8).max(0.13 * wide).min(9.0) } else { 0.0 };
    let edge = if p.corners { corner } else { range };
    // ---- the street
    let gate = (0.17 * wide).clamp(4.0, 9.0);
    let (left, right) = if p.corners { (a + corner, b - corner) } else { (a, b) };
    match p.gate {
        Gate::Wall => {
            x.rect(left, m - 0.5 * gate, c, c + 1.2, "seat-wall");
            x.rect(m + 0.5 * gate, right, c, c + 1.2, "seat-wall");
        }
        gates => {
            let tower = if gates == Gate::Towers { (0.1 * wide).clamp(3.2, 5.5) } else { 0.0 };
            x.bar(m, gate, c, c + range, "seat-portal");
            for s in [-1.0, 1.0] {
                let near = m + s * 0.5 * gate;
                let far = near + s * tower;
                // A tower takes the sliver a range would be.
                let far = if tower > 0.0 && ((if s < 0.0 { left } else { right }) - far).abs() < 3.2 { if s < 0.0 { left } else { right } } else { far };
                if tower > 0.0 {
                    x.rect(near.min(far), near.max(far), c, c + tower.max(range), "seat-end");
                }
                x.rect(if s < 0.0 { left } else { far }, if s < 0.0 { far } else { right }, c, c + range, "seat-wing");
            }
        }
    }
    let front = c + match p.gate { Gate::Wall => if p.corners { corner } else { 1.2 }, Gate::Towers => range.max((0.1 * wide).clamp(3.2, 5.5)), Gate::Portal => range };
    // ---- the ranges down both sides, from corner to corner
    let top = if p.corners { c + corner } else { front.min(c + range) };
    let foot = e - edge;
    if p.corners {
        for (s, t) in [(a, c), (b - corner, c), (a, e - corner), (b - corner, e - corner)] {
            x.rect(s, s + corner, t, t + corner, "seat-corner");
        }
    }
    let (i0, i1) = (a + range, b - range);
    x.rect(a, i0, top, foot, "seat-wing");
    x.rect(i1, b, top, foot, "seat-wing");
    // ---- the great hall, across the courts or closing the only one
    let inner = p.inner && e - c >= 46.0 && rng.chance(0.85);
    let deep = p.deep.min(0.24 * (e - c)).max(5.0);
    let (h0, h1) = if inner { let h = c + 0.5 * (e - c); (h - 0.5 * deep, h + 0.5 * deep) } else { (e - deep, e) };
    // Without an inner court the hall fills the back between the corners.
    let (l0, l1) = if inner { (i0, i1) } else if p.corners { (a + corner, b - corner) } else { (i0, i1) };
    if !inner && !p.corners {
        x.rect(a, i0, foot, e, "seat-wing");
        x.rect(i1, b, foot, e, "seat-wing");
    }
    let (mut k0, mut k1) = (l0, l1);
    // Corners may stand deeper than the hall: its ends stop at the ranges then.
    if !inner && p.corners && deep > corner {
        k0 = l0.max(i0);
        k1 = l1.min(i1);
    }
    let heart = if p.heart == "seat-hall" { 0.0 } else { (rng.range(0.19, 0.29) * (k1 - k0)).clamp(4.2, 13.0).min(if p.heart == "seat-tower" { deep } else { 1.3 * deep }) };
    if heart > 0.0 {
        x.rect(k0, m - 0.5 * heart, h0, h1, "seat-hall");
        x.rect(m + 0.5 * heart, k1, h0, h1, "seat-hall");
        x.bar(m, heart, h0, h1, p.heart);
    } else {
        x.rect(k0, k1, h0, h1, "seat-hall");
    }
    let mut room = h0;
    if let Some(porch) = p.porch {
        if h0 - front > 9.0 {
            if porch == "seat-arcade" {
                x.rect(l0, l1, h0 - 3.2, h0, porch);
                room = h0 - 3.2;
            } else {
                x.bar(m, 0.45 * (i1 - i0), h0 - 4.0, h0, porch);
                room = h0 - 4.0;
            }
        }
    }
    if p.galleries && i1 - i0 > 13.0 && room - front > 7.0 {
        // Between the corners, front and back.
        let (from, to) = if p.corners { (front.max(c + corner), room.min(foot)) } else { (front, room) };
        x.rect(i0, i0 + 2.8, from, to, "seat-arcade");
        x.rect(i1 - 2.8, i1, from, to, "seat-arcade");
    }
    // ---- the court of the house
    if inner {
        x.rect(if p.corners { a + corner } else { a }, if p.corners { b - corner } else { b }, foot.max(e - range), e, "seat-wing");
        if p.kiosk && i1 - i0 > 15.0 && foot - h1 > 13.0 {
            let k = (0.2 * (i1 - i0)).clamp(3.6, 6.0);
            x.bar(m, k, 0.5 * (h1 + foot) - 0.5 * k, 0.5 * (h1 + foot) + 0.5 * k, "seat-kiosk");
        }
    }
    true
}

#[cfg(test)]
pub(super) const CULTURES: &[&str] = &[
    "european-organic", "bastide", "hanseatic", "flemish-cloth-town", "rynek-town", "italian-comune", "venetian-lagoon", "byzantine-greek", "russian-kremlin", "slavic-gord", "caucasian-highland", "medina", "oasis-caravan",
    "swahili-stone-town", "al-andalus", "persian", "ottoman", "levantine-tell", "mesopotamian", "indus-planned", "sahel", "hausa-kano", "egyptian-planned", "nubian-fortified", "rajput-fort", "indian-temple", "dravidian-temple",
    "newar", "aztec", "maya", "ethiopian-highland",
];
