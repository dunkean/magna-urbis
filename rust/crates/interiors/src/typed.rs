//! Floor plans of the documented town houses (core `forms/house_types.json`). The page sends the street wall it draws:
//! how far each storey stands over the street, the walk under the house, the way to the yard, every opening and every
//! stack. The usual search draws the rooms on the ground floor's own walls, between those openings and around those stacks,
//! then the upper storeys are carried out over the street, so a jetty only ever makes a room deeper.
use crate::attic::{self, Attic};
use crate::check::{self, Fault};
use crate::geometry::{Point, at, contains, dist, dot, edges, overlap, quad, signed_area, step, tidy, to_segment};
use crate::{Body, Card, Door, OUTER_WALL, PARTITION, Plan, Room, Stair, Storey, Use, Window, programme, solve};
use serde::Deserialize;

/// What the facade shows of the plan. `edge` runs along the street wall of the top storey.
#[derive(Clone, Debug, Deserialize)]
pub struct Front {
    pub edge: [Point; 2],
    /// How far the wall of each storey stands behind `edge`.
    pub insets: Vec<f64>,
    /// The ground floor is open to the street as deep as its inset.
    #[serde(default)]
    pub walk: bool,
    pub openings: Vec<Opening>,
    /// Middle of each stack.
    #[serde(default)]
    pub stacks: Vec<Point>,
    /// Middle of each fire on the ground floor without a stack over it.
    #[serde(default)]
    pub fires: Vec<Point>,
    /// Its walls on other streets.
    #[serde(default)]
    pub sides: Vec<Side>,
    /// Dwellings side by side under one roof, each behind its own door.
    #[serde(default)]
    pub units: usize,
    /// The floors under its roof, when one can stand there.
    #[serde(default)]
    pub attic: Option<Attic>,
}
/// A wall on a second street, and the windows drawn there.
#[derive(Clone, Debug, Deserialize)]
pub struct Side {
    pub edge: [Point; 2],
    pub openings: Vec<Light>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct Light {
    pub floor: usize,
    /// From the middle of `edge`.
    pub x: f64,
    pub width: f64,
}
#[derive(Clone, Debug, Deserialize)]
pub struct Opening {
    pub kind: Kind,
    pub floor: usize,
    /// From the middle of `edge`.
    pub x: f64,
    pub width: f64,
}
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Door, Portal, Shop, Passage, Window, Hatch }

/// Width of the way to the yard, walls included (m).
const WAY: f64 = 2.6;

/// The street wall: `x` runs along it from its middle, `d` out over the street.
#[derive(Clone, Copy)]
pub(crate) struct Street {
    pub mid: Point,
    pub along: Point,
    pub out: Point,
    pub half: f64,
}
impl Street {
    fn of([a, b]: [Point; 2], body: &[Point]) -> Self {
        let along = crate::geometry::dir(a, b);
        let mid = crate::geometry::lerp(a, b, 0.5);
        let c = crate::geometry::centre(body);
        let out = at(along.y, -along.x);
        let out = if dot(out, at(c.x - mid.x, c.y - mid.y)) > 0.0 { at(-out.x, -out.y) } else { out };
        Self { mid, along, out, half: dist(a, b) / 2.0 }
    }
    pub fn point(&self, x: f64, d: f64) -> Point { step(step(self.mid, self.along, x), self.out, d) }
    pub fn x(&self, p: Point) -> f64 { dot(self.along, at(p.x - self.mid.x, p.y - self.mid.y)) }
    pub fn d(&self, p: Point) -> f64 { dot(self.out, at(p.x - self.mid.x, p.y - self.mid.y)) }
    /// The part of a ring on the far side of a line across the house (`side` 1 or -1 along the street).
    pub fn beyond(&self, ring: &[Point], x: f64, side: f64) -> Vec<Point> {
        half(ring, self.point(x, 0.0), self.point(x, -1.0), self.point(x + side, 0.0))
    }
    /// The part of a ring behind a line along the street, or in front of it.
    fn behind(&self, ring: &[Point], d: f64) -> Vec<Point> {
        half(ring, self.point(0.0, d), self.point(1.0, d), self.point(0.0, d - 1.0))
    }
    fn ahead(&self, ring: &[Point], d: f64) -> Vec<Point> {
        half(ring, self.point(0.0, d), self.point(1.0, d), self.point(0.0, d + 1.0))
    }
}
/// The part of a ring on the same side of a line as `on`.
fn half(ring: &[Point], a: Point, b: Point, on: Point) -> Vec<Point> {
    if crate::geometry::side(a, b, on) > 0.0 { crate::geometry::clip(ring, a, b) } else { crate::geometry::clip(ring, b, a) }
}

