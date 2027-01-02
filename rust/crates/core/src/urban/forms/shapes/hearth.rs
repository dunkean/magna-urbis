//! Homes of one room under one roof, and the yard that is the rest of the house: huts, tents, snow houses and long
//! halls. The people say how the roofs stand on their ground, what shuts it and what lies about. Drawn by
//! `web/src/render/shapes/hearthHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::{rng::Rng, urban::Point};
use serde_json::{Value, json};
use std::f64::consts::{FRAC_PI_2, PI, TAU};

pub(super) fn ground(typology: &str) -> Option<Ground> {
    let g = |long, deep, garden| Some(Ground { long, deep, garden, fill: true });
    match typology {
        "umuzi" => g([4.6, 32.0], [4.6, 32.0], [0.5, 2.0]),
        "dhaka-enclosure" => g([13.0, 36.0], [13.0, 36.0], [0.5, 2.0]),
        "tukul" => g([6.5, 17.0], [7.5, 20.0], [0.0, 1.0]),
        "rath-house" => g([9.0, 22.0], [9.0, 22.0], [0.5, 2.0]),
        "snow-house" => g([6.0, 15.0], [7.0, 16.0], [0.5, 2.0]),
        "wuurn" => g([5.5, 13.0], [6.0, 14.0], [0.5, 2.0]),
        "chum" | "tipi" => g([5.6, 16.0], [5.6, 17.0], [0.5, 2.0]),
        "ger-camp" | "ordu-ger" => g([6.0, 18.0], [6.0, 20.0], [0.5, 2.0]),
        "wharepuni" => g([6.0, 15.0], [8.0, 18.0], [0.3, 1.5]),
        "haida-house" => g([8.5, 17.0], [10.0, 18.5], [1.0, 4.0]),
        "bark-longhouse" => g([5.5, 11.0], [12.0, 42.0], [0.5, 2.0]),
        "oga-guasu" => g([7.5, 16.0], [14.0, 42.0], [0.5, 3.0]),
        "bowed-longhouse" => g([6.5, 12.0], [13.0, 32.0], [0.5, 2.5]),
        _ => None,
    }
}

