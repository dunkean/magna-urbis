//! The floors under the roof of a documented town house: what the slopes leave to stand in, the way up, and a room behind every
//! light the roof shows outside. The roof is the one the town drew (core `massing/typed.rs`), its lights those of the page.
use crate::geometry::{Point, at, centre, clip, contains, dir, dist, dot, edges, lerp, overlap, quad, side, signed_area, step, tidy, to_segment};
use crate::check::{self, Fault};
use crate::typed::{Kind, Street};
use crate::{Door, Hearth, OUTER_WALL, Plan, Room, Stair, Storey, Use, Window, programme};
use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
pub struct Attic {
    /// What its occupant does with the first level; those over it are stores.
    pub kind: Use,
    pub levels: usize,
    /// From one floor to the next, the first on the eaves (m).
    pub lift: f64,
    /// Ridge over the eaves, and the width between them (m).
    pub rise: f64,
    pub span: f64,
    /// The ridge runs away from the street: a gable stands on it.
    #[serde(default)]
    pub across: bool,
    pub lights: Vec<Light>,
}
/// A window or a hoist door of the roof.
#[derive(Clone, Debug, Deserialize)]
pub struct Light {
    pub kind: Kind,
    pub level: usize,
    /// From the middle of the street wall, and how far behind it.
    pub x: f64,
    pub width: f64,
    #[serde(default)]
    pub behind: f64,
    /// Width of the dormer it stands in, when that is wider than the light and its frame.
    #[serde(default)]
    pub bay: f64,
}

/// Rafters and floor take this much off the height (m).
const FRAME: f64 = 0.25;
/// A room ends at a low wall this high; what lies behind it is the foot of the rafters.
pub const KNEE: f64 = 0.9;
/// Height to stand in, and to arrive in from a ladder.
const STAND: f64 = 1.9;
const ARRIVE: f64 = 1.6;

/// The ridge seen from above: `along` it from `foot`, the middle of the street gable or of the house.
struct Roof<'a> {
    a: &'a Attic,
    foot: Point,
    along: Point,
    across: Point,
}
impl Roof<'_> {
    /// Half the width of a level where one stands `height` under the rafters.
    fn half(&self, level: usize, height: f64) -> f64 {
        0.5 * self.a.span * (1.0 - (level as f64 * self.a.lift + FRAME + height) / self.a.rise)
    }
    fn s(&self, p: Point) -> f64 { dot(self.along, at(p.x - self.foot.x, p.y - self.foot.y)) }
    fn t(&self, p: Point) -> f64 { dot(self.across, at(p.x - self.foot.x, p.y - self.foot.y)) }
    fn point(&self, s: f64, t: f64) -> Point { step(step(self.foot, self.along, s), self.across, t) }
    /// The part of a ring no further than `t` from the ridge.
    fn band(&self, ring: &[Point], t: f64) -> Vec<Point> {
        let ring = keep(ring, self.point(0.0, t), self.along, self.foot);
        keep(&ring, self.point(0.0, -t), self.along, self.foot)
    }
}
/// The part of a ring on the same side of a line as `on`.
fn keep(ring: &[Point], p: Point, d: Point, on: Point) -> Vec<Point> {
    let q = step(p, d, 1.0);
    if side(p, q, on) > 0.0 { clip(ring, p, q) } else { clip(ring, q, p) }
}

/// Adds the levels under the roof of `ring`, the walls of the top storey. `homes`: the dwellings under that roof, from `x` to `x`
/// along the street.
pub(crate) fn raise(plan: &mut Plan, attic: &Attic, street: &Street, ring: &[Point], body: usize, homes: &[(f64, f64)], stacks: &[Point]) {
    let (floors, below) = (plan.storeys.len(), plan.storeys.last().map(|s| s.stairs.clone()));
    build(plan, attic, street, ring, body, homes, stacks, true);
    // A partition nobody gets past is not built.
    if check::walk(plan).iter().any(|f| matches!(f, Fault::Unreached { storey, .. } if *storey >= floors)) {
        plan.storeys.truncate(floors);
        plan.attic = 0;
        if let (Some(last), Some(stairs)) = (plan.storeys.last_mut(), below) { last.stairs = stairs; }
        build(plan, attic, street, ring, body, homes, stacks, false);
    }
}

