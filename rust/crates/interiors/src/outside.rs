//! The building as one sees it from the street: the walls of each storey and every opening in them. The outside decides and
//! the plan follows: once the rooms are drawn, `agree` gives each opening the room behind it, moves a partition that would end
//! in one, and leaves no door or window that the walls do not show.
use crate::cut::Flight;
use crate::doors::{self, Border, Fixed};
use crate::geometry::{Point, at, centre, contains, dir, dist, dot, edges, lerp, min_width, overlap, quad, side, signed_area, step, tidy, to_segment};
use crate::{Card, Door, Hearth, OUTER_WALL, PARTITION, Plan, Room, Storey, Use, Window};
use serde::Deserialize;

#[derive(Clone, Debug, Default, Deserialize)]
pub struct Outside {
    pub openings: Vec<Opening>,
    /// Middle of each chimney.
    #[serde(default)]
    pub stacks: Vec<Point>,
    /// Windows show a floor under the roof.
    #[serde(default)]
    pub attic: bool,
}
/// Its two ends on the wall, the inside of the building on the left of the way from `a` to `b`.
#[derive(Clone, Debug, Deserialize)]
pub struct Opening {
    pub kind: Kind,
    pub floor: usize,
    pub a: Point,
    pub b: Point,
}
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Door,
    /// An arcade, or a side without a wall.
    Open,
    Window,
}
impl Opening {
    fn middle(&self) -> Point { lerp(self.a, self.b, 0.5) }
    fn width(&self) -> f64 { dist(self.a, self.b) }
    fn along(&self) -> Point { dir(self.a, self.b) }
    pub fn enters(&self) -> bool { self.kind != Kind::Window }
    /// Place of a point along the wall from the middle of the opening, and its distance to the line of the wall.
    fn place(&self, p: Point) -> (f64, f64) {
        let (m, d) = (self.middle(), self.along());
        let v = at(p.x - m.x, p.y - m.y);
        (dot(v, d), (d.x * v.y - d.y * v.x).abs())
    }
}

/// How far (m) the wall of the plan may stand from the one that is seen: a jetty, a lean, a deep reveal.
const REACH: f64 = 0.7;
/// Wall (m) kept between an opening and the face of a partition.
const JAMB: f64 = 0.05;

/// A door of the ground floor as the outer walls show it: its middle on the wall of a body, the way along it, its width.
pub type Given = (Point, Point, f64);

impl Outside {
    fn of(&self, floor: usize) -> impl Iterator<Item = &Opening> { self.openings.iter().filter(move |o| o.floor == floor) }
    /// The doors of the ground floor on the walls of these bodies.
    pub fn doors(&self, bodies: &[Vec<Point>]) -> Vec<Given> {
        self.of(0).filter(|o| o.enters()).filter_map(|o| {
            let (m, d) = (o.middle(), o.along());
            bodies.iter().flat_map(|b| edges(b)).filter(|(p, q)| dot(dir(*p, *q), d) > 0.8).filter_map(|(p, q)| {
                let (u, l) = (dir(p, q), dist(p, q));
                let t = dot(u, at(m.x - p.x, m.y - p.y)).clamp(0.0, l);
                let on = step(p, u, t);
                (dist(on, m) < REACH).then(|| (dist(on, m), (on, u, o.width().clamp(0.7, 1.2).min(l))))
            }).min_by(|x, y| x.0.total_cmp(&y.0)).map(|x| x.1)
        }).collect()
    }
    /// Openings of a storey with the end of a partition behind them.
    pub fn cut<'a>(&self, floor: usize, rings: impl Iterator<Item = &'a [Point]>) -> usize {
        let ends: Vec<Point> = rings.flatten().copied().collect();
        self.of(floor).filter(|o| ends.iter().any(|&p| { let (t, off) = o.place(p); off < REACH && t.abs() < o.width() / 2.0 + PARTITION / 2.0 })).count()
    }
    /// Whether a body of the ground floor is open on a side, on arches or posts.
    pub fn arcade(&self, ring: &[Point]) -> bool {
        self.of(0).any(|o| o.kind == Kind::Open && edges(ring).any(|(p, q)| to_segment(o.middle(), p, q) < 0.2))
    }
    /// Windows and doors against which nothing may stand on the ground floor.
    pub fn holes(&self) -> Vec<(Point, Point, f64)> { self.of(0).map(|o| (o.middle(), o.along(), o.width())).collect() }
}

/// The door people come to first, a step before it.
pub fn arrival(card: &Card) -> Option<Point> {
    let first = card.outside.as_ref()?.of(0).filter(|o| o.enters()).min_by(|a, b| dist(a.middle(), card.entrance).total_cmp(&dist(b.middle(), card.entrance)))?;
    let d = first.along();
    Some(step(first.middle(), at(d.y, -d.x), 0.3))
}