/// One roof. `turn`: where its door looks, or the front end of a long one; `half`: across it, and along.
struct Hut {
    form: &'static str,
    at: [f64; 2],
    turn: f64,
    half: [f64; 2],
    wall: f64,
    rise: f64,
    floors: u32,
    /// Its rank in the household: 1 for the great house, less for a store or a kitchen.
    rank: f64,
    seed: u32,
}
impl Hut {
    fn long(&self) -> bool {
        matches!(self.form, "gable" | "barrel" | "hull" | "bowed" | "store")
    }
    fn reach(&self) -> f64 {
        if self.long() { self.half[0].hypot(self.half[1]) } else { self.half[0] }
    }
}
struct Yard<'a> {
    r: &'a mut Rng,
    wealth: f64,
    half: [f64; 2],
    side: f64,
    huts: Vec<Hut>,
    /// What shuts the ground: matter, height, path.
    fences: Vec<(&'static str, f64, Vec<[f64; 2]>)>,
    /// What lies about: its name, place and turn.
    goods: Vec<(&'static str, [f64; 2], f64)>,
}

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    ground(typology)?;
    let f = Frame::of(site);
    let r = &mut Rng::new(site.seed).fork("shape-hearth");
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    // On a wide shallow ground a long house lies along the street.
    let [w, d] = f.size;
    let lying = matches!(typology, "bark-longhouse" | "oga-guasu" | "bowed-longhouse") && w > 1.15 * d;
    let half = if lying { [0.5 * d, 0.5 * w] } else { [0.5 * w, 0.5 * d] };
    let mut y = Yard { r, wealth: site.wealth.clamp(0.0, 1.0), half, side, huts: vec![], fences: vec![], goods: vec![] };
    let (people, wall, cover, roof) = match typology {
        "umuzi" => { y.zulu(); ("zulu", "wattle", "thatch", "dome") }
        "dhaka-enclosure" => { y.zimbabwe(); ("shona", "earth", "thatch", "cone") }
        "tukul" => { y.ethiopia(); ("amhara", "stone", "thatch", "cone") }
        "rath-house" => { y.celtic(); ("celtic", "wattle", "thatch", "cone") }
        "snow-house" => { y.inuit(); ("inuit", "plaster", "felt", "dome") }
        "wuurn" => { y.gunditjmara(); ("gunditjmara", "stone", "bark", "dome") }
        "chum" => { y.tents("chum", [2.6, 3.9], 1.36); ("nenets", "hide", "hide", "cone") }
        "tipi" => { y.tents("tipi", [2.2, 3.6], 1.72); ("plains", "hide", "hide", "cone") }
        "ger-camp" => { y.gers(false); ("nomad", "felt", "felt", "cone") }
        "ordu-ger" => { y.gers(true); ("ordu", "felt", "felt", "cone") }
        "wharepuni" => { y.maori(); ("maori", "wood", "reed", "gable") }
        "haida-house" => { y.haida(); ("haida", "wood", "bark", "gable") }
        "bark-longhouse" => { y.iroquois(); ("iroquois", "wood", "bark", "barrel") }
        "oga-guasu" => { y.guarani(); ("guarani", "wattle", "palm", "barrel") }
        _ => { y.norse(); ("norse", "timber", "shingle", "gable") }
    };
    if lying {
        let turned = |p: &mut [f64; 2]| *p = [p[1], -p[0]];
        y.huts.iter_mut().for_each(|h| { turned(&mut h.at); h.turn -= FRAC_PI_2; });
        y.fences.iter_mut().for_each(|f| f.2.iter_mut().for_each(turned));
        y.goods.iter_mut().for_each(|g| { turned(&mut g.1); g.2 -= FRAC_PI_2; });
    }
    // The largest roof speaks for the house.
    y.huts.sort_by(|a, b| (b.half[0] * b.half[1] * b.rank).total_cmp(&(a.half[0] * a.half[1] * a.rank)));
    if y.huts.is_empty() { return None; }
    let masses = y.huts.iter().map(|h| {
        let (c, s) = (h.turn.cos(), h.turn.sin());
        // `a` across the hut, `b` towards its front.
        let at = |a: f64, b: f64| f.at(h.at[0] + c * b - s * a, h.at[1] + s * b + c * a);
        let [w, l] = h.half;
        let (outline, spine): (Vec<Point>, Vec<Point>) = match h.form {
            "gable" | "barrel" | "store" => (vec![at(-w, l), at(-w, -l), at(w, -l), at(w, l)], vec![at(0.0, l), at(0.0, -l)]),
            "hull" | "bowed" => {
                let bow = |t: f64| if h.form == "bowed" { w * (1.0 - 0.24 * t * t) } else { w * (1.0 - t.abs().powi(5)).max(0.0).sqrt().max(0.25) };
                let along = |k: i32| f64::from(k) / 6.0;
                let mut ring: Vec<Point> = (-6..=6).map(|k| at(bow(along(k)), l * along(k))).collect();
                ring.extend((-6..=6).rev().map(|k| at(-bow(along(k)), l * along(k))));
                (ring, vec![at(0.0, 0.9 * l), at(0.0, -0.9 * l)])
            }
            _ => ((0..18).map(|i| { let a = TAU * f64::from(i) / 18.0; at(a.cos() * w, a.sin() * w) }).collect(), vec![]),
        };
        let roof = if h.form == "store" { "gable" } else { roof };
        Mass { outline, spine, eave: cm(h.wall.max(0.3)), rise: cm(h.rise), roof, cover }
    }).collect();
    let huts: Vec<Value> = y.huts.iter().map(|h| json!({"form": h.form, "at": h.at.map(cm), "turn": cm(h.turn), "half": h.half.map(cm), "wall": cm(h.wall), "rise": cm(h.rise), "floors": h.floors, "rank": cm(h.rank), "seed": h.seed})).collect();
    let fences: Vec<Value> = y.fences.iter().map(|(kind, tall, path)| json!({"kind": kind, "tall": cm(*tall), "path": path.iter().map(|p| p.map(cm)).collect::<Vec<_>>()})).collect();
    let goods: Vec<Value> = y.goods.iter().map(|(kind, p, a)| json!([kind, cm(p[0]), cm(p[1]), cm(*a)])).collect();
    let (rank, seed) = (y.wealth, y.r.int(1, 499));
    Some(Home { masses, wall, plan: json!({"kind": "hearth", "people": people, "place": f.place(), "huts": huts, "fences": fences, "goods": goods, "rank": cm(rank), "seed": seed}) })
}