#[allow(clippy::too_many_arguments)]
fn build(plan: &mut Plan, attic: &Attic, street: &Street, ring: &[Point], body: usize, homes: &[(f64, f64)], stacks: &[Point], split: bool) {
    let roof = ridge(attic, street, ring);
    let floors = plan.storeys.len();
    for level in 0..attic.levels {
        let wide = roof.half(level, KNEE);
        if roof.half(level, STAND.min(attic.lift - FRAME)) < 0.6 { break; }
        let mut above = Storey::default();
        let whole = roof.band(ring, wide);
        for stack in stacks {
            let hearth = quad(step(step(*stack, roof.along, -0.38), roof.across, -0.45), roof.along, roof.across, 0.76, 0.9);
            if roof.t(*stack).abs() < wide && contains(&whole, *stack) { above.hearths.push(Hearth { outline: hearth }); }
        }
        for &(from, to) in homes {
            let own = |ring: &[Point]| street.beyond(&street.beyond(ring, from, 1.0), to, -1.0);
            let home = if homes.len() > 1 { own(&whole) } else { whole.clone() };
            let mut home = tidy(&home);
            if home.len() < 3 { continue; }
            let lights: Vec<&Light> = attic.lights.iter().filter(|l| l.level == level && l.x > from - 0.01 && l.x < to + 0.01).collect();
            for l in &lights { recess(&mut home, street, l, attic.across); }
            let Some((flight, old)) = way_up(plan, floors + level - 1, &above, &roof, level, &home, (from, to), street) else { continue };
            if !old { plan.storeys[floors + level - 1].stairs.push(flight.clone()); }
            let kind = if level > 0 { Use::Loft } else { attic.kind };
            divide(&mut above, &roof, level, home, body, kind, &flight, &lights, street, split);
            above.stairs.push(flight);
        }
        if above.rooms.is_empty() { break; }
        plan.storeys.push(above);
        plan.attic += 1;
    }
}

fn ridge<'a>(attic: &'a Attic, street: &Street, ring: &[Point]) -> Roof<'a> {
    let along = if attic.across {
        // The side walls seldom stand square to the street.
        let d = edges(ring).map(|(a, b)| at(b.x - a.x, b.y - a.y)).filter(|e| dot(*e, street.out).abs() > dot(*e, street.along).abs()).fold(at(0.0, 0.0), |s, e| {
            let k = -dot(e, street.out).signum() / dist(at(0.0, 0.0), e).max(1e-9);
            at(s.x + e.x * k, s.y + e.y * k)
        });
        if dist(d, at(0.0, 0.0)) > 1e-6 { dir(at(0.0, 0.0), d) } else { at(-street.out.x, -street.out.y) }
    } else { street.along };
    let across = at(-along.y, along.x);
    let ends = |u: Point| ring.iter().map(|&p| dot(u, at(p.x - street.mid.x, p.y - street.mid.y))).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), v| (l.min(v), r.max(v)));
    let (l, r) = ends(across);
    Roof { a: attic, foot: step(street.mid, across, (l + r) / 2.0), along, across }
}

/// The room runs out to a light that stands in front of its low wall.
fn recess(home: &mut Vec<Point>, street: &Street, l: &Light, across: bool) {
    if across { return; }
    let front = home.iter().map(|&p| street.d(p)).fold(f64::NEG_INFINITY, f64::max);
    if -l.behind < front + 0.08 { return; }
    let half = l.bay.max(l.width + 0.7) / 2.0;
    let Some(i) = (0..home.len()).find(|&i| {
        let (a, b) = (home[i], home[(i + 1) % home.len()]);
        (street.d(a) - front).abs() < 0.05 && (street.d(b) - front).abs() < 0.05 && street.x(a).min(street.x(b)) < l.x - half - 0.05 && street.x(a).max(street.x(b)) > l.x + half + 0.05
    }) else { return };
    let s = (street.x(home[(i + 1) % home.len()]) - street.x(home[i])).signum();
    let p = |x: f64, d: f64| street.point(l.x + s * x, d);
    home.splice(i + 1..i + 1, [p(-half, front), p(-half, -l.behind), p(half, -l.behind), p(half, front)]);
}

