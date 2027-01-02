//! The house of a lot (`forms::house_types`) and the plan it gives: a street
//! range of the type's depth from party wall to party wall, and the rear wing
//! some of its houses have.
use super::*;
use crate::urban::forms::{house_plans::{PorchPlace, Yard}, house_types::{Fit, HouseType, Lot, Ridge, choose, serving}};

mod around;

/// Side of a yard left beside a rear wing (m).
const YARD: f64 = 2.0;
/// The gate beside a house and the wall it stands in (m).
const GATE: f64 = 1.6;

/// The documented house this lot takes: an ordinary home between the streets of
/// a town whose culture has some, on a lot one of them fits. `quarter`: role of its district.
pub(in crate::urban) fn house_of(p: &Parcel, o: &Occupancy, culture: &str, quarter: &str) -> Option<Home> {
    if !crate::urban::forms::house_types::housed(o.role, culture) && (o.landmark || !matches!(o.function, "domestic" | "mixed")) {
        return None;
    }
    // A people whose homes have a shape of their own lives in those.
    if o.morph.value["arch"]["typology"].as_str().and_then(crate::urban::forms::shapes::ground).is_some() {
        return None;
    }
    let serving = serving(culture, o.pack, o.role)?;
    if kind(o) == Kind::Open {
        return None;
    }
    let runs = front_runs(&parcel_fronts(p));
    let frontage = runs.first().and_then(|r| r.first().zip(r.last())).map_or(0.0, |(a, b)| length(sub(b.b, a.a)));
    if frontage < 2.0 {
        return None;
    }
    let middle = crate::urban::geometry::centroid(&p.shape);
    let mixed = o.function == "mixed" || o.role == "dwelling.shop";
    // The lots of one street share its draws: everything of their id before the block, and the street's own number.
    let (town, front) = (o.seed.split("/block-").next().unwrap_or(""), &runs[0][0]);
    let street = format!("{town}/street-{}", front.street);
    let household = crate::urban::edits::household_seed(o.seed);
    let lot = Lot { role: o.role, zone: o.zone, quarter, mixed, frontage, depth: area(&p.shape) / frontage, wealth: o.wealth, seed: o.seed, household: &household, street: &street, rank: front.rank };
    let seed = Rng::new(o.seed);
    // An odd lot is asked about the same type several times, by one group of houses after another.
    let asked = std::cell::RefCell::new(Vec::<(&str, Fit, bool)>::new());
    let stands = |t: &HouseType, fit: Fit| {
        if let Some(known) = asked.borrow().iter().find(|(id, f, _)| *id == t.id && *f == fit) { return known.2; }
        let found = stand(t, fit, &p.shape.outer, &p.shape.holes, &runs[0], sub(middle, runs[0][0].a), t.range[0], 0.0, &seed).is_some();
        if let Some(own) = serving.iter().flatten().find(|own| own.id == t.id) { asked.borrow_mut().push((own.id.as_str(), fit, found)); }
        found
    };
    serving.iter().find_map(|types| choose(culture, o.pack, &lot, |t, fit| types.iter().any(|own| std::ptr::eq(*own, t)) && stands(t, fit)))
}

/// The four walls of the street range of a type on some ground, the first one on the street. None where the front is not one
/// `fit` allows, or where it would stand over a hole of the lot.
fn stand(t: &HouseType, fit: Fit, ground: &[Point], holes: &[Vec<Point>], run: &[Front], inward: Point, depth: f64, setback: f64, seed: &Rng) -> Option<Vec<Point>> {
    let garden = mix(t.setback, seed.fork("type-setback").float());
    let front = |setback: f64| {
        if fit == Fit::Alone {
            // A lot with no room for the court has rooms two deep.
            let depth = if t.court.is_some() { depth.max(2.2 * t.range[1]) } else { depth };
            return street_range(t, fit, ground, run, inward, depth, setback).and_then(|r| widest(t, fit, r, seed));
        }
        let back = withdrawn(t, ground, run, inward, depth + setback, seed)?;
        street_range(t, fit, ground, run, inward, depth, setback + porch(t, seed) + back).and_then(|r| widest(t, fit, r, seed))
    };
    // A lot too short for its front garden has the house without it.
    let whole = front(setback + garden).or_else(|| (garden > 0.0).then(|| front(setback)).flatten())?;
    let range = match &t.yard {
        Some(yard) if fit != Fit::Alone || t.round() => beside(yard, &whole, seed)?,
        _ => whole,
    };
    let own = Shape { outer: range, holes: vec![] };
    let clear = holes.iter().all(|h| intersection(&own, &Shape { outer: h.clone(), holes: vec![] }).iter().all(|s| area(s) < 0.01));
    (clear && (fit == Fit::Alone || !t.composed() || around::rest(t, ground, holes, &own.outer, seed).is_some())).then_some(own.outer)
}