/// The building without the galleries on posts or arches that stand against it, and the place of each body left in the whole one.
/// No room goes into them: `agree` draws them as porches. A hall on posts that is the building itself stays.
pub fn walled(card: &Card) -> Option<(Card, Vec<usize>)> {
    let outside = card.outside.as_ref()?;
    let area = |b: &crate::Body| signed_area(&tidy(&b.outline)).abs();
    let open: Vec<bool> = card.bodies.iter().map(|b| b.floors < 2 && outside.arcade(&tidy(&b.outline))).collect();
    let most = card.bodies.iter().zip(&open).filter(|(_, open)| !**open).map(|(b, _)| area(b)).fold(0.0, f64::max);
    let kept: Vec<usize> = (0..open.len()).filter(|&i| !open[i] || area(&card.bodies[i]) > 0.6 * most).collect();
    (most > 0.0 && kept.len() < open.len()).then(|| (Card { bodies: kept.iter().map(|&i| card.bodies[i].clone()).collect(), ..card.clone() }, kept))
}
/// A plan of some bodies, told of the whole building.
pub fn restore(plan: &mut Plan, kept: &[usize]) {
    plan.storeys.iter_mut().flat_map(|s| &mut s.rooms).for_each(|r| r.body = kept[r.body]);
}

pub fn agree(card: &Card, plan: &mut Plan) {
    let Some(outside) = &card.outside else { return };
    storeys(card, outside, plan);
    let floors = plan.storeys.len() - plan.attic.min(plan.storeys.len() - 1);
    for (s, storey) in plan.storeys.iter_mut().enumerate().take(floors) {
        storey.rooms.iter_mut().filter(|r| signed_area(&r.outline) < 0.0).for_each(|r| r.outline.reverse());
        if s > 0 { walls(card, s, storey); fill(card, s, storey); }
        for o in outside.of(s) { slide(storey, o, outside, s); }
        for o in outside.of(s) { part(storey, o); }
        open(card, outside, s, storey);
    }
    hearths(outside, &mut plan.storeys[..floors]);
    for (s, storey) in plan.storeys.iter_mut().enumerate().take(floors) { join(storey, s == 0); }
}

/// As many storeys as the walls show, each with the bodies that reach it.
fn storeys(card: &Card, outside: &Outside, plan: &mut Plan) {
    let floors = card.bodies.iter().map(|b| b.floors as usize).max().unwrap_or(1).max(1);
    // A documented house has the attic its page asked for (`typed`).
    if card.front.is_none() && !outside.attic {
        plan.attic = 0;
    }
    let under = plan.storeys.len() - plan.attic.min(plan.storeys.len() - 1);
    // A floor under the roof is no storey of the walls: those that lack repeat the last one.
    if under > floors { plan.storeys.drain(floors..under); }
    if under > 1 { for s in under..floors { let same = plan.storeys[under - 1].clone(); plan.storeys.insert(s, same); } }
    let ground = &mut plan.storeys[0];
    for (i, body) in card.bodies.iter().enumerate() {
        let ring = tidy(&body.outline);
        if ring.len() < 3 || signed_area(&ring) < 2.0 || ground.rooms.iter().any(|r| r.body == i) { continue; }
        // A porch, a shed, a tower that the tables have no room for.
        let kind = if outside.arcade(&ring) { Use::Porch } else if body.floors > 3 { Use::Tower } else { Use::Store };
        let area = crate::programme::net_area(&ring, edges(&ring).map(|(a, b)| dist(a, b)).sum()).max(0.5);
        ground.rooms.push(Room { kind, body: i, outline: ring, area, zone: None });
    }
    rise(card, outside, plan, floors);
    let seen = plan.storeys.len() - plan.attic.min(plan.storeys.len() - 1);
    if seen == 1 && plan.attic == 0 {
        plan.storeys[0].stairs.clear();
    }
    for (s, storey) in plan.storeys.iter_mut().enumerate().take(seen).skip(1) {
        keep(storey, |r| card.bodies.get(r.body).is_none_or(|b| b.floors as usize > s));
    }
}

/// A tower over a hall, a block over a shop: the tables draw its ground floor alone. A room to each of the others, and one stair.
fn rise(card: &Card, outside: &Outside, plan: &mut Plan, floors: usize) {
    // The upper windows of a nave light the one room they stand over.
    if card.role.starts_with("worship") || plan.attic > 0 { return; }
    let all: Vec<Vec<Point>> = card.bodies.iter().map(|b| tidy(&b.outline)).collect();
    let given = outside.doors(&all);
    for (i, body) in card.bodies.iter().enumerate() {
        let top = (body.floors as usize).min(floors);
        let has = |plan: &Plan, s: usize| plan.storeys.get(s).is_some_and(|f| f.rooms.iter().any(|r| r.body == i));
        if all[i].len() < 3 || !has(plan, 0) || (1..top).all(|s| has(plan, s)) { continue; }
        let wall = |s: usize| body.upper.get(s.wrapping_sub(1)).map(|r| tidy(r)).filter(|r| r.len() > 2).unwrap_or_else(|| all[i].clone());
        while plan.storeys.len() < top {
            let mut next = plan.storeys[0].clone();
            (next.rooms, next.doors, next.windows, next.stairs, next.hearths, next.furniture, next.grounds) = (vec![], vec![], vec![], vec![], vec![], vec![], vec![]);
            plan.storeys.push(next);
        }
        // Its stair fits in the smallest storey it serves.
        let least = (0..top).map(wall).min_by(|a, b| signed_area(a).total_cmp(&signed_area(b))).unwrap_or_else(|| all[i].clone());
        let climbs = plan.storeys[0].stairs.iter().any(|f| contains(&all[i], centre(&f.outline)));
        let flight = (!climbs).then(|| crate::plain::climb(&least, &crate::cut::Frame::of(&least), card.entrance, OUTER_WALL, &given)).flatten();
        for s in 0..top {
            if !has(plan, s) {
                let ring = wall(s);
                let area = crate::programme::net_area(&ring, edges(&ring).map(|(a, b)| dist(a, b)).sum()).max(0.5);
                plan.storeys[s].rooms.push(Room { kind: if area < 30.0 { Use::Tower } else { Use::Chamber }, body: i, outline: ring, area, zone: None });
            }
            if let Some(f) = &flight { plan.storeys[s].stairs.push(crate::Stair { outline: f.outline.clone(), foot: f.foot, head: f.head }); }
        }
    }
}