/// The flight of the floor below where the slopes leave room for a head at its top, else a ladder. True: that floor has it already.
#[allow(clippy::too_many_arguments)]
fn way_up(plan: &Plan, under: usize, above: &Storey, roof: &Roof, level: usize, home: &[Point], (from, to): (f64, f64), street: &Street) -> Option<(Stair, bool)> {
    let below = &plan.storeys[under];
    let (knee, head) = (roof.half(level, KNEE) - OUTER_WALL, roof.half(level, ARRIVE));
    let inside = |p: Point| roof.t(p).abs() < knee && contains(home, p);
    let stack = |r: &[Point]| above.hearths.iter().any(|h| overlap(&h.outline, r, 0.0));
    let fits = |f: &Stair| f.outline.iter().all(|&p| inside(p)) && inside(f.head) && roof.t(f.head).abs() < head && !stack(&f.outline);
    let own = |p: Point| street.x(p) > from && street.x(p) < to;
    if let Some(f) = below.stairs.iter().find(|f| own(f.foot) && fits(f)) { return Some((f.clone(), true)); }
    // The stairs go on over themselves, steeper, where the slope comes down on their far end.
    for f in below.stairs.iter().filter(|f| own(f.foot)) {
        let u = dir(f.foot, f.head);
        let v = at(-u.y, u.x);
        let base = f.outline.iter().map(|&p| dot(u, at(p.x - f.foot.x, p.y - f.foot.y))).fold(f64::INFINITY, f64::min);
        let (l, r) = f.outline.iter().map(|&p| dot(v, at(p.x - f.foot.x, p.y - f.foot.y))).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), t| (l.min(t), r.max(t)));
        for run in [2.4, 2.1, 1.8, 1.5, 1.2] {
            let short = Stair { outline: quad(step(step(f.foot, u, base), v, l), u, v, run, r - l), foot: f.foot, head: step(f.foot, u, base + run + 0.4) };
            if dist(f.foot, f.head) > base + run + 0.4 && fits(&short) { return Some((short, false)); }
        }
    }
    let rank = |k: Use| match k {
        Use::Landing | Use::Passage | Use::Gallery => 0.0,
        Use::Loft | Use::Lumber => 0.5,
        Use::Hall | Use::Workshop | Use::Shop | Use::Kitchen | Use::Servants => 2.0,
        Use::Chamber | Use::Dormitory => 3.0,
        Use::Gateway | Use::Porch | Use::Privy => 99.0,
        _ => 5.0,
    };
    let (lo, hi) = home.iter().map(|&p| roof.s(p)).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), s| (l.min(s), r.max(s)));
    // A ladder stair, then a plain ladder; clear of doors and windows, then wherever it stands.
    for (run, wide, door, window) in [(1.9, 0.75, 0.95, 0.6), (1.4, 0.65, 0.8, 0.0), (1.1, 0.6, 0.55, 0.0), (0.9, 0.55, 0.0, 0.0)] {
        let mut found: Vec<(f64, Stair)> = vec![];
        for (u, v) in [(roof.along, roof.across), (roof.across, roof.along)].into_iter().flat_map(|(u, v)| [(u, v), (at(-u.x, -u.y), v)]) {
            let mut s = lo + 0.4;
            while s < hi - 0.4 {
                let mut t = -knee + 0.05;
                while t < knee {
                    let c = roof.point(s, t);
                    let corner = step(step(c, u, -run / 2.0), v, -wide / 2.0);
                    let end = |k: f64| step(c, u, k * (run / 2.0 + 0.35));
                    let (foot, top) = (end(-1.0), end(1.0));
                    t += 0.3;
                    if !inside(c) || !inside(top) || roof.t(top).abs() > head { continue; }
                    let Some(r) = below.rooms.iter().position(|r| contains(&r.outline, c)) else { continue };
                    let room = &below.rooms[r];
                    let outline = quad(corner, u, v, run, wide);
                    let f = Stair { outline, foot, head: top };
                    if !f.outline.iter().chain([&f.foot, &f.head]).all(|&p| contains(&room.outline, p)) || !fits(&f) { continue; }
                    // Room for a body at both ends.
                    let off = |ring: &[Point], p: Point| edges(ring).all(|(a, b)| to_segment(p, a, b) > OUTER_WALL + 0.32);
                    if !off(&room.outline, foot) || !off(home, top) { continue; }
                    let clear = |p: Point, d: f64| dist(f.foot, p) > d && edges(&f.outline).all(|(a, b)| to_segment(p, a, b) > d);
                    let wall = edges(&room.outline).map(|(a, b)| f.outline.iter().map(|&p| to_segment(p, a, b)).fold(f64::MAX, f64::min)).fold(f64::MAX, f64::min);
                    if wall < 0.08 || below.stairs.iter().any(|o| overlap(&o.outline, &f.outline, 0.0) || [o.foot, o.head].iter().any(|&p| !clear(p, 0.3))) { continue; }
                    if below.hearths.iter().any(|h| overlap(&h.outline, &f.outline, 0.0) || !clear(centre(&h.outline), 0.9)) { continue; }
                    if below.doors.iter().any(|d| (d.rooms.0 == r || d.rooms.1 == Some(r)) && !clear(d.at, door)) || below.windows.iter().any(|w| w.room == r && !clear(w.at, window)) { continue; }
                    // Against a partition or the gable, off the way of the room, and up towards the ridge.
                    let score = 4.0 * rank(room.kind) + (wall - 0.16).max(0.0) * 2.0 + 0.3 * roof.t(top).abs() + 0.02 * (s - lo);
                    found.push((score, f));
                }
                s += 0.3;
            }
        }
        found.sort_by(|a, b| a.0.total_cmp(&b.0));
        // It may not bar the way to a room.
        let mut tried: Vec<Point> = vec![];
        for (_, f) in found {
            let c = centre(&f.outline);
            if tried.iter().any(|&p| dist(p, c) < 0.7) { continue; }
            let mut storeys = plan.storeys[..=under].to_vec();
            storeys[under].stairs.push(f.clone());
            if !check::walk_floors(&storeys, &[]).iter().any(|f| matches!(f, Fault::Unreached { storey, .. } if *storey == under)) { return Some((f, false)); }
            tried.push(c);
            if tried.len() > 7 { break; }
        }
    }
    None
}