/// How far behind the street the house stands (m), when it is not on it: in the middle of its yard, at the back of it, or behind
/// a court that no range closes on the street.
fn withdrawn(t: &HouseType, ground: &[Point], run: &[Front], inward: Point, taken: f64, seed: &Rng) -> Option<f64> {
    /// The yard in front of a house, and the strip left behind it (m).
    const FORE: f64 = 3.0;
    const REAR: f64 = 1.0;
    let court = t.court.as_ref().filter(|c| !c.has("front"));
    let least = match (&t.yard, court) {
        (Some(yard), _) if !yard.on_street() => yard.set[0].size[0][0],
        (_, Some(court)) => court.side[0],
        _ => return Some(0.0),
    };
    let g = Ground::new(ground, run, inward)?;
    let wide = |t: f64| g.across(t).is_some_and(|(l, r)| r - l >= least);
    let room = (1..=80).map(|k| 0.5 * k as f64).take_while(|&k| wide(taken + REAR + k)).last()?;
    if let Some(court) = court {
        return (room >= court.side[0]).then(|| mix(court.side, seed.fork("type-court").float()).min(room));
    }
    (room >= FORE).then(|| if t.yard.as_ref().is_some_and(|y| y.set[0].at == "middle") { (room / 2.0).max(FORE) } else { room })
}

/// The house at its own width: against one side of a wider front, the rest being the wall and the gate of its yard, or clear of
/// both sides behind it.
fn beside(yard: &Yard, range: &[Point], seed: &Rng) -> Option<Vec<Point>> {
    let (mut rng, widths) = (seed.fork("type-yard"), yard.set[0].size[0]);
    let &[a, b, c, d] = range else { return None };
    let (long, apart) = (length(sub(b, a)), yard.apart());
    let own = mix(widths, rng.float()).min(if apart { long } else { long - GATE });
    if own < widths[0] - 0.05 {
        return None;
    }
    if apart {
        let inset = |p: Point, q: Point| { let u = unit(sub(q, p)); let k = ((length(sub(q, p)) - own) / 2.0).max(0.0); (add(p, scale(u, k)), add(q, scale(u, -k))) };
        let ((a, b), (d, c)) = (inset(a, b), inset(d, c));
        return Some(vec![a, b, c, d]);
    }
    Some(against(range, own, rng.chance(0.5)))
}

/// The street wall itself keeps to the widths of the type, not only the lot. On a wider front stand as many as it holds side by
/// side, the rest of it being a yard; a house round its court takes up to a third more.
fn widest(t: &HouseType, fit: Fit, range: Vec<Point>, seed: &Rng) -> Option<Vec<Point>> {
    let (front, court) = (length(sub(range[1], range[0])), t.court.is_some() && fit == Fit::Wide);
    let [least, most] = match fit { Fit::Alone => [3.0, t.frontage[1]], _ => [0.93 * t.frontage[0], t.frontage[1]] };
    if front < least { return None; }
    if front <= 1.05 * most || court && front <= 1.35 * most { return Some(range); }
    if fit == Fit::Whole || court || t.round() { return None; }
    Some(against(&range, most * t.abreast(front) as f64, seed.fork("type-side").chance(0.5)))
}