/// Under each smoke hole of a long house burns a fire.
pub fn fires(card: &Card, plan: &mut Plan) {
    let Some(outside) = &card.outside else { return };
    let storey = &mut plan.storeys[0];
    for &stack in &outside.stacks {
        let Some(room) = storey.rooms.iter().find(|r| contains(&r.outline, stack) && card.bodies.get(r.body).is_some_and(|b| b.single)) else { continue };
        let ring: Vec<Point> = (0..12).map(|k| f64::from(k) * std::f64::consts::TAU / 12.0).map(|t| at(stack.x + 0.45 * t.cos(), stack.y + 0.45 * t.sin())).collect();
        let free = edges(&room.outline).all(|(p, q)| to_segment(stack, p, q) > 1.2) && storey.doors.iter().all(|d| dist(d.at, stack) > 1.5);
        let lit = storey.hearths.iter().map(|h| &h.outline).chain(storey.furniture.iter().filter(|f| f.kind == crate::Item::Fire).map(|f| &f.outline)).any(|o| dist(centre(o), stack) < 1.5);
        if !free || lit { continue; }
        storey.furniture.retain(|f| !overlap(&f.outline, &ring, 0.3));
        storey.furniture.push(crate::Fitting { kind: crate::Item::Fire, outline: ring });
    }
}

/// Only some rooms of a storey, and what belongs to them.
fn keep(storey: &mut Storey, want: impl Fn(&Room) -> bool) {
    let mut place = vec![None; storey.rooms.len()];
    let mut n = 0;
    for (i, r) in storey.rooms.iter().enumerate() {
        if want(r) { place[i] = Some(n); n += 1; }
    }
    if n == storey.rooms.len() { return; }
    let gone: Vec<Vec<Point>> = storey.rooms.iter().zip(&place).filter(|(_, p)| p.is_none()).map(|(r, _)| r.outline.clone()).collect();
    let mut i = 0;
    storey.rooms.retain(|_| { i += 1; place[i - 1].is_some() });
    storey.doors.retain_mut(|d| {
        let (a, b) = (place[d.rooms.0], d.rooms.1.map(|r| place[r]));
        match (a, b) { (Some(a), None) => { d.rooms = (a, None); true } (Some(a), Some(Some(b))) => { d.rooms = (a, Some(b)); true } _ => false }
    });
    storey.windows.retain_mut(|w| place[w.room].map(|r| w.room = r).is_some());
    let out = |ring: &[Point]| gone.iter().any(|g| contains(g, centre(ring)));
    storey.stairs.retain(|f| !out(&f.outline));
    storey.hearths.retain(|h| !out(&h.outline));
}

/// The rooms of an upper storey out to the walls seen there, over the street or behind a terrace.
fn walls(card: &Card, s: usize, storey: &mut Storey) {
    for (i, body) in card.bodies.iter().enumerate() {
        let Some(upper) = body.upper.get(s - 1).filter(|r| r.len() > 2) else { continue };
        let (from, to) = (tidy(&body.outline), tidy(upper));
        if from.len() < 3 || to.len() < 3 { continue; }
        let same = from.len() == to.len() && (signed_area(&to) / signed_area(&from) - 1.0).abs() < 0.45;
        if same {
            let n = from.len();
            let gap = |k: usize| (0..n).map(|j| dist(from[j], to[(j + k) % n])).sum::<f64>();
            let k = (0..n).min_by(|&a, &b| gap(a).total_cmp(&gap(b))).unwrap_or(0);
            let moved = |p: Point| {
                if let Some(j) = (0..n).find(|&j| dist(from[j], p) < 0.05) { return to[(j + k) % n]; }
                let Some(j) = (0..n).find(|&j| to_segment(p, from[j], from[(j + 1) % n]) < 0.05) else { return p };
                let (a, b) = (to[(j + k) % n], to[(j + k + 1) % n]);
                let d = dir(a, b);
                step(a, d, dot(d, at(p.x - a.x, p.y - a.y)).clamp(0.0, dist(a, b)))
            };
            let fits = |rooms: &[Room]| {
                let areas: Vec<f64> = rooms.iter().filter(|r| r.body == i).map(|r| signed_area(&r.outline)).collect();
                areas.iter().all(|a| *a > 1.0) && (areas.iter().sum::<f64>() / signed_area(&to) - 1.0).abs() < 0.03
            };
            // The partitions stay, or where the wall is set back past one of them, they all draw in with it.
            let drawn = |p: Point| {
                let part = |a: Point, b: Point| (dot(dir(a, b), at(p.x - a.x, p.y - a.y)) / dist(a, b).max(0.01)).clamp(0.0, 1.0);
                let mix = |a: Point, b: Point, t: f64| at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
                let (u, v) = (part(from[0], from[1]), part(from[0], from[n - 1]));
                mix(mix(to[k % n], to[(1 + k) % n], u), mix(to[(3 + k) % n], to[(2 + k) % n], u), v)
            };
            let ways: [&dyn Fn(Point) -> Point; 2] = [&moved, &drawn];
            let stairs: Vec<Point> = storey.stairs.iter().filter(|f| contains(&from, centre(&f.outline))).flat_map(|f| f.outline.iter().copied()).collect();
            let found = ways.iter().take(if n == 4 { 2 } else { 1 }).enumerate().find_map(|(w, way)| {
                let mut rooms = storey.rooms.clone();
                for r in rooms.iter_mut().filter(|r| r.body == i) {
                    let before = signed_area(&r.outline);
                    r.outline.iter_mut().for_each(|p| *p = way(*p));
                    r.area = (r.area + signed_area(&r.outline) - before).max(0.5);
                }
                // A partition drawn in may not run over the stair.
                let clear = w == 0 || rooms.iter().filter(|r| r.body == i).all(|r| edges(&r.outline).all(|(p, q)| stairs.iter().all(|&s| to_segment(s, p, q) > 0.05)));
                (fits(&rooms) && clear).then_some((w, rooms))
            });
            if let Some((w, rooms)) = found {
                if w == 1 {
                    for d in storey.doors.iter_mut().filter(|d| d.rooms.1.is_some() && rooms[d.rooms.0].body == i) { d.at = drawn(d.at); }
                }
                storey.rooms = rooms;
                continue;
            }
        }
        alone(storey, i, &from, &to);
    }
}

