//! Rooms grown round a trunk: a floor round one tree, a cradle between two,
//! three floors climbing a great one, a pavilion on the ground. Drawn by
//! `web/src/render/shapes/shell.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::{rng::Rng, urban::Point};
use serde_json::{Value, json};
use std::f64::consts::{FRAC_PI_2, TAU};

pub(super) const GROUND: Ground = Ground { long: [11.0, 20.0], deep: [9.0, 17.0], garden: [1.0, 5.0], fill: false };

fn round(f: &Frame, x: f64, y: f64, radius: f64) -> Vec<Point> {
    (0..18).map(|i| { let a = i as f64 / 18.0 * TAU; f.at(x + radius * a.cos(), y + radius * a.sin()) }).collect()
}

pub(super) fn draw(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let (w, d, wealth) = (f.size[0], f.size[1], site.wealth.clamp(0.0, 1.0));
    if w.min(d) < 7.0 { return None; }
    let mut r = Rng::new(site.seed).fork("shape-grove");
    let seed = r.int(1, 499);
    let small = w.min(d);
    // The view is the street's, a little to one side.
    let view = -FRAC_PI_2 + r.range(0.15, 0.65) * if r.chance(0.5) { 1.0 } else { -1.0 };
    let crown = |x: f64, y: f64, z: f64, radius: f64| json!([cm(x), cm(y), cm(z), cm(radius)]);
    let leaf_mass = |x: f64, y: f64, z: f64, radius: f64| Mass { outline: round(&f, x, y, radius), spine: vec![], eave: z, rise: 0.9 * radius, roof: "dome", cover: "turf" };
    let shell = |x: f64, y: f64, z: f64, radius: f64, rise: f64| Mass { outline: round(&f, x, y, radius), spine: vec![], eave: z, rise, roof: "pyramid", cover: "shingle" };
    // A floor round a trunk: its leaf towards `look`, the room beside the trunk.
    let floor = |r: &mut Rng, trunk: f64, z: f64, room: f64, look: f64| {
        let leaf = room * r.range(1.78, 2.0);
        let out = trunk + 0.35 * room;
        let at = [look.cos() * out * 0.6, look.sin() * out * 0.6];
        let place = [look.cos() * (trunk + 0.55 * room), look.sin() * (trunk + 0.55 * room)];
        let (tall, rise) = (r.range(2.55, 2.95), room * r.range(1.15, 1.35));
        (json!({"z": cm(z), "leaf": [cm(at[0]), cm(at[1]), cm(leaf), cm(r.range(0.28, 0.4)), cm(look)], "room": [cm(place[0]), cm(place[1]), cm(room), cm(tall)], "rise": cm(rise)}), place, tall, rise)
    };
    let pick = r.float();
    let (masses, form, trees, parts): (Vec<Mass>, &str, Vec<Value>, Value) = if small > 11.5 && pick < 1.3 * wealth - 0.55 {
        // The great tree: three floors, each turned from the one below.
        let (trunk, top) = (r.range(1.35, 1.7), r.range(21.0, 25.0));
        let turn = if r.chance(0.5) { 1.0 } else { -1.0 };
        let (mut floors, mut masses, mut z) = (vec![], vec![], r.range(4.8, 5.6));
        for (room, look) in [(2.35, view), (1.95, view + turn * r.range(1.0, 1.9)), (1.45, view - turn * r.range(0.8, 1.6))] {
            let (v, [x, y], tall, rise) = floor(&mut r, trunk, z, room, look);
            masses.push(shell(x, y, z + tall, 1.42 * room, rise));
            floors.push(v);
            z += r.range(4.9, 5.4);
        }
        let wide = (0.5 * small + 0.6).min(7.4);
        masses.push(leaf_mass(0.0, 0.0, top, wide));
        (masses, "crown", vec![json!([0, 0, cm(trunk), crown(0.0, 0.0, top + 2.0, wide)])], json!(floors))
    } else if w > 12.5 && pick < 0.62 {
        // A cradle between two trees.
        let (apart, z) = ((w / 2.0 - 0.9).min(7.0), r.range(3.9, 5.2));
        let (half, tilt) = (apart - 1.7, r.range(-0.14, 0.14));
        let tops = [r.range(12.0, 15.5), r.range(12.0, 15.5)];
        let trees: Vec<[f64; 4]> = [-1.0, 1.0].iter().zip(tops).map(|(s, top)| [s * apart, r.range(-0.9, 0.9), r.range(0.65, 0.9), top]).collect();
        let wide = [r.range(3.4, 4.4), r.range(3.4, 4.4)];
        let (c, s) = (f64::cos(tilt), f64::sin(tilt));
        let (width, tall) = (r.range(1.75, 2.05), r.range(2.2, 2.45));
        let turned = |x: f64, y: f64| f.at(x * c - y * s, x * s + y * c);
        let hull: Vec<Point> = (0..18).map(|i| { let a = i as f64 / 18.0 * TAU; turned(1.1 * half * a.cos(), 1.25 * width * a.sin()) }).collect();
        let mut masses = vec![Mass { outline: hull, spine: vec![turned(-half, 0.0), turned(half, 0.0)], eave: z + 2.0, rise: 1.8, roof: "barrel", cover: "shingle" }];
        for (t, wide) in trees.iter().zip(wide) { masses.push(leaf_mass(t[0], t[1], t[3], wide)); }
        let list = trees.iter().zip(wide).map(|(t, wide)| json!([cm(t[0]), cm(t[1]), cm(t[2]), crown(t[0], t[1], t[3] + 1.6, wide)])).collect();
        (masses, "cradle", list, json!({"z": cm(z), "angle": cm(tilt), "half": cm(half), "width": cm(width), "tall": cm(tall)}))
    } else if pick > 0.9 {
        // Open to the garden, its tree beside it.
        let radius = (0.3 * small).clamp(3.0, 4.2);
        let side = if r.chance(0.5) { 1.0 } else { -1.0 };
        let (tx, ty, top, wide) = (side * (0.5 * w - 1.4), 0.5 * d - 1.6, r.range(8.0, 11.0), r.range(3.0, 4.0));
        let masses = vec![shell(0.0, -0.1 * d, 3.3, 1.1 * radius, 0.8 * radius), leaf_mass(tx, ty, top, wide)];
        (masses, "pavilion", vec![json!([cm(tx), cm(ty), cm(r.range(0.5, 0.65)), crown(tx, ty, top + 1.5, wide)])], json!({"at": [0, cm(-0.1 * d)], "radius": cm(radius), "tip": cm(r.range(0.25, 0.35)), "view": cm(view), "rise": cm(0.8 * radius)}))
    } else {
        // One tree, one floor, one room.
        let (trunk, z, top) = (r.range(0.75, 1.1), r.range(4.6, 7.2), r.range(13.0, 17.0));
        let room = r.range(1.7, 2.0) + 0.3 * wealth;
        let (v, [x, y], tall, rise) = floor(&mut r, trunk, z, room, view);
        let wide = (0.5 * small).clamp(3.8, 5.6);
        (vec![shell(x, y, z + tall, 1.42 * room, rise), leaf_mass(0.0, 0.0, top, wide)], "ring", vec![json!([0, 0, cm(trunk), crown(0.0, 0.0, top + 1.8, wide)])], json!([v]))
    };
    Some(Home { masses, wall: "wood", plan: json!({"kind": "grove", "place": f.place(), "form": form, "trees": trees, "parts": parts, "turn": r.chance(0.5), "seed": seed}) })
}
