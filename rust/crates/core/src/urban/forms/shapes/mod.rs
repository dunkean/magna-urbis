//! Homes that are no box under a roof: an earth bank, a house on piles, rooms
//! round a trunk. A lot only gives such a home its ground, four corners; the
//! massing draws on that ground, once and from the lot's seed, the plan every
//! view reads: the outline of the map, the solid of the 3D view
//! (`web/src/render/shapes/`, one module for each kind) and the floor plan.
//! The tissue names the shape by its typology (`arch.typology`).
use crate::urban::Point;
use serde_json::Value;

mod bank;
mod curve;
mod cyclopean;
mod earthen;
pub(in crate::urban) mod eastern;
mod grove;
mod hearth;
mod hewn;
mod modern;
mod piles;
mod pods;
mod rough;
mod round;
mod steep;
mod veranda;

/// The ground a home of some shape asks of its lot (m).
#[derive(Clone, Copy, Debug)]
pub(in crate::urban) struct Ground {
    /// Long side, and depth across it.
    pub long: [f64; 2],
    pub deep: [f64; 2],
    /// Garden left between the street and the home.
    pub garden: [f64; 2],
    /// A street of walls: the home takes all the front its lot has.
    pub fill: bool,
}

/// What massing is given to draw a home: its ground, the side of it on the street, and who lives there.
pub(in crate::urban) struct Site<'a> {
    /// Four corners, counter-clockwise, the first two on the street.
    pub ground: [Point; 4],
    pub seed: &'a str,
    pub wealth: f64,
    /// Inhabitants' size against a human.
    pub body: f64,
    /// Most storeys a settlement of this size builds.
    pub storeys: u32,
}

/// One mass of a home as the map reads it (m).
pub(in crate::urban) struct Mass {
    pub outline: Vec<Point>,
    /// Its ridge.
    pub spine: Vec<Point>,
    /// Eaves over the ground, and what its roof rises over them.
    pub eave: f64,
    pub rise: f64,
    pub roof: &'static str,
    pub cover: &'static str,
}

/// A home as drawn: its masses for the map, the first its main one, and the plan its solid is built from.
pub(in crate::urban) struct Home {
    pub masses: Vec<Mass>,
    pub wall: &'static str,
    pub plan: Value,
}

/// Homes of one round room, a tent or a hut, and long ones that hold several families under one roof.
pub(in crate::urban) const HUTS: &[&str] = &["umuzi", "dhaka-enclosure", "tukul", "rath-house", "snow-house", "wuurn", "chum", "tipi", "ger-camp", "ordu-ger"];
pub(in crate::urban) const CLAN_HALLS: &[&str] = &["bark-longhouse", "oga-guasu", "haida-house"];

/// Every typology drawn here.
pub(in crate::urban) const SHAPED: [&str; 64] = [
    "phteah", "ein", "omah", "kancha", "agbo-ile",
    "umuzi", "dhaka-enclosure", "tukul", "rath-house", "snow-house", "wuurn", "chum", "tipi", "ger-camp", "ordu-ger", "wharepuni", "haida-house", "bark-longhouse", "oga-guasu", "bowed-longhouse", "sudano-sahelian-house", "soro-compound", "ksar-house", "pueblo-room", "shibam-tower", "zimsha", "khangpa", "gnome-tallhouse", "mage-quarter-house", "smial", "giant-hall", "pile-house", "tree-house", "dwarf-hall", "duergar-works", "drow-house", "war-hall", "burrow", "crannog", "sea-hive", "fungal-house", "megatower", "walled-city", "stacked-units", "deck-slab", "ministry", "stepped-row",
    "works-city", "works-house", "broken-block", "salvage-yard", "timber-terraces", "sun-row", "earthship", "terrace-mountain", "module-heap", "staff-row", "motel", "space-age-house", "module-chain", "pod-cluster", "bubble-house", "bubble-hill", "swell-house",
];

/// What a people with a house of its own raises as a greater one of the same hands: where it governs, teaches, heals and lodges.
const PUBLIC: &[&str] = &[
    "civic.townhall", "civic.hall", "civic.guildhall", "civic.council-house", "civic.longhall", "civic.khan-tent", "civic.hospital", "civic.hospice", "civic.infirmary", "civic.healer", "civic.clinic",
    "civic.school", "civic.library", "civic.academy", "civic.palace", "elite.palace", "elite.manor", "elite.villa", "commerce.inn", "commerce.tavern", "commerce.exchange", "commerce.hotel", "commerce.bank",
];

/// The shape a public building takes among homes of `typology`, None where it has a form of its own.
pub(in crate::urban) fn public(typology: &str, role: &str) -> Option<&'static str> {
    if !PUBLIC.iter().any(|p| role == *p || role.strip_prefix(p).is_some_and(|rest| rest.starts_with('.'))) { return None; }
    // A town of many kinds of homes governs from the grandest of them.
    let grand = match typology {
        "megatower" | "walled-city" | "stacked-units" => "megatower",
        "works-city" | "works-house" => "works-city",
        "ministry" | "deck-slab" | "stepped-row" => "ministry",
        "broken-block" | "salvage-yard" => "broken-block",
        "timber-terraces" | "sun-row" | "earthship" => "timber-terraces",
        "terrace-mountain" | "module-heap" | "staff-row" => "terrace-mountain",
        "module-chain" | "pod-cluster" => "pod-cluster",
        "bubble-house" | "swell-house" => "swell-house",
        "motel" | "space-age-house" => "space-age-house",
        "ger-camp" | "ordu-ger" => "ordu-ger",
        // The royal enclosures of these peoples have a plan of their own.
        "sudano-sahelian-house" | "dhaka-enclosure" | "soro-compound" | "umuzi" | "tukul" if role.ends_with(".palace") => return None,
        other => SHAPED.iter().copied().find(|t| *t == other)?,
    };
    Some(grand)
}