/// What the street wall imposes on the rooms of one dwelling, all of it on the wall of the ground floor: the upper storeys
/// are cut there too, and carried out afterwards.
pub struct Facade {
    street: Street,
    inset: f64,
    /// From `x` to `x` along the wall.
    span: (f64, f64),
    pub door: (Point, Point, f64),
    /// Storey, middle and width of everything but the doors.
    openings: Vec<(usize, f64, f64)>,
    pub hearths: Vec<Vec<Point>>,
    /// Those of the ground floor only.
    pub fires: Vec<Vec<Point>>,
}
impl Facade {
    fn of(front: &Front, street: Street, inset: f64, span: (f64, f64), bodies: &[&[Point]]) -> Option<Self> {
        let own = || front.openings.iter().filter(move |o| o.x > span.0 && o.x < span.1);
        let door = own().find(|o| matches!(o.kind, Kind::Door | Kind::Portal))?;
        let openings = own().filter(|o| matches!(o.kind, Kind::Shop | Kind::Window | Kind::Hatch)).map(|o| (o.floor, o.x, o.width)).collect();
        let places = |feet: &[Point]| feet.iter().filter_map(|&p| bodies.iter().find_map(|b| against(b, p, &street))).collect();
        let (hearths, fires) = (places(&front.stacks), places(&front.fires));
        Some(Self {
            street, inset, span, openings, hearths, fires,
            door: (street.point(door.x, -inset), street.along, door.width.max(0.8)),
        })
    }
    /// Outside, on the street: nothing but the facade opens there.
    pub fn before(&self, p: Point) -> bool {
        self.street.d(p) > -self.inset && self.street.x(p) > self.span.0 - 0.5 && self.street.x(p) < self.span.1 + 0.5
    }
    fn on(&self, p: Point) -> bool { (self.street.d(p) + self.inset).abs() < 0.08 }
    /// Openings of a storey with a partition behind them.
    pub fn cut<'a>(&self, storey: usize, rings: impl Iterator<Item = &'a [Point]>) -> usize {
        let walls: Vec<f64> = rings.flatten().filter(|p| self.on(**p)).map(|&p| self.street.x(p)).filter(|x| *x > self.span.0 + 0.1 && *x < self.span.1 - 0.1).collect();
        self.openings.iter().filter(|o| o.0 == storey && walls.iter().any(|x| (x - o.1).abs() < o.2 / 2.0 + PARTITION / 2.0)).count()
    }
    /// The openings of the facade in place of the windows a storey has on the street.
    pub fn light(&self, s: usize, storey: &mut Storey) {
        storey.windows.retain(|w| !(self.on(w.at) && self.street.x(w.at) > self.span.0 && self.street.x(w.at) < self.span.1));
        for &(_, x, width) in self.openings.iter().filter(|o| o.0 == s) {
            // A partition behind it leaves the opening to the larger share.
            let share = |r: &Room| {
                let xs = || r.outline.iter().filter(|p| self.on(**p)).map(|&p| self.street.x(p));
                let (l, r) = (xs().fold(f64::INFINITY, f64::min) + PARTITION / 2.0, xs().fold(f64::NEG_INFINITY, f64::max) - PARTITION / 2.0);
                ((x - width / 2.0).max(l), (x + width / 2.0).min(r))
            };
            let best = (0..storey.rooms.len()).map(|i| (i, share(&storey.rooms[i]))).max_by(|a, b| (a.1.1 - a.1.0).total_cmp(&(b.1.1 - b.1.0)));
            if let Some((room, (from, to))) = best.filter(|b| b.1.1 - b.1.0 > 0.3) {
                storey.windows.push(Window { at: self.street.point((from + to) / 2.0, -self.inset), along: self.street.along, width: to - from, room });
            }
        }
    }
}

