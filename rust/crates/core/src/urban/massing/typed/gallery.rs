//! The galleries of a documented house: a roof on posts along its street wall or round its court, of one storey or several, its
//! posts joined by arches where the type has them (the page cuts the arches: houseTypeFront.ts `galleries`).
use super::*;
use crate::urban::forms::house_plans::{Porch, PorchPlace};

/// A wall a gallery stands against: its middle, its way along and the way it looks.
pub(super) struct Wall {
    pub mid: Point,
    pub along: Point,
    pub out: Point,
    pub wide: f64,
}

/// The order in which the ranges of a court get theirs.
#[derive(Clone, Copy)]
pub(super) enum Range { Back = 1, Front = 2, Side = 3 }

/// Widest bay of an arcade (m).
const SPAN: f64 = 3.0;

fn dot(a: Point, b: Point) -> f64 { a.x * b.x + a.y * b.y }
/// Least and greatest place of a ring along a way.
fn reach(ring: &[Point], way: Point) -> (f64, f64) {
    ring.iter().map(|&p| dot(p, way)).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), v| (l.min(v), h.max(v)))
}

impl House {
    /// The gallery along a wall of a body of `floors` storeys, and its arches for the page.
    pub(super) fn gallery(&self, w: &Wall, depth: f64, porch: &Porch, floors: u32) -> (Vec<Vol>, Option<Value>) {
        // From the wall into the house.
        let at = |s: f64, d: f64| Point { x: w.mid.x + w.along.x * s - w.out.x * d, y: w.mid.y + w.along.y * s - w.out.y * d };
        let quad = |s0: f64, s1: f64, d0: f64, d1: f64| vec![at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)];
        let arched = porch.arch.is_some();
        let (thick, wall) = if arched { (0.36, self.wall) } else if porch.posts == "stone" { (0.3, "stone") } else { (0.16, "wood") };
        let (n, half) = (porch.floors.min(floors).max(1), w.wide / 2.0);
        let level = |k: u32| if k == 0 { 0.0 } else { self.height(k) };
        let bays = (w.wide / if arched { self.t.bay.min(SPAN) } else { self.t.bay }).round().max(1.0);
        // One storey high, its roof leans on the wall under the next windows; higher, it ends under the eaves of the house.
        let steep = self.pitch.clamp(0.0, 18.0);
        let flat = self.t.roof.form == Form::Terrace;
        let (low, pitch) = if n == 1 { ((self.ground - 0.25).min(if arched { 3.6 } else { 2.5 }), steep) } else {
            let (top, fall) = (self.height(n) - 0.05, if flat { 0.0 } else { depth * steep.to_radians().tan() });
            let low = (top - fall).max(level(n - 1) + 2.05).min(top);
            (low, ((top - low) / depth).atan().to_degrees())
        };
        let mut vols: Vec<Vol> = (0..=bays as usize).map(|k| {
            let s = (k as f64 / bays - 0.5) * (w.wide - thick);
            self.part(quad(s - thick / 2.0, s + thick / 2.0, -depth, thick - depth), 0.0, low - 0.1, wall)
        }).collect();
        for k in 1..n {
            let z = level(k);
            vols.push(self.part(quad(-half, half, -depth, -0.01), z - 0.14, z, "wood"));
            for (from, to) in [(0.4, 0.45), (0.86, 0.94)] { vols.push(self.part(quad(-half, half, 0.02 - depth, 0.08 - depth), z + from, z + to, "wood")); }
        }
        let mut lines = vec![];
        if arched {
            let (a, b) = (at(-half, thick / 2.0 - depth), at(half, thick / 2.0 - depth));
            for k in 0..n {
                // The wall over the heads of its arches.
                let under = if k + 1 == n { low - 0.1 } else { level(k + 1) - 0.14 };
                vols.push(self.part(quad(-half, half, -depth, thick - depth), under - 0.3, under, wall));
                lines.push([a.x, a.y, b.x, b.y, level(k), under - 0.3].map(round2));
            }
        }
        let roof = Vol { minor: true, openings: "none", wall: "wood", pitch, ..self.body(quad(-half, half, -depth, -0.01), 1, low - 0.1, low) };
        vols.push(if flat { roof } else { Vol { overhang: 0.15, ..self.shed(roof, w.along, Point { x: -w.out.x, y: -w.out.y }) } });
        (vols, porch.arch.as_ref().map(|shape| json!({"shape": shape, "thick": thick, "bays": bays as u32, "lines": lines})))
    }

    /// The gallery of one range on the court, which lies `towards` it. It takes its place from the court, never more than a third of it.
    pub(super) fn on_court(&self, range: Range, ring: &[Point], towards: Point, floors: u32, m: &Input) -> (Vec<Vol>, Option<Value>) {
        let none = (vec![], None);
        let (Some(porch), Some(court)) = (self.t.porch.as_ref().filter(|p| p.on == PorchPlace::Court), &self.t.court) else { return none };
        if court.gallery < range as u32 { return none; }
        // Its own wall there, which seldom stands square to the street.
        let way = |a: Point, b: Point| { let (e, k) = (Point { x: b.x - a.x, y: b.y - a.y }, (b.x - a.x).hypot(b.y - a.y).max(1e-9)); scale_to(perp(Point { x: e.x / k, y: e.y / k }), towards) };
        let Some((out, _)) = ring.iter().zip(ring.iter().cycle().skip(1))
            .filter(|(a, b)| (b.x - a.x).hypot(b.y - a.y) > 0.5)
            .map(|(&a, &b)| (way(a, b), dot(a, towards).min(dot(b, towards))))
            .filter(|(out, _)| dot(*out, towards) > 0.8)
            .max_by(|a, b| a.1.total_cmp(&b.1)) else { return none };
        let along = perp(out);
        let face = reach(ring, out).1;
        let (mut from, mut to) = reach(ring, along);
        let own = (from + to) / 2.0;
        let others: Vec<_> = m.parts.iter().filter(|(_, label)| *label == "building").map(|(s, _)| (reach(&s.outer, out), reach(&s.outer, along)))
            .filter(|(d, _)| d.1 > face + 0.5).collect();
        // The court ends at the range across from it, else it is as small as they come.
        let end = others.iter().filter(|(d, s)| d.0 > face + 1.0 && s.0 < to - 0.5 && s.1 > from + 0.5).map(|(d, _)| d.0).fold(f64::INFINITY, f64::min);
        let depth = self.gallery.min((if end.is_finite() { end - face } else { court.side[0] }) * 0.33);
        if depth < 0.6 { return none; }
        for (_, s) in others.iter().filter(|(d, _)| d.0 < face + depth) {
            if (s.0 + s.1) / 2.0 < own { from = from.max(s.1); } else { to = to.min(s.0); }
        }
        if to - from < 1.5 { return none; }
        let s = (from + to) / 2.0;
        let mid = Point { x: out.x * face + along.x * s, y: out.y * face + along.y * s };
        self.gallery(&Wall { mid, along, out, wide: to - from - 0.04 }, depth, porch, floors)
    }
}