/// One room, or several with a light each: those who live or work there need one, a store may do without.
#[allow(clippy::too_many_arguments)]
fn divide(out: &mut Storey, roof: &Roof, level: usize, home: Vec<Point>, body: usize, kind: Use, flight: &Stair, lights: &[&Light], street: &Street, split: bool) {
    let lived = matches!(kind, Use::Chamber | Use::Servants | Use::Workshop);
    let (lo, hi) = home.iter().map(|&p| roof.s(p)).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), s| (l.min(s), r.max(s)));
    let mut cuts: Vec<f64> = vec![];
    if !split {
    } else if lived && roof.a.across {
        // The room behind the gable; the rest of a deep house keeps what nobody throws away.
        if hi - lo > 6.5 { cuts.push(lo + 4.4); }
    } else if lived && kind != Use::Workshop {
        let mut at: Vec<f64> = lights.iter().map(|l| roof.s(street.point(l.x, 0.0))).collect();
        at.sort_by(f64::total_cmp);
        cuts.extend(at.windows(2).map(|w| (w[0] + w[1]) / 2.0));
        if let ([only], true) = (at.as_slice(), hi - lo > 7.5) { cuts.push(if only - lo > hi - only { only - 2.6 } else { only + 2.6 }); }
    }
    let line = |s: f64| (roof.point(s, -99.0), roof.point(s, 99.0));
    let free = |s: f64| {
        let (a, b) = line(s);
        let meets = |r: &[Point], gap: f64| { let d = r.iter().map(|&p| side(a, b, p)).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), v| (l.min(v), h.max(v))); d.0 < gap && d.1 > -gap };
        let steps: Vec<Point> = flight.outline.iter().copied().chain([flight.foot, flight.head]).collect();
        s > lo + 1.6 && s < hi - 1.6 && !meets(&steps, 0.95) && !out.hearths.iter().any(|h| contains(&home, centre(&h.outline)) && meets(&h.outline, 0.1))
            && (roof.a.across || lights.iter().all(|l| (roof.s(street.point(l.x, 0.0)) - s).abs() > l.bay.max(l.width + 0.7) / 2.0 + 0.1))
    };
    let mut rings = vec![home.clone()];
    let mut doors = vec![];
    for cut in cuts {
        let Some(s) = (0..14).flat_map(|k| [cut - 0.15 * f64::from(k), cut + 0.15 * f64::from(k)]).find(|&s| free(s)) else { continue };
        let Some(i) = rings.iter().position(|r| { let (a, b) = r.iter().map(|&p| roof.s(p)).fold((f64::INFINITY, f64::NEG_INFINITY), |(l, r), v| (l.min(v), r.max(v))); s > a + 1.5 && s < b - 1.5 }) else { continue };
        let ring = rings.remove(i);
        let p = roof.point(s, [0.0, 0.5, -0.5, 1.0, -1.0].into_iter().find(|&t| out.hearths.iter().all(|h| dist(centre(&h.outline), roof.point(s, t)) > 1.3)).unwrap_or(0.0));
        rings.push(tidy(&keep(&ring, p, roof.across, roof.point(s - 1.0, 0.0))));
        rings.push(tidy(&keep(&ring, p, roof.across, roof.point(s + 1.0, 0.0))));
        doors.push(p);
    }
    let first = out.rooms.len();
    let lit = |ring: &[Point]| lights.iter().any(|l| within(ring, street, l));
    for ring in rings {
        let around: f64 = edges(&ring).map(|(a, b)| dist(a, b)).sum();
        let low = roof.half(level, STAND);
        // What stands too low to live in, or has no light, keeps goods.
        let kind = if lived && !lit(&ring) { Use::Lumber } else { kind };
        out.low.extend([-1.0, 1.0].map(|k| tidy(&keep(&ring, roof.point(0.0, k * low), roof.along, roof.point(0.0, k * 99.0)))).into_iter().filter(|r| r.len() > 2 && signed_area(r).abs() > 0.2));
        out.rooms.push(Room { kind, body, area: programme::net_area(&ring, around), outline: ring, zone: None });
    }
    let room = |rooms: &[Room], p: Point| rooms[first..].iter().position(|r| contains(&r.outline, p)).map(|i| i + first);
    for p in doors {
        if let (Some(a), Some(b)) = (room(&out.rooms, step(p, roof.along, -0.2)), room(&out.rooms, step(p, roof.along, 0.2))) {
            out.doors.push(Door { at: p, along: roof.across, width: 0.8, rooms: (a, Some(b)), front: false });
        }
    }
    for l in lights {
        if let Some(i) = (first..out.rooms.len()).find(|&i| within(&out.rooms[i].outline, street, l)) {
            out.windows.push(Window { at: street.point(l.x, wall_at(&out.rooms[i].outline, street, l.x)), along: street.along, width: l.width, room: i });
        }
    }
}

