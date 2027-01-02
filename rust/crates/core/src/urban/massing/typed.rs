//! A town house of a documented type (`forms::house_types`): its street range
//! raised whole, with the ground floor set back under a jetty or a walk, its
//! gable, its cross roof and its stacks, and what the renderer needs to draw
//! its street wall (`front`).
use super::*;
use super::roofing::{Frontage, street_walls};
use super::super::forms::roof::{brisis, plain};
mod gallery;
use gallery::{Range, Wall};
use super::super::forms::house_types::{Fit, Form, Gable, Hearth, Home, HouseType, Laid, Ridge, Roof as TypeRoof, Smoke, Trade};

/// The street wall of a laid house, looking away from its body.
pub(super) fn front(h: &Laid, body: &Shape) -> Frontage {
    let [a, b] = h.wall;
    let (c, long) = (super::super::geometry::centroid(body), (b.x - a.x).hypot(b.y - a.y).max(1e-9));
    let axis = Point { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
    let n = perp(axis);
    let side = if (c.x - a.x) * n.x + (c.y - a.y) * n.y > 0.0 { -1.0 } else { 1.0 };
    Frontage { axis, outward: Point { x: n.x * side, y: n.y * side } }
}

/// An axis, turned the way of `to`.
fn scale_to(axis: Point, to: Point) -> Point {
    if axis.x * to.x + axis.y * to.y < 0.0 { Point { x: -axis.x, y: -axis.y } } else { axis }
}

/// Height to stand in under a roof, what its rafters and floor take, and the width that makes a room (m).
const STAND: f64 = 1.9;
const RAFTERS: f64 = 0.25;
const USEFUL: f64 = 1.9;
/// What the posts of a walk carry under the roof of a house of one floor (m): thinner than the beam the page draws there.
const PLATE: f64 = 0.15;

/// What the lot drew inside its type, once for every part of the house.
pub(super) struct House {
    t: &'static HouseType,
    who: &'static Trade,
    /// Depth of its porch on the street (m).
    porch: f64,
    /// Its street range stands without its court or its yard.
    alone: bool,
    /// Depth its gallery round the court would have (m).
    gallery: f64,
    /// Height of its floor over the ground, on posts (m).
    posts: f64,
    pub(super) floors: u32,
    ground: f64,
    storey: f64,
    pitch: f64,
    /// Height of the wall round a terrace.
    parapet: f64,
    /// The limewash of its plastered walls.
    pub(super) wash: Option<&'static str>,
    pub(super) wall: &'static str,
    cover: &'static str,
    tone: f64,
}

impl House {
    /// `seed`: the lot's, or its building campaign's (houses put up together share these draws).
    pub(super) fn draw(Laid { home: Home { t, who, fit }, porch, .. }: Laid, m: &Input, seed: &str, tone: f64) -> House {
        let mut r = Rng::new(seed).fork("house-type");
        let corner = if m.fronts.len() > 1 { 0.1 } else { 0.0 };
        let means = 0.6 * m.wealth + 0.4 * m.pressure.clamp(0.0, 1.0) + corner;
        House {
            t,
            who,
            porch,
            alone: fit == Fit::Alone,
            gallery: t.porch.as_ref().map_or(0.0, |p| r.fork("gallery").range(p.depth[0], p.depth[1])),
            posts: r.fork("posts").range(t.posts[0], t.posts[1]),
            floors: t.storeys(means, &mut r).min(who.floors.unwrap_or(u32::MAX).max(t.lowest())),
            ground: r.range(t.ground[0], t.ground[1]),
            storey: r.range(t.storey[0], t.storey[1]),
            pitch: r.range(t.roof.pitch[0], t.roof.pitch[1]),
            wall: t.wall(m.wealth, &mut r),
            cover: t.cover(m.wealth, &mut r),
            parapet: r.range(t.roof.parapet[0], t.roof.parapet[1]),
            wash: t.wash(&mut r),
            tone,
        }
    }
    pub(super) fn composed(&self) -> bool { !self.alone && self.t.composed() }
    fn height(&self, floors: u32) -> f64 {
        self.ground + self.storey * floors.saturating_sub(1) as f64
    }
    fn body(&self, ring: Vec<Point>, n: u32, base: f64, eave: f64) -> Vol {
        let axis = min_frame(&ring).map_or(Point { x: 1.0, y: 0.0 }, |f| f.u);
        Vol {
            ring, n, eave, base, axis, high: perp(axis), cover: self.cover, wall: self.wall, tone: self.tone, pitch: self.pitch,
            roof: Roof { kind: "flat", rise: 0.0, ridges: vec![] }, form_roof: "flat", parapet: 0.0, features: vec![], overhang: 0.0, trim: "",
            form: "", stilts: self.posts, body: 1.0, stack: false, eaves: None, pans: None, pan_lines: vec![], pan_snow_sources: vec![],
            roof_input: None, gables: vec![], minor: false, openings: "",
        }
    }
    fn part(&self, ring: Vec<Point>, base: f64, eave: f64, wall: &'static str) -> Vol {
        Vol { minor: true, openings: "none", wall, cover: wall, ..self.body(ring, 1, base, eave) }
    }
    fn roofed(&self, v: Vol, kind: &'static str, axis: Point, high: Point) -> Vol { self.under(v, kind, self.pitch, axis, high) }

    fn under(&self, mut v: Vol, kind: &'static str, pitch: f64, axis: Point, high: Point) -> Vol {
        // Between party walls a mansard has two sides.
        let kind = if kind == "mansard" && self.t.yard.is_none() { "mansardgable" } else { kind };
        v.pitch = pitch;
        v.roof = roof_of(&v.ring, plain(kind), pitch, axis, high);
        (v.form_roof, v.axis, v.high) = (if matches!(kind, "gablet" | "mansard" | "mansardgable") && v.roof.kind == plain(kind) { kind } else { v.roof.kind }, axis, high);
        v
    }

    fn shed(&self, mut v: Vol, axis: Point, high: Point) -> Vol {
        v.roof = roof_of(&v.ring, "shed", v.pitch, axis, high);
        (v.form_roof, v.axis, v.high) = (v.roof.kind, axis, high);
        v
    }

    /// Another body of a house whose plan lays the whole lot: a range of its court, as high as the type makes it, or a house of
    /// its yard with what it has of its own.
    pub(super) fn rest(&self, ring: &[Point], front: Frontage, house: &[Point], m: &Input) -> (Vec<Vol>, Option<Value>) {
        let t = self.t;
        let dot = |a: Point, b: Point| a.x * b.x + a.y * b.y;
        let Some(frame) = min_frame(ring) else { return (vec![], None) };
        let long = if frame.half_l >= frame.half_w { frame.u } else { perp(frame.u) };
        let middle = |r: &[Point]| Point { x: r.iter().map(|p| p.x).sum::<f64>() / r.len() as f64, y: r.iter().map(|p| p.y).sum::<f64>() / r.len() as f64 };
        let (c, h) = (middle(ring), middle(house));
        let off = Point { x: c.x - h.x, y: c.y - h.y };
        if let Some(court) = &t.court {
            let side = dot(long, front.axis).abs() < 0.7;
            let n = court.floors.get(if side { "side" } else { "back" }).copied().unwrap_or(self.floors);
            let body = self.body(ring.to_vec(), n, 0.0, self.height(n));
            // Its roof falls to the court.
            let away = if side { scale_to(front.axis, off) } else { scale_to(front.outward, off) };
            let (mut vols, arches) = self.on_court(if side { Range::Side } else { Range::Back }, ring, Point { x: -away.x, y: -away.y }, n, m);
            vols.push(self.covered(body, &t.roof, self.pitch, long, away));
            return (vols, arches);
        }
        // Which of the bodies it is: the nearest in size.
        let size = |u: Point| { let along = || ring.iter().map(|&p| dot(p, u)); along().fold(f64::NEG_INFINITY, f64::max) - along().fold(f64::INFINITY, f64::min) };
        let (w, d) = (size(front.axis), size(front.outward));
        let apart = |r: [f64; 2], v: f64| (r[0] - v).max(v - r[1]).max(0.0);
        let Some(own) = t.yard.iter().flat_map(|y| &y.set[1..]).min_by(|a, b| (apart(a.size[0], w) + apart(a.size[1], d)).total_cmp(&(apart(b.size[0], w) + apart(b.size[1], d)))) else { return (vec![], None) };
        let n = own.floors.unwrap_or(if own.must { self.floors } else { 1 });
        let mut body = self.body(ring.to_vec(), n, 0.0, self.height(n));
        if let Some(walls) = &own.walls { body.wall = HouseType::way(walls, m.wealth, &mut Rng::new(m.seed).fork("body-walls")); }
        let roof = own.roof.as_ref().unwrap_or(&t.roof);
        let pitch = if own.roof.is_some() { (roof.pitch[0] + roof.pitch[1]) / 2.0 } else { self.pitch };
        let axis = if roof.ridge == Ridge::Across { front.outward } else { front.axis };
        (vec![self.covered(body, roof, pitch, axis, scale_to(perp(axis), off))], None)
    }

    fn covered(&self, v: Vol, roof: &TypeRoof, pitch: f64, axis: Point, high: Point) -> Vol {
        if roof.form == Form::Terrace { return Vol { parapet: self.parapet, ..v }; }
        self.under(v, roof.form.kind(), pitch, axis, high)
    }

    /// The rear wing: lower than the street range, its ridge at right angles to the street.
    /// `street`: it stands on a second street, as high there as the house.
    pub(super) fn wing(&self, ring: &[Point], main_axis: Point, street: bool) -> Vec<Vol> {
        let n = if street { self.floors } else { self.t.wing.as_ref().map_or(1, |w| w.floors).min(self.floors + 1) };
        // Two storeys of a wing stand against one tall hall.
        let eave = if street { self.height(n) } else { (2.5 * n as f64).min(self.height(self.floors) - 0.2) };
        let axis = min_frame(ring).map_or(main_axis, |f| f.u);
        if self.t.roof.form == Form::Terrace { return vec![Vol { parapet: self.parapet, ..self.body(ring.to_vec(), n, 0.0, eave) }]; }
        vec![self.roofed(self.body(ring.to_vec(), n, 0.0, eave), fitted_kind(ring, self.t.roof.form.kind(), axis), axis, perp(axis))]
    }

    /// The kitchen of a rear wing keeps its fire at the far end, away from the house: its stack, and where it stands.
    pub(super) fn kitchen(&self, wing: &Vol, house: &[Point]) -> Option<(Vol, [f64; 2])> {
        if self.t.smoke != Smoke::Stack { return None; }
        let dot = |a: Point, b: Point| a.x * b.x + a.y * b.y;
        let middle = |r: &[Point]| Point { x: r.iter().map(|p| p.x).sum::<f64>() / r.len() as f64, y: r.iter().map(|p| p.y).sum::<f64>() / r.len() as f64 };
        let (c, h, n) = (middle(&wing.ring), middle(house), perp(wing.axis));
        let u = if dot(Point { x: c.x - h.x, y: c.y - h.y }, wing.axis) < 0.0 { Point { x: -wing.axis.x, y: -wing.axis.y } } else { wing.axis };
        let far = wing.ring.iter().map(|&p| dot(Point { x: p.x - c.x, y: p.y - c.y }, u)).fold(0.0, f64::max);
        let wide = wing.ring.iter().map(|&p| dot(Point { x: p.x - c.x, y: p.y - c.y }, n).abs()).fold(0.0, f64::max);
        if far < 2.0 || wide < 1.3 { return None; }
        let at = |s: f64, d: f64| Point { x: c.x + u.x * s + n.x * d, y: c.y + u.y * s + n.y * d };
        let foot = at(far - 0.45, 0.0);
        let ring = vec![at(far - 0.8, -0.38), at(far - 0.1, -0.38), at(far - 0.1, 0.38), at(far - 0.8, 0.38)];
        Some((self.part(ring, (wing.eave - 0.3).max(0.0), wing.eave + wing.roof.rise + 0.7, &self.t.stack), [round2(foot.x), round2(foot.y)]))
    }

    /// The walls of a body on other streets than that of its door (`door`, the way out there), as the page draws them
    /// (houseTypes.ts `SideRecord`): its edge, the height of its gable, and the storeys of a rear wing.
    pub(super) fn sides(&self, v: &Vol, door: Option<Point>, streets: &[[Point; 2]], tolerance: f64) -> Vec<Value> {
        let winding = orient(&v.ring);
        // A house apart in its yard shows all its walls.
        let walls = if self.t.yard.as_ref().is_some_and(|y| y.apart()) { v.ring.iter().copied().zip(v.ring.iter().copied().cycle().skip(1)).map(|(p, q)| [p, q]).collect() } else { street_walls(&v.ring, streets, tolerance) };
        walls.into_iter().filter_map(|[a, b]| {
            let long = (b.x - a.x).hypot(b.y - a.y);
            let u = Point { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
            if long < 2.5 || door.is_some_and(|d| winding * (u.y * d.x - u.x * d.y) > 0.9) { return None; }
            let mut side = json!({"edge": [round2(a.x), round2(a.y), round2(b.x), round2(b.y)]});
            if v.form_roof == "gable" && (u.x * v.axis.x + u.y * v.axis.y).abs() < 0.5 { side["rise"] = json!(round2(v.roof.rise)); }
            if door.is_none() {
                let low = round2(v.eave / v.n.max(1) as f64);
                let (ground, storey) = if v.n == self.floors && (v.eave - self.height(v.n)).abs() < 0.01 { (round2(self.ground), round2(self.storey)) } else { (low, low) };
                side["wing"] = json!({"ground": ground, "storey": storey, "floors": v.n});
            }
            Some(side)
        }).collect()
    }

    /// The street range and the drawing of its street wall. `rear`: middle of the rear wing.
    pub(super) fn range(&self, ring: &[Point], front: Frontage, rear: Option<Point>, m: &Input) -> (Vec<Vol>, Value) {
        let t = self.t;
        let (u, out) = (front.axis, front.outward);
        if t.round() {
            // No wall of it is the street's: the page opens it like any hut.
            let body = self.body(ring.to_vec(), self.floors, 0.0, self.height(self.floors));
            return (vec![self.covered(body, &t.roof, self.pitch, u, out)], json!({"type": t.id, "who": self.who.id, "yard": t.yard.as_ref().map(|y| y.enclosure())}));
        }
        let dot = |a: Point, b: Point| a.x * b.x + a.y * b.y;
        let face = ring.iter().map(|&p| dot(p, out)).fold(f64::NEG_INFINITY, f64::max);
        let back = ring.iter().map(|&p| dot(p, out)).fold(f64::INFINITY, f64::min);
        // The street wall: the ring's own edge there.
        let (a, b) = ring.iter().zip(ring.iter().cycle().skip(1))
            .filter(|(p, q)| dot(**p, out).min(dot(**q, out)) > face - 0.6)
            .max_by(|x, y| (x.1.x - x.0.x).hypot(x.1.y - x.0.y).total_cmp(&(y.1.x - y.0.x).hypot(y.1.y - y.0.y)))
            .map_or((ring[0], ring[0]), |(p, q)| (*p, *q));
        let width = dot(Point { x: b.x - a.x, y: b.y - a.y }, u).abs();
        let mid = Point { x: (a.x + b.x) / 2.0, y: (a.y + b.y) / 2.0 };
        let at = |s: f64, d: f64| Point { x: mid.x + u.x * s - out.x * d, y: mid.y + u.y * s - out.y * d };
        let quad = |s0: f64, s1: f64, d0: f64, d1: f64| vec![at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)];
        let bays = (width / t.bay).round().max(1.0);
        let eave = self.height(self.floors);
        // How far each floor stands behind the foremost one.
        let room = (face - back - 3.0).max(0.0);
        let walk = if t.portico > 0.0 { t.portico.min(room) } else { 0.0 };
        let insets: Vec<f64> = (0..self.floors)
            .map(|k| if k == 0 && walk > 1.5 { walk } else { ((k + 1..self.floors).map(|over| t.jetty(over)).sum::<f64>() + t.step(k)).min(room) })
            .collect();
        let level = |k: u32| if k == 0 { 0.0 } else { self.height(k) };
        let stepped = t.step(self.floors - 1) > 0.0;
        let step = if self.floors > 1 && !stepped { insets[self.floors as usize - 2] } else { 0.0 };
        let mut vols: Vec<Vol> = vec![];
        let mut from = 0;
        for k in 1..=self.floors {
            if k < self.floors && (insets[k as usize] - insets[from as usize]).abs() < 1e-6 { continue; }
            let inset = insets[from as usize];
            let body = if inset > 0.0 { clip_half(ring, Point { x: -out.x, y: -out.y }, inset - face) } else { ring.to_vec() };
            // Where the next floors withdraw, their terrace has a wall too.
            let parapet = if k < self.floors && insets[k as usize] > inset { self.parapet } else { 0.0 };
            vols.push(Vol { parapet, ..self.body(body, k - from, level(from), level(k)) });
            from = k;
        }
        // A house of one floor carries its gable and its roof over the walk, on the plate of the posts.
        if walk > 1.5 && self.floors == 1 && let Some(ground) = vols.last_mut() {
            ground.eave = eave - PLATE;
            vols.push(self.body(ring.to_vec(), 1, eave - PLATE, eave));
        }
        // The ridge of a gabled house follows its side walls, which seldom stand square to the street.
        let sides = ring.iter().zip(ring.iter().cycle().skip(1)).map(|(p, q)| Point { x: q.x - p.x, y: q.y - p.y })
            .filter(|e| dot(*e, out).abs() > dot(*e, u).abs())
            .map(|e| { let k = dot(e, out).signum() / e.x.hypot(e.y); Point { x: e.x * k, y: e.y * k } })
            .fold(Point { x: 0.0, y: 0.0 }, |s, e| Point { x: s.x + e.x, y: s.y + e.y });
        let long = sides.x.hypot(sides.y);
        let axis = if t.roof.ridge == Ridge::Across && long > 1e-6 { Point { x: sides.x / long, y: sides.y / long } } else { u };
        // Where the side walls stand at a depth behind the street.
        let walls_at = |d: f64| ring.iter().zip(ring.iter().cycle().skip(1)).filter_map(|(p, q)| {
            let (e, f) = (face - dot(*p, out), face - dot(*q, out));
            ((e > d) != (f > d)).then(|| { let k = (d - e) / (f - e); dot(Point { x: p.x + (q.x - p.x) * k - mid.x, y: p.y + (q.y - p.y) * k - mid.y }, u) })
        }).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), s| (l.min(s), r.max(s)));
        let terrace = t.roof.form == Form::Terrace;
        let top = vols.pop().map(|v| if terrace { Vol { parapet: self.parapet, ..v } } else { self.roofed(v, t.roof.form.kind(), axis, if t.court.is_some() { out } else { Point { x: -out.x, y: -out.y } }) });
        let Some(top) = top else { return (vec![], Value::Null) };
        let (rise, depth, gabled, broken) = (top.roof.rise, face - back, top.form_roof == "gable", top.form_roof == "mansardgable");
        let slope = self.pitch.to_radians().tan();
        let top_wall = if terrace { self.parapet } else { 0.0 };
        if walk > 1.5 {
            let pier = if matches!(self.wall, "timber" | "wood") { 0.28 } else { 0.5 };
            for k in 0..=bays as usize {
                let s = (k as f64 / bays - 0.5) * (width - pier);
                vols.push(self.part(quad(s - pier / 2.0, s + pier / 2.0, 0.0, pier), 0.0, self.ground, self.wall));
            }
        }
        let mut arches = vec![];
        if let Some(porch) = t.porch.as_ref().filter(|_| self.porch > 0.5) {
            let (own, arcade) = self.gallery(&Wall { mid, along: u, out, wide: width }, self.porch, porch, self.floors);
            vols.extend(own);
            arches.extend(arcade);
        }
        if t.court.is_some() && !self.alone {
            let (own, arcade) = self.on_court(Range::Front, ring, Point { x: -out.x, y: -out.y }, self.floors, m);
            vols.extend(own);
            arches.extend(arcade);
        }
        // The plan paints the roofed body over what it covers.
        vols.push(top);
        if t.roof.gable == Gable::Stepped && gabled && rise > 2.0 {
            // A brick gable in steps, standing over the slopes of its roof.
            let steps = (rise / 1.25).round().clamp(4.0, 7.0);
            for k in 0..steps as usize {
                let half = 0.5 * width * (1.0 - k as f64 / steps);
                let z = eave + rise * k as f64 / steps;
                vols.push(self.part(quad(-half.max(0.55), half.max(0.55), -0.06, 0.36), z, z + rise / steps + 0.45, self.wall));
            }
        }
        let mut r = Rng::new(m.seed).fork("type-details");
        let mut cross = Value::Null;
        // The page measures along the edge as the ring runs, which may be against the street's axis.
        let way = dot(Point { x: b.x - a.x, y: b.y - a.y }, u).signum();
        if t.cross > 0.0 && !terrace && t.roof.ridge == Ridge::Along && width > 4.5 && r.chance(t.cross * (0.5 + m.wealth).min(1.2)) {
            // A gabled room over the street wall, its roof running back into the main slope.
            let wide = (width * r.range(0.3, 0.45)).clamp(2.2, 4.2);
            let (up, peak) = (r.range(1.7, 2.3), 0.5 * wide * slope.min(1.25));
            let deep = ((up + peak) / slope + 0.2).min(0.9 * 0.5 * depth);
            let s = if bays as usize % 2 == 1 { 0.0 } else { width / bays * if r.chance(0.5) { 0.5 } else { -0.5 } };
            let v = self.part(quad(s - wide / 2.0, s + wide / 2.0, 0.0, deep), eave, eave + up, self.wall);
            let mut v = Vol { pitch: slope.min(1.25).atan().to_degrees(), cover: self.cover, ..v };
            v.roof = Roof { kind: "gable", rise: peak, ridges: vec![] };
            (v.form_roof, v.axis, v.high) = ("gable", out, u);
            vols.push(v);
            cross = json!([round2(s * way), round2(wide), round2(eave + up)]);
        }
        let mut oriel = Value::Null;
        if let Some(o) = t.front.oriel.as_ref().filter(|_| self.floors > 1 && walk <= 1.5 && step <= 0.0) && r.chance(o.chance) {
            // A room built out over the street on brackets, under the eaves of the house.
            let (wide, deep) = (width * r.range(o.share[0], o.share[1]), r.range(o.depth[0], o.depth[1]));
            let s = if r.chance(0.6) { 0.0 } else { (width - wide - 0.8).max(0.0) / 2.0 * if r.chance(0.5) { 1.0 } else { -1.0 } };
            vols.push(self.part(quad(s - wide / 2.0, s + wide / 2.0, -deep, 0.02), level(1), eave, self.wall));
            oriel = json!([round2(s * way), round2(wide), round2(deep)]);
        }
        if terrace && depth > 6.0 && width > 4.0 && r.chance(t.roof.up) {
            // The head of the stair, at the back of the terrace against a party wall.
            let (left, right) = walls_at(depth - 1.6);
            let side = if r.chance(0.5) { (left + 0.05, left + 2.15) } else { (right - 2.15, right - 0.05) };
            vols.push(self.part(quad(side.0, side.1, depth - 2.9, depth - 0.3), eave, eave + 2.15, self.wall));
        }
        // The way to the yard runs along the party wall the rear wing leaves free, and the hearth stands against the other.
        let wing = rear.map(|c| dot(Point { x: c.x - mid.x, y: c.y - mid.y }, u).signum());
        let first = wing.unwrap_or(if r.chance(0.5) { 1.0 } else { -1.0 });
        let passage = width > 7.0 && t.unit.is_none() && t.abreast(width) < 2 && t.yard.is_none() && r.chance(t.front.passage);
        // At an end of the ridge, or half way down a deep house.
        let units = t.unit.map(|unit| (width / unit).round().max(2.0)).or_else(|| Some(t.abreast(width) as f64).filter(|n| *n > 1.0));
        let count = units.map_or(1 + usize::from(!passage && (width > 8.0 || self.floors > 2) && r.chance(1.2 * m.wealth - 0.35)), |n| (n / 2.0).ceil() as usize);
        // A gabled house without a wing may warm its back room from the rear gable.
        let rear_stack = t.hearth == Hearth::Side && units.is_none() && rear.is_none() && r.chance(0.4);
        let (mut stacks, mut fires) = (vec![], vec![]);
        for k in 0..if matches!(t.hearth, Hearth::Court | Hearth::None) { 0 } else { count } {
            let side = if k == 0 { first } else { -first };
            let d = depth * match t.hearth { Hearth::Along => r.range(0.55, 0.68), Hearth::Middle if k == 0 => r.range(0.4, 0.6), _ => if count > 1 && k == 1 { r.range(0.6, 0.82) } else { r.range(0.3, 0.62) } };
            let (left, right) = walls_at(d);
            let s = match units {
                // Two dwellings of a row share a stack.
                Some(n) => (width * (2.0 * k as f64 + 1.0) / n - width / 2.0).min(right - 0.55),
                None if t.hearth == Hearth::Middle => (left + right) / 2.0 + side * 0.9,
                None if side > 0.0 => right - 0.5,
                None => left + 0.5,
            };
            let (s, d) = if rear_stack && k == count - 1 { let (l, r) = walls_at(depth - 0.5); ((l + r) / 2.0 + side * 0.17 * (r - l), depth - 0.5) } else { (s, d) };
            let foot = at(s, d);
            let over = r.range(0.5, 0.9);
            if t.smoke != Smoke::Stack {
                fires.push([round2(foot.x), round2(foot.y)]);
                continue;
            }
            stacks.push([round2(foot.x), round2(foot.y)]);
            vols.push(self.part(quad(s - 0.38, s + 0.38, d - 0.5, d + 0.5), (eave - 0.3).max(0.0), eave + rise + top_wall + over, &t.stack));
        }
        // Without a stack the smoke gathers under the middle of the roof.
        let mut hole = None;
        if !fires.is_empty() && t.roof.form != Form::Shed && matches!(t.smoke, Smoke::Vent | Smoke::Hole) {
            let (left, right) = walls_at(depth / 2.0);
            let (s, d) = ((left + right) / 2.0, depth / 2.0);
            if t.smoke == Smoke::Vent {
                // A little roof raised on the ridge, its sides open under it.
                let (long, across) = if t.roof.ridge == Ridge::Across { (0.35, 0.6) } else { (0.6, 0.35) };
                let v = Vol { cover: self.cover, ..self.part(quad(s - long, s + long, d - across, d + across), (eave + rise - 0.5).max(0.0), eave + rise + 0.3, "wood") };
                vols.push(self.roofed(v, "gable", axis, perp(axis)));
            } else {
                vols.push(self.part(quad(s - 0.38, s + 0.38, d - 0.38, d + 0.38), (eave + rise - 0.5).max(0.0), eave + rise + 0.14, "wood"));
                let p = at(s, d);
                hole = Some([round2(p.x), round2(p.y)]);
            }
        }
        // What the page cannot read in the table (houseTypes.ts): the measures and the draws of this one house.
        let mut drawing = json!({
            "type": t.id, "who": self.who.id, "edge": [round2(a.x), round2(a.y), round2(b.x), round2(b.y)],
            "ground": round2(self.ground), "storey": round2(self.storey), "floors": self.floors, "means": round2(m.wealth),
        });
        let own = m.role == "dwelling.shop" || m.function == "mixed";
        // A shop belongs to the household, whatever house it has.
        let mut trade = Rng::new(&super::super::edits::household_seed(m.seed)).fork("type-shop");
        if own || trade.chance(self.who.shop.unwrap_or(t.front.shop)) { drawing["shop"] = json!(true); }
        if walk > 1.5 { drawing["walk"] = json!(round2(walk)); }
        if step > 0.0 && t.even_jetty() { drawing["jetty"] = json!(round2(step)); }
        if (stepped || !t.even_jetty()) && insets.iter().any(|d| *d > 0.0) { drawing["insets"] = json!(insets.iter().map(|d| round2(*d)).collect::<Vec<_>>()); }
        if t.roof.ridge == Ridge::Across && gabled { drawing["rise"] = json!(round2(rise)); }
        if !arches.is_empty() { drawing["galleries"] = json!(arches); }
        if let Some(yard) = &t.yard { drawing["yard"] = json!(yard.enclosure()); }
        if passage { drawing["passage"] = json!(if (first < 0.0) == (way > 0.0) { 1 } else { -1 }); }
        if !cross.is_null() { drawing["cross"] = cross; }
        if !oriel.is_null() { drawing["oriel"] = oriel; }
        // Levels under the roof one can stand in over a useful width, the rafters taken off.
        let lift = t.front.loft.unwrap_or(2.2);
        let span = 2.0 * rise / slope;
        let levels = (0..3).take_while(|&k| (gabled || broken) && span * (1.0 - (k as f64 * lift + RAFTERS + STAND.min(lift - RAFTERS)) / rise) > USEFUL).count();
        if levels > 0 { drawing["attic"] = json!([levels, round2(rise), round2(span)]); }
        if broken { drawing["brisis"] = json!(brisis(span / 2.0, rise).map(round2)); }
        if let Some(n) = units { drawing["units"] = json!(n as u32); }
        drawing["stacks"] = json!(stacks);
        if !fires.is_empty() { drawing["fires"] = json!(fires); }
        if let Some(p) = hole { drawing["hole"] = json!(p); }
        (vols, drawing)
    }
}
