//! Towns of earth and of walls that lean in: Djenné, Kano, the ksour, the pueblos, Shibam, Lhasa, Leh. Flat roofs one over
//! the other; what differs is how the masses stand and what crowns them. Drawn by `web/src/render/shapes/earthHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::rng::Rng;
use serde_json::{Value, json};

pub(super) fn ground(typology: &str) -> Option<Ground> {
    let g = |long, deep, garden| Some(Ground { long, deep, garden, fill: true });
    match typology {
        "sudano-sahelian-house" => g([5.5, 16.0], [9.0, 18.0], [0.0, 0.3]),
        "soro-compound" => g([9.0, 24.0], [11.0, 24.0], [0.0, 0.5]),
        "ksar-house" => g([4.2, 16.0], [5.5, 15.0], [0.0, 0.3]),
        "pueblo-room" => g([5.5, 14.0], [8.0, 17.0], [0.0, 1.5]),
        "shibam-tower" => g([5.5, 12.0], [7.5, 14.0], [0.0, 0.3]),
        "zimsha" => g([8.0, 20.0], [10.0, 20.0], [0.3, 1.5]),
        "khangpa" => g([4.8, 14.0], [7.5, 15.0], [0.3, 1.5]),
        _ => None,
    }
}

/// A mass with a flat roof: what it is, its foot, the floor it starts from, its storeys.
struct Block {
    role: &'static str,
    at: [f64; 4],
    z: f64,
    floors: u32,
    storey: f64,
    /// The way in from the street.
    door: bool,
}
impl Block {
    fn top(&self) -> f64 {
        self.z + f64::from(self.floors) * self.storey
    }
}
struct Works<'a> {
    r: &'a mut Rng,
    wealth: f64,
    cap: u32,
    half: [f64; 2],
    side: f64,
    blocks: Vec<Block>,
    /// Foot, height reached and bearing of each ladder.
    ladders: Vec<[f64; 5]>,
}

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let r = &mut Rng::new(site.seed).fork("shape-earthen");
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    let mut w = Works { r, wealth: site.wealth.clamp(0.0, 1.0), cap: site.storeys.max(2), half: [0.5 * f.size[0], 0.5 * f.size[1]], side, blocks: vec![], ladders: vec![] };
    let (people, wall) = match typology {
        "sudano-sahelian-house" => { w.djenne(); ("djenne", "earth") }
        "soro-compound" => { w.kano(); ("kano", "earth") }
        "ksar-house" => { w.ksar(); ("ksar", "earth") }
        "pueblo-room" => { w.pueblo(); ("pueblo", "earth") }
        "shibam-tower" => { w.shibam(); ("shibam", "earth") }
        "zimsha" => { w.lhasa(); ("lhasa", "stone") }
        "khangpa" => { w.leh(); ("leh", "stone") }
        _ => return None,
    };
    let mut order: Vec<&Block> = w.blocks.iter().filter(|b| b.role != "wall").collect();
    // The largest mass speaks for the house, the others follow from the lowest.
    let weight = |b: &Block| (b.at[2] - b.at[0]) * (b.at[3] - b.at[1]) * b.top();
    order.sort_by(|a, b| weight(b).total_cmp(&weight(a)));
    let masses: Vec<Mass> = order.iter().map(|b| Mass { outline: f.rect(b.at[0], b.at[1], b.at[2], b.at[3]), spine: vec![], eave: cm(b.top()), rise: 0.0, roof: "flat", cover: "earth" }).collect();
    if masses.is_empty() { return None; }
    let blocks: Vec<Value> = w.blocks.iter().map(|b| json!({"role": b.role, "at": b.at.map(cm), "z": cm(b.z), "floors": b.floors, "storey": cm(b.storey), "door": b.door})).collect();
    let ladders: Vec<[f64; 5]> = w.ladders.iter().map(|l| l.map(cm)).collect();
    let (wealth, seed) = (w.wealth, w.r.int(1, 499));
    Some(Home { masses, wall, plan: json!({"kind": "earthen", "people": people, "place": f.place(), "blocks": blocks, "ladders": ladders, "rank": cm(wealth), "seed": seed}) })
}