/// How far out a room reaches at a place along the street.
fn wall_at(ring: &[Point], street: &Street, x: f64) -> f64 {
    edges(ring).filter_map(|(a, b)| {
        let (l, r) = (street.x(a), street.x(b));
        ((l > x) != (r > x)).then(|| street.d(lerp(a, b, (x - l) / (r - l))))
    }).fold(f64::NEG_INFINITY, f64::max)
}
/// The light opens into this room.
fn within(ring: &[Point], street: &Street, l: &Light) -> bool { wall_at(ring, street, l.x) > -l.behind - 0.4 }

/// Lights of the roof with no room behind them, and rooms one lives or works in without a light: none of either in a sound plan.
pub fn unlit(plan: &Plan, attic: Option<&Attic>, street_wall: [Point; 2]) -> (usize, usize) {
    let first = plan.storeys.len() - plan.attic;
    let (mid, along) = (lerp(street_wall[0], street_wall[1], 0.5), dir(street_wall[0], street_wall[1]));
    let lights = attic.map_or(&[][..], |a| &a.lights);
    let behind = |l: &Light| plan.storeys.get(first + l.level).is_some_and(|s| s.windows.iter().any(|w| (dot(along, at(w.at.x - mid.x, w.at.y - mid.y)) - l.x).abs() < 0.05 && s.rooms.get(w.room).is_some()));
    let dark = plan.storeys[first..].iter().map(|s| s.rooms.iter().enumerate().filter(|(i, r)| matches!(r.kind, Use::Chamber | Use::Servants | Use::Workshop) && !s.windows.iter().any(|w| w.room == *i)).count()).sum();
    (lights.iter().filter(|l| !behind(l)).count(), dark)
}

