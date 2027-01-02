//! Tall steep houses side by side: the brick canal house of the gnomes, its machine in the gable, and the stone land of
//! the wizards, a tower grown out of its front. Drawn by `web/src/render/shapes/steepHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::rng::Rng;
use serde_json::{Value, json};

pub(super) fn ground(typology: &str) -> Option<Ground> {
    match typology {
        "gnome-tallhouse" => Some(Ground { long: [3.2, 13.0], deep: [8.0, 15.0], garden: [0.0, 0.4], fill: true }),
        "mage-quarter-house" => Some(Ground { long: [5.5, 16.0], deep: [10.0, 17.0], garden: [0.0, 0.4], fill: true }),
        _ => None,
    }
}

/// A body under one ridge: its walls, the height of its ground storey and of those above, its roof.
struct Part {
    at: [f64; 4],
    z: f64,
    floors: usize,
    storey: [f64; 2],
    rise: f64,
    /// Ridge away from the street (y) or along it (x).
    ridge: &'static str,
    gable: &'static str,
    matter: &'static str,
    /// Its way in: none, at the level of the street, or up a stoop.
    door: &'static str,
}
impl Part {
    fn eave(&self) -> f64 {
        self.z + if self.floors == 0 { 0.0 } else { self.storey[0] + self.storey[1] * (self.floors - 1) as f64 }
    }
}
/// A round stair that leaves the front, and the room it carries over the roofs: radius of both, heights, what closes it.
struct Tower {
    at: [f64; 2],
    shaft: f64,
    room: f64,
    from: f64,
    floor: f64,
    top: f64,
    cap: &'static str,
}

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let r = &mut Rng::new(site.seed).fork("shape-steep");
    let wealth = site.wealth.clamp(0.0, 1.0);
    let cap = site.storeys.max(3) as usize;
    let (people, parts, tower, gear) = match typology {
        "gnome-tallhouse" => gnomes(&f, r, site.body, wealth, cap)?,
        _ => mages(&f, r, site.body, wealth, cap)?,
    };
    let (wall, cover) = if people == "gnome" { ("brick", "tile") } else { ("stone", "slate") };
    let mut masses: Vec<Mass> = parts.iter().filter(|p| p.rise > 0.0).map(|p| {
        let [x0, y0, x1, y1] = p.at;
        let (mx, my) = (0.5 * (x0 + x1), 0.5 * (y0 + y1));
        let spine = if p.ridge == "y" { [[mx, y0], [mx, y1]] } else { [[x0, my], [x1, my]] };
        Mass { outline: f.rect(x0, y0, x1, y1), spine: spine.iter().map(|e| f.at(e[0], e[1])).collect(), eave: cm(p.eave()), rise: cm(p.rise), roof: "gable", cover }
    }).collect();
    if let Some(t) = &tower {
        let ring = (0..12).map(|k| { let a = f64::from(k) * std::f64::consts::TAU / 12.0; f.at(t.at[0] + a.cos() * t.room, t.at[1] + a.sin() * t.room) }).collect();
        masses.push(Mass { outline: ring, spine: vec![f.at(t.at[0], t.at[1])], eave: cm(t.top), rise: cm(if t.cap == "cone" { 2.6 * t.room } else { t.room }), roof: "cone", cover: "slate" });
    }
    let list: Vec<Value> = parts.iter().map(|p| json!({"at": p.at.map(cm), "z": cm(p.z), "floors": p.floors, "storey": p.storey.map(cm), "rise": cm(p.rise), "ridge": p.ridge, "gable": p.gable, "matter": p.matter, "door": p.door})).collect();
    let mut plan = json!({"kind": "steep", "people": people, "place": f.place(), "parts": list, "gear": gear, "body": site.body, "rank": cm(wealth), "seed": r.int(1, 499)});
    if let Some(t) = tower {
        plan["tower"] = json!({"at": t.at.map(cm), "shaft": cm(t.shaft), "room": cm(t.room), "from": cm(t.from), "floor": cm(t.floor), "top": cm(t.top), "cap": t.cap});
    }
    Some(Home { masses, wall, plan })
}

type Drawn = (&'static str, Vec<Part>, Option<Tower>, Vec<&'static str>);