/// The hearth of a stack: in the room, against the wall of `body` the stack stands on, never the street's.
fn against(body: &[Point], stack: Point, street: &Street) -> Option<Vec<Point>> {
    let (a, b, away) = edges(body).filter(|(a, b)| dot(crate::geometry::dir(*a, *b), street.along).abs() < 0.7 || street.d(*a) < -3.0)
        .map(|(a, b)| (a, b, to_segment(stack, a, b))).min_by(|x, y| x.2.total_cmp(&y.2))?;
    let d = crate::geometry::dir(a, b);
    let t = dot(d, at(stack.x - a.x, stack.y - a.y));
    if away > 1.0 || t < 0.9 || t > dist(a, b) - 0.9 { return None; }
    Some(quad(step(step(a, d, t - 0.6), at(-d.y, d.x), OUTER_WALL), d, at(-d.y, d.x), 1.2, 0.6))
}

pub fn plan(card: &Card, front: &Front, seed: &str) -> Option<Plan> {
    let street = Street::of(front.edge, &card.bodies.first()?.outline);
    let main = (0..card.bodies.len()).filter(|&i| card.bodies[i].outline.iter().filter(|&&p| street.d(p).abs() < 0.1).count() > 1).max_by(|&a, &b| {
        signed_area(&card.bodies[a].outline).abs().total_cmp(&signed_area(&card.bodies[b].outline).abs())
    })?;
    let way = front.openings.iter().find(|o| o.kind == Kind::Passage).map(|o| if o.x > 0.0 { 1.0 } else { -1.0 });
    let inset = *front.insets.first()?;
    // The ground floor behind its own street wall, the way to the yard left out.
    let whole = tidy(&card.bodies[main].outline);
    let behind = street.behind(&whole, -inset);
    let wall = way.map(|side| side * (street.half - WAY));
    let rooms = wall.map_or_else(|| behind.clone(), |x| street.beyond(&behind, x, -way.unwrap_or(1.0)));
    let strip = wall.map(|x| street.beyond(&behind, x, way.unwrap_or(1.0)));
    if rooms.len() < 3 { return None; }
    // One dwelling, or the row of them under one roof.
    let (from, to) = (wall.filter(|x| *x < 0.0).unwrap_or(-street.half), wall.filter(|x| *x > 0.0).unwrap_or(street.half));
    let count = front.units.max(1);
    let edge = |k: usize| from + (to - from) * k as f64 / count as f64;
    let homes: Vec<Vec<Point>> = (0..count).map(|k| {
        let cut = if k > 0 { street.beyond(&rooms, edge(k), 1.0) } else { rooms.clone() };
        if k + 1 < count { street.beyond(&cut, edge(k + 1), -1.0) } else { cut }
    }).collect();
    // What stands behind the row goes with the dwelling in front of it.
    let rear = (0..card.bodies.len()).find(|&i| i != main).map(|i| street.x(crate::geometry::centre(&card.bodies[i].outline)));
    let rears: Vec<Vec<Point>> = card.bodies.iter().enumerate().filter(|(i, _)| *i != main).map(|(_, b)| tidy(&b.outline)).collect();
    let host = rear.map_or(0, |x| (0..count).find(|&k| x < edge(k + 1)).unwrap_or(count - 1));
    let mut plan: Option<Plan> = None;
    for (k, home) in homes.iter().enumerate() {
        if home.len() < 3 { return None; }
        let mut bodies = vec![home.as_slice()];
        if k == host { bodies.extend(rears.iter().map(Vec::as_slice)); }
        let facade = Facade::of(front, street, inset, (edge(k), edge(k + 1)), &bodies)?;
        let mut inner = Card { front: None, entrance: street.point(street.x(facade.door.0), 1.2 - inset), ..card.clone() };
        if count > 1 { inner.id = format!("{}/{k}", card.id); }
        let body = Body { outline: home.clone(), ..card.bodies[main].clone() };
        if k == host { inner.bodies[main] = body; } else { inner.bodies = vec![body]; }
        inner.neighbours.extend(homes.iter().enumerate().filter(|(j, _)| *j != k).map(|(_, h)| h.clone()));
        let alone = inner.bodies.len() == 1;
        let lost = |p: &Plan| p.faults.iter().any(|f| matches!(f, Fault::Unreached { .. }));
        // The rents of a row had one room to a floor; so has any dwelling whose rooms would not join.
        let small = count > 1 && alone && signed_area(home).abs() < SINGLE;
        let mut own = if small { one_room(home, &inner, front, &facade) } else { None }.unwrap_or_else(|| solve::search(&inner, seed, Some(&facade)));
        if alone && lost(&own) && let Some(single) = one_room(home, &inner, front, &facade) { own = single; }
        if own.fallback > 1 { for (s, storey) in own.storeys.iter_mut().enumerate() { facade.light(s, storey); } }
        if k != host { own.storeys.iter_mut().flat_map(|s| &mut s.rooms).for_each(|r| r.body = main); }
        // The search draws an attic to any house: this one has what stands under its roof, added below.
        if own.attic > 0 { own.storeys.pop(); own.attic = 0; }
        if own.storeys.len() == 1 && front.attic.is_none() { own.storeys[0].stairs.clear(); }
        raise(&mut own, card.bodies[main].floors as usize);
        plan = Some(match plan { Some(row) => beside(row, own), None => own });
    }
    let mut plan = plan?;
    carry(&mut plan, &street, front, main, inset, wall);
    // Upstairs the rooms now stand behind their own street wall, over the way to the yard too: they take its windows there.
    for (s, storey) in plan.storeys.iter_mut().enumerate().skip(1) {
        let openings = front.openings.iter().filter(|o| o.floor == s).map(|o| (s, o.x, o.width)).collect();
        Facade { street, inset: front.insets.get(s).copied().unwrap_or(0.0), span: (-street.half, street.half), door: Default::default(), openings, hearths: vec![], fires: vec![] }.light(s, storey);
    }
    for side in &front.sides {
        let middle = crate::geometry::lerp(side.edge[0], side.edge[1], 0.5);
        // The body that wall belongs to: a wing may stand on the far side of its line from the house.
        let Some(body) = card.bodies.iter().min_by(|a, b| near(&a.outline, middle).total_cmp(&near(&b.outline, middle))) else { continue };
        let wall = Street::of(side.edge, &body.outline);
        for (s, storey) in plan.storeys.iter_mut().enumerate() {
            let openings = side.openings.iter().filter(|o| o.floor == s).map(|o| (s, o.x, o.width)).collect();
            Facade { street: wall, inset: 0.0, span: (-wall.half, wall.half), door: Default::default(), openings, hearths: vec![], fires: vec![] }.light(s, storey);
        }
    }
    if let Some(attic) = &front.attic {
        let homes: Vec<(f64, f64)> = (0..count).map(|k| (if k == 0 { -street.half } else { edge(k) }, if k + 1 == count { street.half } else { edge(k + 1) })).collect();
        attic::raise(&mut plan, attic, &street, &whole, main, &homes, &front.stacks);
    }
    if let Some(strip) = &strip { passage(&mut plan, &street, strip, main, inset); }
    if front.walk { porch(&mut plan, &street, &whole, main, inset); }
    plan.faults.extend(check::walk(&plan).into_iter().filter(|f| !plan.faults.contains(f)).collect::<Vec<_>>());
    Some(plan).filter(|p| !p.faults.iter().any(|f| matches!(f, Fault::Unreached { .. })))
}

