//! A house in a long bank of earth: turf on a stone footing and a timber
//! lining, its fronts cut in the side of the lane. Drawn by
//! `web/src/render/shapes/earthBank.ts`, which reads this plan.
use super::{Ground, Home, Mass, Site, cm, curve::Curve};
use crate::{rng::Rng, urban::Point};
use serde_json::{Value, json};

pub(super) const GROUND: Ground = Ground { long: [8.5, 30.0], deep: [5.5, 11.5], garden: [1.5, 3.5], fill: false };

/// Pigments of a door, faded: iron red, verdigris, ochre, woad, soot, bare oak.
const PAINTS: [(&str, u32); 7] = [("#7d4a3a", 4), ("#56695a", 4), ("#a08250", 3), ("#566673", 3), ("#4c4640", 2), ("#7a6248", 5), ("#8a7f6a", 2)];

/// How far the width of the bank strays from its half: the page reads the same waves.
fn wave(seed: f64, s: f64) -> f64 {
    (s * 0.43 + seed * 1.7).sin() * 0.5 + (s * 0.97 + seed * 4.1).sin() * 0.3 + (s * 0.21 + seed * 2.9).sin() * 0.4
}
const STRAY: f64 = 0.1;

struct Front {
    from: f64,
    to: f64,
    /// 1: left of the crest, -1: right of it.
    side: f64,
    distance: f64,
    /// Door or not, place along the front, radius, height of its centre.
    openings: Vec<(bool, f64, f64, f64)>,
}