/// A hall drawn without its service end leaves walls with no room behind them: the floor above reaches them.
fn fill(card: &Card, s: usize, storey: &mut Storey) {
    if card.role.starts_with("worship") { return; }
    for (i, body) in card.bodies.iter().enumerate().filter(|(_, b)| b.floors as usize > s) {
        let from = tidy(&body.outline);
        let to = body.upper.get(s - 1).filter(|r| r.len() > 2).map_or_else(|| from.clone(), |r| tidy(r));
        let held: f64 = storey.rooms.iter().filter(|r| r.body == i).map(|r| signed_area(&r.outline)).sum();
        if to.len() > 2 && held > 0.0 && held < 0.97 * signed_area(&to) { alone(storey, i, &from, &to); }
    }
}

/// Walls of another shape than those below hold one room: the largest of them keeps its use.
fn alone(storey: &mut Storey, body: usize, from: &[Point], to: &[Point]) {
    let Some(first) = (0..storey.rooms.len()).filter(|&r| storey.rooms[r].body == body).max_by(|&a, &b| storey.rooms[a].area.total_cmp(&storey.rooms[b].area)) else { return };
    storey.rooms[first].area = crate::programme::net_area(to, edges(to).map(|(a, b)| dist(a, b)).sum()).max(0.5);
    storey.rooms[first].outline = to.to_vec();
    let (own, mut k) = (storey.rooms.iter().map(|r| r.body == body).collect::<Vec<_>>(), 0);
    if own.iter().filter(|o| **o).count() > 1 {
        storey.stairs.retain(|f| f.outline.iter().all(|&p| contains(to, p)) || !contains(from, centre(&f.outline)));
        let kept = std::mem::take(&mut storey.stairs);
        storey.rooms.iter_mut().for_each(|r| { if own[k] && k != first { r.area = -1.0; } k += 1; });
        keep(storey, |r| r.area >= 0.0);
        storey.stairs = kept;
    }
}

/// The wall of a room that holds an opening: how much of it, how far from the line seen outside, and the nearest edge.
fn share(room: &Room, o: &Opening) -> Option<(f64, f64, (Point, Point))> {
    let (d, half) = (o.along(), o.width() / 2.0);
    let mut best: Option<(f64, f64, (Point, Point))> = None;
    for (p, q) in edges(&room.outline).filter(|(p, q)| dot(dir(*p, *q), d) > 0.75) {
        let ((s, _), (t, _)) = (o.place(p), o.place(q));
        let held = t.min(half) - s.max(-half);
        let off = to_segment(o.middle(), p, q).min((side(p, q, o.middle())).abs() + if held > 0.0 { 0.0 } else { 9.0 });
        if held < 0.05 || off > REACH { continue; }
        best = Some(match best { Some((sum, least, e)) => (sum + held, off.min(least), if off < least { (p, q) } else { e }), None => (held, off, (p, q)) });
    }
    best
}
/// The room behind an opening, and the middle of the opening on the wall of that room.
fn behind(rooms: &[Room], o: &Opening) -> Option<(usize, Point)> {
    let all: Vec<(usize, f64, f64, (Point, Point))> = rooms.iter().enumerate().filter_map(|(i, r)| share(r, o).map(|(sum, off, e)| (i, sum, off, e))).collect();
    let near = all.iter().map(|x| x.2).fold(f64::MAX, f64::min) + 0.12;
    let (room, _, _, (p, q)) = all.into_iter().filter(|x| x.2 <= near).max_by(|x, y| x.1.total_cmp(&y.1))?;
    let (u, m) = (dir(p, q), o.middle());
    Some((room, step(p, u, dot(u, at(m.x - p.x, m.y - p.y)))))
}

