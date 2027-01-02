//! Homes cut in stone: battered masses in steps, a terrace on each, a portal
//! drawn back in the wall. The dwarves' street is one long front; the duergar
//! close a yard of work behind one gate; the drow build high and narrow,
//! without a roof. Drawn by `web/src/render/shapes/hewn.ts`.
use super::{Frame, Ground, Home, Mass, Site, cm};
use crate::rng::Rng;
use serde_json::{Value, json};

pub(super) const DWARF: Ground = Ground { long: [7.0, 18.0], deep: [8.0, 17.0], garden: [0.0, 0.6], fill: true };
pub(super) const DUERGAR: Ground = Ground { long: [9.0, 20.0], deep: [10.0, 20.0], garden: [0.0, 0.4], fill: true };
pub(super) const DROW: Ground = Ground { long: [5.0, 13.0], deep: [7.0, 14.0], garden: [0.0, 0.5], fill: true };

/// A mass, its roof and what opens in it, in the frame of the ground.
#[derive(Default)]
struct Cut {
    masses: Vec<[f64; 10]>,
    portals: Vec<Value>,
    holes: Vec<Value>,
    piers: Vec<Value>,
    stacks: Vec<[f64; 5]>,
}

impl Cut {
    /// x0, y0, x1, y1; foot and top; batter; parapet; rise of a stone roof.
    fn mass(&mut self, [x0, y0, x1, y1]: [f64; 4], [z0, z1]: [f64; 2], batter: f64, parapet: f64, rise: f64) -> usize {
        self.masses.push([x0, y0, x1, y1, z0, z1, batter, parapet, rise, 0.0]);
        self.masses.len() - 1
    }
    fn portal(&mut self, mass: usize, at: f64, size: [f64; 2], steps: usize, pointed: bool) {
        self.portals.push(json!([mass, cm(at), cm(size[0]), cm(size[1]), steps, u8::from(pointed)]));
    }
    fn hole(&mut self, mass: usize, side: usize, at: f64, sill: f64, size: [f64; 2], pointed: bool) {
        self.holes.push(json!([mass, side, cm(at), cm(sill), cm(size[0]), cm(size[1]), u8::from(pointed)]));
    }
    fn pier(&mut self, mass: usize, at: f64, width: f64, out: f64) {
        self.piers.push(json!([mass, cm(at), cm(width), cm(out)]));
    }
    /// Half width of the front of a mass at a height.
    fn half(&self, mass: usize, z: f64) -> f64 {
        let m = self.masses[mass];
        0.5 * (m[2] - m[0]) - m[6] * (z - m[4])
    }
    /// Groups of slits over the free stretches of a front, one group for each `every` metres, clear of `taken` (centre, half width).
    fn slits(&mut self, r: &mut Rng, mass: usize, side: usize, sill: f64, size: [f64; 2], count: usize, every: f64, taken: &[[f64; 2]], pointed: bool) {
        let m = self.masses[mass];
        let half = (if side % 2 == 0 { m[2] - m[0] } else { m[3] - m[1] }) * 0.5 - m[6] * (sill + size[1] - m[4]) - 0.55;
        let step = size[0] * if count > 1 { 2.1 } else { 1.0 };
        let wide = 0.5 * (step * (count as f64 - 1.0) + size[0]);
        let n = ((2.0 * half / every).round() as usize).max(1);
        for i in 0..n {
            let at = -half + 2.0 * half * (i as f64 + 0.5) / n as f64 + r.range(-0.12, 0.12);
            if at.abs() + wide > half || taken.iter().any(|t| (t[0] - at).abs() < t[1] + wide + 0.35) { continue; }
            for k in 0..count { self.hole(mass, side, at + step * (k as f64 - 0.5 * (count as f64 - 1.0)), sill, size, pointed); }
        }
    }
    fn home(self, f: &Frame, people: &str, [band, chamfer]: [f64; 2], seed: impl Into<Value>) -> Home {
        let masses = self.masses.iter().map(|&[x0, y0, x1, y1, _, z1, _, _, rise, roof]| Mass {
            outline: f.rect(x0, y0, x1, y1), spine: if rise > 0.0 && roof == 1.0 { vec![f.at(0.5 * (x0 + x1), y0), f.at(0.5 * (x0 + x1), y1)] } else { vec![] }, eave: z1, rise,
            roof: if rise == 0.0 { "flat" } else if roof == 1.0 { "gable" } else if roof == 2.0 { "shed" } else { "hip" }, cover: "stone",
        }).collect();
        let round = |v: &[f64]| v.iter().map(|&v| (v * 1000.0).round() / 1000.0).collect::<Vec<_>>();
        Home { masses, wall: "stone", plan: json!({"kind": "hewn", "people": people, "place": f.place(), "masses": self.masses.iter().map(|m| round(m)).collect::<Vec<_>>(),
            "portals": self.portals, "holes": self.holes, "piers": self.piers, "stacks": self.stacks.iter().map(|s| round(s)).collect::<Vec<_>>(), "band": band, "chamfer": chamfer, "seed": seed.into()}) }
    }
}