pub(super) fn draw(site: &Site) -> Option<Home> {
    let [a, b, c, d] = site.ground;
    let (wide, back) = ((b.x - a.x).hypot(b.y - a.y), (d.x - a.x).hypot(d.y - a.y));
    let (k, wealth) = (site.body / 0.65, site.wealth.clamp(0.0, 1.0));
    let mut r = Rng::new(site.seed).fork("shape-bank");
    let half_way = |p: Point, q: Point| Point { x: (p.x + q.x) / 2.0, y: (p.y + q.y) / 2.0 };
    // Along the lane, its front to it; on a narrow lot it runs back from the lane, its front to a garden at its side.
    let along = wide >= back;
    let (from, to, long, deep) = if along { (half_way(a, d), half_way(b, c), wide, back) } else { (half_way(a, b), half_way(d, c), back, wide) };
    if deep < 4.0 || long < 6.0 { return None; }
    let side = if along || r.chance(0.5) { -1.0 } else { 1.0 };
    let (u, number) = (Point { x: (to.x - from.x) / long, y: (to.y - from.y) / long }, r.int(0, 499) as f64);
    // The crest wanders inside the ground, and the widest of the bank with it.
    let bend = (0.07 * deep).min(0.05 * long);
    let crest: Vec<Point> = (0..=4).map(|i| {
        let (s, t) = (long * i as f64 / 4.0, if i == 2 { r.range(0.2, 1.0) * bend * -side } else { r.range(-1.0, 0.6) * bend * -side });
        Point { x: cm(from.x + u.x * s - u.y * t), y: cm(from.y + u.y * s + u.x * t) }
    }).collect();
    let half = (deep / 2.0 - bend) / (1.0 + 1.2 * STRAY);
    let height = ((0.58 + 0.06 * wealth) * half).clamp(2.05 * k, 3.5 * k);
    let line = Curve::through(&crest);
    let length = line.length();
    let ends = [r.range(0.24, 0.32), r.range(0.26, 0.34)].map(|e| (e * length).clamp(1.8, 5.2));
    let windows = |rng: &mut Rng, wide: f64, door: Option<f64>| -> Vec<(bool, f64, f64, f64)> {
        let (pane, leaf) = ((0.33 + 0.18 * wealth) * k, (0.6 + 0.16 * wealth) * k);
        let pane = pane * rng.range(0.94, 1.08);
        let mut out: Vec<(bool, f64, f64, f64)> = door.iter().map(|&at| (true, at, leaf, leaf + 0.24 * k)).collect();
        // Rooms are two panes deep along the front: one window to each, as many as the household can glaze.
        let pitch = (2.0 * pane + (1.15 - 0.35 * wealth) * k).max(1.5 * k);
        let clear = |out: &[(bool, f64, f64, f64)], at: f64| out.iter().all(|o| (o.1 - at).abs() > o.2 + pane + 0.4 * k);
        let mut places: Vec<f64> = match door {
            Some(at) => (1..8).flat_map(|i| [-1.0, 1.0].map(|w| at + w * (leaf + pane + 0.55 * k + pitch * (i - 1) as f64))).collect(),
            None => (0..8).map(|i| pane + 0.5 * k + pitch * i as f64).collect(),
        };
        places.retain(|at| *at > pane + 0.35 * k && *at < wide - pane - 0.35 * k);
        let most = 1 + (wealth * 4.5) as usize;
        for at in places.into_iter().take(most) {
            let at = at + rng.range(-0.1, 0.1) * k;
            if clear(&out, at) { out.push((false, at, pane, 1.08 * k)); }
        }
        out.sort_by(|a, b| a.1.total_cmp(&b.1));
        out
    };
    // The front lies between the ends that die in the ground; a long house of means has a second one, for the pantry and the yard.
    let (s0, s1) = (0.8 * ends[0], length - 0.8 * ends[1]);
    let room = s1 - s0;
    let (least, most) = (2.9 * k, (4.2 + 5.2 * wealth) * k);
    if room < least { return None; }
    let distance = half * r.range(0.56, 0.62);
    let second = (wealth > 0.55 && room > most + 4.4 * k) || (wealth > 0.35 && room > 2.0 * most);
    let wide = most.min(if second { room - 3.9 * k } else { room });
    let at = s0 + (if second { 0.0 } else { (room - wide) * r.float() });
    let door = wide * if wide < 4.0 * k { 0.34 } else { r.range(0.3, 0.68) };
    let mut fronts = vec![Front { from: at, to: at + wide, side, distance, openings: windows(&mut r, wide, Some(door)) }];
    if second {
        let (from, wide) = (at + wide + 1.1 * k, (room - wide - 1.1 * k).min(3.4 * k));
        let own = r.chance(0.5).then_some(wide * 0.36);
        fronts.push(Front { from, to: from + wide, side, distance: distance * 1.03, openings: windows(&mut r, wide, own) });
    }
    // A hearth for each two rooms, its stack behind the front it warms.
    let stacks = 1 + usize::from(length > 13.0 * k || wealth > 0.6) + usize::from(length > 20.0 * k && wealth > 0.5);
    let chimneys: Vec<[f64; 3]> = (0..stacks).map(|i| {
        let s = s0 + room * (i as f64 + r.range(0.3, 0.7)) / stacks as f64;
        [cm(s), cm(-side * r.range(0.1, 0.25) * half), cm((0.8 + 0.3 * wealth) * k * r.range(0.9, 1.15))]
    }).collect();
    let wall = match r.float() {
        x if x < 0.5 - 0.1 * wealth => "stone",
        x if x < 0.8 - 0.2 * wealth => "plaster",
        _ => if wealth > 0.35 { "brick" } else { "stone" },
    };
    let weights: Vec<u32> = PAINTS.iter().map(|p| p.1).collect();
    let paint = PAINTS[r.weighted_index(&weights).unwrap_or(0)].0;
    let edge = |s: f64| {
        let e = (s / ends[0]).min((length - s) / ends[1]).clamp(0.0, 1.0);
        half * (1.0 + STRAY * wave(number + 3.0, s)) * (1.0 - (1.0 - e).powi(2)).sqrt()
    };
    // The ends are round: more corners there.
    let steps = 14;
    let stations: Vec<f64> = (0..=steps).map(|i| length * (0.5 - 0.5 * (std::f64::consts::PI * i as f64 / steps as f64).cos())).collect();
    let mut outline: Vec<Point> = stations.iter().map(|&s| line.at(s, -edge(s))).collect();
    outline.extend(stations.iter().rev().filter(|&&s| s > 1e-6 && s < length - 1e-6).map(|&s| line.at(s, edge(s))));
    let point = |p: &Point| json!([p.x, p.y]);
    let plan = json!({
        "kind": "bank", "crest": crest.iter().map(point).collect::<Vec<Value>>(), "half": cm(half), "height": cm(height), "ends": ends.map(cm), "seed": number,
        "fronts": fronts.iter().map(|f| json!({"from": cm(f.from), "to": cm(f.to), "side": f.side, "distance": cm(f.distance),
            "openings": f.openings.iter().map(|o| json!([u8::from(o.0), cm(o.1), cm(o.2), cm(o.3)])).collect::<Vec<Value>>()})).collect::<Vec<Value>>(),
        "chimneys": chimneys, "paint": paint,
    });
    let spine = (1..8).map(|i| line.at(ends[0] * 0.4 + (length - 0.4 * (ends[0] + ends[1])) * (i - 1) as f64 / 6.0, 0.0)).collect();
    Some(Home { masses: vec![Mass { outline, spine, eave: 0.35 * height, rise: 0.65 * height, roof: "barrel", cover: "turf" }], wall, plan })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::{Shape, geometry::area};

    /// On any ground a lot may give, the house keeps inside it, has a door, and its openings stand in its fronts.
    #[test]
    fn a_bank_keeps_to_its_ground_and_has_a_door() {
        for i in 0..400 {
            let seed = format!("bank-{i}");
            let mut r = Rng::new(&seed);
            let (w, d, wealth) = (r.range(5.5, 30.0), r.range(5.5, 11.5), r.float());
            if w.max(d) < 8.5 { continue; }
            let p = |x, y| Point { x, y };
            let home = draw(&Site { ground: [p(0.0, 0.0), p(w, 0.0), p(w, d), p(0.0, d)], seed: &seed, wealth, body: 0.65, storeys: 4 }).unwrap_or_else(|| panic!("{seed}: no house on {w:.1} x {d:.1}"));
            for q in &home.masses[0].outline { assert!(q.x > -0.35 && q.x < w + 0.35 && q.y > -0.35 && q.y < d + 0.35, "{seed}: {q:?} out of {w:.1} x {d:.1}"); }
            let covers = area(&Shape { outer: home.masses[0].outline.clone(), holes: vec![] }) / (w * d);
            assert!((0.55..1.0).contains(&covers), "{seed}: {covers:.2} of its ground");
            let fronts = home.plan["fronts"].as_array().unwrap();
            assert!(fronts[0]["openings"].as_array().unwrap().iter().any(|o| o[0] == 1), "{seed}: no door");
            let mut end = 0.0;
            for f in fronts {
                let (from, to) = (f["from"].as_f64().unwrap(), f["to"].as_f64().unwrap());
                assert!(from >= end && to > from, "{seed}: fronts overlap");
                end = to;
                for o in f["openings"].as_array().unwrap() {
                    let (at, radius) = (o[1].as_f64().unwrap(), o[2].as_f64().unwrap());
                    assert!(at - radius > 0.0 && at + radius < to - from, "{seed}: an opening leaves its front");
                }
            }
        }
    }
}