/// The doors and windows of a storey are those one sees.
fn open(card: &Card, outside: &Outside, s: usize, storey: &mut Storey) {
    let seen: Vec<&Opening> = outside.of(s).collect();
    // A wall drawn without any door keeps the one the plan needs.
    let doorless = s == 0 && !seen.iter().any(|o| o.enters());
    // The street walks under a house on its posts.
    let arches = seen.iter().any(|o| o.kind == Kind::Open);
    let way = |d: &Door, rooms: &[Room]| !arches && card.front.as_ref().is_some_and(|f| f.walk) && rooms[d.rooms.0].kind == Use::Porch;
    let rooms = &storey.rooms;
    storey.doors.retain(|d| d.rooms.1.is_some() || way(d, rooms) || doorless && d.front);
    storey.windows.clear();
    let first = |o: &Opening| dist(o.middle(), card.entrance) + if o.kind == Kind::Open { 100.0 } else { 0.0 };
    let main = seen.iter().filter(|o| o.enters()).min_by(|a, b| first(a).total_cmp(&first(b))).map(|o| o.middle());
    for o in seen {
        if o.enters() {
            // The street door under a public walk opens on that walk.
            let inner = storey.doors.iter_mut().find(|d| d.rooms.1.is_some() && { let (t, off) = o.place(d.at); off < 0.35 && t.abs() < o.width() / 2.0 && dot(d.along, o.along()).abs() > 0.9 });
            if let Some(d) = inner {
                let t = -o.place(d.at).0;
                (d.at, d.width) = (step(d.at, o.along(), t), o.width());
                d.front |= main.is_some_and(|m| dist(m, o.middle()) < 0.01);
                continue;
            }
        }
        let Some((room, p)) = behind(&storey.rooms, o) else { continue };
        if o.enters() {
            let front = s == 0 && main.is_some_and(|m| dist(m, o.middle()) < 0.01) && !storey.doors.iter().any(|d| d.front);
            // A door under a gallery opens on it.
            let d = o.along();
            let gallery = storey.rooms.iter().position(|r| r.kind == Use::Porch && contains(&r.outline, step(p, at(d.y, -d.x), 0.4))).filter(|&g| g != room);
            storey.doors.push(Door { at: p, along: d, width: o.width(), rooms: (room, gallery), front });
        } else {
            storey.windows.push(Window { at: p, along: o.along(), width: o.width(), room });
        }
    }
    if s == 0 && !storey.doors.iter().any(|d| d.front) && let Some(d) = storey.doors.iter_mut().find(|d| d.rooms.1.is_none()) { d.front = true; }
}

/// A partition and how far its line runs from the wall.
struct Line { from: Point, way: Point, long: f64, body: usize }
impl Line {
    fn place(&self, p: Point) -> (f64, f64) {
        let v = at(p.x - self.from.x, p.y - self.from.y);
        (dot(v, self.way), self.way.x * v.y - self.way.y * v.x)
    }
    fn holds(&self, p: Point) -> bool { let (t, off) = self.place(p); off.abs() < 0.03 && t > -0.03 && t < self.long + 0.03 }
}

