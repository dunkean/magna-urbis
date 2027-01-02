//! Buildings of the modern and future towns: masses laid beside and over each other, every wall told storey by storey
//! with one letter. Drawn by `web/src/render/shapes/modernBlock.ts`; the letters are those of `modernCells.ts`:
//! x wall, w window, n small window, b balcony, k street in the air, i slit, g glass, f frame with its infill, s boards
//! against the sun, t terrace door, p shop, c caged balcony, d home on the ground, r hole; and mixtures: K Kowloon, R ruin, Q squat, B some balconies, e and E one door, X a door to each stair.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::{rng::Rng, urban::Point};
use serde_json::{Value, json};

#[path = "modern_homes.rs"]
mod homes;
#[path = "modern_towers.rs"]
mod towers;

/// A mass: its corners on the ground counter-clockwise, the first side on the street.
struct Part {
    ring: Vec<[f64; 2]>,
    z: f64,
    storey: f64,
    /// A letter for each storey of each side, the lowest first.
    sides: Vec<String>,
    bay: f64,
    tone: u32,
    top: &'static str,
    rise: f64,
    over: f64,
}
impl Part {
    fn floors(&self) -> usize {
        self.sides.iter().map(|s| s.chars().count()).max().unwrap_or(0)
    }
    fn height(&self) -> f64 {
        self.z + self.floors() as f64 * self.storey
    }
    fn roof(mut self, top: &'static str, rise: f64, over: f64) -> Part {
        (self.top, self.rise, self.over) = (top, rise, over);
        self
    }
    /// The side that counts first is the one `by` sides further.
    fn turned(mut self, by: usize) -> Part {
        let (n, m) = (self.ring.len(), self.sides.len());
        self.ring.rotate_left(by % n);
        self.sides.rotate_left(by % m);
        self
    }
}
fn rect([x0, y0, x1, y1]: [f64; 4]) -> Vec<[f64; 2]> {
    vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
}
/// A mass on a rectangle: its foot, the height of a storey, the letters of its front, right, back and left.
fn mass(r: [f64; 4], z: f64, storey: f64, sides: [String; 4], bay: f64, tone: u32) -> Part {
    Part { ring: rect(r), z, storey, sides: sides.to_vec(), bay, tone, top: "flat", rise: 0.0, over: 0.0 }
}
/// Letters of `n` storeys: those of the ground, then a cycle.
fn rows(ground: &str, cycle: &str, n: usize) -> String {
    ground.chars().chain(cycle.chars().cycle()).take(n).collect()
}

#[derive(Default)]
struct Works {
    parts: Vec<Part>,
    shafts: Vec<[f64; 4]>,
    bridges: Vec<[f64; 5]>,
    posts: Vec<[f64; 5]>,
    capsules: Vec<[f64; 4]>,
    /// Plates in the open: canopies, galleries: x0, y0, x1, y1, height of the top, thickness.
    slabs: Vec<[f64; 6]>,
    /// Round chimneys and tanks: x, y, radius, foot, head.
    stacks: Vec<[f64; 5]>,
    gear: Vec<&'static str>,
    look: &'static str,
}
impl Works {
    fn of(look: &'static str) -> Works {
        Works { look, ..Works::default() }
    }
    fn home(self, f: &Frame, seed: u32, wall: &'static str, cover: &'static str) -> Option<Home> {
        let at = |ring: &[[f64; 2]]| -> Vec<Point> { ring.iter().map(|p| f.at(p[0], p[1])).collect() };
        let mut masses: Vec<(f64, Mass)> = self.parts.iter().map(|p| {
            let mid = |a: usize, b: usize| f.at(0.5 * (p.ring[a][0] + p.ring[b][0]), 0.5 * (p.ring[a][1] + p.ring[b][1]));
            let (roof, spine) = match p.top { "gable" | "vault" => ("gable", vec![mid(3, 0), mid(1, 2)]), "slant" => ("shed", vec![]), _ => ("flat", vec![]) };
            (if p.z > 1.0 { 1.0 } else { 0.0 }, Mass { outline: at(&p.ring), spine, eave: cm(p.height().max(0.3)), rise: if roof == "flat" { 0.0 } else { cm(p.rise) }, roof, cover })
        }).collect();
        // The map reads the masses on the ground first.
        masses.sort_by(|a, b| a.0.total_cmp(&b.0));
        let round = |v: &[f64]| -> Value { json!(v.iter().map(|&x| cm(x)).collect::<Vec<_>>()) };
        let list = |v: Vec<&[f64]>| -> Value { Value::Array(v.into_iter().map(round).collect()) };
        let parts: Vec<Value> = self.parts.iter().map(|p| json!({
            "ring": p.ring.iter().map(|q| round(q)).collect::<Vec<_>>(), "z": cm(p.z), "storey": cm(p.storey), "sides": p.sides, "bay": cm(p.bay), "tone": p.tone, "top": p.top, "rise": cm(p.rise), "over": cm(p.over),
        })).collect();
        let plan = json!({"kind": "modern", "look": self.look, "place": f.place(), "parts": parts, "shafts": list(self.shafts.iter().map(|v| v.as_slice()).collect()), "bridges": list(self.bridges.iter().map(|v| v.as_slice()).collect()),
            "posts": list(self.posts.iter().map(|v| v.as_slice()).collect()), "capsules": list(self.capsules.iter().map(|v| v.as_slice()).collect()), "slabs": list(self.slabs.iter().map(|v| v.as_slice()).collect()),
            "stacks": list(self.stacks.iter().map(|v| v.as_slice()).collect()), "gear": self.gear, "seed": seed});
        (!self.parts.is_empty()).then(|| Home { masses: masses.into_iter().map(|(_, m)| m).collect(), wall, plan })
    }
}

