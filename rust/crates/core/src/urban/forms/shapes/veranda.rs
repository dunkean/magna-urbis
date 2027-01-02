//! Homes lived in the open, round a veranda or a court, under roofs larger than their walls: Angkor, Bagan, the courts of
//! Java, the kancha of the Inca, the compounds of the Yoruba. Drawn by `web/src/render/shapes/verandaHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::rng::Rng;
use serde_json::{Value, json};

pub(super) fn ground(typology: &str) -> Option<Ground> {
    let g = |long, deep, garden| Some(Ground { long, deep, garden, fill: true });
    match typology {
        "phteah" => g([5.2, 13.0], [8.5, 20.0], [0.5, 3.0]),
        "ein" => g([6.5, 15.0], [8.5, 18.0], [1.0, 4.0]),
        "omah" => g([5.5, 23.0], [8.5, 26.0], [0.0, 1.5]),
        "kancha" => g([6.5, 29.0], [6.5, 26.0], [0.0, 0.3]),
        "agbo-ile" => g([9.0, 36.0], [9.0, 38.0], [0.0, 1.5]),
        _ => None,
    }
}

struct Body {
    role: &'static str,
    at: [f64; 2],
    half: [f64; 2],
    /// Its ridge runs along the street.
    along: bool,
    lift: f64,
    wall: f64,
    rise: f64,
    roof: &'static str,
    /// Posts without walls.
    open: bool,
    /// Side of its door: 0 the street, 1 right, 2 back, 3 left.
    door: u8,
    /// Half sizes of the court a ring of rooms holds.
    court: [f64; 2],
}
struct Plot<'a> {
    r: &'a mut Rng,
    wealth: f64,
    half: [f64; 2],
    side: f64,
    bodies: Vec<Body>,
    walls: Vec<(f64, Vec<[f64; 2]>)>,
    /// Foot of each stair, the height it climbs, and the way it goes up (0 away from the street, 1 to the left...).
    stairs: Vec<[f64; 4]>,
    goods: Vec<(&'static str, [f64; 2], f64)>,
}

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    ground(typology)?;
    let f = Frame::of(site);
    let r = &mut Rng::new(site.seed).fork("shape-veranda");
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    let mut p = Plot { r, wealth: site.wealth.clamp(0.0, 1.0), half: [0.5 * f.size[0], 0.5 * f.size[1]], side, bodies: vec![], walls: vec![], stairs: vec![], goods: vec![] };
    // At Angkor only dignitaries had the right to tiles.
    let tiled = p.wealth > 0.85;
    let (people, wall, cover) = match typology {
        "phteah" => { p.khmer(); ("khmer", if p.wealth > 0.35 { "wood" } else { "wattle" }, if tiled { "tile" } else { "thatch" }) }
        "ein" => { p.bagan(); ("bagan", "bamboo", "palm") }
        "omah" => { p.java(); ("java", "wood", if p.wealth > 0.15 { "tile" } else { "palm" }) }
        "kancha" => { p.inca(); ("inca", "stone", "thatch") }
        _ => { p.yoruba(); ("yoruba", "earth", "thatch") }
    };
    if p.bodies.is_empty() { return None; }
    p.bodies.sort_by(|a, b| (b.half[0] * b.half[1] * (b.wall + b.rise)).total_cmp(&(a.half[0] * a.half[1] * (a.wall + a.rise))));
    let masses = p.bodies.iter().flat_map(|b| {
        let ([x, y], [w, d]) = (b.at, b.half);
        let eave = cm(b.lift + b.wall);
        let mass = |x0: f64, y0: f64, x1: f64, y1: f64, along: bool, hip: bool| {
            let (hx, hy) = (0.5 * (x1 - x0), 0.5 * (y1 - y0));
            let (cx, cy) = (x0 + hx, y0 + hy);
            let back = if hip { hx.min(hy) } else { 0.0 };
            let spine = if along { vec![f.at(cx - hx + back, cy), f.at(cx + hx - back, cy)] } else { vec![f.at(cx, cy - hy + back), f.at(cx, cy + hy - back)] };
            Mass { outline: f.rect(x0, y0, x1, y1), spine, eave, rise: cm(b.rise), roof: if hip { "hip" } else { "gable" }, cover }
        };
        if b.court[0] > 0.0 {
            // Four ranges, the front and the back ones of the whole length.
            let [cw, cd] = b.court;
            vec![mass(x - w, y - d, x + w, y - cd, true, true), mass(x - w, y + cd, x + w, y + d, true, true), mass(x - w, y - cd, x - cw, y + cd, false, false), mass(x + cw, y - cd, x + w, y + cd, false, false)]
        } else {
            vec![mass(x - w, y - d, x + w, y + d, b.along, matches!(b.roof, "hip" | "joglo"))]
        }
    }).collect();
    let bodies: Vec<Value> = p.bodies.iter().map(|b| json!({"role": b.role, "at": b.at.map(cm), "half": b.half.map(cm), "along": b.along, "lift": cm(b.lift), "wall": cm(b.wall), "rise": cm(b.rise), "roof": b.roof, "open": b.open, "door": b.door, "court": b.court.map(cm)})).collect();
    let walls: Vec<Value> = p.walls.iter().map(|(tall, path)| json!({"tall": cm(*tall), "path": path.iter().map(|q| q.map(cm)).collect::<Vec<_>>()})).collect();
    let stairs: Vec<[f64; 4]> = p.stairs.iter().map(|s| s.map(cm)).collect();
    let goods: Vec<Value> = p.goods.iter().map(|(kind, q, a)| json!([kind, cm(q[0]), cm(q[1]), cm(*a)])).collect();
    let (rank, seed) = (p.wealth, p.r.int(1, 499));
    Some(Home { masses, wall, plan: json!({"kind": "veranda", "people": people, "place": f.place(), "bodies": bodies, "walls": walls, "stairs": stairs, "goods": goods, "rank": cm(rank), "seed": seed}) })
}

