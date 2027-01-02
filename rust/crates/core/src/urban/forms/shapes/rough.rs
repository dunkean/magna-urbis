//! Orcish halls: a footing of boulders, a steep roof that comes down almost to the ground, heavy frames that cross
//! over the ridge, a gable of split logs on the street. Drawn by `web/src/render/shapes/roughHall.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::rng::Rng;
use serde_json::{Value, json};

pub(super) const GROUND: Ground = Ground { long: [8.0, 19.0], deep: [10.0, 20.0], garden: [1.0, 4.0], fill: false };

/// A hall: middle, half width and half length, quarter turns from facing the street, eaves, rise.
struct Hall {
    at: [f64; 2],
    half: [f64; 2],
    turn: u32,
    eave: f64,
    rise: f64,
    door: bool,
}

pub(super) fn draw(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let (b, wealth) = (site.body, site.wealth.clamp(0.0, 1.0));
    let r = &mut Rng::new(site.seed).fork("shape-rough");
    let [w, d] = f.size;
    // Eaves, crossed beams and stakes stand past the walls.
    let past = 0.9 * b;
    let wide = ((5.2 + 2.6 * wealth + r.range(-0.4, 0.6)) * b).min(w - 2.0 * past);
    let long = ((8.0 + 6.5 * wealth + r.range(-0.8, 1.2)) * b).min(d - 2.0 * past);
    if wide < 3.8 * b || long < 5.5 * b { return None; }
    let steep = r.range(1.05, 1.3);
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    // Kin build against the first hall, across it; their store leans on the other side.
    let free = w - wide - 2.0 * past;
    let wing = (wealth > 0.35 || r.chance(0.35)) && free > 3.4 * b;
    let x = if wing { -side * 0.5 * free } else { r.range(-0.4, 0.4) * free };
    let y = -0.5 * d + past + 0.5 * long;
    let mut halls = vec![Hall { at: [x, y], half: [0.5 * wide, 0.5 * long], turn: 0, eave: r.range(1.0, 1.35) * b, rise: 0.5 * wide * steep, door: true }];
    if wing {
        let (reach, across) = (free.min(6.5 * b) + 0.3 * wide, (0.62 * wide).clamp(3.0 * b, 4.6 * b));
        let y = y + r.range(0.0, 0.5 * long - 0.5 * across - 0.4);
        halls.push(Hall { at: [x + side * (0.5 * wide + 0.5 * reach - 0.3 * wide), y], half: [0.5 * across, 0.5 * reach], turn: if side > 0.0 { 1 } else { 3 }, eave: 0.95 * b, rise: 0.5 * across * steep, door: r.chance(0.5) });
    }
    let masses = halls.iter().map(|h| {
        let (hx, hy) = if h.turn % 2 == 0 { (h.half[0] + 0.5 * b, h.half[1] + 0.6 * b) } else { (h.half[1] + 0.6 * b, h.half[0] + 0.5 * b) };
        let ends = if h.turn % 2 == 0 { [[0.0, -hy], [0.0, hy]] } else { [[-hx, 0.0], [hx, 0.0]] };
        Mass { outline: f.rect(h.at[0] - hx, h.at[1] - hy, h.at[0] + hx, h.at[1] + hy), spine: ends.iter().map(|e| f.at(h.at[0] + e[0], h.at[1] + e[1])).collect(), eave: cm(h.eave), rise: cm(h.rise), roof: "gable", cover: "hide" }
    }).collect();
    let list: Vec<Value> = halls.iter().map(|h| json!({"at": [cm(h.at[0]), cm(h.at[1])], "half": [cm(h.half[0]), cm(h.half[1])], "turn": h.turn, "eave": cm(h.eave), "rise": cm(h.rise), "door": h.door})).collect();
    // A few sharpened stakes guard the front.
    let stakes = r.int(0, 3) + if wealth > 0.6 { 3 } else { 0 };
    Some(Home { masses, wall: "wood", plan: json!({"kind": "rough", "place": f.place(), "halls": list, "stakes": stakes, "trophy": wealth > 0.5, "body": b, "seed": r.int(1, 499)}) })
}