impl Yard<'_> {
    fn hut(&mut self, form: &'static str, at: [f64; 2], turn: f64, half: [f64; 2], wall: f64, rise: f64, rank: f64) {
        let seed = self.r.int(1, 499);
        self.huts.push(Hut { form, at, turn, half, wall, rise, floors: 1, rank, seed });
    }
    /// Whether a circle stands on the ground, clear of the others.
    fn free(&self, at: [f64; 2], radius: f64, gap: f64) -> bool {
        at[0].abs() + radius <= self.half[0] && at[1].abs() + radius <= self.half[1]
            && self.huts.iter().all(|h| (h.at[0] - at[0]).hypot(h.at[1] - at[1]) > h.reach() + radius + gap)
    }
    fn put(&mut self, kind: &'static str, at: [f64; 2], radius: f64, turn: f64) {
        if self.free(at, radius, 0.1) { self.goods.push((kind, at, turn)); }
    }
    /// An arc round the middle of the ground, as wide and deep as `reach`, from one angle to another.
    fn arc(&self, reach: [f64; 2], from: f64, to: f64) -> Vec<[f64; 2]> {
        let n = ((to - from).abs() * reach[0].max(reach[1]) / 1.6).ceil().max(3.0) as u32;
        (0..=n).map(|i| { let a = from + (to - from) * f64::from(i) / f64::from(n); [a.cos() * reach[0], a.sin() * reach[1]] }).collect()
    }

    /// The homestead of the Zulu: a ring in a ring, the cattle in the heart, the great house facing the gate.
    fn zulu(&mut self) {
        let reach = [self.half[0] - 0.4, self.half[1] - 0.4];
        let small = reach[0].min(reach[1]);
        if small < 6.2 {
            // In a camp the ring is the whole village's: each lot holds one house, its door to the cattle.
            let size = (2.1 + 0.9 * self.wealth + 0.2 * self.r.float()).min(small + 0.3);
            let at = [self.r.range(-0.5, 0.5) * (reach[0] - size).max(0.0), 0.3 * (reach[1] - size).max(0.0)];
            self.hut("dome", at, -FRAC_PI_2, [size, size], 0.45 * size, 0.62 * size, 1.0);
            self.put("pots", [self.side * 0.75 * reach[0], -0.75 * reach[1]], 0.5, 0.0);
            return;
        }
        let size = (0.2 * small + 0.35).clamp(1.6, 2.7);
        let byre = (0.42 * small).min(small - 2.0 * size - 1.6);
        let ring = [reach[0] - size - 0.7, reach[1] - size - 0.7];
        // From the gate on the street round by the back: the great house at the top, its wives to either hand.
        let most = ((PI * (ring[0] + ring[1]) * 0.78 / (2.0 * size + 0.9)) as u32).clamp(1, 9);
        let n = (1 + (self.wealth * 6.0 + 2.0 * self.r.float()).round() as u32).clamp(2, most.max(2));
        for i in 0..n {
            let k = if i % 2 == 1 { f64::from(i.div_ceil(2)) } else { -f64::from(i / 2) };
            let a = FRAC_PI_2 + k * (1.56 * PI / f64::from(most.max(3)));
            let own = size * if i == 0 { 1.12 } else { self.r.range(0.84, 1.0) };
            let at = [a.cos() * ring[0], a.sin() * ring[1]];
            if self.free(at, own, 0.3) { self.hut("dome", at, (-at[1]).atan2(-at[0]), [own, own], 0.45 * own, 0.62 * own, if i == 0 { 1.0 } else { 0.6 }); }
        }
        let gate = 1.5 / reach[0].max(3.0);
        let path = self.arc(reach, -FRAC_PI_2 + gate, 1.5 * PI - gate);
        self.fences.push(("reeds", 1.7, path));
        if byre > 1.6 {
            let path = self.arc([byre, byre], -FRAC_PI_2 + 0.45, 1.5 * PI - 0.45);
            self.fences.push(("thorn", 1.15, path));
            self.goods.push(("pit", [0.3 * byre, 0.2 * byre], 0.0));
        }
        self.put("mats", [-self.side * 0.55 * ring[0], -0.6 * ring[1]], 0.9, self.side);
        self.put("pots", [self.side * 0.6 * ring[0], -0.55 * ring[1]], 0.6, 0.0);
    }

    /// Great Zimbabwe: houses of polished earth, and the stone wall that runs from one to the next and never makes a corner.
    fn zimbabwe(&mut self) {
        let [hw, hd] = self.half;
        let small = hw.min(hd);
        let great = (0.26 * small + 0.5 + 1.4 * self.wealth).max(2.1).min(0.44 * small + 0.6).min(5.0);
        let high = |r: f64| 1.75 + 0.1 * r;
        let at = [-self.side * 0.3 * (hw - great), 0.45 * (hd - great - 1.0)];
        self.hut("cone", at, -FRAC_PI_2 + self.side * 0.3, [great, great], high(great), 1.08 * great, 1.0);
        for _ in 0..40 {
            if self.huts.len() > 1 + (self.wealth * 3.0) as usize + usize::from(small > 9.0) { break; }
            let (size, a, k) = (self.r.range(1.5, 2.4), self.r.range(0.0, TAU), self.r.range(0.55, 1.0));
            let at = [a.cos() * k * (hw - size - 1.1), a.sin() * k * (hd - size - 1.1)];
            if at[1] < -0.45 * hd && at[0].abs() < 2.5 + size { continue; }
            if self.free(at, size + 0.9, 0.6) { self.hut("cone", at, (-at[1]).atan2(-at[0]), [size, size], high(size), 1.02 * size, 0.6); }
        }
        self.put("bin", [self.side * 0.62 * hw, 0.05 * hd], 0.75, 0.0);
        self.put("pots", [0.1 * hw, -0.35 * hd], 0.6, 0.4);
        if self.wealth < 0.18 { return; }
        // The radius swells and narrows round the ring, so that the wall leans round every house.
        let tall = 1.3 + 3.2 * (self.wealth - 0.1).max(0.0);
        let gate = 1.3 / hw.max(3.0);
        let (p, q) = (self.r.range(0.0, TAU), self.r.range(0.0, TAU));
        let steps = 44;
        let path: Vec<[f64; 2]> = (0..=steps).map(|i| {
            let a = -FRAC_PI_2 + gate + (TAU - 2.0 * gate) * f64::from(i) / f64::from(steps);
            let k = 0.94 + 0.035 * (2.0 * a + p).sin() + 0.025 * (3.0 * a + q).sin();
            [a.cos() * (hw - 0.5) * k, a.sin() * (hd - 0.5) * k]
        }).collect();
        self.fences.push(("drystone", tall, path));
        if self.wealth > 0.7 { self.put("turret", [-self.side * 0.68 * hw, -0.5 * hd], 1.3, 0.0); }
    }

    /// Lalibela: a round house of stone, its living floor reached by a stair that winds outside; a kitchen hut, a wall.
    fn ethiopia(&mut self) {
        let [hw, hd] = self.half;
        let two = self.wealth > 0.35 || self.r.chance(0.25);
        let most = (hw - if two { 1.2 } else { 0.3 }).min(0.62 * hd);
        let great = (1.9 + 1.3 * self.wealth + 0.3 * self.r.float()).min(most);
        if great < 1.5 { return; }
        let at = [self.side * (hw - great - if two { 1.1 } else { 0.2 }) * 0.9, 0.35 * (hd - great)];
        self.hut("cone", at, -FRAC_PI_2, [great, great], if two { 4.5 } else { 2.3 }, 1.08 * great, 1.0);
        self.huts[0].floors = if two { 2 } else { 1 };
        let small = (0.66 * great).clamp(1.3, 1.9);
        let corner = [-self.side * (hw - small - 0.3), hd - small - 0.3];
        if self.free(corner, small, 0.5) { self.hut("cone", corner, -FRAC_PI_2, [small, small], 1.9, 1.05 * small, 0.5); }
        let front = [-self.side * (hw - small - 0.3), -hd + small + 0.8];
        if self.wealth > 0.6 && self.free(front, small, 0.5) { self.hut("cone", front, 0.0, [small, small], 2.0, 1.05 * small, 0.5); }
        let gate = self.r.range(-0.3, 0.3) * hw;
        self.fences.push(("drystone", 1.25, vec![[gate + 0.7, -hd + 0.25], [hw - 0.25, -hd + 0.25], [hw - 0.25, hd - 0.25], [-hw + 0.25, hd - 0.25], [-hw + 0.25, -hd + 0.25], [gate - 0.7, -hd + 0.25]]));
        self.put("stack", [-self.side * 0.55 * hw, 0.0], 0.8, 0.3);
        self.put("pots", [0.0, -0.6 * hd], 0.5, 0.0);
    }

    /// An Irish rath: a round house of woven rods, its byre against it, in a ring of bank and fence.
    fn celtic(&mut self) {
        let [hw, hd] = self.half;
        let small = hw.min(hd);
        let great = (2.4 + 1.5 * self.wealth + 0.4 * self.r.float()).min(small - 1.9);
        if great < 1.8 { return; }
        let at = [-self.side * 0.3 * (hw - great - 1.2), 0.35 * (hd - great - 1.2)];
        self.hut("cone", at, -FRAC_PI_2 + 0.35 * self.side, [great, great], 1.9, 1.02 * great, 1.0);
        let second = (0.7 * great).min(2.4);
        for k in 0..12 {
            if self.wealth < 0.25 || self.huts.len() > 1 { break; }
            let a = f64::from(k) * 0.5 * self.side + 0.5;
            let at = [at[0] + a.cos() * (great + second + 0.7), at[1] + a.sin() * (great + second + 0.7)];
            if self.free(at, second + 1.0, -0.4) { self.hut("cone", at, -FRAC_PI_2, [second, second], 1.6, 1.0 * second, 0.6); }
        }
        self.put("granary", [self.side * 0.58 * hw, -0.35 * hd], 1.3, 0.2);
        self.put("stack", [-self.side * 0.66 * hw, -0.4 * hd], 0.8, 0.0);
        let gate = 1.2 / small;
        let path = self.arc([hw - 0.7, hd - 0.7], -FRAC_PI_2 + gate, 1.5 * PI - gate);
        self.fences.push((if self.wealth > 0.45 { "bank" } else { "wattle" }, 1.2, path));
    }

    /// The winter camp: domes of cut snow that share a passage dug under the wind, or the sod house on ribs of whale.
    fn inuit(&mut self) {
        let [hw, hd] = self.half;
        let great = (1.55 + 0.6 * self.wealth + 0.15 * self.r.float()).min(0.42 * hw.min(hd) + 0.2);
        let sod = self.wealth > 0.3 && self.r.chance(0.4);
        let form = if sod { "sod" } else { "snow" };
        let at = [-self.side * 0.3 * (hw - great), 0.4 * (hd - great)];
        self.hut(form, at, -FRAC_PI_2, [great, great], 0.25 * great, if sod { 0.72 } else { 0.98 } * great, 1.0);
        let second = 0.72 * great;
        let beside = [at[0] + self.side * (great + 0.86 * second), at[1] + 0.35 * great];
        if self.wealth > 0.35 && beside[0].abs() + second < hw && beside[1].abs() + second < hd { self.hut(form, beside, -FRAC_PI_2, [second, second], 0.25 * second, 0.9 * second, 0.5); }
        self.put("sled", [self.side * 0.5 * hw, -0.55 * hd], 1.2, 0.3 * self.side);
        self.put("rack", [-self.side * 0.62 * hw, -0.45 * hd], 1.1, FRAC_PI_2);
        if !sod { let wind = self.r.range(0.2, 0.6); let path = self.arc([hw - 0.3, hd - 0.3], wind, wind + 1.3); self.fences.push(("snow", 0.9, path)); }
    }

    /// Budj Bim: rings of basalt opening towards the channel, a hood of boughs, bark and turf over each.
    fn gunditjmara(&mut self) {
        let [hw, hd] = self.half;
        let great = (1.5 + 0.7 * self.wealth + 0.2 * self.r.float()).min(0.45 * hw.min(hd));
        let at = [-self.side * 0.35 * (hw - great), 0.25 * (hd - great)];
        let door = -FRAC_PI_2 + self.side * 0.4;
        self.hut("stone", at, door, [great, great], 0.55, 0.72 * great, 1.0);
        for _ in 0..16 {
            if self.huts.len() > 1 + (2.0 * self.wealth).round() as usize { break; }
            let (size, a) = (great * self.r.range(0.7, 0.95), self.r.range(-0.7, PI));
            let at = [at[0] + self.side * a.cos() * (great + size) * 0.93, at[1] + a.sin() * (great + size) * 0.93];
            if at[0].abs() + size < hw && at[1].abs() + size < hd && self.huts.iter().all(|h| (h.at[0] - at[0]).hypot(h.at[1] - at[1]) > 0.9 * (h.half[0] + size)) { self.hut("stone", at, door, [size, size], 0.5, 0.7 * size, 0.6); }
        }
        self.put("eelpot", [self.side * 0.5 * hw, -0.6 * hd], 0.8, 0.5);
        self.put("fire", [0.1 * hw, -0.55 * hd], 0.5, 0.0);
    }

    /// One tent, or two of a family, and the things of a people that moves.
    fn tents(&mut self, form: &'static str, size: [f64; 2], steep: f64) {
        let [hw, hd] = self.half;
        let great = (size[0] + (size[1] - size[0]) * (0.75 * self.wealth + 0.25 * self.r.float())).min(0.9 * hw.min(hd));
        let at = [-self.side * self.r.range(0.3, 0.9) * (hw - great), self.r.range(0.3, 1.0) * (hd - great)];
        let door = -FRAC_PI_2 + self.r.range(-0.3, 0.3);
        self.hut(form, at, door, [great, great], 0.0, steep * great, 1.0);
        let second = 0.82 * great;
        for _ in 0..10 {
            if self.wealth < 0.5 || self.huts.len() > 1 { break; }
            let at = [self.r.range(-1.0, 1.0) * (hw - second), self.r.range(-1.0, 1.0) * (hd - second)];
            if self.free(at, second, 0.6) { self.hut(form, at, door, [second, second], 0.0, steep * second, 0.7); }
        }
        let chum = form == "chum";
        self.put("rack", [self.side * 0.6 * hw, -0.2 * hd], 1.2, 0.3);
        if chum { for k in 0..3 { self.put("sled", [self.side * (0.1 + 0.42 * f64::from(k) - 0.3) * hw, -0.76 * hd], 0.8, FRAC_PI_2 + 0.1 * f64::from(k)); } }
        else { self.put("travois", [self.side * 0.5 * hw, -0.7 * hd], 1.1, 0.4); self.put("shield", [at[0] + 0.9 * great, -0.55 * hd], 0.5, 0.0); self.put("fire", [-self.side * 0.2 * hw, -0.72 * hd], 0.5, 0.0); }
    }

    /// Felt houses in a line, doors to one side; carts and the horse line. The great of the ordu keep one on its cart.
    fn gers(&mut self, ordu: bool) {
        let [hw, hd] = self.half;
        let size = (2.25 + 0.75 * self.wealth + 0.15 * self.r.float() + if ordu { 0.35 } else { 0.0 }).min(hw.min(hd) - 0.2);
        let wall = 1.5;
        let at = [-self.side * (hw - size - 0.1) * self.r.range(0.7, 1.0), 0.45 * (hd - size)];
        self.hut("ger", at, -FRAC_PI_2, [size, size], wall, 0.4 * size, 1.0);
        let second = 0.84 * size;
        let beside = [at[0] + self.side * (size + second + 0.6), at[1] + 0.3];
        if self.wealth > 0.3 && self.free(beside, second, 0.3) { self.hut("ger", beside, -FRAC_PI_2, [second, second], wall, 0.4 * second, 0.7); }
        self.put("cart", [self.side * 0.55 * hw, -0.5 * hd], 1.4, 0.2 * self.side);
        self.put("horses", [-self.side * 0.3 * hw, -0.78 * hd], 1.6, 0.0);
        if ordu { self.put("banner", [self.side * 0.1 * hw, -0.55 * hd], 0.3, 0.0); self.put("cart", [self.side * 0.6 * hw, 0.72 * hd], 1.4, 0.1); }
        else { self.put("stack", [self.side * 0.7 * hw, 0.7 * hd], 0.8, 0.0); }
    }

    /// A pā: the sleeping house, low, its porch carved; the store raised on posts, the pit for the kūmara, a fence of pales.
    fn maori(&mut self) {
        let [hw, hd] = self.half;
        let rich = self.wealth > 0.55;
        let half = [(1.3 + 1.5 * self.wealth + 0.2 * self.r.float()).min(0.6 * hw), (2.3 + 3.2 * self.wealth).min(0.62 * hd)];
        let at = [-self.side * (hw - half[0] - 0.7), 0.5 * (hd - half[1] - 0.6)];
        self.hut("gable", at, -FRAC_PI_2, half, 0.85 + 0.6 * self.wealth, 0.66 * half[0], 1.0);
        let second = [0.8 * half[0].min(1.7), 0.72 * half[1].min(3.2)];
        let beside = [self.side * (hw - second[0] - 0.8), hd - second[1] - 0.8];
        if beside[0] * self.side - second[0] > at[0] * self.side + half[0] + 0.8 { self.hut("gable", beside, -FRAC_PI_2, second, 0.85, 0.64 * second[0], 0.5); }
        let store = [self.side * (hw - 1.5), -0.45 * hd];
        if self.wealth > 0.25 && self.free(store, 1.4, 0.0) { self.hut("store", store, -FRAC_PI_2, [0.85, 1.25], 2.1, 0.62, 0.3); }
        self.put("pit", [0.25 * self.side * hw, -0.1 * hd], 0.8, 0.0);
        let gate = at[0] * 0.4;
        let pales = if rich { 1.9 } else { 1.5 };
        self.fences.push(("pales", pales, vec![[gate + 0.8, -hd + 0.2], [hw - 0.2, -hd + 0.2], [hw - 0.2, hd - 0.2], [-hw + 0.2, hd - 0.2], [-hw + 0.2, -hd + 0.2], [gate - 0.8, -hd + 0.2]]));
    }

    /// Haida Gwaii: one wide low gable to the beach, the pole before it, its planks held by stones.
    fn haida(&mut self) {
        let [hw, hd] = self.half;
        let w = (hw - 0.6).min(3.9 + 4.2 * self.wealth + 0.4 * self.r.float()).min(8.3);
        let l = (hd - 1.2).min(1.05 * w + 0.6).min(7.3);
        let at = [0.0, hd - 0.6 - l];
        self.hut("gable", at, -FRAC_PI_2, [w, l], 2.1 + 1.1 * self.wealth, 0.235 * w, 1.0);
        if self.r.chance(0.35 + 0.6 * self.wealth) { self.goods.push(("pole", [0.0, at[1] - l - 0.55], 0.0)); }
        let front = at[1] - l - 1.6;
        if self.wealth > 0.6 { self.goods.push(("figure", [self.side * 0.8 * w, front], 0.0)); }
        if front - 0.9 > -hd { self.goods.push(("canoe", [-self.side * 0.35 * w, (front - 1.0).max(-hd + 0.6)], 0.05)); }
    }

    /// A barrel of elm bark as long as its families.
    fn iroquois(&mut self) {
        let [hw, hd] = self.half;
        let w = (hw - 0.5).min(3.7);
        let l = (hd - 0.8).min(5.0 + 15.0 * self.wealth + 3.0 * self.r.float());
        let at = [-self.side * (hw - 0.3 - w) * 0.6, -hd + 0.6 + l];
        self.hut("barrel", at, -FRAC_PI_2, [w, l], 2.25, 0.82 * w, 1.0);
        if at[1] + l + 3.6 < hd { self.put("rack", [0.0, at[1] + l + 2.0], 1.2, 0.0); self.put("stack", [0.5 * hw, at[1] + l + 3.0], 0.7, 0.0); }
    }

    /// One hull of palm thatch, down to the ground, for a whole lineage.
    fn guarani(&mut self) {
        let [hw, hd] = self.half;
        let w = (2.6 + 1.2 * self.wealth).min(hw - 0.6);
        let l = (hd - 1.0).min(7.0 + 12.0 * self.wealth + 3.0 * self.r.float());
        let at = [-self.side * (hw - w - 0.5), hd - 0.6 - l];
        self.hut("hull", at, -FRAC_PI_2, [w, l], 0.0, 1.28 * w, 1.0);
        let clear = [self.side * (hw - 1.6), -0.35 * hd];
        if at[0] * self.side + w + 3.4 < hw + 0.3 { self.goods.push(("shade", clear, 0.0)); self.goods.push(("fire", [clear[0], clear[1] + 2.8], 0.0)); }
        else { self.put("fire", [0.0, -hd + 0.8], 0.5, 0.0); }
    }

    /// Trelleborg: walls that bow like a ship, raking posts along them, a ridge that rises amidships.
    fn norse(&mut self) {
        let [hw, hd] = self.half;
        let w = (2.5 + 1.1 * self.wealth + 0.2 * self.r.float()).min(hw - 1.1);
        let l = (hd - 0.7).min(6.5 + 8.5 * self.wealth + 2.0 * self.r.float());
        let at = [-self.side * (hw - w - 1.0) * 0.5, -hd + 0.5 + l];
        self.hut("bowed", at, -FRAC_PI_2, [w, l], 2.1 + 0.5 * self.wealth, 1.06 * w, 1.0);
        if at[1] + l + 2.4 < hd { self.put("stack", [-self.side * 0.3 * hw, at[1] + l + 1.4], 0.8, 0.2); }
    }
}
