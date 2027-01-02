//! What stands on the lot of a documented house besides its main body: the ranges round its court, the other bodies of its yard.
//! Measured along the street wall of the house (s) and behind it (t).
use super::*;
use crate::urban::forms::house_plans::{Body, Court, Outline, Yard};

/// Ground left open behind a house, and between a body and the wall of its yard (m).
const REAR: f64 = 0.5;
const CLEAR: f64 = 0.3;

/// The other bodies of a house whose main one stands at `range`. None where one it cannot do without finds no room.
pub(super) fn rest(t: &HouseType, ground: &[Point], holes: &[Vec<Point>], range: &[Point], seed: &Rng) -> Option<Vec<Vec<Point>>> {
    let &[a, b, c, d] = range else { return None };
    let u = unit(sub(b, a));
    let n = if dot(normal(u), sub(d, a)) < 0.0 { scale(normal(u), -1.0) } else { normal(u) };
    let g = Ground { lot: ground, a, u, n, middle: length(sub(b, a)) / 2.0, bow: 0.0 };
    let box_of = [a, b, c, d].map(|p| g.st(p)).into_iter().fold([f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY], |m, (s, t)| [m[0].min(s), m[1].max(s), m[2].min(t), m[3].max(t)]);
    let lot = Lay { g, ground: Shape { outer: ground.to_vec(), holes: holes.to_vec() }, main: box_of };
    match (&t.court, &t.yard) {
        (Some(court), _) => lot.court(t, court, seed.fork("type-court")),
        (_, Some(yard)) => lot.yard(yard, seed.fork("type-bodies")),
        _ => Some(vec![]),
    }
}

/// A round body inside the four corners of its place.
pub(super) fn rounded(r: &[Point]) -> Vec<Point> {
    let &[a, b, _, d] = r else { return r.to_vec() };
    let (u, v) = (scale(sub(b, a), 0.5), scale(sub(d, a), 0.5));
    let c = add(add(a, u), v);
    (0..16).map(|k| { let (y, x) = (std::f64::consts::TAU * (k as f64 + 0.5) / 16.0).sin_cos(); add(c, add(scale(u, x), scale(v, y))) }).collect()
}

struct Lay<'a> {
    g: Ground<'a>,
    ground: Shape,
    /// The main body: from and to along the street, from and to behind it.
    main: [f64; 4],
}