/// From a point to the nearest wall of a ring.
fn near(ring: &[Point], p: Point) -> f64 { edges(ring).map(|(a, b)| to_segment(p, a, b)).fold(f64::INFINITY, f64::min) }

/// Floor (m²) under which a dwelling of a row has one room to a floor.
const SINGLE: f64 = 36.0;

/// One room to a floor, its hearth on the party wall under the stack, and steep steps along the back wall.
fn one_room(home: &[Point], card: &Card, front: &Front, facade: &Facade) -> Option<Plan> {
    let street = &facade.street;
    let middle = street.x(crate::geometry::centre(home));
    let (a, b) = edges(home).min_by(|x, y| (street.d(x.0) + street.d(x.1)).total_cmp(&(street.d(y.0) + street.d(y.1))))?;
    let (hearths, fires) = (&facade.hearths, &facade.fires);
    // The steps climb towards the hearth's side from the far corner.
    let warm = hearths.iter().chain(fires).next().map_or(1.0, |h| (street.x(crate::geometry::centre(h)) - middle).signum());
    let (from, to) = if (street.x(b) - street.x(a)) * warm > 0.0 { (a, b) } else { (b, a) };
    let (along, long) = (crate::geometry::dir(from, to), dist(from, to) - 2.0 * OUTER_WALL);
    let inward = { let n = at(-along.y, along.x); if dot(n, street.out) > 0.0 { n } else { at(-n.x, -n.y) } };
    let floors = (card.bodies[0].floors as usize).max(1);
    let run = (long - 1.75).min(2.6);
    if floors > 1 && run < 1.7 { return None; }
    let corner = step(step(from, along, OUTER_WALL + 0.9), inward, OUTER_WALL);
    let outline = quad(corner, along, inward, run, 0.85);
    let (foot, head) = (step(step(corner, inward, 0.425), along, -0.35), step(step(corner, inward, 0.425), along, run + 0.35));
    let flight = Stair { outline, foot, head };
    if floors > 1 && !flight.outline.iter().all(|&p| contains(home, p)) { return None; }
    let shop = front.openings.iter().any(|o| o.kind == Kind::Shop && o.x > facade.span.0 && o.x < facade.span.1);
    let storeys = (0..floors).map(|s| {
        let kind = if s > 0 { Use::Chamber } else if shop { Use::Shop } else { Use::Hall };
        let (p, along, width) = facade.door;
        let mut storey = Storey {
            rooms: vec![Room { kind, body: 0, area: programme::net_area(home, outer(home)), outline: home.to_vec(), zone: None }],
            doors: if s == 0 { vec![Door { at: p, along, width, rooms: (0, None), front: true }] } else { vec![] },
            stairs: if floors > 1 { vec![flight.clone()] } else { vec![] },
            hearths: hearths.iter().chain(fires.iter().filter(|_| s == 0)).map(|h| crate::Hearth { outline: h.clone() }).collect(),
            ..Storey::default()
        };
        facade.light(s, &mut storey);
        storey
    }).collect();
    let mut plan = Plan { storeys, recipe: if shop { "shop" } else { "house" }, attic: 0, skew: crate::Skew::Axis, fallback: 0, score: 0.0, faults: vec![] };
    plan.faults = check::walk(&plan);
    Some(plan)
}