#[cfg(test)]
mod tests {
    use crate::{Body, Card, Use, plan, typed::Front};
    use crate::geometry::at;

    /// A house `w` wide on the street and `d` deep, its roof over the longer or the shorter side.
    fn card(w: f64, d: f64, floors: u32, across: bool, kind: &str, levels: usize, units: usize, lights: &str) -> Card {
        let span = if across { w } else { d };
        let windows: Vec<String> = (0..units).flat_map(|u| (0..floors).map(move |f| (u, f))).map(|(u, f)| {
            let mid = ((u as f64 + 0.5) / units as f64 - 0.5) * w;
            let side = 0.22 * w / units as f64;
            if f == 0 { format!(r#"{{"kind":"door","floor":0,"x":{},"width":1.0}},{{"kind":"window","floor":0,"x":{},"width":0.9}}"#, mid - side, mid + side) } else { format!(r#"{{"kind":"window","floor":{f},"x":{mid},"width":0.9}}"#) }
        }).collect();
        let front: Front = serde_json::from_str(&format!(r#"{{"edge":[{{"x":0,"y":0}},{{"x":{w},"y":0}}],"insets":{:?},"openings":[{}],"stacks":[{{"x":{},"y":{}}}],"units":{units},"attic":{{"kind":"{kind}","levels":{levels},"lift":2.2,"rise":{},"span":{span},"across":{across},"lights":[{lights}]}}}}"#,
            vec![0.0; floors as usize], windows.join(","), w - 0.5, 0.6 * d, 0.62 * span)).unwrap();
        Card { id: "attic".into(), role: "dwelling.house".into(), bodies: vec![Body { outline: vec![at(0.0, 0.0), at(w, 0.0), at(w, d), at(0.0, d)], floors, eave: None, upper: vec![], single: false }], entrance: at(w / 2.0, -2.0), neighbours: vec![], front: Some(front), outside: None }
    }

    #[test]
    fn every_light_of_a_roof_opens_into_a_room_and_every_room_lived_in_has_one() {
        let dormer = |x: f64| format!(r#"{{"kind":"window","level":0,"x":{x},"width":0.7,"behind":0.95}}"#);
        let gable = |x: f64, level: usize| format!(r#"{{"kind":"window","level":{level},"x":{x},"width":0.8}}"#);
        for (name, card) in [
            ("dormers", card(10.0, 6.0, 2, false, "servants", 1, 1, &[dormer(-2.5), dormer(2.5)].join(","))),
            ("low house", card(7.0, 6.0, 1, false, "chamber", 1, 1, &dormer(0.0))),
            ("row", card(15.0, 6.0, 2, false, "chamber", 1, 3, &[dormer(-5.0), dormer(0.0), dormer(5.0)].join(","))),
            ("gable", card(8.0, 11.0, 3, true, "chamber", 1, 1, &[gable(-0.7, 0), gable(0.7, 0)].join(","))),
            ("stores", card(9.5, 14.0, 2, true, "loft", 2, 1, &[gable(0.0, 0), gable(0.0, 1)].join(","))),
            ("cross gable", card(9.0, 7.5, 2, false, "workshop", 1, 1, r#"{"kind":"window","level":0,"x":1.0,"width":1.0,"bay":3.0}"#)),
            ("blind lumber", card(6.0, 6.0, 2, false, "lumber", 1, 1, "")),
        ] {
            let front = card.front.clone().unwrap();
            let p = plan(&card, "0");
            assert_eq!(p.attic, front.attic.as_ref().unwrap().levels, "{name}");
            assert_eq!(super::unlit(&p, front.attic.as_ref(), front.edge), (0, 0), "{name}");
            assert!(!p.faults.iter().any(|f| matches!(f, crate::Fault::Unreached { .. })), "{name}: {:?}", p.faults);
            let under = &p.storeys[p.storeys.len() - p.attic..];
            assert!(under.iter().all(|s| !s.stairs.is_empty() && !s.low.is_empty()), "{name}");
            assert!(under.iter().flat_map(|s| &s.rooms).all(|r| !matches!(r.kind, Use::Hall | Use::Kitchen)), "{name}");
        }
    }
}