/// A house `own` metres wide against one side of a wider range.
fn against(range: &[Point], own: f64, first: bool) -> Vec<Point> {
    let &[a, b, c, d] = range else { return range.to_vec() };
    let along = |p: Point, q: Point| add(p, scale(unit(sub(q, p)), own.min(length(sub(q, p)))));
    if first { vec![a, along(a, b), along(d, c), d] } else { vec![along(b, a), b, c, along(c, d)] }
}

/// The house on the ground its lot leaves to build on. Setbacks and side gaps never take a house the lot holds: it then stands
/// on the bare lot, where its type was chosen.
pub(super) fn lay(lot: &Site, d: &Domain, h: &Home) -> Option<Vec<Point>> {
    let (t, fit) = (h.t, h.fit);
    let (ground, run) = (lot.lay(d), lot.street_runs.first()?);
    let setback = if lot.attached { 0.0 } else { lot.setback.min(1.5) };
    let deep = range(t, &lot.seed).min(d.plot_depth.max(0.9 * t.range[0]));
    let at = |ground: &[Point], depth, setback| stand(t, fit, ground, &lot.shape.holes, run, lot.main.n, depth, setback, &lot.seed);
    at(ground.b, deep, setback)
        .or_else(|| at(ground.b, deep, 0.0))
        .or_else(|| at(&lot.shape.outer, deep, 0.0))
        .or_else(|| at(&lot.shape.outer, t.range[0], 0.0))
}

/// Every body of a house whose plan lays the whole lot, its main one first.
pub(super) fn composed(lot: &Site, h: &Home, range: &[Point]) -> Option<Vec<Piece>> {
    let t = h.t;
    if !t.composed() { return None; }
    let main = if t.round() { around::rounded(range) } else { range.to_vec() };
    // Alone, the rest of its lot is open ground.
    let rest = if h.fit == Fit::Alone { vec![] } else { around::rest(t, &lot.shape.outer, &lot.shape.holes, range, &lot.seed).unwrap_or_default() };
    Some(std::iter::once(main).chain(rest).map(|r| (r, None, "building")).collect())
}

/// What massing is given of a laid house.
pub(super) fn laid(home: Home, range: &[Point], seed: &Rng) -> Laid {
    Laid { home, wall: [range[0], range[1]], porch: if home.fit == Fit::Alone { 0.0 } else { porch(home.t, seed) } }
}

/// Depth of the porch this house keeps in front of it (m).
fn porch(t: &HouseType, seed: &Rng) -> f64 {
    t.porch.as_ref().filter(|p| p.on != PorchPlace::Court).map_or(0.0, |p| mix(p.depth, seed.fork("type-porch").float()))
}

/// The street range depth of this house (m).
pub(super) fn range(t: &HouseType, seed: &Rng) -> f64 {
    mix(t.range, seed.fork("type-range").float())
}

/// The four walls of the street range: straight along the street between the party walls, its back along the street under a
/// ridge that follows it, square to the side walls under one that runs back from it.
fn street_range(t: &HouseType, fit: Fit, lot: &[Point], run: &[Front], inward: Point, depth: f64, setback: f64) -> Option<Vec<Point>> {
    // Where nothing else stands, a shallow lot has a shallower house and a crooked one a narrower.
    let least = (if fit == Fit::Alone { 0.6 } else { 0.9 } * t.range[0]).min(depth);
    follow(t, lot, run, inward, depth, least, setback).or_else(|| squared(lot, run, inward, depth, least, setback, if fit == Fit::Alone { 0.5 } else { 1.1 }))
}

/// The ground in front of a street run, measured along it (s) and behind it (t).
struct Ground<'a> {
    lot: &'a [Point],
    a: Point,
    u: Point,
    n: Point,
    middle: f64,
    /// How far the street bows into the lot.
    bow: f64,
}