impl Lay<'_> {
    /// Where the lot starts on the street and ends behind, over a width.
    fn extent(&self, wide: f64) -> (f64, f64) {
        let holds = |t: f64| self.g.across(t).is_some_and(|(l, r)| r - l >= wide);
        let reach = |from: f64, way: f64| (1..=400).map(|k| from + way * 0.25 * k as f64).take_while(|&t| holds(t)).last().unwrap_or(from);
        (reach(self.main[2], -1.0), reach(self.main[3], 1.0))
    }
    fn holds(&self, ring: &[Point]) -> bool {
        let own = Shape { outer: ring.to_vec(), holes: vec![] };
        intersection(&own, &self.ground).iter().map(area).sum::<f64>() > 0.97 * area(&own)
    }
    /// Between two depths, from one party wall or a distance of it to the other.
    fn between(&self, t0: f64, t1: f64, left: Option<f64>, right: Option<f64>) -> Option<Vec<Point>> {
        let (a, b) = (self.g.across(t0 + 0.05)?, self.g.across(t1 - 0.05)?);
        let at = |(l, r): (f64, f64)| (right.map_or(l, |w| r - w), left.map_or(r, |w| l + w));
        let ((l0, r0), (l1, r1)) = (at(a), at(b));
        let ring = vec![self.g.at(l0, t0), self.g.at(r0, t0), self.g.at(r1, t1), self.g.at(l1, t1)];
        self.holds(&ring).then_some(ring)
    }

    /// The court keeps its size, its ranges the depth one beam spans; a small lot goes without the last of them.
    fn court(&self, t: &HouseType, court: &Court, mut rng: Rng) -> Option<Vec<Vec<Point>>> {
        let (deep, want) = (mix(t.range, rng.float()), mix(court.side, rng.float()));
        let (street, end) = self.extent(court.side[0]);
        let mut out = vec![];
        let (from, to) = if court.has("front") {
            let from = self.main[3];
            let room = end - REAR - from;
            let back = (court.has("back") && room >= court.side[0] + 0.9 * t.range[0]).then(|| deep.min(room - court.side[0]));
            let long = want.min(room - back.unwrap_or(0.0));
            if long < court.side[0] { return None; }
            if let Some(deep) = back { out.extend(self.between(from + long, from + long + deep, None, None)); }
            (from, from + long)
        } else {
            (street + 0.05, self.main[2])
        };
        let (l, r) = self.g.across((from + to) / 2.0)?;
        let sides = (0..=court.sides()).rev().find(|&n| r - l - n as f64 * deep >= court.side[0])?;
        let first = rng.chance(0.5);
        for k in 0..sides {
            let left = first == (k == 0);
            out.extend(self.between(from, to, left.then_some(deep), (!left).then_some(deep)));
        }
        Some(out)
    }

    fn yard(&self, yard: &Yard, mut rng: Rng) -> Option<Vec<Vec<Point>>> {
        let mut stand = vec![(yard.set[0].id.as_str(), self.main)];
        let mut out = vec![];
        for body in &yard.set[1..] {
            let many = body.count[0] + (rng.float() * (body.count[1] - body.count[0] + 1) as f64) as u32;
            for k in 0..many {
                let (shown, size) = (rng.chance(body.chance), body.size.map(|r| mix(r, rng.float())));
                if !shown { continue; }
                let clear = |b: &[f64; 4]| stand.iter().all(|(_, o)| b[0] >= o[1] + 0.99 * yard.gap || b[1] <= o[0] - 0.99 * yard.gap || b[2] >= o[3] + 0.99 * yard.gap || b[3] <= o[2] - 0.99 * yard.gap);
                let ring = |b: &[f64; 4]| vec![self.g.at(b[0], b[2]), self.g.at(b[1], b[2]), self.g.at(b[1], b[3]), self.g.at(b[0], b[3])];
                match self.places(body, size, k as f64 / many as f64, yard.gap, &stand).into_iter().find(|b| clear(b) && self.holds(&ring(b))) {
                    Some(b) => {
                        stand.push((body.id.as_str(), b));
                        out.push(if body.shape == Outline::Round { rounded(&ring(&b)) } else { ring(&b) });
                    }
                    None if body.must && k == 0 => return None,
                    None => {}
                }
            }
        }
        Some(out)
    }

    /// Where a body may stand, the best first. `turn`: its share of the way round a ring of them.
    fn places(&self, body: &Body, [w, d]: [f64; 2], turn: f64, gap: f64, stand: &[(&str, [f64; 4])]) -> Vec<[f64; 4]> {
        let (street, end) = self.extent(w);
        let (first, last) = (street + CLEAR, end - REAR - d);
        let mut out = vec![];
        // Against one party wall (0 or 2) or between them (1), at a depth.
        let across = |t: f64, sides: [u8; 3]| self.g.across(t + d / 2.0).into_iter().flat_map(move |(l, r)| sides.map(|side| {
            let s = match side { 0 => l + CLEAR, 1 => (l + r - w) / 2.0, _ => r - CLEAR - w };
            [s, s + w, t, t + d]
        }));
        for at in body.at.split('|') {
            match at {
                "back" => out.extend((0..6).flat_map(|k| across(last - k as f64, [1, 0, 2]))),
                "front" => out.extend((0..6).flat_map(|k| across(first + k as f64, [2, 0, 1]))),
                "left" | "right" => {
                    // Beside the court in front of the main house or behind it, else wherever that side has room.
                    let side = if at == "left" { 0 } else { 2 };
                    let next = if self.main[2] - street > end - self.main[3] { self.main[2] - gap - d } else { self.main[3] + gap };
                    let mut ways: Vec<f64> = (0..).map(|k| first + k as f64).take_while(|&t| t <= last).collect();
                    ways.sort_by(|a, b| (a - next).abs().total_cmp(&(b - next).abs()));
                    out.extend(std::iter::once(next).chain(ways).flat_map(|t| across(t, [side; 3])));
                }
                "ring" => {
                    for k in 0..8 {
                        let (y, x) = (std::f64::consts::TAU * (turn + k as f64 / 32.0)).sin_cos();
                        let t = (first + last) / 2.0 + y * (last - first) / 2.0;
                        if let Some((l, r)) = self.g.across(t + d / 2.0) {
                            let s = (l + r - w) / 2.0 + x * ((r - l - w) / 2.0 - CLEAR);
                            out.push([s, s + w, t, t + d]);
                        }
                    }
                }
                _ => {
                    let id = at.strip_prefix("behind:").unwrap_or("");
                    if let Some((_, o)) = stand.iter().find(|(i, _)| *i == id) {
                        for s in [o[0], (o[0] + o[1] - w) / 2.0, o[1] - w] { out.push([s, s + w, o[3] + gap, o[3] + gap + d]); }
                    }
                    out.extend((0..12).flat_map(|k: i32| across((first + last) / 2.0 + (k % 2 * 2 - 1) as f64 * 0.5 * k as f64, [1, 0, 2])));
                }
            }
        }
        out
    }
}