/// Moves the partitions that end in an opening, or too close beside it, along the wall.
fn slide(storey: &mut Storey, o: &Opening, outside: &Outside, s: usize) {
    let edge = o.width() / 2.0 + PARTITION / 2.0;
    for _ in 0..3 {
        let Some((line, t)) = blocking(storey, o, edge) else { return };
        let mut ways: Vec<f64> = (0..14).flat_map(|k| { let more = JAMB + 0.25 * f64::from(k); [edge + more - t, -edge - more - t] }).collect();
        ways.sort_by(|a, b| a.abs().total_cmp(&b.abs()));
        let Some(next) = ways.into_iter().filter(|w| w.abs() < 3.0).find_map(|w| shifted(storey, &line, o.along(), w, outside, s)) else { return };
        *storey = next;
    }
}
/// A partition that cannot move out of an opening goes: the two rooms are one.
fn part(storey: &mut Storey, o: &Opening) {
    for _ in 0..2 {
        let Some((line, _)) = blocking(storey, o, o.width() / 2.0) else { return };
        let inner = step(line.from, line.way, 0.3);
        let room = |by: f64| storey.rooms.iter().position(|r| r.body == line.body && contains(&r.outline, step(inner, o.along(), by)));
        let (Some(a), Some(b)) = (room(-0.1), room(0.1)) else { return };
        let held = |i: usize| storey.rooms[i].zone.map_or(1, |z| storey.rooms.iter().filter(|r| r.zone == Some(z)).count());
        if a == b || [a, b].iter().any(|&i| storey.rooms[i].kind == Use::Privy) || held(a) + held(b) > 3 { return; }
        let zone = storey.rooms[a].zone.unwrap_or_else(|| storey.rooms.iter().filter_map(|r| r.zone).max().map_or(1, |z| z + 1));
        let other = storey.rooms[b].zone;
        for (i, r) in storey.rooms.iter_mut().enumerate() { if i == a || i == b || other.is_some() && r.zone == other { r.zone = Some(zone); } }
        let rooms = &storey.rooms;
        storey.doors.retain(|d| d.rooms.1.is_none_or(|j| rooms[j].zone.is_none() || rooms[j].zone != rooms[d.rooms.0].zone));
    }
}
/// A partition that ends behind an opening, and where.
fn blocking(storey: &Storey, o: &Opening, edge: f64) -> Option<(Line, f64)> {
    for r in &storey.rooms {
        let n = r.outline.len();
        for (i, &p) in r.outline.iter().enumerate() {
            let (t, off) = o.place(p);
            if off > REACH || t.abs() >= edge - 0.01 { continue; }
            for (q, wall) in [(r.outline[(i + 1) % n], r.outline[(i + n - 1) % n]), (r.outline[(i + n - 1) % n], r.outline[(i + 1) % n])] {
                // One side of the corner lies on the wall, the other is the partition.
                if dot(dir(p, wall), o.along()).abs() < 0.75 || dot(dir(p, q), o.along()).abs() > 0.9 || dist(p, q) < 0.2 { continue; }
                let way = dir(p, q);
                let other = storey.rooms.iter().any(|b| !std::ptr::eq(b, r) && b.body == r.body && (b.zone.is_none() || b.zone != r.zone) && edges(&b.outline).any(|(a, c)| dot(dir(a, c), way).abs() > 0.999 && to_segment(lerp(p, q, 0.05), a, c) < 0.03));
                if !other || !wall_end(storey, p, o) { continue; }
                let mut line = Line { from: p, way, long: 0.0, body: r.body };
                loop {
                    let far = storey.rooms.iter().filter(|b| b.body == r.body).flat_map(|b| edges(&b.outline)).filter_map(|(a, c)| {
                        let ((ta, oa), (tc, oc)) = (line.place(a), line.place(c));
                        (oa.abs() < 0.03 && oc.abs() < 0.03 && ta.min(tc) < line.long + 0.03).then_some(ta.max(tc))
                    }).fold(line.long, f64::max);
                    if far < line.long + 0.03 { break; }
                    line.long = far;
                }
                return Some((line, t));
            }
        }
    }
    None
}
/// The point stands on the wall of the opening, not on a partition further in.
fn wall_end(storey: &Storey, p: Point, o: &Opening) -> bool {
    let d = o.along();
    let out = step(p, at(d.y, -d.x), 0.15);
    !storey.rooms.iter().any(|r| contains(&r.outline, step(out, d, 0.06)) || contains(&r.outline, step(out, d, -0.06)))
}
fn shifted(storey: &Storey, line: &Line, along: Point, by: f64, outside: &Outside, s: usize) -> Option<Storey> {
    let mut next = storey.clone();
    let turn = |m: Point| line.way.x * m.y - line.way.y * m.x;
    let sweep = by * turn(along);
    // A corner on the line follows the other wall it belongs to.
    let moved = |p: Point| -> Option<Point> {
        let walls = || storey.rooms.iter().filter(|r| r.body == line.body).flat_map(|r| { let n = r.outline.len(); (0..n).filter(|&i| dist(r.outline[i], p) < 0.03).flat_map(move |i| [r.outline[(i + 1) % n], r.outline[(i + n - 1) % n]]) });
        let mut slope = walls().map(|q| (dir(p, q), dist(p, q))).filter(|(m, _)| turn(*m).abs() > 0.3).peekable();
        slope.peek()?;
        let all: Vec<(Point, f64)> = slope.collect();
        let k = sweep / turn(all[0].0);
        let (m, k) = if k > 0.0 { (all[0].0, k) } else { (at(-all[0].0.x, -all[0].0.y), -k) };
        // The wall goes on far enough that way.
        all.iter().any(|(q, l)| dot(*q, m) > 0.99 && *l > k + 0.3).then(|| step(p, m, k))
    };
    for r in next.rooms.iter_mut().filter(|r| r.body == line.body) {
        let before = signed_area(&r.outline);
        for p in &mut r.outline {
            if line.holds(*p) {
                let ends = line.place(*p).0;
                match moved(*p) { Some(q) => *p = q, None if ends > 0.05 && ends < line.long - 0.05 => *p = step(*p, along, by), None => return None }
            }
        }
        let after = signed_area(&r.outline);
        if (after - before).abs() < 1e-6 { continue; }
        r.area += after - before;
        if after < before && (r.area < 0.5 * (r.area + before - after) || r.area < 1.3 || min_width(&r.outline) < 1.05) { return None; }
    }
    let band = |p: Point, slack: f64| { let (t, off) = line.place(p); t > -0.1 && t < line.long + 0.1 && off > sweep.min(0.0) - slack && off < sweep.max(0.0) + slack };
    let solid = storey.stairs.iter().flat_map(|f| f.outline.iter().chain([&f.foot, &f.head])).chain(storey.hearths.iter().flat_map(|h| &h.outline));
    if solid.clone().any(|&p| band(p, 0.05)) { return None; }
    for d in next.doors.iter_mut().filter(|d| d.rooms.1.is_some()) {
        if line.holds(d.at) && dot(d.along, line.way).abs() > 0.98 { d.at = step(d.at, along, by); } else if band(d.at, d.width / 2.0 + 0.12) { return None; }
    }
    // Nothing is won by ending in another opening.
    let ends = |rooms: &[Room]| outside.cut(s, rooms.iter().map(|r| r.outline.as_slice()));
    (ends(&next.rooms) < ends(&storey.rooms)).then_some(next)
}

