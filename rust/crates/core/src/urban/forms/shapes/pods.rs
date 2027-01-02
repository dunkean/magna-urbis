//! Homes of shells: the stations of a colony on their legs, joined by tubes, and the living houses, bubbles run
//! together, swellings under grass, bubbles heaped into a hill of rooms. Drawn by `web/src/render/shapes/podHouse.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::{rng::Rng, urban::Point};
use serde_json::{Value, json};
use std::f64::consts::{FRAC_PI_2, PI, TAU};

/// A shell: middle, height of its middle, half sizes, turn, squareness of its section and of its outline (1 round, 0 square), tone.
#[derive(Clone, Copy)]
struct Shell {
    at: [f64; 3],
    half: [f64; 3],
    turn: f64,
    square: [f64; 2],
    tone: u32,
}
#[derive(Default)]
struct Cluster {
    shells: Vec<Shell>,
    /// Shell, bearing, height angle, half width and half height of a window.
    eyes: Vec<[f64; 5]>,
    /// Shell, bearing, width, height.
    doors: Vec<[f64; 4]>,
    /// Shells on legs, and how many.
    legs: Vec<[f64; 2]>,
    /// Ends, height of the middle, radius.
    tubes: Vec<[f64; 6]>,
    gear: Vec<&'static str>,
}

pub(super) fn ground(typology: &str) -> Option<Ground> {
    let g = |long, deep, garden| Some(Ground { long, deep, garden, fill: false });
    match typology {
        "module-chain" => g([10.0, 19.0], [11.0, 21.0], [0.5, 2.5]),
        "pod-cluster" => g([8.0, 16.0], [9.0, 17.0], [1.0, 4.0]),
        "bubble-house" => g([8.0, 17.0], [9.0, 18.0], [0.5, 3.0]),
        "bubble-hill" => g([9.0, 18.0], [10.0, 20.0], [0.5, 2.5]),
        "swell-house" => g([9.0, 18.0], [10.0, 20.0], [1.5, 5.0]),
        _ => None,
    }
}

pub(super) fn draw(typology: &str, site: &Site) -> Option<Home> {
    let f = &Frame::of(site);
    let r = &mut Rng::new(site.seed).fork("shape-pods");
    let wealth = site.wealth.clamp(0.0, 1.0);
    let (look, c, wall, cover) = match typology {
        "module-chain" => ("station", if r.chance(0.3) { buried_tube(f, r) } else { module_chain(f, r, wealth) }, "metal", "metal"),
        "pod-cluster" => ("station", pod_cluster(f, r, wealth), "metal", "metal"),
        "bubble-house" => ("bubble", bubbles(f, r, wealth), "plaster", "plaster"),
        "bubble-hill" => ("bubble", bubble_hill(f, r, wealth), "plaster", "plaster"),
        "swell-house" => ("swell", swell(f, r, wealth), "plaster", "turf"),
        _ => return None,
    };
    if c.shells.is_empty() { return None; }
    c.home(f, look, r.int(1, 499), wall, cover)
}

fn power(v: f64, m: f64) -> f64 {
    v.signum() * v.abs().powf(m)
}

impl Shell {
    fn round(x: f64, y: f64, z: f64, half: [f64; 3], tone: u32) -> Shell {
        Shell { at: [x, y, z], half, turn: 0.0, square: [1.0, 1.0], tone }
    }
    /// Its outline seen from above, where it is widest over the ground.
    fn outline(&self, f: &Frame) -> Vec<Point> {
        let (s, c) = self.turn.sin_cos();
        (0..24).map(|i| {
            let a = f64::from(i) / 24.0 * TAU;
            let (x, y) = (self.half[0] * power(a.cos(), self.square[1]), self.half[1] * power(a.sin(), self.square[1]));
            f.at(self.at[0] + x * c - y * s, self.at[1] + x * s + y * c)
        }).collect()
    }
}

