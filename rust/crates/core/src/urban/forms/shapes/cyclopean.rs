//! Homes of giants: few stones, each larger than a man. A hall with rounded
//! corners, a round tower closed by its own corbels, or one slab on uprights
//! against the weather. Drawn by `web/src/render/shapes/cyclopean.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::{rng::Rng, urban::Point};
use serde_json::json;

pub(super) const GROUND: Ground = Ground { long: [15.0, 34.0], deep: [12.0, 24.0], garden: [3.0, 8.0], fill: false };

/// The plan of a wall between an ellipse (`square` 2) and a hall with rounded corners (4 and over).
fn round(f: &Frame, half: [f64; 2], square: f64) -> Vec<Point> {
    let pow = |v: f64| v.signum() * v.abs().powf(2.0 / square);
    (0..28).map(|i| {
        let a = -std::f64::consts::FRAC_PI_2 + i as f64 / 28.0 * std::f64::consts::TAU;
        f.at(pow(a.cos()) * half[0], pow(a.sin()) * half[1])
    }).collect()
}

pub(super) fn draw(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let (w, d, wealth) = (f.size[0], f.size[1], site.wealth.clamp(0.0, 1.0));
    if w.min(d) < 9.0 { return None; }
    let mut r = Rng::new(site.seed).fork("shape-cyclopean");
    let seed = r.int(1, 499);
    let place = f.place();
    if r.chance(0.75 - 2.2 * wealth) {
        // The poorest: a shelter of one slab on uprights.
        let (length, width) = (w.min(r.range(13.5, 17.0)), d.min(r.range(8.5, 10.5)));
        let height = r.range(6.1, 7.0);
        let outline = [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].iter()
            .flat_map(|&(x, y)| [(0.5 * x, 0.36 * y), (0.36 * x, 0.5 * y)])
            .map(|(x, y)| f.at(x * length, y * width));
        // Counter-clockwise round the slab, its corners knocked off.
        let mut outline: Vec<Point> = outline.collect();
        outline.sort_by(|p, q| (p.y - f.centre.y).atan2(p.x - f.centre.x).total_cmp(&(q.y - f.centre.y).atan2(q.x - f.centre.x)));
        return Some(Home { masses: vec![Mass { spine: vec![], outline, eave: height, rise: 0.0, roof: "flat", cover: "stone" }], wall: "stone",
            plan: json!({"kind": "dolmen", "place": place, "length": cm(length), "width": cm(width), "height": cm(height), "seed": seed}) });
    }
    let tower = w.min(d) >= 18.0 && r.chance(1.9 * wealth - 0.95);
    let half = if tower { [(0.5 * w.min(d)).min(r.range(9.5, 12.0)); 2] } else { [0.5 * w, 0.5 * d] };
    let square = if tower { 2.0 } else { r.range(3.8, 5.2) };
    let roof = if tower { "corbel" } else if r.chance(0.62) { "turf" } else { "slabs" };
    let wall = if tower { r.range(13.5, 16.5) } else { r.range(9.2, 10.8) };
    let door = [cm(r.range(3.1, 3.6)), cm(r.range(6.9, 7.8))];
    let rise = if tower { r.range(5.8, 6.8) } else { (0.33 * half[1]).clamp(2.4, 3.6) };
    // Two or three holes, high up, never in a line and never by the door.
    let round_about = 2.0 * std::f64::consts::PI * ((half[0] * half[0] + half[1] * half[1]) / 2.0).sqrt();
    let windows: Vec<_> = (0..1 + usize::from(wealth > 0.3) + usize::from(tower)).map(|i| {
        let at = round_about * (0.16 + 0.27 * i as f64 + r.range(0.0, 0.08)) * if i % 2 == 0 { 1.0 } else { -1.0 };
        json!([cm(at), cm(wall * r.range(0.6, 0.7)), cm(r.range(0.9, 1.1)), cm(r.range(1.5, 2.0))])
    }).collect();
    let lean = wall * r.range(0.115, if tower { 0.17 } else { 0.14 });
    Some(Home {
        masses: vec![Mass {
            outline: round(&f, half, square), spine: if tower { vec![] } else { f.line((half[0] - 0.6 * half[1]).max(0.5)) }, eave: wall, rise,
            roof: if tower { "dome" } else { "barrel" }, cover: if roof == "turf" { "turf" } else { "stone" },
        }],
        wall: "stone",
        // A human lodger leans on the wall of some: a stall, an inn, a carter's shed.
        plan: json!({"kind": "cyclopean", "place": place, "half": half.map(cm), "square": cm(square), "wall": cm(wall), "lean": cm(lean), "door": door, "roof": roof,
            "rise": cm(rise), "windows": windows, "lodger": !tower && r.chance(0.3), "seed": seed}),
    })
}