pub(super) fn dwarf(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let ([w, d], wealth) = (f.size, site.wealth.clamp(0.0, 1.0));
    if w < 6.0 || d < 6.5 { return None; }
    let mut r = Rng::new(site.seed).fork("shape-dwarf");
    let seed = r.int(1, 499);
    let mut c = Cut::default();
    let (hx, y0, y1) = (0.5 * w, -0.5 * d, 0.5 * d);
    let batter = r.range(0.06, 0.1);
    let tiers = if wealth < 0.28 { 1 } else if wealth < 0.72 || w < 9.0 { 2 } else { 3 };
    // The hall on the street: one storey, tall for them, walls a metre thick.
    let hall = r.range(3.7, 4.5) + 0.5 * wealth;
    let low = c.mass([-hx, y0, hx, y1], [0.0, hall], batter, if tiers > 1 { r.range(0.65, 0.9) } else { 0.0 }, if tiers > 1 { 0.0 } else { r.range(0.3, 0.38) * w });
    if tiers == 1 { c.masses[low][9] = 1.0; }
    let (door, steps) = ([r.range(1.25, 1.5) + 0.35 * wealth, r.range(1.95, 2.15) + 0.45 * wealth], if tiers == 1 { 1 } else { tiers });
    let gate = 0.5 * door[0] + 0.24 * steps as f64;
    let free = (c.half(low, hall) - gate - 1.1).max(0.0);
    let at = if w > 8.5 { free * r.range(-0.55, 0.55) } else { free * r.range(-0.3, 0.3) };
    c.portal(low, at, door, steps, false);
    let mut taken = vec![[at, gate]];
    if tiers > 1 {
        // Two piers carry the terrace on either side of the portal; the largest fronts have one at each end.
        let wide = r.range(0.55, 0.8);
        for s in [-1.0, 1.0] {
            let p = at + s * (gate + 0.5 * wide + 0.3);
            if p.abs() + 0.5 * wide < c.half(low, hall) { c.pier(low, p, wide, 0.16); taken.push([p, 0.5 * wide]); }
            let e = s * (c.half(low, hall) - 0.5 * wide - 0.05);
            if w > 11.0 && (e - at).abs() > gate + 2.4 * wide { c.pier(low, e, wide, 0.16); taken.push([e, 0.5 * wide]); }
        }
    }
    let slit = [r.range(0.24, 0.32), r.range(0.95, 1.3)];
    let trio = if r.chance(0.55) { 3 } else { 2 };
    let sill = hall - slit[1] - r.range(0.75, 1.0);
    c.slits(&mut r, low, 0, sill, slit, trio, 3.4, &taken, false);
    for side in 1..4 { c.slits(&mut r, low, side, hall - slit[1] - 0.8, slit, 1, 4.6, &[], false); }
    // Each storey stands back from the one below, and off its middle.
    let (mut box_, mut z) = ([-hx, y0, hx, y1], hall);
    for tier in 1..tiers {
        let inset = batter * (z - if tier == 1 { 0.0 } else { hall });
        let [a, b, e, g] = box_;
        let front = r.range(1.5, 2.3);
        let spare = (e - a - 2.0 * inset - 1.1) * if tiers == 2 { r.range(0.3, 0.45) } else if tier == 1 { r.range(0.12, 0.25) } else { r.range(0.32, 0.45) };
        let left = spare * r.range(0.1, 0.9);
        box_ = [a + inset + 0.55 + left, b + inset + front, e - inset - 0.55 - (spare - left), g - inset - 0.55];
        if box_[2] - box_[0] < 3.2 || box_[3] - box_[1] < 3.2 { break; }
        let tall = r.range(2.7, 3.2);
        let last = tier + 1 == tiers;
        let m = c.mass(box_, [z, z + tall], batter, if last { 0.0 } else { 0.7 }, if last { r.range(0.34, 0.44) * (box_[2] - box_[0] - 2.0 * batter * tall) } else { 0.0 });
        if last { c.masses[m][9] = 1.0; }
        // A way out on the terrace, as a wide light, and slits beside it.
        let out = (c.half(m, z + tall) - 1.1).max(0.0) * r.range(-0.6, 0.6);
        c.hole(m, 0, out, z + 0.12, [0.95, 1.85], false);
        c.slits(&mut r, m, 0, z + 0.95, [slit[0], 1.05], 2, 2.6, &[[out, 0.5]], false);
        for side in [1, 3] { c.slits(&mut r, m, side, z + 0.95, [slit[0], 1.05], 1, 3.6, &[], false); }
        z += tall;
    }
    // Forge and kitchen: square stacks at the back.
    let back = y1 - batter * hall - 1.2;
    let size = r.range(0.95, 1.25);
    let side = if r.chance(0.5) { 1.0 } else { -1.0 };
    for i in 0..1 + usize::from(wealth > 0.4) {
        // One at each end, clear of the gable between them.
        let x = side * if i == 0 { 1.0 } else { -1.0 } * (c.half(low, hall) - 0.6 * size);
        // It rises from the roof it crosses.
        let foot = c.masses.iter().filter(|m| x > m[0] && x < m[2] && back > m[1] && back < m[3]).map(|m| m[5]).fold(0.0, f64::max);
        c.stacks.push([x, back, foot, (z - foot).max(0.0) + r.range(1.3, 2.0), size]);
    }
    Some(c.home(&f, "dwarf", [0.24, 0.55], seed))
}