impl Cluster {
    fn home(self, f: &Frame, look: &str, seed: u32, wall: &'static str, cover: &'static str) -> Option<Home> {
        let mut order: Vec<&Shell> = self.shells.iter().collect();
        order.sort_by(|a, b| (b.half[0] * b.half[1]).total_cmp(&(a.half[0] * a.half[1])));
        let masses = order.iter().map(|s| Mass { outline: s.outline(f), spine: vec![], eave: cm((s.at[2] + 0.35 * s.half[2]).max(0.3)), rise: cm(0.65 * s.half[2]), roof: "dome", cover }).collect();
        let list = |v: Vec<Vec<f64>>| -> Value { json!(v.iter().map(|v| v.iter().map(|&x| cm(x)).collect::<Vec<_>>()).collect::<Vec<_>>()) };
        let shells = self.shells.iter().map(|s| vec![s.at[0], s.at[1], s.at[2], s.half[0], s.half[1], s.half[2], s.turn, s.square[0], s.square[1], f64::from(s.tone)]).collect();
        let plan = json!({"kind": "pods", "look": look, "place": f.place(), "shells": list(shells), "eyes": list(self.eyes.iter().map(|v| v.to_vec()).collect()), "doors": list(self.doors.iter().map(|v| v.to_vec()).collect()),
            "legs": list(self.legs.iter().map(|v| v.to_vec()).collect()), "tubes": list(self.tubes.iter().map(|v| v.to_vec()).collect()), "gear": self.gear, "seed": seed});
        Some(Home { masses, wall, plan })
    }
    /// A ring of windows round a shell, but for what stands against it.
    fn watch(&mut self, shell: usize, from: f64, to: f64, n: u32, high: f64, size: [f64; 2]) {
        for i in 0..n {
            self.eyes.push([shell as f64, from + (to - from) * (f64::from(i) + 0.5) / f64::from(n), high, size[0], size[1]]);
        }
    }
}

/// Halley: modules on legs one behind the other, the red one in the middle larger than the others.
fn module_chain(f: &Frame, r: &mut Rng, wealth: f64) -> Cluster {
    let mut c = Cluster::default();
    let [w, d] = f.size;
    let (hw, gap, lift) = ((0.5 * w - 0.6).min(r.range(3.9, 5.2)), 1.1, 1.5);
    let n = (((d + gap) / 7.4).floor() as u32).clamp(1, 3);
    let hl = ((d - gap * f64::from(n - 1)) / f64::from(n) * 0.5).min(4.2);
    let x = r.range(-0.5, 0.5) * (w - 2.0 * hw - 1.0).max(0.0);
    let total = 2.0 * hl * f64::from(n) + gap * f64::from(n - 1);
    let red = if n > 1 { r.int(0, n - 1) } else { u32::from(wealth < 0.5) };
    for i in 0..n {
        let big = i == red;
        let tall = if big { 2.9 } else { 2.05 };
        let y = -0.5 * total + hl + f64::from(i) * (2.0 * hl + gap);
        let k = c.shells.len();
        c.shells.push(Shell { at: [x, y, lift + tall], half: [if big { hw } else { 0.9 * hw }, hl, tall], turn: 0.0, square: [0.42, 0.3], tone: if big { 1 } else { 0 } });
        c.legs.push([k as f64, 4.0]);
        for side in [0.0, PI] { c.watch(k, side - 0.5, side + 0.5, 3, if big { 0.16 } else { 0.06 }, [0.55, 0.42]); }
        if big { c.watch(k, -FRAC_PI_2 - 0.45, -FRAC_PI_2 + 0.45, 2, 0.24, [0.7, 0.6]); }
        if i > 0 { c.tubes.push([x, y - hl - gap - 0.4, x, y - hl + 0.4, lift + 1.6, 1.0]); }
    }
    c.doors.push([0.0, -FRAC_PI_2, 1.0, 2.0]);
    c.gear = vec!["steps", "mast"];
    c
}

/// Halley IV: a tube of two floors half buried along the lot, its lock in front.
fn buried_tube(f: &Frame, r: &mut Rng) -> Cluster {
    let mut c = Cluster::default();
    let [w, d] = f.size;
    let (radius, hl) = ((0.5 * w - 0.5).min(r.range(3.6, 4.6)), 0.5 * d - 1.4);
    let x = r.range(-0.5, 0.5) * (w - 2.0 * radius - 0.8).max(0.0);
    c.shells.push(Shell { at: [x, 0.6, 0.25 * radius], half: [radius, hl, radius], turn: 0.0, square: [1.0, 0.22], tone: 0 });
    for side in [0.0, PI] { c.watch(0, side - 0.62, side + 0.62, 4, 0.35, [0.45, 0.45]); }
    c.shells.push(Shell { at: [x, -hl + 0.3, 1.0], half: [1.7, 1.5, 1.5], turn: 0.0, square: [0.6, 0.6], tone: 1 });
    c.doors.push([1.0, -FRAC_PI_2, 1.0, 2.0]);
    c.gear = vec!["mast", "panels"];
    c
}