impl Plot<'_> {
    fn body(&mut self, role: &'static str, at: [f64; 2], half: [f64; 2], along: bool, heights: [f64; 3], roof: &'static str) {
        let [lift, wall, rise] = heights;
        self.bodies.push(Body { role, at, half, along, lift, wall, rise, roof, open: false, door: 0, court: [0.0, 0.0] });
    }

    /// Angkor: a house on posts as high as a man on horseback, its gable to the lane; the better off join two roofs.
    fn khmer(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let lift = 1.7 + 0.8 * self.wealth + 0.2 * self.r.float();
        let twin = self.wealth > 0.5 && hw > 4.4;
        let porch = 1.9;
        let w = if twin { (0.5 * (hw - 0.5)).min(2.7) } else { (hw - 0.6).min(2.0 + 0.9 * self.wealth + 0.2 * self.r.float()) };
        let l = (0.5 * (2.0 * hd - porch - 1.4 - 4.2)).clamp(2.6, 3.2 + 1.6 * self.wealth);
        let y = -hd + 1.4 + porch + l;
        let steep = self.r.range(0.82, 0.95);
        let (wall, rise) = (2.1 + 0.25 * self.wealth, steep * w);
        let x = if twin { 0.0 } else { s * (hw - w - 0.5) * 0.7 };
        for k in if twin { vec![-1.0, 1.0] } else { vec![0.0] } { self.body("house", [x + k * (w + 0.06), y], [w, l], false, [lift, wall, rise], "gable"); }
        // An open floor under its own low roof, where the stair arrives.
        let wide = if twin { 2.0 * w } else { w };
        self.body("porch", [x, y - l - 0.5 * porch], [wide, 0.5 * porch], true, [lift - 0.15, 1.9, 0.45 * 0.5 * porch + 0.3], "lean");
        self.bodies.last_mut().unwrap().open = true;
        self.stairs.push([x - s * 0.4 * wide, y - l - porch, lift - 0.15, 0.0]);
        let k = [(0.72 * w).min(1.9), 1.5];
        if y + l + 2.0 * k[1] + 0.9 < hd && self.wealth > 0.15 {
            self.body("kitchen", [x + s * 0.2 * w, y + l + 0.5 + k[1]], k, false, [lift - 0.4, 1.9, steep * k[0]], "gable");
            self.bodies.last_mut().unwrap().door = 2;
        }
        self.goods.push(("jars", [x + 0.5 * w, y - 0.4 * l], 0.0));
        self.goods.push(("bed", [x - 0.3 * w, y + 0.3 * l], 0.0));
    }

    /// Bagan: woven bamboo on a low floor, a veranda as deep as the house, the kitchen apart.
    fn bagan(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let w = (hw - 0.6).min(2.8 + 1.9 * self.wealth + 0.3 * self.r.float());
        let l = (2.1 + 1.1 * self.wealth).min(0.34 * 2.0 * hd - 0.8);
        let porch = (1.5 + 1.3 * self.wealth).min(0.5 * (2.0 * hd - 2.0 * l - 2.0));
        let lift = 0.9 + 0.5 * self.wealth;
        let y = (-hd + 1.0 + 2.0 * porch + l).max(0.1 * hd - 0.3);
        let x = -s * (hw - w - 0.4) * self.r.range(0.3, 1.0);
        let rise = self.r.range(0.95, 1.1) * l;
        self.body("house", [x, y], [w, l], true, [lift, 2.3, rise], "gable");
        self.body("porch", [x, y - l - porch], [w * 0.94, porch], true, [lift - 0.2, 1.85, 0.62 * porch + 0.3], "lean");
        self.bodies.last_mut().unwrap().open = true;
        self.stairs.push([x + s * 0.35 * w, y - l - 2.0 * porch, lift - 0.2, 0.0]);
        let k = [1.45, 1.35];
        let at = [s * (hw - k[0] - 0.4), hd - k[1] - 0.5];
        if (at[0] - x).abs() > w + k[0] + 0.5 || at[1] - y > l + k[1] + 0.6 { self.body("kitchen", at, k, true, [0.0, 2.0, 1.0 * k[1]], "gable"); }
        self.goods.push(("jars", [x - s * 0.7 * w, y - l - 2.0 * porch - 0.5], 0.0));
        let gate = x + s * 0.35 * w;
        self.walls.push((1.15, vec![[gate + 0.8, -hd + 0.1], [hw - 0.1, -hd + 0.1], [hw - 0.1, hd - 0.1], [-hw + 0.1, hd - 0.1], [-hw + 0.1, -hd + 0.1], [gate - 0.8, -hd + 0.1]]));
    }

    /// Kotagede: for the poor one gable, for the many a hipped house, for the great the open hall before the closed one,
    /// both under a roof that leaps up over its four masts.
    fn java(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        if self.wealth < 0.28 || hw < 4.0 {
            let w = (hw - 0.5).min(2.6 + 0.6 * self.wealth);
            let l = (hd - 0.9).min(4.6);
            self.body("house", [-s * (hw - w - 0.4) * 0.6, hd - 0.5 - l], [w, l], false, [0.2, 2.45, 0.78 * w], "gable");
            return;
        }
        let grand = self.wealth > 0.55 && hw > 5.4 && hd > 9.6;
        if !grand {
            let w = (hw - 0.6).min(4.0 + 0.7 * self.wealth);
            let l = (hd - 1.4).min(4.9);
            self.body("house", [0.0, hd - 0.6 - l], [w, l], true, [0.3, 2.45, 0.62 * l.min(w)], "hip");
            self.goods.push(("jars", [s * 0.7 * w, hd - 0.9 - 2.0 * l], 0.0));
            return;
        }
        let w = (hw - if hw > 8.0 { 3.4 } else { 0.7 }).min(4.9);
        let hall = (0.5 * (2.0 * hd - 3.6) * 0.47).min(4.2);
        let house = (0.5 * (2.0 * hd - 3.6) * 0.5).min(4.6);
        let front = -hd + 1.5 + hall;
        self.body("hall", [0.0, front], [w, hall], true, [0.35, 2.4, 4.0], "joglo");
        self.bodies.last_mut().unwrap().open = true;
        self.body("house", [0.0, front + hall + 1.4 + house], [w, house], true, [0.35, 2.45, 3.7], "joglo");
        // Ranges for the kin along the sides of the court.
        if hw > 8.0 {
            for k in [-1.0, 1.0] {
                self.body("range", [k * (hw - 1.75), front + hall + 1.4 + house], [1.35, house], false, [0.2, 2.2, 1.05], "gable");
                self.bodies.last_mut().unwrap().door = if k > 0.0 { 3 } else { 1 };
            }
        }
        self.walls.push((2.2, vec![[1.5, -hd + 0.15], [hw - 0.15, -hd + 0.15], [hw - 0.15, hd - 0.15], [-hw + 0.15, hd - 0.15], [-hw + 0.15, -hd + 0.15], [-1.5, -hd + 0.15]]));
        self.body("gate", [0.0, -hd + 0.25], [1.5, 0.5], true, [0.0, 2.5, 0.75], "gable");
        self.bodies.last_mut().unwrap().open = true;
    }

    /// Cusco: a wall of fitted stone, one door in it, and houses that turn their backs to the lane, round one patio.
    fn inca(&mut self) {
        let [hw, hd] = self.half;
        let deep = (0.21 * 2.0 * hd.min(hw)).clamp(2.6, 5.2);
        let eave = 2.5 + 0.5 * self.wealth;
        let rise = 1.28 * 0.5 * deep;
        let half = 0.5 * deep;
        let whole = hw > 8.0 && hd > 7.6;
        // The one across from the door always stands; the others come with the family.
        let w = (hw - if whole { deep + 0.9 } else { 0.35 }).max(2.0);
        self.body("house", [0.0, hd - half - 0.25], [w.min(6.4), half], true, [0.0, eave, rise], "gable");
        if whole {
            let l = (hd - deep - 1.0).min(5.6);
            for k in [-1.0, 1.0] {
                self.body("house", [k * (hw - half - 0.25), 0.0], [half, l], false, [0.0, eave, rise], "gable");
                self.bodies.last_mut().unwrap().door = if k > 0.0 { 3 } else { 1 };
            }
            if self.wealth > 0.3 || self.r.chance(0.5) {
                // The front house leaves the way in beside it.
                let w = (w - 1.1).min(5.4);
                self.body("house", [self.side * 1.1, -hd + half + 0.25], [w, half], true, [0.0, eave, rise], "gable");
                self.bodies.last_mut().unwrap().door = 2;
            }
        } else if hd > 5.0 && hw > 3.9 {
            let l = (0.5 * (2.0 * hd - deep - 2.6)).min(3.2);
            self.body("house", [self.side * (hw - half - 0.25), hd - deep - 0.7 - l], [half, l], false, [0.0, eave - 0.2, rise], "gable");
            self.bodies.last_mut().unwrap().door = if self.side > 0.0 { 3 } else { 1 };
        }
        let gate = if whole && self.bodies.len() > 3 { -self.side * (hw - deep - 1.9).min(hw - 1.6) } else { -self.side * 0.3 * hw };
        self.walls.push((2.3 + 0.5 * self.wealth, vec![[gate + 0.65, -hd + 0.3], [hw - 0.3, -hd + 0.3], [hw - 0.3, hd - 0.3], [-hw + 0.3, hd - 0.3], [-hw + 0.3, -hd + 0.3], [gate - 0.65, -hd + 0.3]]));
        self.goods.push(("jars", [0.0, 0.1 * hd], 0.0));
    }

    /// Oyo: rooms round a court that drinks the rain of its own roof, a deep walk on carved posts; the great add courts.
    fn yoruba(&mut self) {
        let ([hw, hd], s) = (self.half, self.side);
        let range = 2.9;
        let size = |v: f64, court: f64| v.min(range + 1.5 + court);
        let court = 1.6 + 2.6 * self.wealth;
        let half = [size(hw - 0.4, court), size(hd - 1.3, court)];
        let at = [-s * (hw - half[0] - 0.4) * 0.8, -hd + 1.2 + half[1]];
        self.ring(at, half, range);
        // The porch of the chief breaks the roof over the door.
        if self.wealth > 0.35 { self.body("kobi", [at[0], at[1] - half[1] - 0.25], [1.5, 1.1], false, [0.15, 2.9, 1.9], "gable"); self.bodies.last_mut().unwrap().open = true; }
        let left = 2.0 * hd - 1.2 - 2.0 * half[1] - 0.8;
        if left > 9.0 && self.wealth > 0.4 {
            let second = [half[0].min(hw - 0.4) * 0.92, size(0.5 * left, 1.4)];
            let y = at[1] + half[1] + 0.6 + second[1];
            self.ring([at[0], y], second, 2.6);
        }
        let beside = hw - 0.4 - (at[0] * s + half[0]);
        if beside > 4.8 {
            let w = (0.5 * beside - 0.4).min(3.2);
            self.body("house", [s * (hw - 0.4 - w), at[1] + 0.3 * half[1]], [w, 3.1_f64.min(half[1])], false, [0.15, 2.3, 1.05 * w], "hip");
            self.goods.push(("jars", [s * (hw - 0.4 - w), at[1] - 0.72 * half[1]], 0.0));
        }
    }
    fn ring(&mut self, at: [f64; 2], half: [f64; 2], range: f64) {
        let court = [half[0] - range, half[1] - range];
        if court[0] < 1.3 || court[1] < 1.3 {
            self.body("house", at, half, half[0] >= half[1], [0.15, 2.3, 0.95 * half[0].min(half[1])], "hip");
            return;
        }
        self.body("court", at, half, true, [0.15, 2.25, 1.02 * 0.5 * range + 0.35], "court");
        self.bodies.last_mut().unwrap().court = court;
    }
}