/// Two dwellings of a row on one plan.
fn beside(mut row: Plan, next: Plan) -> Plan {
    for (s, storey) in next.storeys.into_iter().enumerate() {
        if s == row.storeys.len() { row.storeys.push(Storey::default()); }
        let under = &mut row.storeys[s];
        let n = under.rooms.len();
        under.rooms.extend(storey.rooms);
        under.doors.extend(storey.doors.into_iter().map(|d| Door { rooms: (d.rooms.0 + n, d.rooms.1.map(|r| r + n)), ..d }));
        under.windows.extend(storey.windows.into_iter().map(|w| Window { room: w.room + n, ..w }));
        under.stairs.extend(storey.stairs);
        under.hearths.extend(storey.hearths);
    }
    row.fallback = row.fallback.max(next.fallback);
    row
}

/// A tall house repeats its first floor: the same rooms, one stair over the other.
pub(crate) fn raise(plan: &mut Plan, floors: usize) {
    while plan.storeys.len() > 1 && plan.storeys.len() < floors {
        let last = plan.storeys.len() - 1;
        let same = plan.storeys[last.max(1)].clone();
        plan.storeys.insert(last + 1, same);
    }
}

/// The upper storeys out to their own walls: over the street, and over the way to the yard.
fn carry(plan: &mut Plan, street: &Street, front: &Front, main: usize, inset: f64, wall: Option<f64>) {
    for (s, storey) in plan.storeys.iter_mut().enumerate().skip(1) {
        let own = front.insets.get(s).copied().unwrap_or(0.0);
        let moved = |p: Point| {
            let mut q = p;
            if (street.d(p) + inset).abs() < 0.06 { q = step(q, street.out, inset - own); }
            if let Some(x) = wall && (street.x(p) - x).abs() < 0.06 && street.d(p) <= 0.06 { q = step(q, street.along, x.signum() * WAY); }
            q
        };
        for room in storey.rooms.iter_mut().filter(|r| r.body == main) {
            let before = signed_area(&room.outline).abs();
            room.outline.iter_mut().for_each(|p| *p = moved(*p));
            room.area += signed_area(&room.outline).abs() - before;
        }
        let body = |room: usize| storey.rooms.get(room).is_some_and(|r| r.body == main);
        storey.windows.iter_mut().filter(|w| body(w.room)).for_each(|w| w.at = moved(w.at));
        storey.doors.iter_mut().filter(|d| body(d.rooms.0)).for_each(|d| d.at = moved(d.at));
    }
}