/// The ground the shape of this typology asks for, None for an ordinary one.
pub(in crate::urban) fn ground(typology: &str) -> Option<Ground> {
    match typology {
        "smial" => Some(bank::GROUND),
        "war-hall" => Some(rough::GROUND),
        "giant-hall" => Some(cyclopean::GROUND),
        "pile-house" => Some(piles::GROUND),
        "tree-house" => Some(grove::GROUND),
        "dwarf-hall" => Some(hewn::DWARF),
        "duergar-works" => Some(hewn::DUERGAR),
        "drow-house" => Some(hewn::DROW),
        "burrow" | "crannog" | "sea-hive" | "fungal-house" => Some(round::GROUND),
        _ => pods::ground(typology).or_else(|| steep::ground(typology)).or_else(|| earthen::ground(typology)).or_else(|| hearth::ground(typology)).or_else(|| veranda::ground(typology)).or_else(|| modern::ground(typology)),
    }
}

pub(in crate::urban) fn draw(typology: &str, site: &Site) -> Option<Home> {
    match typology {
        "smial" => bank::draw(site),
        "war-hall" => rough::draw(site),
        "giant-hall" => cyclopean::draw(site),
        "pile-house" => piles::draw(site),
        "tree-house" => grove::draw(site),
        "dwarf-hall" => hewn::dwarf(site),
        "duergar-works" => hewn::duergar(site),
        "drow-house" => hewn::drow(site),
        "burrow" | "crannog" | "sea-hive" | "fungal-house" => round::draw(typology, site),
        "gnome-tallhouse" | "mage-quarter-house" => steep::draw(typology, site),
        _ => pods::draw(typology, site).or_else(|| earthen::draw(typology, site)).or_else(|| hearth::draw(typology, site)).or_else(|| veranda::draw(typology, site)).or_else(|| modern::draw(typology, site)),
    }
}

/// The ground seen from its middle: x along the street, y away from it.
struct Frame {
    centre: Point,
    u: Point,
    /// Along the street, and behind it.
    size: [f64; 2],
}

impl Frame {
    fn of(site: &Site) -> Frame {
        let [a, b, c, d] = site.ground;
        let long = |p: Point, q: Point| (q.x - p.x).hypot(q.y - p.y);
        let (w, t) = (long(a, b).min(long(d, c)), long(b, c).min(long(a, d)));
        let l = long(a, b).max(1e-9);
        Frame { centre: Point { x: (a.x + b.x + c.x + d.x) / 4.0, y: (a.y + b.y + c.y + d.y) / 4.0 }, u: Point { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, size: [w, t] }
    }
    fn at(&self, x: f64, y: f64) -> Point {
        Point { x: self.centre.x + self.u.x * x - self.u.y * y, y: self.centre.y + self.u.y * x + self.u.x * y }
    }
    fn angle(&self) -> f64 {
        self.u.y.atan2(self.u.x)
    }
    /// Its place, for the page: middle, and turn of x from the map's.
    fn place(&self) -> Value {
        serde_json::json!([cm(self.centre.x), cm(self.centre.y), (self.angle() * 1e4).round() / 1e4])
    }
    fn rect(&self, x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Point> {
        vec![self.at(x0, y0), self.at(x1, y0), self.at(x1, y1), self.at(x0, y1)]
    }
    /// A ridge through the middle, along the street.
    fn line(&self, half: f64) -> Vec<Point> {
        vec![self.at(-half, 0.0), self.at(half, 0.0)]
    }
}

/// Measures leave at the centimetre.
fn cm(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [&str; 64] = SHAPED;

    /// Every shape draws itself on the grounds it asks for, from its least to its largest, and stays on them.
    #[test]
    fn a_shape_stands_on_the_ground_it_asks_for() {
        for typology in ALL {
            let g = ground(typology).unwrap_or_else(|| panic!("{typology} asks for no ground"));
            let body = match typology { "giant-hall" => 3.0, "smial" => 0.65, "burrow" => 0.75, "gnome-tallhouse" => 0.6, _ => 1.0 };
            // Leaves hang over the neighbours.
            let past = if typology == "tree-house" { 5.0 } else { 1.5 };
            let (mut drawn, mut asked) = (0, 0);
            for k in 0..36_u32 {
                let t = f64::from(k % 6) / 5.0;
                let (w, d) = (g.long[0] + (g.long[1] - g.long[0]) * t, g.deep[0] + (g.deep[1] - g.deep[0]) * f64::from(k / 6) / 5.0);
                let p = |x, y| Point { x, y };
                let site = Site { ground: [p(0.0, 0.0), p(w, 0.0), p(w, d), p(0.0, d)], seed: &format!("{typology}-{k}"), wealth: f64::from(k % 5) / 4.0, body, storeys: 3 + k % 12 };
                asked += 1;
                let Some(home) = draw(typology, &site) else { continue };
                drawn += 1;
                assert!(!home.masses.is_empty() && home.plan["kind"].is_string(), "{typology} {k}");
                for m in &home.masses {
                    assert!(m.eave.is_finite() && m.eave > 0.0 && m.rise.is_finite() && m.outline.len() > 2, "{typology} {k}");
                    for q in &m.outline {
                        assert!(q.x > -past && q.x < w + past && q.y > -past && q.y < d + past, "{typology} {k}: {q:?} out of {w:.1} x {d:.1}");
                    }
                }
            }
            assert!(drawn * 10 >= asked * 7, "{typology}: {drawn} of {asked} grounds");
        }
    }
}