impl Ground<'_> {
    fn new<'a>(lot: &'a [Point], run: &[Front], inward: Point) -> Option<Ground<'a>> {
        let (a, b) = (run.first()?.a, run.last()?.b);
        let u = unit(sub(b, a));
        let n = if dot(normal(u), inward) < 0.0 { scale(normal(u), -1.0) } else { normal(u) };
        let bow = run.iter().flat_map(|f| [f.a, f.b]).map(|p| dot(sub(p, a), n)).fold(0.0, f64::max);
        Some(Ground { lot, a, u, n, middle: length(sub(b, a)) / 2.0, bow })
    }
    fn st(&self, p: Point) -> (f64, f64) {
        (dot(sub(p, self.a), self.u), dot(sub(p, self.a), self.n))
    }
    fn at(&self, s: f64, t: f64) -> Point {
        add(self.a, add(scale(self.u, s), scale(self.n, t)))
    }
    /// Between which walls of the lot one stands at a depth behind the middle of the front, or next to it where the lot leans away.
    fn across(&self, t: f64) -> Option<(f64, f64)> {
        let (m, mut l, mut r, mut left) = (self.middle, [f64::NEG_INFINITY; 2], [f64::INFINITY; 2], 0);
        for (p, q) in self.lot.iter().zip(self.lot.iter().cycle().skip(1)) {
            let ((s0, t0), (s1, t1)) = (self.st(*p), self.st(*q));
            if (t0 > t) == (t1 > t) {
                continue;
            }
            let s = s0 + (s1 - s0) * (t - t0) / (t1 - t0);
            if s < m {
                left += 1;
                l = if s > l[0] { [s, l[0]] } else { [l[0], l[1].max(s)] };
            } else {
                r = if s < r[0] { [s, r[0]] } else { [r[0], r[1].min(s)] };
            }
        }
        let (a, b) = if left % 2 == 1 { (l[0], r[0]) } else if m - l[0] < r[0] - m { (l[1], l[0]) } else { (r[0], r[1]) };
        (a.is_finite() && b.is_finite()).then_some((a, b))
    }
}

/// On a lot whose sides turn, step or run together: the largest house with square corners between them, most of the front wide.
fn squared(lot: &[Point], run: &[Front], inward: Point, depth: f64, least: f64, setback: f64, share: f64) -> Option<Vec<Point>> {
    let g = Ground::new(lot, run, inward)?;
    // Only at the end of a cul-de-sac does a house stand so far behind its street.
    if g.bow > if share < 1.0 { 8.0 } else { 2.5 } {
        return None;
    }
    let turns: Vec<f64> = lot.iter().flat_map(|&p| [g.st(p).1 - 0.01, g.st(p).1 + 0.01]).collect();
    let near = (0..10).map(|k| g.bow + setback + 0.02 + 0.1 * k as f64).find(|&t| g.across(t).is_some())?;
    let (w, d, l) = (0..).map(|k| depth - 0.25 * k as f64).take_while(|&d| d >= least).filter_map(|d| {
        let steps = (2.0 * d).ceil();
        let (l, r) = (0..=steps as usize).map(|k| near + d * k as f64 / steps).chain(turns.iter().copied().filter(|&t| t > near && t < near + d))
            .try_fold((f64::NEG_INFINITY, f64::INFINITY), |(l, r), t| g.across(t).map(|(a, b)| (l.max(a), r.min(b))))?;
        Some((r - l, d, l))
    }).filter(|c| c.0 >= 3.0).max_by(|a, b| (a.0 * a.1).total_cmp(&(b.0 * b.1)))?;
    (w >= share * g.middle).then(|| vec![g.at(l, near), g.at(l + w, near), g.at(l + w, near + d), g.at(l, near + d)])
}