fn outer(ring: &[Point]) -> f64 { edges(ring).map(|(a, b)| dist(a, b)).sum() }

/// The way to the yard: open at both ends, with a door into the house where a wall leaves room for one.
fn passage(plan: &mut Plan, street: &Street, strip: &[Point], main: usize, inset: f64) {
    let ground = &mut plan.storeys[0];
    let id = ground.rooms.len();
    let x = strip.iter().map(|&p| street.x(p)).sum::<f64>() / strip.len() as f64;
    let back = strip.iter().map(|&p| street.d(p)).fold(f64::INFINITY, f64::min);
    ground.rooms.push(Room { kind: Use::Gateway, body: main, area: programme::net_area(strip, outer(strip)), outline: strip.to_vec(), zone: None });
    for d in [-inset, back] { ground.doors.push(Door { at: street.point(x, d), along: street.along, width: 1.9, rooms: (id, None), front: false }); }
    // Windows that looked on it are walled up, and doors now open into it.
    let edge = if x > 0.0 { street.half - WAY } else { WAY - street.half };
    let beside = |p: Point| (street.x(p) - edge).abs() < 0.06 && street.d(p) > back - 0.05;
    ground.windows.retain(|w| !beside(w.at));
    let mut joined = false;
    for d in ground.doors.iter_mut().filter(|d| d.rooms.1.is_none() && d.rooms.0 != id && beside(d.at)) {
        (d.rooms.1, d.front, joined) = (Some(id), false, true);
    }
    if joined { return; }
    let solid: Vec<Vec<Point>> = ground.stairs.iter().map(|s| s.outline.clone()).chain(ground.hearths.iter().map(|h| h.outline.clone())).collect();
    let mut d = -inset - 0.9;
    while d > back + 0.9 {
        let p = street.point(edge, d);
        let inside = step(p, street.along, -edge.signum() * 0.4);
        let clear = quad(street.point(edge, d - 0.45), street.along, street.out, if edge > 0.0 { -1.0 } else { 1.0 }, 0.9);
        let room = ground.rooms.iter().position(|r| matches!(r.kind, Use::Hall | Use::Passage | Use::Shop | Use::Workshop | Use::Kitchen) && contains(&r.outline, inside)
            && [-0.5, 0.5].iter().all(|t| contains(&r.outline, step(inside, street.out, *t))));
        if let Some(room) = room && !solid.iter().any(|s| overlap(s, &clear, 0.02) || overlap(&crate::geometry::tidy(&clear), s, 0.02)) {
            ground.doors.push(Door { at: p, along: street.out, width: 0.9, rooms: (room, Some(id)), front: false });
            return;
        }
        d -= 0.3;
    }
}

/// The public walk under the house, between its piers and the street door.
fn porch(plan: &mut Plan, street: &Street, whole: &[Point], main: usize, inset: f64) {
    let ring = street.ahead(whole, -inset);
    if ring.len() < 3 { return; }
    let ground = &mut plan.storeys[0];
    let id = ground.rooms.len();
    for d in ground.doors.iter_mut().filter(|d| d.rooms.1.is_none() && (street.d(d.at) + inset).abs() < 0.06) { d.rooms.1 = Some(id); }
    ground.rooms.push(Room { kind: Use::Porch, body: main, area: signed_area(&ring).abs(), outline: ring, zone: None });
    ground.doors.push(Door { at: street.point(0.0, 0.0), along: street.along, width: (2.0 * street.half - 1.0).min(4.0), rooms: (id, None), front: true });
    ground.doors.iter_mut().filter(|d| d.rooms.1 == Some(id)).for_each(|d| d.front = false);
}