pub(super) fn duergar(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let ([w, d], wealth) = (f.size, site.wealth.clamp(0.0, 1.0));
    if w < 7.0 || d < 7.5 { return None; }
    let mut r = Rng::new(site.seed).fork("shape-duergar");
    let seed = r.int(1, 499);
    let mut c = Cut::default();
    let (hx, y0, y1) = (0.5 * w, -0.5 * d, 0.5 * d);
    let batter = r.range(0.035, 0.06);
    let yard = d > 11.5 && w > 9.0;
    // The work range at the back, its long roof of slabs and the stacks of its furnaces.
    let deep = if yard { (0.46 * d).clamp(5.0, 8.0) } else { d };
    let tall = r.range(4.6, 5.6) + 1.2 * wealth;
    let range = c.mass([-hx, y1 - deep, hx, y1], [0.0, tall], batter, 0.0, r.range(1.0, 1.5));
    let gate = [r.range(1.9, 2.5), r.range(2.35, 2.75)];
    let slit = [0.34, 0.6];
    if yard {
        let wall = r.range(2.9, 3.5);
        let wing = r.range(3.2, 4.0);
        let side = if r.chance(0.5) { 1.0 } else { -1.0 };
        // Barracks along one side, a wall on the others, one gate.
        let ends = if side > 0.0 { [hx - wing, hx] } else { [-hx, wing - hx] };
        let barracks = c.mass([ends[0], y0, ends[1], y1 - deep + 0.4], [0.0, tall - 1.1], batter, 0.0, 0.7);
        c.slits(&mut r, barracks, 0, tall - 2.2, slit, 1, 1.6, &[], false);
        c.slits(&mut r, barracks, if side > 0.0 { 3 } else { 1 }, 1.9, slit, 1, 2.2, &[], false);
        let front = if side > 0.0 { [-hx, hx - wing + 0.2] } else { [wing - hx - 0.2, hx] };
        let curtain = c.mass([front[0], y0, front[1], y0 + 1.0], [0.0, wall], 0.02, 0.0, 0.0);
        let room = (0.5 * (front[1] - front[0]) - 0.5 * gate[0] - 0.9).max(0.0);
        c.portal(curtain, room * r.range(-0.4, 0.4), gate, 1, false);
        let far = if side > 0.0 { [-hx, 0.7 - hx] } else { [hx - 0.7, hx] };
        c.mass([far[0], y0 + 1.0, far[1], y1 - deep + 0.2], [0.0, wall], 0.0, 0.0, 0.0);
        c.portal(range, -side * 0.18 * w, [1.5, 2.0], 1, false);
        c.slits(&mut r, range, 0, tall - 1.7, slit, 1, 2.0, &[], false);
    } else {
        let room = (hx - 0.5 * gate[0] - 1.2).max(0.0);
        let at = room * r.range(-0.6, 0.6);
        c.portal(range, at, gate, 2, false);
        c.slits(&mut r, range, 0, tall - 1.5, slit, 1, 1.9, &[[at, if gate[1] + 0.5 > tall - 1.5 { gate[0] } else { 0.0 }]], false);
    }
    for side in 1..4 { c.slits(&mut r, range, side, tall - 1.5, slit, 1, 2.6, &[], false); }
    let n = 1 + usize::from(w > 11.0) + usize::from(wealth > 0.55 && w > 13.0);
    for i in 0..n {
        let x = -hx + w * (i as f64 + r.range(0.35, 0.65)) / n as f64;
        c.stacks.push([x, y1 - 0.5 * deep + r.range(-0.6, 0.6), tall + 0.3, r.range(3.0, 4.6) + 1.5 * wealth, r.range(1.1, 1.5)]);
    }
    Some(c.home(&f, "duergar", [0.16, 0.0], seed))
}

