//! A house over the water: a deck first, the house set back behind it, every
//! post on its own ground. Drawn by `web/src/render/shapes/stiltHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::rng::Rng;
use serde_json::{Value, json};

pub(super) const GROUND: Ground = Ground { long: [8.0, 17.0], deep: [5.0, 15.0], garden: [0.3, 1.2], fill: false };

/// A body on the deck: its middle, half sizes, wall, rise, ridge, cover and openings, in the frame of the ground.
struct Body {
    at: [f64; 2],
    half: [f64; 2],
    wall: f64,
    rise: f64,
    /// Ridge from the street backwards.
    deep: bool,
    /// Openings by side (0 the street, 1 right, 2 back, 3 left): kind, place from the middle of the side, width.
    openings: Vec<(u8, f64, &'static str, f64)>,
}

/// Windows along a side of some half length, one to each room.
fn windows(r: &mut Rng, side: u8, half: f64, out: &mut Vec<(u8, f64, &'static str, f64)>) {
    let n = ((2.0 * half) / r.range(2.3, 3.1)).floor().max(1.0);
    for k in 0..n as usize {
        let at = -half + 2.0 * half * (k as f64 + 0.5) / n + r.range(-0.2, 0.2);
        if at.abs() < half - 0.6 && r.chance(0.85) { out.push((side, cm(at), "window", cm(r.range(0.72, 0.95)))); }
    }
}

pub(super) fn draw(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let (w, d, wealth) = (f.size[0], f.size[1], site.wealth.clamp(0.0, 1.0));
    if w < 4.6 || d < 5.0 { return None; }
    let mut r = Rng::new(site.seed).fork("shape-piles");
    let seed = r.int(1, 499);
    let floor = r.range(1.75, 2.2);
    let walk = r.range(0.35, 0.6);
    let porch = (0.24 * d).clamp(1.6, 2.8) * r.range(0.9, 1.1);
    let steep = r.range(0.72, 0.92);
    let (front, back) = (-d / 2.0, d / 2.0);
    let wall = 2.0 + 0.55 * wealth + r.range(-0.05, 0.1);
    let mut bodies = vec![];
    let mut decks = vec![];
    let twin = w >= 11.5 && d >= 8.0 && wealth > 0.4;
    let end;
    if twin {
        // Two roofs side by side, a gutter between them: the house of a family that grew.
        let half = [(w / 2.0 - walk) / 2.0 - 0.1, ((d - porch - walk) / 2.0).min(5.0)];
        let y = front + porch + half[1];
        for s in [-1.0, 1.0] {
            let mut openings = vec![];
            if s < 0.0 { openings.push((0, 0.0, "door", 1.05)); } else { windows(&mut r, 0, half[0], &mut openings); }
            windows(&mut r, if s < 0.0 { 3 } else { 1 }, half[1], &mut openings);
            bodies.push(Body { at: [s * (half[0] + 0.1), y], half, wall, rise: steep * half[0], deep: true, openings });
        }
        end = y + half[1] + walk;
    } else {
        let kitchen = d - porch > 8.8 && r.chance(0.35 + 0.6 * wealth);
        let side = r.range(0.0, 0.45) * if r.chance(0.5) { 1.0 } else { -1.0 };
        let half = [(w / 2.0 - walk - side.abs()).min(3.9), ((d - porch - walk - if kitchen { 3.4 } else { 0.0 }) / 2.0).min(4.6)];
        let y = front + porch + half[1];
        // A low broad house keeps its ridge along the water, a deep one shows its gable.
        let deep = half[1] > 0.95 * half[0] || r.chance(0.25);
        let mut openings = vec![];
        let shop = site.wealth > 0.25 && half[0] > 2.5 && r.chance(0.16);
        let door = if shop { 0.66 * half[0] } else { half[0] * r.range(-0.45, 0.45) };
        openings.push((0, cm(door), "door", cm(r.range(0.78, 0.95))));
        if shop { openings.push((0, cm(-0.3 * half[0]), "shop", cm((1.1 * half[0]).min(2.8)))); }
        else if half[0] > 2.0 { openings.push((0, cm(if door > 0.0 { -0.55 } else { 0.55 } * half[0]), "window", 0.85)); }
        windows(&mut r, 1, half[1], &mut openings);
        windows(&mut r, 3, half[1], &mut openings);
        let span = if deep { half[0] } else { half[1] };
        bodies.push(Body { at: [side, y], half, wall, rise: (steep * span).clamp(1.3, 3.2), deep, openings });
        let mut last = y + half[1] + walk;
        if kitchen {
            let small = [(0.3 * w).clamp(1.4, 1.9), 1.35];
            let x = (w / 2.0 - small[0] - 0.3) * if r.chance(0.5) { 1.0 } else { -1.0 } * r.range(0.3, 1.0);
            let ky = last + 0.35 + small[1];
            bodies.push(Body { at: [x, ky], half: small, wall: wall - 0.4, rise: 1.1, deep: false, openings: vec![(0, cm(0.45 * small[0]), "door", 0.72), (if x > 0.0 { 1 } else { 3 }, 0.0, "window", 0.7)] });
            decks.push([x - small[0] - 0.4, last, x + small[0] + 0.5, (ky + small[1] + 0.3).min(back), -0.12]);
            last = ky + small[1];
        }
        end = if kitchen { y + half[1] + walk } else { last };
    }
    decks.insert(0, [-w / 2.0, front, w / 2.0, end.min(back), 0.0]);
    let ladder = w * r.range(0.16, 0.34) * if r.chance(0.5) { 1.0 } else { -1.0 };
    // The rail leaves the head of the ladder free.
    let (edge, gap) = (w / 2.0 - 0.1, 0.75);
    let mut rails = vec![];
    if ladder - gap > -edge + 0.8 && r.chance(0.8) { rails.push([-edge, front + 0.15, ladder - gap, front + 0.15]); }
    if edge > ladder + gap + 0.8 && r.chance(0.6) { rails.push([ladder + gap, front + 0.15, edge, front + 0.15]); }
    if r.chance(0.7) { rails.push([-edge, front + 0.15, -edge, front + porch]); }
    let racks: Vec<[f64; 2]> = (wealth < 0.6 && w > 5.0).then(|| [cm(-ladder.signum() * 0.27 * w), cm(front + 0.55 * porch)]).into_iter().collect();
    let wear = (1.0 - 1.25 * wealth + r.range(-0.15, 0.15)).clamp(0.0, 1.0);
    let (wall_kind, cover) = match r.float() {
        x if wealth < 0.35 && x < 0.55 => ("wattle", "thatch"),
        x if x < 0.72 => ("wood", "thatch"),
        x if wealth > 0.6 && x > 0.85 => ("wood", "tile"),
        _ => ("wood", "shingle"),
    };
    let mut masses: Vec<Mass> = bodies.iter().map(|b| {
        let ([x, y], [hx, hy]) = (b.at, b.half);
        let over = 0.45;
        Mass {
            outline: f.rect(x - hx - over, y - hy - over, x + hx + over, y + hy + over),
            spine: if b.deep { vec![f.at(x, y - hy - over), f.at(x, y + hy + over)] } else { vec![f.at(x - hx - over, y), f.at(x + hx + over, y)] },
            eave: floor + b.wall, rise: b.rise, roof: "gable", cover,
        }
    }).collect();
    masses.extend(decks.iter().map(|&[x0, y0, x1, y1, z]| Mass { outline: f.rect(x0, y0, x1, y1), spine: vec![], eave: floor + z, rise: 0.0, roof: "flat", cover: "bamboo" }));
    let bodies: Vec<Value> = bodies.iter().map(|b| json!({
        "at": b.at.map(cm), "half": b.half.map(cm), "wall": cm(b.wall), "rise": cm(b.rise), "ridge": if b.deep { "y" } else { "x" }, "openings": b.openings,
    })).collect();
    let plan = json!({
        "kind": "piles", "place": f.place(), "floor": cm(floor), "decks": decks.iter().map(|d| d.map(cm)).collect::<Vec<_>>(), "bodies": bodies,
        "rails": rails.iter().map(|r| r.map(cm)).collect::<Vec<_>>(), "ladder": [cm(ladder), cm(front - 0.1)], "racks": racks,
        "wear": cm(wear), "carved": wealth > 0.65, "seed": seed,
    });
    Some(Home { masses, wall: wall_kind, plan })
}