pub(super) fn ground(typology: &str) -> Option<Ground> {
    let g = |long, deep, garden, fill| Some(Ground { long, deep, garden, fill });
    match typology {
        "megatower" | "walled-city" => g([10.0, 36.0], [14.0, 34.0], [0.0, 0.5], true),
        "stacked-units" => g([7.0, 14.0], [8.0, 16.0], [0.5, 2.0], true),
        "deck-slab" => g([20.0, 80.0], [20.0, 34.0], [2.0, 6.0], true),
        "ministry" => g([18.0, 50.0], [18.0, 34.0], [1.0, 3.0], true),
        "stepped-row" => g([10.0, 24.0], [12.0, 20.0], [3.0, 7.0], true),
        "works-city" => g([20.0, 60.0], [16.0, 28.0], [3.0, 7.0], true),
        "works-house" => g([8.0, 15.0], [8.0, 11.0], [5.0, 8.0], false),
        "broken-block" => g([6.0, 24.0], [12.0, 26.0], [0.0, 0.5], true),
        "salvage-yard" => g([6.0, 18.0], [9.0, 20.0], [0.5, 3.0], true),
        "timber-terraces" => g([10.0, 40.0], [14.0, 24.0], [1.5, 3.0], true),
        "sun-row" => g([8.0, 30.0], [10.0, 15.0], [3.0, 5.0], true),
        "earthship" => g([11.0, 22.0], [8.0, 11.0], [5.0, 9.0], false),
        "terrace-mountain" => g([14.0, 60.0], [18.0, 32.0], [1.0, 3.0], true),
        "module-heap" => g([12.0, 40.0], [14.0, 30.0], [1.0, 3.0], true),
        "staff-row" => g([8.0, 30.0], [10.0, 15.0], [2.5, 4.0], true),
        "motel" => g([14.0, 40.0], [14.0, 30.0], [3.0, 6.0], true),
        "space-age-house" => g([12.0, 20.0], [8.0, 13.0], [7.0, 10.0], false),
        _ => None,
    }
}

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    let f = &Frame::of(site);
    let r = &mut Rng::new(site.seed).fork("shape-modern");
    let wealth = site.wealth.clamp(0.0, 1.0);
    let cap = (site.storeys as usize).max(3);
    let (works, wall, cover) = match typology {
        "megatower" => (if cap < 10 || r.chance(0.3) { towers::walled_city(f, r, wealth, cap) } else { towers::megatower(f, r, wealth, cap) }, "concrete", "concrete"),
        "walled-city" => (if f.size[0] > 14.0 && cap >= 8 && r.chance(0.16) { towers::capsules(f, r, cap) } else { towers::walled_city(f, r, wealth, cap) }, "concrete", "concrete"),
        "stacked-units" => (homes::stacked_units(f, r, wealth), "metal", "metal"),
        "deck-slab" => (if f.size[0] < 34.0 { towers::shaft_tower(f, r, cap) } else { towers::deck_slab(f, r, cap) }, "concrete", "concrete"),
        "ministry" => (if f.size[0] < 26.0 { towers::shaft_tower(f, r, cap) } else { towers::ministry(f, r, wealth, cap) }, "concrete", "concrete"),
        "stepped-row" => (homes::stepped_row(f, r), "concrete", "concrete"),
        "works-city" => (towers::works(f, r, wealth, cap), "brick", "concrete"),
        "works-house" => (homes::works_house(f, r, wealth), "brick", "concrete"),
        "broken-block" => (towers::broken_block(f, r, cap), "brick", "concrete"),
        "salvage-yard" => (homes::salvage(f, r, wealth), "metal", "metal"),
        "timber-terraces" => (towers::timber_terraces(f, r), "wood", "turf"),
        "sun-row" => (homes::sun_row(f, r), "wood", "turf"),
        "earthship" => (homes::earthship(f, r), "earth", "turf"),
        "terrace-mountain" => (towers::terrace_mountain(f, r, wealth, cap), "concrete", "turf"),
        "module-heap" => (towers::module_heap(f, r, cap), "concrete", "concrete"),
        "staff-row" => (homes::staff_row(f, r), "concrete", "turf"),
        "motel" => (if r.chance(0.5) { homes::motel(f, r, wealth) } else { homes::drive_in(f, r, cap) }, "plaster", "metal"),
        "space-age-house" => (homes::space_age(f, r, wealth), "metal", "metal"),
        _ => return None,
    };
    works.home(f, r.int(1, 499), wall, cover)
}