/// Narrow and high, one room on a floor, the gable on the street. The machine is part of the house: it lifts, grinds or tells the time.
fn gnomes(f: &Frame, r: &mut Rng, b: f64, wealth: f64, cap: usize) -> Option<Drawn> {
    let [w, d] = f.size;
    let wide = if w <= 6.8 { w } else { r.range(4.4, 6.0).min(w - 2.4) };
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    let x = -side * 0.5 * (w - wide);
    let y0 = -0.5 * d + 0.9 * b;
    let long = (d * r.range(0.56, 0.7)).clamp(5.0, 10.5);
    let floors = ((3.0 + 2.2 * wealth + r.range(0.0, 1.5)) as usize).min(cap + 1);
    let storey = [3.5 * b, r.range(2.65, 2.95) * b];
    let gable = match r.int(0, 9) { 0..=3 => "step", 4..=6 => "neck", _ => "bell" };
    let mut parts = vec![Part { at: [x - 0.5 * wide, y0, x + 0.5 * wide, y0 + long], z: 0.0, floors, storey, rise: 0.5 * wide * r.range(1.45, 1.75), ridge: "y", gable, matter: "brick", door: if r.chance(0.55) { "stoop" } else { "street" } }];
    let rest = 0.5 * d - y0 - long;
    if rest > 2.6 {
        // The house behind, lower, one party wall kept clear for light.
        let (back, slim) = (rest - 0.2, wide * r.range(0.62, 0.8));
        let left = x - side * 0.5 * (wide - slim);
        parts.push(Part { at: [left - 0.5 * slim, y0 + long, left + 0.5 * slim, y0 + long + back], z: 0.0, floors: r.int(1, 2) as usize, storey: [2.9 * b, 2.7 * b], rise: 0.5 * slim * 1.2, ridge: "y", gable: "plain", matter: "brick", door: "none" });
    }
    if w - wide > 2.3 {
        // In the villages there is room beside it for the workshop.
        let (a, e) = (x + side * 0.5 * wide, x + side * (0.5 * wide + (w - wide).min(5.5) - 0.2));
        let deep = long * r.range(0.5, 0.75);
        let y = y0 + r.range(0.1, 0.3) * long;
        parts.push(Part { at: [a.min(e), y, a.max(e), y + deep], z: 0.0, floors: 1, storey: [3.2 * b, 2.7 * b], rise: 0.5 * deep * 0.95, ridge: "x", gable: "plain", matter: "boards", door: "barn" });
    }
    let mut gear = vec![match r.int(0, 9) { 0..=2 => "crane", 3..=4 => "sails", 5..=6 => "clock", 7 => "workshop", _ => "hoist" }];
    if wealth > 0.6 && gear[0] != "sails" && gear[0] != "workshop" { gear.push(if r.chance(0.5) { "sails" } else { "workshop" }); }
    if r.chance(0.6) { gear.push("flues"); }
    Some(("gnome", parts, None, gear))
}

/// A land of Edinburgh: stone, five storeys and a stepped gable, boards hung before the front of some; out of the front grows the tower, its room wider than its stair.
fn mages(f: &Frame, r: &mut Rng, b: f64, wealth: f64, cap: usize) -> Option<Drawn> {
    let [w, d] = f.size;
    let wide = if w <= 11.5 { w } else { r.range(7.5, 10.5).min(w - 2.6) };
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    let x = -side * 0.5 * (w - wide);
    let tall = wealth > 0.3 || r.chance(0.35);
    let y0 = -0.5 * d + if tall { 1.3 } else { 0.9 } * b;
    let long = (d * r.range(0.6, 0.78)).clamp(7.5, 12.5);
    let floors = ((2.6 + 2.0 * wealth + r.range(0.0, 1.4)) as usize).min(cap);
    let storey = [3.3 * b, r.range(2.8, 3.1) * b];
    let along = wide > 8.5 && r.chance(0.55);
    let pitch = r.range(1.25, 1.5);
    let rise = if along { 0.5 * long.min(9.0) * pitch } else { 0.5 * wide * pitch };
    let long = if along { long.min(9.0) } else { long };
    let mut parts = vec![Part { at: [x - 0.5 * wide, y0, x + 0.5 * wide, y0 + long], z: 0.0, floors, storey, rise, ridge: if along { "x" } else { "y" }, gable: "crow", matter: "stone", door: if r.chance(0.4) { "stoop" } else { "street" } }];
    let eave = parts[0].eave();
    if !tall && floors > 2 {
        // The timber front of the sixteenth century, hung before the stone.
        let n = (floors - 1).min(2);
        parts.push(Part { at: [x - 0.5 * wide + 0.15, y0 - 0.75 * b, x + 0.5 * wide - 0.15, y0], z: storey[0], floors: n, storey: [storey[1]; 2], rise: 0.0, ridge: "x", gable: "plain", matter: "boards", door: "none" });
    }
    let rest = 0.5 * d - y0 - long;
    if rest > 3.0 {
        let slim = wide * r.range(0.5, 0.7);
        let left = x - side * 0.5 * (wide - slim);
        parts.push(Part { at: [left - 0.5 * slim, y0 + long, left + 0.5 * slim, y0 + long + rest.min(7.0) - 0.2], z: 0.0, floors: (floors - 1).min(3), storey: [3.0 * b, 2.7 * b], rise: 0.5 * slim * 1.2, ridge: "y", gable: "crow", matter: "stone", door: "none" });
    }
    if w - wide > 2.5 {
        let (a, e) = (x + side * 0.5 * wide, x + side * (0.5 * wide + (w - wide).min(6.0) - 0.2));
        let deep = (long * 0.6).min(6.0);
        parts.push(Part { at: [a.min(e), y0 + 0.2 * long, a.max(e), y0 + 0.2 * long + deep], z: 0.0, floors: 1, storey: [2.9 * b, 2.7 * b], rise: 0.5 * deep * 1.15, ridge: "x", gable: "crow", matter: "stone", door: "street" });
    }
    let tower = tall.then(|| {
        let shaft = r.range(1.15, 1.5) * b;
        let room = shaft * r.range(1.35, 1.6);
        let at = [x + side * (0.5 * wide - room - 0.05), y0 + 0.35 * shaft];
        let floor = eave + (0.25 + 0.5 * wealth) * rise + r.range(0.3, 1.2);
        Tower { at, shaft, room, from: if r.chance(0.6) { storey[0] * 0.85 } else { 0.0 }, floor, top: floor + r.range(2.9, 3.6) * b, cap: match r.int(0, 9) { 0..=4 => "cone", 5..=7 => "dome", _ => "lantern" } }
    });
    let mut gear = Vec::new();
    if wealth > 0.55 { gear.push("rings"); }
    if r.chance(0.5) { gear.push("sign"); }
    Some(("mage", parts, tower, gear))
}