impl Works<'_> {
    fn add(&mut self, role: &'static str, at: [f64; 4], z: f64, floors: u32, storey: f64, door: bool) {
        // `at` may be given with its sides turned over, for the plans drawn from either hand.
        let at = [at[0].min(at[2]), at[1], at[0].max(at[2]), at[3]];
        if at[2] - at[0] > 1.2 && at[3] - at[1] > 1.2 || role == "wall" { self.blocks.push(Block { role, at, z, floors, storey, door }); }
    }
    fn wall(&mut self, at: [f64; 4], tall: f64, door: bool) {
        self.add("wall", at, 0.0, 1, tall, door);
    }

    /// Djenné: a front of pillars on the street, rooms down one side of a court, a wall behind.
    fn djenne(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let front = (0.42 * 2.0 * hd).clamp(4.0, 6.5);
        let floors = if self.wealth > 0.22 || self.r.chance(0.4) { 2 } else { 1 };
        self.add("house", [-hw, -hd, hw, -hd + front], 0.0, floors, 3.1, true);
        let wing = (0.4 * 2.0 * hw).clamp(2.6, 4.6);
        let second = if self.wealth > 0.7 && floors == 2 { 2 } else { 1 };
        self.add("room", [s * hw, -hd + front, s * (hw - wing), hd], 0.0, second, 2.9, false);
        if 2.0 * hw - wing > 3.0 {
            self.wall([-s * hw, hd - 0.4, s * (hw - wing), hd], 2.3, false);
            self.wall([-s * hw, -hd + front, -s * (hw - 0.4), hd - 0.4], 2.3, false);
        }
        // A room on the roof, for the nights of the hot months.
        if floors == 2 && self.r.chance(0.35) { self.add("room", [-s * (hw - 0.3), -hd + 1.6, -s * (hw - 3.2), -hd + front - 0.2], 6.2, 1, 2.3, false); }
    }

    /// Kano: a blind wall, one entrance hall in it, the rooms far behind it.
    fn kano(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let hall = self.r.range(4.2, 5.6).min(0.7 * 2.0 * hw);
        let x = -s * (hw - 0.5 * hall) * self.r.range(0.0, 0.8);
        let floors = if self.wealth > 0.45 { 2 } else { 1 };
        self.add("hall", [x - 0.5 * hall, -hd, x + 0.5 * hall, -hd + hall], 0.0, floors, 3.3, true);
        let tall = 2.5;
        self.wall([-hw, -hd + 0.3, x - 0.5 * hall, -hd + 0.8], tall, false);
        self.wall([x + 0.5 * hall, -hd + 0.3, hw, -hd + 0.8], tall, false);
        for k in [-1.0, 1.0] { self.wall([k * hw, -hd + 0.8, k * (hw - 0.45), hd], tall, false); }
        let deep = (0.3 * 2.0 * hd).clamp(3.6, 6.0);
        let main = if self.wealth > 0.6 { 2 } else { 1 };
        let far = self.r.range(-0.1, 0.6);
        self.add("house", [s * (hw - 0.45), hd - deep, -s * (hw - 0.45) * far, hd], 0.0, main, 3.2, false);
        if hd > 7.0 { self.add("room", [-s * (hw - 0.45), -hd + hall + 1.2, -s * (hw - 4.2), (-hd + hall + 5.4).min(hd - deep - 0.8)], 0.0, 1, 2.9, false); }
    }

    /// The ksour: a tall house between party walls; the rich build four towers round a well of light.
    fn ksar(&mut self) {
        let [hw, hd] = self.half;
        if hw > 4.4 && hd > 4.4 && self.wealth > 0.45 {
            let tower = (0.52 * hw).clamp(2.4, 3.6);
            let floors = 2 + u32::from(self.wealth > 0.6);
            let inset = 0.45;
            self.add("house", [-hw + inset, -hd + inset, hw - inset, hd - inset], 0.0, floors, 3.0, true);
            for (x, y) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                self.add("tower", [x * hw, if y < 0.0 { -hd } else { hd - tower }, x * (hw - tower), if y < 0.0 { -hd + tower } else { hd }], 0.0, floors + 1, 3.0, false);
            }
            return;
        }
        let floors = 2 + u32::from(self.wealth > 0.35 || self.r.chance(0.3));
        let deep = if hd > 4.5 { self.r.range(0.62, 0.85) * 2.0 * hd } else { 2.0 * hd };
        self.add("house", [-hw, -hd, hw, -hd + deep], 0.0, floors, 2.9, true);
        if 2.0 * hd - deep > 1.6 { self.add("room", [-hw, -hd + deep, hw, hd], 0.0, floors - 1, 2.9, false); }
        let s = self.side;
        if self.r.chance(0.6) { self.add("room", [s * hw, -hd + 0.55 * deep, s * (hw - (1.1 * hw).max(2.0)), -hd + deep], f64::from(floors) * 2.9, 1, 2.2, false); }
    }

    /// The pueblos: rooms heaped by kin, each storey set back from the one below, its roof the yard of the next. Ladders, no stair.
    fn pueblo(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let storey = 2.55;
        let levels = (2.0 + 2.6 * self.wealth + self.r.range(0.0, 1.2)) as u32;
        let (mut y, mut back) = (-hd, hd);
        let (mut a, mut b) = (-hw, hw);
        for i in 0..levels.min(4) {
            if back - y < 2.6 || b - a < 2.6 { break; }
            if i == 0 {
                // Two rooms of the ground floor never come out to the same line.
                let cut = a + (b - a) * self.r.range(0.35, 0.65);
                let step = self.r.range(0.5, 1.5);
                let (l, m) = if s > 0.0 { (0.0, step) } else { (step, 0.0) };
                self.add("house", [a, y + l, cut, back], 0.0, 1, storey, l > 0.0);
                self.add("house", [cut, y + m, b, back], 0.0, 1, storey, m > 0.0);
                y += step;
            } else {
                self.add("room", [a, y, b, back], f64::from(i) * storey, 1, storey, true);
            }
            let x = a + (b - a) * self.r.range(0.2, 0.8);
            if i + 1 < levels.min(4) { self.ladders.push([x, y - 1.15, f64::from(i) * storey, storey + 0.9, 0.0]); }
            y += self.r.range(2.3, 3.4);
            if self.r.chance(0.55) { if self.r.chance(0.5) { a += self.r.range(1.2, 3.0) } else { b -= self.r.range(1.2, 3.0) } }
            if self.r.chance(0.3) { back -= 1.2; }
        }
    }

    /// Shibam: one tower for a family, its upper floors white.
    fn shibam(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let floors = ((4.0 + 3.2 * self.wealth + self.r.range(0.0, 1.4)) as u32).min(self.cap.max(4));
        let (wide, deep) = (hw.min(0.5 * self.r.range(7.5, 10.5)), (2.0 * hd).min(self.r.range(8.5, 11.5)));
        let x = -s * (hw - wide);
        self.add("house", [x - wide, -hd, x + wide, -hd + deep], 0.0, floors, 3.0, true);
        // The last floor leaves half the roof to the women's terrace.
        self.add("crown", [x - s * wide, -hd + 0.45 * deep, x + s * wide * 0.3, -hd + deep], f64::from(floors) * 3.0, 1, 2.7, false);
        if 2.0 * hd - deep > 2.2 { self.add("room", [x - wide, -hd + deep, x + wide, hd], 0.0, 1, 2.6, false); }
    }

    /// Lhasa: the great house at the back of its yard, lower wings before it, one gate.
    fn lhasa(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let floors = (2 + u32::from(self.wealth > 0.3) + u32::from(self.wealth > 0.85)).min(self.cap);
        if self.wealth < 0.35 || hd < 6.5 {
            self.add("house", [-hw, -hd, hw, hd.min(-hd + 10.0)], 0.0, floors.min(2), 3.0, true);
            self.add("room", [s * hw, -hd + 2.8, 0.1 * s * hw, hd.min(-hd + 10.0)], f64::from(floors.min(2)) * 3.0, 1, 2.7, false);
            return;
        }
        let main = (0.5 * 2.0 * hd).clamp(6.0, 9.0);
        self.add("house", [-hw, hd - main, hw, hd], 0.0, floors, 3.1, true);
        let wing = (0.27 * 2.0 * hw).clamp(2.6, 4.2);
        self.add("room", [s * hw, -hd, s * (hw - wing), hd - main], 0.0, 1, 2.8, false);
        if self.wealth > 0.6 { self.add("room", [-s * hw, -hd, -s * (hw - wing), hd - main], 0.0, 1, 2.8, false); } else { self.wall([-s * hw, -hd, -s * (hw - 0.5), hd - main], 2.3, false); }
        self.wall([-hw + 0.5, -hd, hw - wing.min(2.6), -hd + 0.55], 2.5, true);
    }

    /// Leh: beasts below, people above, a loggia to the sun and the winter's wood on the roof.
    fn leh(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let floors = (2 + u32::from(self.wealth > 0.5)).min(self.cap);
        let deep = (2.0 * hd).min(self.r.range(7.5, 11.0));
        self.add("house", [-hw, -hd, hw, -hd + deep], 0.0, floors, 2.7, true);
        let far = self.r.range(0.0, 0.3);
        if self.wealth > 0.25 && hw > 2.6 { self.add("crown", [s * hw, -hd + 0.25 * deep, -s * hw * far, -hd + deep], f64::from(floors) * 2.7, 1, 2.5, false); }
        if 2.0 * hd - deep > 2.5 { self.wall([-hw, hd - 0.45, hw, hd], 1.5, false); }
    }
}