/// Two or three cabins of moulded shell round a lock.
fn pod_cluster(f: &Frame, r: &mut Rng, wealth: f64) -> Cluster {
    let mut c = Cluster::default();
    let [w, d] = f.size;
    let (hw, hd) = (0.5 * w, 0.5 * d);
    let size = (0.21 * w.min(d)).clamp(1.7, 3.0);
    let n = 2 + r.int(0, 1 + u32::from(wealth > 0.5));
    let hub = [r.range(-0.1, 0.1) * w, -0.12 * d];
    c.shells.push(Shell::round(hub[0], hub[1], 1.15, [1.45, 1.45, 1.35], 2));
    c.doors.push([0.0, -FRAC_PI_2, 1.0, 1.95]);
    let first = r.range(-0.25, 0.25);
    for i in 0..n {
        let a = first + PI * (f64::from(i) + 0.5) / f64::from(n);
        let radius = (size * r.range(0.85, 1.15)).min(0.5 * (hw - hub[0].abs() - 0.9).max(0.0) / a.cos().abs().max(0.5)).clamp(0.9_f64.min(0.9 * hw.min(hd)), 0.9 * hw.min(hd));
        // As far from the lock as the ground lets it stand.
        let far = ((hw - radius) / a.cos().abs().max(0.05)).min((hd - radius - hub[1]) / a.sin().abs().max(0.05)).min(radius + 3.4).max(radius + 0.7);
        let (x, y) = ((hub[0] + a.cos() * far).clamp(radius - hw, hw - radius), (hub[1] + a.sin() * far).clamp(radius - hd, hd - radius));
        let k = c.shells.len();
        c.shells.push(Shell { at: [x, y, 0.62 * radius + 0.35], half: [radius, radius, 0.78 * radius], turn: a, square: [0.85, 1.0], tone: r.int(0, 1) });
        c.legs.push([k as f64, 5.0]);
        c.tubes.push([hub[0] + a.cos() * 1.1, hub[1] + a.sin() * 1.1, x - a.cos() * 0.85 * radius, y - a.sin() * 0.85 * radius, 1.25, 0.85]);
        c.watch(k, -1.9, 1.9, 5, 0.12, [0.34, 0.34]);
    }
    c.gear = vec!["mast"];
    c
}

/// Palais Bulles: round rooms of several sizes run together, one on the shoulders of two, each with its eyes.
fn bubbles(f: &Frame, r: &mut Rng, wealth: f64) -> Cluster {
    let mut c = Cluster::default();
    let [w, d] = f.size;
    let (hw, hd) = (0.5 * w, 0.5 * d);
    let first = (0.3 * w.min(d)).clamp(2.4, 3.9);
    let at = [r.range(-0.6, 0.6) * (hw - first), (-hd + first + r.range(0.0, 1.0)).min(0.0)];
    c.shells.push(Shell::round(at[0], at[1], 0.35 * first, [first, first, 0.95 * first], r.int(0, 2)));
    c.doors.push([0.0, -FRAC_PI_2 + r.range(-0.2, 0.2), 1.05, 2.05]);
    c.eyes.push([0.0, -FRAC_PI_2 + 0.75, 0.25, 0.62, 0.62]);
    c.eyes.push([0.0, -FRAC_PI_2 - 0.8, 0.3, 0.5, 0.5]);
    let n = 2 + (wealth * 3.0).round() as usize;
    for _ in 0..n * 9 {
        if c.shells.len() > n { break; }
        let host = c.shells[r.int(0, c.shells.len() as u32 - 1) as usize];
        let radius = first * r.range(0.55, 0.88);
        let a = r.range(-0.4, PI + 0.4);
        let gap = 0.78 * (host.half[0] + radius);
        let (x, y) = (host.at[0] + a.cos() * gap, host.at[1] + a.sin() * gap);
        if x.abs() > hw - radius || y.abs() > hd - radius || c.shells.iter().any(|s| (s.at[0] - x).hypot(s.at[1] - y) < 0.62 * (s.half[0] + radius)) { continue; }
        let k = c.shells.len();
        // A room now and then sits higher, on the back of its neighbours.
        let z = radius * r.range(0.3, 0.45) + if k > 1 && r.chance(0.35) { 0.9 * host.half[2] } else { 0.0 };
        c.shells.push(Shell::round(x, y, z, [radius, radius * r.range(0.9, 1.1), 0.95 * radius], r.int(0, 2)));
        for turn in [a - 0.5, a + 0.45] { c.eyes.push([k as f64, turn, r.range(0.15, 0.45), 0.24 * radius, 0.24 * radius]); }
    }
    c
}