fn fixed(storey: &Storey) -> Fixed {
    Fixed { flights: storey.stairs.iter().map(|f| Flight { outline: f.outline.clone(), foot: f.foot, head: f.head }).collect(), hearths: storey.hearths.iter().map(|h| h.outline.clone()).collect(), ..Fixed::default() }
}
/// A room that had only a door of its own to the yard, and has it no longer, opens on its neighbour.
fn join(storey: &mut Storey, ground: bool) {
    let n = storey.rooms.len();
    if n < 2 { return; }
    let steps: Vec<Point> = storey.stairs.iter().map(|f| centre(&f.outline)).collect();
    let mut reached: Vec<bool> = (0..n).map(|i| storey.doors.iter().any(|d| d.rooms == (i, None)) || !ground && steps.iter().any(|&c| contains(&storey.rooms[i].outline, c))).collect();
    if !reached.contains(&true) { return; }
    let fixed = fixed(storey);
    let rings: Vec<&[Point]> = storey.rooms.iter().map(|r| r.outline.as_slice()).collect();
    let borders = doors::borders(&rings, |_| true);
    let one = |a: usize, b: usize| storey.rooms[a].zone.is_some() && storey.rooms[a].zone == storey.rooms[b].zone;
    let mut made: Vec<Door> = vec![];
    loop {
        let mut grew = true;
        while grew {
            grew = false;
            for d in storey.doors.iter().chain(&made) {
                if let (a, Some(b)) = d.rooms && reached[a] != reached[b] { (reached[a], reached[b], grew) = (true, true, true); }
            }
            for a in 0..n { for b in 0..n { if reached[a] && !reached[b] && one(a, b) { (reached[b], grew) = (true, true); } } }
        }
        let taken: Vec<(Point, f64)> = storey.doors.iter().chain(&made).map(|d| (d.at, d.width)).collect();
        let quiet = |i: usize| f64::from(matches!(storey.rooms[i].kind, Use::Chamber | Use::Host | Use::Privy | Use::Closet | Use::Dormitory));
        let link = borders.iter().filter_map(|b: &Border| {
            let j = b.b?;
            if reached[b.a] == reached[j] { return None; }
            let from = if reached[b.a] { b.a } else { j };
            [0.9, 0.8, 0.7].into_iter().find_map(|w| doors::spot(b, w, &fixed, &taken).map(|p| (p, w))).map(|(p, w)| (10.0 * quiet(from) - b.length(), (b.a, j), p, dir(b.p, b.q), w))
        }).min_by(|x, y| x.0.total_cmp(&y.0));
        let Some((_, (a, b), at, along, width)) = link else { break };
        made.push(Door { at, along, width, rooms: (a, Some(b)), front: false });
    }
    storey.doors.extend(made);
}