pub(super) fn drow(site: &Site) -> Option<Home> {
    let f = Frame::of(site);
    let ([w, d], wealth) = (f.size, site.wealth.clamp(0.0, 1.0));
    if w < 4.5 || d < 6.0 { return None; }
    let mut r = Rng::new(site.seed).fork("shape-drow");
    let seed = r.int(1, 499);
    let mut c = Cut::default();
    let (hx, y0, y1) = (0.5 * w, -0.5 * d, 0.5 * d);
    let batter = r.range(0.035, 0.055);
    // A tall body, a taller and thinner one rising out of it; the rich have a third.
    let base = r.range(6.2, 7.8) + 2.2 * wealth;
    let low = c.mass([-hx, y0, hx, y1], [0.0, base], batter, r.range(0.9, 1.3), 0.0);
    let door = [r.range(0.95, 1.15) + 0.25 * wealth, r.range(2.6, 2.9) + 0.6 * wealth];
    let steps = 2 + usize::from(wealth > 0.45);
    let gate = 0.5 * door[0] + 0.24 * steps as f64;
    let at = (c.half(low, base) - gate - 0.9).max(0.0) * r.range(-0.7, 0.7);
    c.portal(low, at, door, steps, true);
    let lancet = [r.range(0.3, 0.4), r.range(1.9, 2.6)];
    let sill = (door[1] + 0.24 * steps as f64 + 0.6).max(base - lancet[1] - 1.0);
    c.slits(&mut r, low, 0, sill.min(base - lancet[1] - 0.45), lancet, 1, 1.35, &[], true);
    for side in [1, 2, 3] { c.slits(&mut r, low, side, base - lancet[1] - 0.8, lancet, 1, 2.8, &[], true); }
    let (mut z, mut box_) = (base, [-hx, y0, hx, y1]);
    let bodies = 1 + usize::from(w > 7.0 && wealth > 0.4);
    for i in 0..bodies {
        let inset = batter * if i == 0 { base } else { z - base };
        let [a, b, e, g] = box_;
        let wide = ((e - a - 2.0 * inset) * r.range(0.42, 0.6)).clamp(2.6, 5.2);
        let room = (e - a - 2.0 * inset - wide - 0.9).max(0.0);
        let left = a + inset + 0.45 + room * if r.chance(0.5) { r.range(0.0, 0.25) } else { r.range(0.75, 1.0) };
        let front = b + inset + r.range(0.6, 1.4);
        box_ = [left, front, left + wide, (front + wide * r.range(1.0, 1.4)).min(g - inset - 0.45)];
        if box_[3] - box_[1] < 2.2 { break; }
        let tall = r.range(3.8, 5.6) + 2.0 * wealth;
        let last = i + 1 == bodies;
        let m = c.mass(box_, [z, z + tall], 0.05, if last { 0.0 } else { 0.8 }, if last { wide * r.range(0.8, 1.25) } else { 0.0 });
        if last { c.masses[m][9] = 2.0; }
        c.slits(&mut r, m, 0, z + 1.1, [lancet[0], (tall - 2.0).min(3.2)], 1, 1.2, &[], true);
        for side in [1, 3] { c.slits(&mut r, m, side, z + 1.3, lancet, 1, 1.8, &[], true); }
        z += tall;
    }
    Some(c.home(&f, "drow", [0.0, 0.35], seed))
}