/// Lovag's bubbles heaped into a hill of rooms: each ring of them stands on the one below and a little inside it, so that
/// the roof of a room is the terrace of the next.
fn bubble_hill(f: &Frame, r: &mut Rng, wealth: f64) -> Cluster {
    let mut c = Cluster::default();
    let [w, d] = f.size;
    let reach = [0.5 * w - 0.2, 0.5 * d - 0.2];
    let levels = 3 + (wealth * 2.0 + r.float()).round() as u32;
    let size = (0.36 * reach[0].min(reach[1]) + 0.55).clamp(1.9, 3.1);
    let mut start = -FRAC_PI_2;
    for i in 0..levels {
        let t = f64::from(i) / f64::from(levels);
        let ring = [(reach[0] - size) * (1.0 - 0.86 * t), (reach[1] - size) * (1.0 - 0.86 * t)];
        let round = PI * (ring[0] + ring[1]);
        let n = ((round / (1.45 * size)) as u32).clamp(1, 9);
        // The heart of each floor, behind its rooms.
        let heart = [ring[0] + 0.25 * size, ring[1] + 0.25 * size];
        let z = 2.35 * f64::from(i);
        if n > 2 { c.shells.push(Shell { at: [0.0, 0.0, z + 1.0], half: [heart[0].max(1.5), heart[1].max(1.5), 1.9], turn: 0.0, square: [0.7, 1.0], tone: 0 }); }
        for j in 0..n {
            let a = start + TAU * f64::from(j) / f64::from(n) + if j > 0 { r.range(-0.1, 0.1) } else { 0.0 };
            let radius = (size * r.range(0.82, 1.08)).min(0.95 * reach[0].min(reach[1]));
            let (x, y) = if n > 2 { (a.cos() * ring[0], a.sin() * ring[1]) } else { (a.cos() * 0.4 * size * f64::from(n - 1), a.sin() * 0.4 * size * f64::from(n - 1)) };
            let (x, y) = (x.clamp(radius - reach[0], reach[0] - radius), y.clamp(radius - reach[1], reach[1] - radius));
            let k = c.shells.len();
            c.shells.push(Shell { at: [x, y, z + 0.9], half: [radius, radius, if i == 0 { 2.0 } else { 1.75 } * r.range(0.95, 1.12)], turn: a, square: [0.9, 1.0], tone: r.int(0, 2) });
            if i == 0 && j == 0 {
                c.doors.push([k as f64, 0.0, 1.1, 2.1]);
            } else if r.chance(0.82) {
                c.eyes.push([k as f64, r.range(-0.25, 0.25), 0.16, 0.34 * radius, 0.3 * radius]);
            }
        }
        start += PI / f64::from(n.max(2)) + r.range(-0.15, 0.15);
    }
    c
}

/// Vetsch: vaults under grass round a hollow, each looking out by one wide eye.
fn swell(f: &Frame, r: &mut Rng, wealth: f64) -> Cluster {
    let mut c = Cluster::default();
    let [w, d] = f.size;
    let (hw, hd) = (0.5 * w, 0.5 * d);
    let n = if w > 11.0 { 2 + u32::from(wealth > 0.45) } else { 1 + u32::from(d > 13.0) };
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    for i in 0..n {
        let (rx, ry) = ((hw * if n > 1 { r.range(0.56, 0.66) } else { 0.96 }).min(5.6), (hd * r.range(0.44, 0.56)).min(5.4));
        let t = if n > 1 { f64::from(i) / f64::from(n - 1) } else { 0.0 };
        let x = side * (1.0 - 2.0 * t) * (hw - rx) * if n > 2 && i == 1 { 0.0 } else { 1.0 };
        let y = if i == 0 { -hd + ry + 0.6 } else if n > 2 && i == 1 { hd - ry } else { -0.1 * hd + r.range(0.0, 0.3) * hd };
        let k = c.shells.len();
        c.shells.push(Shell { at: [x, y.min(hd - ry), 0.15], half: [rx, ry, r.range(2.9, 3.5)], turn: r.range(-0.12, 0.12), square: [0.85, 1.0], tone: 0 });
        // Its wide eye looks to the street, the door beside it.
        let face = -FRAC_PI_2 + r.range(-0.12, 0.12);
        c.eyes.push([k as f64, face + if i == 0 { 0.32 } else { 0.0 }, 0.42, 0.27 * rx, 0.95]);
        if i == 0 { c.doors.push([0.0, face - 0.42, 1.05, 2.1]); }
        c.eyes.push([k as f64, face + PI, 0.42, 0.22 * rx, 0.8]);
    }
    c
}