/// Hearths stand under the chimneys one sees, and never before a door or a window.
fn hearths(outside: &Outside, storeys: &mut [Storey]) {
    // A hearth given up is an empty outline until the end.
    let stands = |h: &Hearth| h.outline.len() > 2;
    let mut wished: Vec<Option<Point>> = vec![None; storeys[0].hearths.len()];
    for &stack in &outside.stacks {
        let near = |i: &usize| dist(centre(&storeys[0].hearths[*i].outline), stack);
        if let Some(i) = (0..wished.len()).filter(|&i| wished[i].is_none()).min_by(|a, b| near(a).total_cmp(&near(b))) { wished[i] = Some(stack); }
    }
    for (i, wish) in wished.into_iter().enumerate() {
        let old = storeys[0].hearths[i].outline.clone();
        if old.len() != 4 { continue; }
        let here = centre(&old);
        let on: Vec<(usize, usize)> = storeys.iter().enumerate().filter_map(|(s, f)| f.hearths.iter().position(|h| stands(h) && dist(centre(&h.outline), here) < 0.05).map(|k| (s, k))).collect();
        let blocks = |s: usize, ring: &[Point]| outside.of(s).any(|o| { let d = o.along(); let deep = if o.enters() { 0.9 } else { 0.4 } + OUTER_WALL; overlap(ring, &quad(step(o.a, at(-d.y, d.x), -0.2), d, at(-d.y, d.x), o.width(), deep + 0.2), 0.03) });
        let goal = wish.unwrap_or(here);
        if !on.iter().any(|&(s, _)| blocks(s, &old)) && dist(goal, here) < 0.9 { continue; }
        let (wide, deep) = { let (a, b) = (dist(old[0], old[1]), dist(old[1], old[2])); (a.max(b), a.min(b)) };
        let clear = |s: usize, ring: &[Point]| {
            let (storey, c) = (&storeys[s], centre(ring));
            storey.rooms.iter().any(|r| ring.iter().all(|&p| contains(&r.outline, lerp(p, c, 0.05)))) && !blocks(s, ring)
                && !storey.stairs.iter().any(|f| overlap(&f.outline, ring, 0.0) || [f.foot, f.head].iter().any(|&e| dist(e, c) < wide / 2.0 + 0.5))
                && !storey.hearths.iter().any(|h| stands(h) && dist(centre(&h.outline), here) > 0.05 && overlap(&h.outline, ring, 0.0))
                && !storey.doors.iter().any(|d| dist(d.at, c) < (d.width + wide) / 2.0 + 0.35)
        };
        let mut best: Option<(f64, Vec<Point>)> = None;
        for r in &storeys[0].rooms {
            // A hearth keeps its room unless a chimney says otherwise.
            if wish.is_none() && !contains(&r.outline, here) { continue; }
            for (p, q) in edges(&r.outline) {
                let (d, l) = (dir(p, q), dist(p, q));
                if l < wide + 0.6 { continue; }
                for k in 0..=((l - wide - 0.6) / 0.2) as usize {
                    let ring = quad(step(step(p, d, 0.3 + 0.2 * k as f64), at(-d.y, d.x), OUTER_WALL), d, at(-d.y, d.x), wide, deep);
                    let cost = dist(centre(&ring), goal);
                    if best.as_ref().is_none_or(|b| cost < b.0) && on.iter().all(|&(s, _)| clear(s, &ring)) { best = Some((cost, ring)); }
                }
            }
        }
        match best {
            Some((_, ring)) => for (s, k) in on { storeys[s].hearths[k] = Hearth { outline: ring.clone() }; },
            // No wall is free: a fire upstairs, or a second one, is given up before a door is blocked.
            None if on.iter().any(|&(s, _)| blocks(s, &old)) => for (s, k) in on { storeys[s].hearths[k].outline.clear(); },
            None => {}
        }
    }
    storeys.iter_mut().for_each(|f| f.hearths.retain(stands));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Body, plan};

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Point> { vec![at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)] }
    /// An opening `w` wide whose middle is `t` m along a side of a ring.
    fn hole(ring: &[Point], side: usize, t: f64, w: f64, kind: Kind, floor: usize) -> Opening {
        let (p, q) = (ring[side], ring[(side + 1) % ring.len()]);
        let d = dir(p, q);
        Opening { kind, floor, a: step(p, d, t - w / 2.0), b: step(p, d, t + w / 2.0) }
    }
    fn card(role: &str, body: Body, openings: Vec<Opening>, entrance: Point) -> Card {
        Card { id: "seen".into(), role: role.into(), bodies: vec![body], entrance, neighbours: vec![], front: None, outside: Some(Outside { openings, ..Outside::default() }) }
    }
    /// Every opening seen has its own in the plan, at its place, and the plan has no other.
    fn same(card: &Card, plan: &Plan) {
        let seen = &card.outside.as_ref().unwrap().openings;
        for (s, storey) in plan.storeys.iter().enumerate() {
            let mut held: Vec<(Point, f64, bool)> = storey.windows.iter().map(|w| (w.at, w.width, false)).collect();
            held.extend(storey.doors.iter().filter(|d| d.rooms.1.is_none()).map(|d| (d.at, d.width, true)));
            let own: Vec<&Opening> = seen.iter().filter(|o| o.floor == s).collect();
            assert_eq!(held.len(), own.len(), "storey {s}: {held:?}");
            for o in own {
                assert!(held.iter().any(|h| dist(h.0, o.middle()) < 0.15 && (h.1 - o.width()).abs() < 0.01 && h.2 == o.enters()), "storey {s}: {o:?}");
            }
        }
    }

    #[test]
    fn a_plan_opens_where_its_walls_do() {
        let (low, high) = (rect(0.0, 0.0, 8.0, 10.0), rect(0.0, -0.6, 8.0, 10.0));
        let mut openings = vec![hole(&low, 0, 1.6, 1.0, Kind::Door, 0), hole(&low, 0, 4.2, 1.4, Kind::Window, 0), hole(&low, 0, 6.6, 1.2, Kind::Window, 0), hole(&low, 1, 5.0, 0.9, Kind::Window, 0), hole(&low, 2, 2.5, 0.9, Kind::Door, 0)];
        openings.extend([hole(&high, 0, 2.0, 1.0, Kind::Window, 1), hole(&high, 0, 6.0, 1.0, Kind::Window, 1), hole(&high, 2, 4.0, 0.8, Kind::Window, 1)]);
        for seed in 0..4 {
            let card = card("dwelling.house", Body { outline: low.clone(), floors: 2, eave: None, upper: vec![high.clone()], single: false }, openings.clone(), at(1.6, -2.0));
            let plan = plan(&card, &seed.to_string());
            assert_eq!(plan.storeys.len(), 2);
            same(&card, &plan);
            for (s, storey) in plan.storeys.iter().enumerate() {
                assert_eq!(card.outside.as_ref().unwrap().cut(s, storey.rooms.iter().map(|r| r.outline.as_slice())), 0, "draw {seed}, storey {s}: a partition ends in an opening");
                let area: f64 = storey.rooms.iter().map(|r| signed_area(&r.outline)).sum();
                let wall = if s == 0 { &low } else { &high };
                assert!((area - signed_area(wall)).abs() < 0.3, "draw {seed}, storey {s}: {area} m²");
            }
        }
    }

    #[test]
    fn a_tent_has_one_room_and_one_door() {
        let ring: Vec<Point> = (0..16).map(|k| f64::from(k) * std::f64::consts::TAU / 16.0).map(|a| at(3.0 * a.cos(), 3.0 * a.sin())).collect();
        let card = card("dwelling.house", Body { outline: ring.clone(), floors: 1, eave: None, upper: vec![], single: true }, vec![hole(&ring, 11, 0.58, 0.8, Kind::Door, 0)], at(0.0, -6.0));
        let plan = plan(&card, "0");
        assert_eq!((plan.storeys.len(), plan.storeys[0].rooms.len()), (1, 1));
        same(&card, &plan);
    }
}