/// Between side walls that run straight back: the walls of the house are theirs.
fn follow(t: &HouseType, lot: &[Point], run: &[Front], inward: Point, depth: f64, least: f64, setback: f64) -> Option<Vec<Point>> {
    let g = Ground::new(lot, run, inward)?;
    let (at, across) = (|s: f64, t: f64| g.at(s, t), |t: f64| g.across(t));
    // A bowed street: the wall stands behind its deepest point.
    if g.bow > 1.5 {
        return None;
    }
    let near = g.bow + setback + 0.02;
    // The ground left to build on starts behind the street's own margin.
    let near = (0..8).map(|k| near + 0.1 * k as f64).find(|&t| across(t).is_some())?;
    // A shallow lot takes the shallowest house of its type.
    let depth = (0..).map(|k| depth - 0.25 * k as f64).take_while(|&d| d >= least).find(|&d| across(near + d).is_some() && across(near + d / 2.0).is_some())?;
    let far = near + depth;
    let ((l0, r0), (lm, rm), (l1, r1)) = (across(near)?, across((near + far) / 2.0)?, across(far)?);
    // The walls are straight: they keep inside the lot where its sides bend.
    let (il, ir) = ((lm - (l0 + l1) / 2.0).max(0.0), (r0 / 2.0 + r1 / 2.0 - rm).max(0.0));
    let (l0, l1, r0, r1) = (l0 + il, l1 + il, r0 - ir, r1 - ir);
    // Nor do they lean back by more than half a right angle.
    if r0 - l0 < 3.0 || r1 - l1 < 0.6 * (r0 - l0) || r1 - l1 > 1.7 * (r0 - l0) || (l1 + r1 - l0 - r0).abs() > 2.0 * depth {
        return None;
    }
    if t.roof.ridge == Ridge::Across {
        // Square to the middle line of the side walls.
        let axis = unit(Point { x: (l1 + r1 - l0 - r0) / 2.0, y: depth });
        if axis.y < 0.8 {
            return None;
        }
        let end = axis.x * (l0 + r0) / 2.0 + axis.y * near + depth * axis.y;
        let side = |s0: f64, s1: f64| {
            let (ds, dt) = (s1 - s0, depth);
            let k = (end - axis.x * s0 - axis.y * near) / (axis.x * ds + axis.y * dt);
            (s0 + k * ds, near + k * dt)
        };
        let ((lb, tl), (rb, tr)) = (side(l0, l1), side(r0, r1));
        let inside = |s: f64, t: f64| across(t).is_some_and(|(l, r)| s > l - 0.05 && s < r + 0.05);
        if inside(lb, tl) && inside(rb, tr) {
            return Some(vec![at(l0, near), at(r0, near), at(rb, tr), at(lb, tl)]);
        }
    }
    Some(vec![at(l0, near), at(r0, near), at(r1, far), at(l1, far)])
}

/// The rear wing of this house behind `from`, on one party wall of a lot `width` m wide and built down to `end`.
pub(super) fn wing(t: &HouseType, o: &Occupancy, lay: &Lay, f: &Frame, left: bool, width: f64, from: f64, end: f64) -> Option<Vec<Point>> {
    // Beside a yard the house keeps to its own body.
    let w = t.wing.as_ref().filter(|_| t.yard.is_none())?;
    let mut rng = Rng::new(o.seed).fork("type-wing");
    if !rng.chance((w.chance * (0.6 + 0.8 * o.wealth)).min(1.0)) {
        return None;
    }
    let across = (mix(w.width, rng.float()) * width).max(lay.wing);
    let long = mix(w.length, rng.float()).min(end - from);
    if width - across < YARD || long < lay.wing {
        return None;
    }
    side_wing(lay.b, f, lay.fronts, left, across, from, from + long, lay.wing)
}

/// The street range stays as its type lays it, whatever the passes that tidy the lot made of it: what they built
/// beyond it stands behind or beside it as a part of its own.
pub(super) fn kept(mut range: Vec<Point>, built: Vec<(Shape, &'static str)>, lot: &Shape, wing: f64) -> Vec<(Shape, &'static str)> {
    if ring_area(&range) < 0.0 {
        range.reverse();
    }
    let own = Shape { outer: range, holes: vec![] };
    let rest = built.into_iter().flat_map(|(s, label)| difference(&s, &own).into_iter().map(move |s| (s.outer, s.holes.into_iter().next(), label))).collect();
    std::iter::once((own, "building")).chain(finish(lot, rest, wing)).collect()
}
