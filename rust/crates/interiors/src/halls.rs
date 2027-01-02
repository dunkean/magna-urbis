//! Great buildings: a church, a mosque, a theatre, a market hall, a keep. Each is read from its parts and its main axis,
//! from the door to the far end: one space that says what it is for, open from part to part, with its pillars, seats and
//! altars, and only the few rooms that serve it. Houses are cut by `solve` instead.
use crate::doors::{self, Border, Fixed, Space};
use crate::cut::{Flight, Frame, Part as Cut};
use crate::geometry::{Point, at, centre, clip, contains, dir, dist, dot, edges, lerp, min_width, overlap, signed_area, step, tidy, to_segment};
use crate::plain::{clean, flight, shares};
use crate::programme::net_area;
use crate::{Card, Door, Fitting, Item, Item::*, PARTITION, Plan, Room, Skew, Stair, Storey, Use, Use::*};
use magna_urbis_random::Rng;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Family {
    Church,
    Mosque,
    Temple,
    Council,
    Palace,
    Fort,
    Ward,
    Lodging,
    Library,
    School,
    Prison,
    Market,
    Storehouse,
    Stables,
    Theatre,
    Arena,
    Baths,
    Mill,
    Watch,
}
use Family::*;

/// The first line with a word of the role: the name of its table (`rooms.ts`), its layout, and the rooms beside its great
/// space, on the ground and above.
type Line = (&'static [&'static str], &'static str, Family, &'static [Use], &'static [Use]);
const FAMILIES: &[Line] = &[
    (&["parish", "cathedral", "church", "chapel", "synagogue", "baptistery", "hermitage"], "church", Church, &[Closet], &[Chamber]),
    (&["monastery"], "church", Church, &[Parlour, Kitchen, Store, Cell, Cell, Cell], &[Dormitory, Cell, Cell]),
    (&["mosque", "masjid"], "mosque", Mosque, &[Closet, Store], &[Chamber]),
    (&["madrasa", "school", "university", "academy"], "school", School, &[Parlour, Cell, Cell], &[Cell, Cell]),
    (&["worship.", "hindu_temple", "tomb", "mausoleum"], "temple", Temple, &[Closet, Store], &[Chamber]),
    (&["prison"], "prison", Prison, &[Cell, Cell], &[Cell, Cell]),
    (&["amphitheatre", "arena", "stadium", "circus", "hippodrome", "ballcourt"], "arena", Arena, &[Store], &[Store]),
    (&["theatre", "odeon"], "theatre", Theatre, &[Closet, Closet], &[Closet, Closet]),
    (&["bath", "hammam", "thermae"], "baths", Baths, &[Parlour, Store], &[Parlour]),
    (&["library", "wizard-tower"], "library", Library, &[Closet, Store], &[Closet, Parlour]),
    (&["barracks"], "barracks", Ward, &[Kitchen, Hall, Store, Dormitory], &[Dormitory, Chamber]),
    (&["hospital", "maristan", "infirmary", "clinic", "hospice", "healer"], "hospital", Ward, &[Kitchen, Store, Parlour, Dormitory], &[Dormitory, Chamber]),
    (&["caravanserai", "funduq", "dharamshala"], "lodging", Lodging, &[Store, Stable, Kitchen, Chamber, Chamber], &[Chamber, Chamber]),
    (&["market", "department-store", "souk", "bazaar", "macellum", "emporium", "maidan", "exchange"], "market", Market, &[Shop, Shop], &[Store, Closet]),
    (&["stable", "byre", "sheepfold"], "stable", Stables, &[Tack, Store], &[Loft]),
    (&["sawmill"], "works", Storehouse, &[Workshop, Store], &[Chamber]),
    (&["mill"], "mill", Mill, &[Store, Chamber], &[Chamber]),
    (&["storage.", "warehouse", "barn", "granary", "arsenal", "horreum", "icehouse", "elevator", "customs", "hayrick"], "store", Storehouse, &[Closet, Store], &[Loft]),
    (&["keep", "castle", "kasbah", "fort", "arsenal"], "fort", Fort, &[Kitchen, Dormitory, Store, Chamber], &[Dormitory, Chamber, Chamber]),
    (&["lighthouse", "clocktower", "defence.tower", "watchtower", "beacon", "signal", "tollhouse", "gate", "observatory", "dovecote"], "watch", Watch, &[Store, Chamber], &[Chamber]),
    (&["palace", "yamen", "manor", "villa", "khan-tent"], "palace", Palace, &[Parlour, Kitchen, Store, Servants, Chamber], &[Host, Closet, Chamber, Chamber]),
    (&["townhall", "guild", "longhall", "hall", "palaver", "kallanka", "courthouse", "customs", "basilica", "council", "bank"], "public", Council, &[Parlour, Closet, Store], &[Closet, Parlour, Chamber]),
];

/// Storeys drawn at most.
const STOREYS: usize = 4;

/// The way through a building: `d` from its door to its far end, `c` to the left of it.
#[derive(Clone, Copy)]
struct Way {
    d: Point,
    c: Point,
}
/// Extent along the way, then across it.
type Span = [f64; 4];
impl Way {
    fn new(d: Point) -> Self {
        Self { d, c: at(-d.y, d.x) }
    }
    fn at(&self, a: f64, b: f64) -> Point {
        at(self.d.x * a + self.c.x * b, self.d.y * a + self.c.y * b)
    }
    fn a(&self, p: Point) -> f64 {
        dot(self.d, p)
    }
    fn b(&self, p: Point) -> f64 {
        dot(self.c, p)
    }
    fn span<'a>(&self, rings: impl IntoIterator<Item = &'a Vec<Point>>) -> Span {
        rings.into_iter().flatten().fold([f64::MAX, f64::MIN, f64::MAX, f64::MIN], |s, &p| [s[0].min(self.a(p)), s[1].max(self.a(p)), s[2].min(self.b(p)), s[3].max(self.b(p))])
    }
    fn quad(&self, a: f64, b: f64, long: f64, wide: f64) -> Vec<Point> {
        let (l, w) = (long / 2.0, wide / 2.0);
        vec![self.at(a - l, b - w), self.at(a + l, b - w), self.at(a + l, b + w), self.at(a - l, b + w)]
    }
    /// The part of a ring between two distances along the way.
    fn slice(&self, ring: &[Point], from: f64, to: f64) -> Vec<Point> {
        clean(&clip(&clip(ring, self.at(from, 0.0), self.at(from, -1.0)), self.at(to, 0.0), self.at(to, 1.0)))
    }
    /// And between two distances across it.
    fn strip(&self, ring: &[Point], from: f64, to: f64) -> Vec<Point> {
        clean(&clip(&clip(ring, self.at(0.0, from), self.at(1.0, from)), self.at(1.0, to), self.at(0.0, to)))
    }
    /// What the rings cover across the way at the distance `a`, around `b`; parts that touch count as one.
    fn breadth(&self, rings: &[&Vec<Point>], a: f64, b: f64) -> Option<(f64, f64)> {
        let mut spans: Vec<(f64, f64)> = vec![];
        for ring in rings {
            let mut hits: Vec<f64> = edges(ring).filter(|&(p, q)| (self.a(p) > a) != (self.a(q) > a)).map(|(p, q)| self.b(lerp(p, q, (a - self.a(p)) / (self.a(q) - self.a(p))))).collect();
            hits.sort_by(f64::total_cmp);
            spans.extend(hits.chunks_exact(2).map(|h| (h[0], h[1])));
        }
        spans.sort_by(|x, y| x.0.total_cmp(&y.0));
        let mut joined: Vec<(f64, f64)> = vec![];
        for s in spans {
            match joined.last_mut() {
                Some(l) if s.0 - l.1 < 0.35 => l.1 = l.1.max(s.1),
                _ => joined.push(s),
            }
        }
        joined.into_iter().find(|s| s.0 <= b && b <= s.1)
    }
}
fn round(p: Point, r: f64) -> Vec<Point> {
    (0..12).map(|k| f64::from(k) * std::f64::consts::TAU / 12.0).map(|t| at(p.x + r * t.cos(), p.y + r * t.sin())).collect()
}
/// Even places between two ends, `pitch` or a little more apart.
fn places(from: f64, to: f64, pitch: f64) -> Vec<f64> {
    spaced(from, to, pitch, usize::MAX)
}
/// Bound both axes before constructing a grid on a user-drawn floor.
fn spaced(from: f64, to: f64, pitch: f64, max_intervals: usize) -> Vec<f64> {
    if to < from {
        return vec![];
    }
    let n = (((to - from) / pitch).floor() as usize).min(max_intervals);
    if n == 0 { vec![(from + to) / 2.0] } else { (0..=n).map(|k| from + (to - from) * k as f64 / n as f64).collect() }
}

/// A part of the building, as the town draws it.
struct Part {
    ring: Vec<Point>,
    body: usize,
    area: f64,
    /// Long and short sides of its box.
    long: f64,
    short: f64,
    eave: f64,
    floors: usize,
}
impl Part {
    fn is_round(&self) -> bool {
        is_round(&self.ring)
    }
}
/// A tower, a hut, a yurt: as wide as long, without a straight front.
pub fn is_round(ring: &[Point]) -> bool {
    let f = Frame::of(ring);
    ring.len() > 6 && f.length() < 1.35 * f.depth() && signed_area(ring) > 0.68 * f.length() * f.depth() && {
        let c = f.point((f.lo.x + f.hi.x) / 2.0, (f.lo.y + f.hi.y) / 2.0);
        let (near, far) = (edges(ring).map(|(a, b)| to_segment(c, a, b)).fold(f64::MAX, f64::min), ring.iter().map(|&p| dist(c, p)).fold(0.0, f64::max));
        far < 1.5 * near
    }
}

/// A room, or a part of an open space: those of one zone have no wall between them.
struct Cell {
    ring: Vec<Point>,
    body: usize,
    zone: usize,
    kinds: Vec<Use>,
    stairs: bool,
    /// Its outer walls are arches.
    arcade: bool,
    /// Only the wall on this side is.
    court: Option<Point>,
    /// The storey its first use belongs to: rooms over a great space begin upstairs.
    up: usize,
}
impl Cell {
    fn kind(&self, storey: usize) -> Option<Use> {
        storey.checked_sub(self.up).and_then(|s| self.kinds.get(s)).copied()
    }
}
/// What a wing is cut into.
#[derive(Clone, Copy, PartialEq)]
enum Spot {
    /// The way in and the stairs, across the wing.
    Well,
    Corridor,
    Room,
}
#[derive(Default)]
struct Work {
    cells: Vec<Cell>,
    /// Storey, zone and thing; they are kept in this order where there is room for them.
    things: Vec<(usize, usize, Item, Vec<Point>)>,
    zones: usize,
    /// Serving rooms so far: each wing goes on with the list where the one before it stopped.
    served: usize,
}
impl Work {
    fn cell(&mut self, zone: usize, kind: Use, body: usize, ring: Vec<Point>) {
        if ring.len() > 2 && signed_area(&ring) > 0.8 {
            self.cells.push(Cell { ring, body, zone, kinds: vec![kind], stairs: false, arcade: false, court: None, up: 0 });
        }
    }
    fn zone(&mut self) -> usize {
        self.zones += 1;
        self.zones
    }
    fn put(&mut self, zone: usize, item: Item, outline: Vec<Point>) {
        self.things.push((0, zone, item, outline));
    }
}

fn joints(rings: &[&[Point]]) -> Vec<Border> {
    doors::borders(rings, |_| true).into_iter().filter(|b| b.b.is_some()).collect()
}

/// The plan of a great building; `None` for a role that is not one.
pub fn plan(card: &Card, seed: &str) -> Option<Plan> {
    let role = card.role.as_str();
    if role.starts_with("dwelling.") || role.starts_with("housing.") {
        return None;
    }
    let &(_, name, family, ground, upper) = match crate::families::of(role) {
        Some(("monastery", _)) => FAMILIES.iter().find(|line| line.0.contains(&"monastery")),
        Some(("works", _)) => None,
        Some((recipe, _)) => FAMILIES.iter().find(|line| line.1 == recipe),
        None => FAMILIES.iter().find(|line| line.0.iter().any(|w| role.contains(w))),
    }?;
    let mut rng = Rng::new(&format!("{}/{seed}/halls", card.id));
    let mut parts: Vec<Part> = vec![];
    let mut low: Vec<Part> = vec![];
    for (body, b) in card.bodies.iter().enumerate() {
        let ring = tidy(&b.outline);
        if ring.len() < 3 || signed_area(&ring) < 1.5 {
            continue;
        }
        let f = Frame::of(&ring);
        let (long, short) = (f.length().max(f.depth()), f.length().min(f.depth()));
        let part = Part { area: signed_area(&ring), body, long, short, eave: b.eave.unwrap_or(f64::from(b.floors) * 3.0), floors: b.floors.max(1) as usize, ring };
        // A terrace, a basin, a stage; and the wall of a yard, which has no inside.
        if part.eave < 1.9 { low.push(part) } else if part.short > 1.9 || part.long < 4.0 { parts.push(part) }
    }
    // The upper tier of a stepped roof stands over its hall, not beside it.
    let within: Vec<bool> = parts.iter().map(|p| parts.iter().any(|q| q.area > 1.05 * p.area && p.ring.iter().filter(|&&v| contains(&q.ring, v)).count() * 10 > p.ring.len() * 7 && contains(&q.ring, centre(&p.ring)))).collect();
    let mut k = 0;
    parts.retain(|_| { k += 1; !within[k - 1] });
    // A sty or a hen house is lower than a terrace wall, and has its room all the same.
    if parts.is_empty() {
        parts.append(&mut low);
    }
    if parts.is_empty() {
        return None;
    }
    let height = parts.iter().map(|p| p.eave * p.area).sum::<f64>() / parts.iter().map(|p| p.area).sum::<f64>();
    let main = (0..parts.len()).max_by(|&i, &j| { let k = |p: &Part| p.area * (p.eave / height).clamp(0.6, 1.5); k(&parts[i]).total_cmp(&k(&parts[j])) })?;
    let mut w = Work { cells: vec![], things: vec![], zones: 0, served: 0 };
    let wall: f64 = if matches!(family, Fort | Church | Watch | Temple | Prison) { 0.8 } else { 0.45 };
    let site = Site { card, parts: &parts, low: &low, main, family, wall };
    let toward = site.lay(&mut w, ground, upper, &mut rng);
    let thin = w.cells.iter().filter(|c| !matches!(c.kinds[0], Passage | Gallery) && w.cells.iter().filter(|o| o.zone == c.zone).count() == 1).map(|c| min_width(&c.ring)).fold(9.0, f64::min);
    Some(finish(card, w, name, wall.min(0.13 * thin).max(crate::OUTER_WALL), toward))
}

struct Site<'a> {
    card: &'a Card,
    parts: &'a [Part],
    low: &'a [Part],
    main: usize,
    family: Family,
    wall: f64,
}
impl Site<'_> {
    /// Which way a building is walked: towards its round or narrow end, along its length, away from the street.
    fn way(&self, open: &[usize], drawn: f64) -> Way {
        let main = &self.parts[self.main];
        let f = Frame::of(&main.ring);
        let rings = || open.iter().map(|&i| &self.parts[i].ring);
        let all: Vec<Point> = rings().flatten().copied().collect();
        let middle = centre(&main.ring);
        [f.u, f.v, at(-f.u.x, -f.u.y), at(-f.v.x, -f.v.y)].into_iter().map(|d| {
            let way = Way::new(d);
            let s = way.span(rings());
            let (long, wide) = (s[1] - s[0], s[3] - s[2]);
            let mut score = drawn * (long / wide).ln().clamp(-1.0, 1.0);
            let out = dir(self.card.entrance, middle);
            score += 1.1 * dot(out, d);
            for (i, p) in self.parts.iter().enumerate().filter(|(i, _)| *i != self.main) {
                let away = way.a(centre(&p.ring)) - way.a(middle);
                let side = (way.b(centre(&p.ring)) - way.b(middle)).abs();
                if open.contains(&i) && p.ring.len() > 4 && side < 0.3 * wide && away.abs() > 0.3 * long {
                    score += 2.5 * away.signum();
                } else if p.eave > 1.25 * main.eave && away.abs() > 0.3 * long {
                    score -= 0.8 * away.signum();
                }
            }
            // One outline alone tells its end by its width there.
            if open.len() == 1 && all.len() > 4 {
                let ring = &main.ring;
                let end = |k: f64| way.slice(ring, s[0] + long * k, s[0] + long * (k + 0.1));
                let share = |r: Vec<Point>| if r.len() > 2 { signed_area(&r) / (0.1 * long * wide) } else { 0.0 };
                score += 2.0 * (share(end(0.0)) - share(end(0.9)));
            }
            (score, way)
        }).max_by(|a, b| a.0.total_cmp(&b.0)).unwrap().1
    }
    /// The parts one walks into from `from` without a door: those that lean on it by a long side, or are no longer than wide.
    fn open_from(&self, from: usize, keep: impl Fn(&Part) -> bool) -> Vec<usize> {
        let rings: Vec<&[Point]> = self.parts.iter().map(|p| p.ring.as_slice()).collect();
        let joints = joints(&rings);
        let mut seen = vec![from];
        let mut k = 0;
        while k < seen.len() {
            for b in &joints {
                let (i, j) = (b.a, b.b.unwrap());
                let Some(other) = (if i == seen[k] { Some(j) } else if j == seen[k] { Some(i) } else { None }) else { continue };
                let p = &self.parts[other];
                if !seen.contains(&other) && b.length() > 1.4 && (p.long < 2.2 * p.short || b.length() > 0.4 * p.long) && keep(p) {
                    seen.push(other);
                }
            }
            k += 1;
        }
        seen
    }
    /// Tall for its foot: a bell tower, a minaret, a turret, a stair.
    fn is_tower(&self, i: usize) -> bool {
        let (p, main) = (&self.parts[i], &self.parts[self.main]);
        i != self.main && p.long < 1.7 * p.short && (p.area < 30.0 || matches!(self.family, Church | Fort | Temple | Mosque)) && p.area < 0.5 * main.area && (p.eave > 1.2 * main.eave || p.eave > 1.6 * p.short && p.eave > 5.0 && p.area < 45.0 && (self.family != Church || p.eave > main.eave))
    }

    /// Lays every part out; returns the place the front door looks for.
    fn lay(&self, w: &mut Work, ground: &[Use], upper: &[Use], rng: &mut Rng) -> Point {
        let main = &self.parts[self.main];
        // The round granaries of a farm, the pavilions of an inn are rooms like the others.
        let towered = !matches!(self.family, Lodging | Storehouse | Stables);
        let towers: Vec<usize> = (0..self.parts.len()).filter(|&i| towered && self.is_tower(i)).collect();
        let mut done: Vec<usize> = vec![];
        let mut toward = self.card.entrance;
        for p in self.low {
            // A basin is small and stands alone; what is broad or bears a part is a terrace, and is walked on.
            let under = self.parts.iter().any(|q| contains(&p.ring, centre(&q.ring)) || !joints(&[&p.ring, &q.ring]).is_empty());
            let item = if !under && (p.is_round() || p.area < 14.0) { Pool } else if self.family == Theatre { Item::Stage } else { Dais };
            w.put(0, item, p.ring.clone());
        }
        let single = |keep: &dyn Fn(&Part) -> bool| self.open_from(self.main, |p| keep(p) && !towers.iter().any(|&t| std::ptr::eq(&self.parts[t], p)));
        match self.family {
            Church => {
                let mut open = single(&|_| true);
                // A lantern over the crossing is a part of the church: it has the nave on one side and the choir on the other.
                let way = self.way(&open, 1.4);
                let s = way.span([&main.ring]);
                let mid = (s[2] + s[3]) / 2.0;
                for &t in &towers {
                    let c = centre(&self.parts[t].ring);
                    let g = way.span(self.parts.iter().map(|p| &p.ring));
                    if (way.b(c) - mid).abs() < 1.0 && way.a(c) - g[0] > 0.3 * (g[1] - g[0]) && way.a(c) < g[1] - 1.0 {
                        open.extend(self.open_from(t, |p| p.long < 2.2 * p.short).into_iter().filter(|i| !towers.contains(i) || *i == t).filter(|i| !open.contains(i)).collect::<Vec<_>>());
                    }
                }
                let way = self.way(&open, 1.4);
                self.church(w, &open, way);
                toward = self.end_door(&open, &towers, way);
                done = open;
            }
            Mosque => {
                let way = self.weighty_way();
                // The dome before the niche is a part of the hall, however tall.
                let g = way.span(self.parts.iter().map(|p| &p.ring));
                // So are the bays that stand lower than it, a small dome in each corner.
                let bay = |t: usize| self.parts[t].eave < main.eave && !self.parts[t].is_round();
                let minarets: Vec<usize> = towers.iter().copied().filter(|&t| !bay(t)).filter(|&t| { let c = centre(&self.parts[t].ring); way.a(c) < (g[0] + g[1]) / 2.0 || (way.b(c) - (g[2] + g[3]) / 2.0).abs() > 1.5 }).collect();
                done = self.mosque(w, &minarets, way);
                toward = way.at(g[0] - 3.0, (g[2] + g[3]) / 2.0);
            }
            Temple => {
                let open = single(&|p| p.eave > 0.6 * main.eave && p.area > 0.5 * main.area);
                let way = self.way(&open, 0.5);
                self.temple(w, &open, way);
                toward = self.end_door(&open, &towers, way);
                done = open;
            }
            Theatre | Arena if self.parts.len() > 6 => {
                done = self.seats(w);
            }
            Theatre | Arena => {
                let way = self.way(&[self.main], 0.8);
                self.auditorium(w, way);
                toward = self.end_door(&[self.main], &towers, way);
                done.push(self.main);
            }
            Baths => {
                let way = self.whole_way();
                done = self.baths(w, &towers, way);
                let g = way.span(done.iter().map(|&i| &self.parts[i].ring));
                toward = way.at(g[0] - 3.0, (g[2] + g[3]) / 2.0);
            }
            Watch | Fort if self.stands_tall(self.main) && (self.family == Watch || main.area < 70.0 || main.is_round()) => {
                self.tower(w, self.main, true);
                done.push(self.main);
            }
            Mill if main.area < 45.0 || main.is_round() => {
                self.tower(w, self.main, true);
                done.push(self.main);
            }
            Lodging => {}
            Prison => {
                let way = self.way(&[self.main], 1.2);
                self.prison(w, way);
                toward = self.end_door(&[self.main], &towers, way);
                done.push(self.main);
            }
            _ => {
                let porch = |p: &Part| p.area < 0.45 * main.area && (p.short < 4.6 || p.eave < 0.7 * main.eave);
                let aisled = |p: &Part| porch(p) && p.long > 0.7 * main.long;
                let open = single(&|p| if matches!(self.family, Market | Storehouse | School | Library | Council) { aisled(p) || p.ring.len() > 4 && p.area < 0.3 * main.area } else { false });
                toward = self.great(w, &open, ground, upper, rng);
                done = open;
            }
        }
        for i in (0..self.parts.len()).filter(|i| !done.contains(i)).collect::<Vec<_>>() {
            if towers.contains(&i) || towered && self.stands_tall(i) {
                self.tower(w, i, false);
            } else {
                self.range(w, i, if self.family == Storehouse && self.parts[i].is_round() { &[Store] } else { ground }, upper, rng);
            }
        }
        toward
    }
    fn stands_tall(&self, i: usize) -> bool {
        let p = &self.parts[i];
        p.long < 1.7 * p.short && p.area < if matches!(self.family, Watch | Fort | Church) { 260.0 } else { 30.0 } && (p.eave > 0.8 * p.short && (p.eave > 5.5 || p.floors > 2) || p.is_round() && p.eave > 0.55 * p.long)
    }
    /// The whole plot, from the street to its far side.
    fn whole_way(&self) -> Way {
        let f = Frame::of(&self.parts[self.main].ring);
        let all: Vec<Point> = self.parts.iter().flat_map(|p| p.ring.iter().copied()).collect();
        let c = at(all.iter().map(|p| p.x).sum::<f64>() / all.len() as f64, all.iter().map(|p| p.y).sum::<f64>() / all.len() as f64);
        let out = dir(self.card.entrance, c);
        Way::new([f.u, f.v, at(-f.u.x, -f.u.y), at(-f.v.x, -f.v.y)].into_iter().max_by(|a, b| dot(*a, out).total_cmp(&dot(*b, out))).unwrap())
    }
    /// Towards the end of the plot where most of the building stands: the prayer hall, beyond its court.
    fn weighty_way(&self) -> Way {
        let street = self.whole_way();
        let s = street.span(self.parts.iter().map(|p| &p.ring));
        let total: f64 = self.parts.iter().map(|p| p.area).sum();
        let mean = |f: &dyn Fn(Point) -> f64| self.parts.iter().map(|p| f(centre(&p.ring)) * p.area).sum::<f64>() / total;
        let (a, b) = (mean(&|p| street.a(p)) - (s[0] + s[1]) / 2.0, mean(&|p| street.b(p)) - (s[2] + s[3]) / 2.0);
        if b.abs() > a.max(0.06 * (s[3] - s[2])) { Way::new(at(street.c.x * b.signum(), street.c.y * b.signum())) } else if a < -0.08 * (s[1] - s[0]) { Way::new(at(-street.d.x, -street.d.y)) } else { street }
    }
    /// Just outside the near end of the great space, or of the tower that stands before it.
    fn end_door(&self, open: &[usize], towers: &[usize], way: Way) -> Point {
        let s = way.span([&self.parts[self.main].ring]);
        let b = (s[2] + s[3]) / 2.0;
        let near = open.iter().chain(towers).map(|&i| way.span([&self.parts[i].ring])).filter(|t| t[2] < b && b < t[3]).map(|t| t[0]).fold(s[0], f64::min);
        way.at(near - 1.0, b)
    }

    // ---- the great spaces

    /// Rows of pillars between the open parts, along the way.
    fn pillars(&self, w: &mut Work, zone: usize, open: &[usize], way: Way, pitch: f64, r: f64) -> bool {
        let rings: Vec<&[Point]> = open.iter().map(|&i| self.parts[i].ring.as_slice()).collect();
        let mut any = false;
        for b in joints(&rings).iter().filter(|b| b.length() > 1.5 * pitch && dot(dir(b.p, b.q), way.d).abs() > 0.9) {
            let n = (b.length() / pitch).round() as usize;
            for k in 1..n {
                w.put(zone, Pillar, round(lerp(b.p, b.q, k as f64 / n as f64), r));
            }
            any = true;
        }
        any
    }
    fn church(&self, w: &mut Work, open: &[usize], way: Way) {
        let main = &self.parts[self.main];
        let zone = w.zone();
        let rings: Vec<&Vec<Point>> = open.iter().map(|&i| &self.parts[i].ring).collect();
        let s = way.span([&main.ring]);
        let mid = (s[2] + s[3]) / 2.0;
        // The parts on the axis, from the door to the apse.
        let on_axis = |r: &[Point]| { let t = way.span([&r.to_vec()]); t[2] < mid - 0.5 && t[3] > mid + 0.5 };
        let axis: Vec<Span> = rings.iter().filter(|r| on_axis(r)).map(|r| way.span([*r])).collect();
        let (from, to) = axis.iter().fold((s[0], s[1]), |m, t| (m.0.min(t[0]), m.1.max(t[1])));
        let long = to - from;
        if main.is_round() && long < 1.6 * (s[3] - s[2]) {
            // A baptistery: the font in the middle, a bench all around.
            for (k, &i) in open.iter().enumerate() {
                w.cell(zone, if k == 0 { Hall } else { Choir }, self.parts[i].body, self.parts[i].ring.clone());
            }
            let c = centre(&main.ring);
            w.put(zone, Font, round(c, (0.12 * main.short).clamp(0.6, 1.8)));
            w.put(zone, Altar, way.quad(to - 1.5, mid, 0.8, 1.8));
            for (a, b) in edges(&main.ring) {
                let n = dir(lerp(a, b, 0.5), c);
                let l = dist(a, b) * 0.62;
                if l > 0.8 {
                    let v = Way::new(dir(a, b));
                    let m = step(lerp(a, b, 0.5), n, 1.05);
                    w.put(zone, Bench, v.quad(v.a(m), v.b(m), l, 0.42));
                }
            }
            return;
        }
        let beyond = to - s[1];
        let choir = if beyond > 3.4 { s[1] } else { to - (0.27 * long).clamp(2.6, 9.0) };
        let mut sacristy = main.area + self.parts.iter().map(|p| p.area).sum::<f64>() < 90.0;
        for &i in open {
            let p = &self.parts[i];
            let ring = &p.ring;
            if on_axis(ring) {
                let (near, far) = (way.slice(ring, from - 9.0, choir), way.slice(ring, choir, to + 9.0));
                let wide = s[3] - s[2];
                w.cell(zone, Hall, p.body, near);
                // A church of one outline has its sacristy in the corner beside the choir.
                if open.len() < 3 && !sacristy && ring.len() < 6 && wide > 7.5 && far.len() == 4 {
                    let side = s[2] + (0.27 * wide).clamp(2.3, 4.0);
                    let room = w.zone();
                    w.cell(room, Closet, p.body, way.strip(&far, s[2] - 9.0, side));
                    w.cell(zone, Choir, p.body, way.strip(&far, side, s[3] + 9.0));
                    sacristy = true;
                } else {
                    w.cell(zone, Choir, p.body, far.clone());
                }
                if far.len() > 2 {
                    w.put(zone, Dais, far);
                }
            } else {
                let t = way.span([ring]);
                if !sacristy && t[1] - t[0] > 11.0 {
                    let room = w.zone();
                    let cut = t[1] - (0.3 * (t[1] - t[0])).clamp(3.0, 4.5);
                    w.cell(room, Closet, p.body, way.slice(ring, cut, t[1] + 9.0));
                    w.cell(zone, Hall, p.body, way.slice(ring, t[0] - 9.0, cut));
                    sacristy = true;
                } else {
                    w.cell(zone, Hall, p.body, ring.clone());
                }
                // A side altar where the arm or the chapel ends.
                let c = centre(ring);
                if p.long < 2.2 * p.short {
                    let out = if (way.b(c) - mid).abs() > 0.5 * (way.a(c) - s[1]).max(0.0) { at(way.c.x * (way.b(c) - mid).signum(), way.c.y * (way.b(c) - mid).signum()) } else { way.d };
                    let v = Way::new(out);
                    w.put(zone, Altar, v.quad(v.span([ring])[1] - 1.35, v.b(c), 0.7, 1.5));
                }
            }
        }
        let nave: Vec<&Vec<Point>> = vec![&main.ring];
        let whole = |a: f64| way.breadth(&rings, a, mid);
        let aisles = self.pillars(w, zone, open, way, 4.3, 0.42);
        let wide = s[3] - s[2];
        let mut half = f64::MAX;
        if !aisles && wide > 10.0 {
            half = 0.27 * wide;
            for a in places(from + 3.0, choir - 0.6, 4.2) {
                for k in [-1.0, 1.0] {
                    w.put(zone, Pillar, round(way.at(a, mid + k * half), 0.38));
                }
            }
        }
        let depth = to - choir;
        let sanctuary = to - (0.32 * depth).clamp(1.7, 5.0);
        w.put(zone, Altar, way.quad(sanctuary, mid, 0.95, (0.28 * wide).clamp(1.5, 3.4)));
        // Stalls of the clergy, along the choir.
        if depth > 6.0 {
            for k in [-1.0, 1.0] {
                if let Some((b0, b1)) = whole(choir + 0.35 * depth) {
                    let b = if k < 0.0 { b0.max(mid - wide / 2.0) + 1.3 } else { b1.min(mid + wide / 2.0) - 1.3 };
                    w.put(zone, Bench, way.quad(choir + 0.3 * depth, b, 0.42 * depth, 0.55));
                }
            }
        }
        // The people, in rows that face the altar, a way between them.
        let first = from + (0.17 * long).clamp(2.6, 7.0);
        // No wider than the nave is at the door: not into the arms.
        if let Some((b0, b1)) = whole(from + 1.0) {
            half = half.min((mid - b0).max(b1 - mid));
        }
        for a in places(first, choir - 1.5, 1.25) {
            let row = if main.long > 0.6 * long { way.breadth(&nave, a, mid) } else { whole(a) };
            let Some((b0, b1)) = row else { continue };
            let (b0, b1) = (b0.max(mid - half) + 1.05, b1.min(mid + half) - 1.05);
            w.pews(zone, way, a, mid, b0, b1);
        }
        let side = whole(from + 1.9).map_or(0.0, |(_, b1)| (b1 - mid) * 0.55);
        w.put(zone, Font, round(way.at(from + (0.09 * long).clamp(1.7, 4.0), mid + side), 0.55));
    }
    fn mosque(&self, w: &mut Work, towers: &[usize], way: Way) -> Vec<usize> {
        // The fountain of the court is a round thing on its own.
        let mut done: Vec<usize> = (0..self.parts.len()).filter(|&i| i != self.main && self.parts[i].is_round() && self.parts[i].area < 40.0 && self.parts.iter().enumerate().all(|(j, q)| j == i || joints(&[&self.parts[i].ring, &q.ring]).is_empty())).collect();
        for &i in &done {
            w.put(0, Pool, self.parts[i].ring.clone());
        }
        let all: Vec<usize> = (0..self.parts.len()).filter(|i| !towers.contains(i) && !done.contains(i)).collect();
        let span = |i: usize| way.span([&self.parts[i].ring]);
        let end = all.iter().map(|&i| span(i)[1]).fold(f64::MIN, f64::max);
        let g = way.span(all.iter().map(|&i| &self.parts[i].ring));
        let rings: Vec<&Vec<Point>> = all.iter().map(|&i| &self.parts[i].ring).collect();
        // The prayer hall goes from the far wall to the court, where the building is no longer whole across.
        let mid = (g[2] + g[3]) / 2.0;
        let mut start = end;
        let mut a = end - 0.7;
        while a > g[0] && way.breadth(&rings, a, mid).is_some_and(|(b0, b1)| b1 - b0 > 0.72 * (g[3] - g[2])) {
            start = a;
            a -= 0.5;
        }
        let hall: Vec<usize> = all.iter().copied().filter(|&i| { let s = span(i); (s[0] + s[1]) / 2.0 > start && s[1] - s[0] > 1.0 }).collect();
        let hall = if hall.is_empty() { vec![self.main] } else { hall };
        let zone = w.zone();
        for &i in &hall {
            w.cell(zone, Hall, self.parts[i].body, self.parts[i].ring.clone());
        }
        let h = way.span(hall.iter().map(|&i| &self.parts[i].ring));
        let (deep, wide, mid) = (h[1] - h[0], h[3] - h[2], (h[2] + h[3]) / 2.0);
        // Rows of prayer, side by side facing the niche.
        for a in places(h[0] + 1.6, h[1] - 2.6, 1.5) {
            for &i in &hall {
                // Just short of the line between two bays, which belongs to neither.
                let s = span(i);
                let r = way.slice(&self.parts[i].ring, (a - 0.5).max(s[0] + 0.05), (a + 0.5).min(s[1] - 0.05));
                let r = way.strip(&r, (h[2] + 0.8).max(s[2] + 0.05), (h[3] - 0.8).min(s[3] - 0.05));
                if r.len() > 2 && signed_area(&r) > 0.6 {
                    w.put(zone, Rug, r);
                }
            }
        }
        w.put(zone, Niche, way.quad(h[1] - self.wall - 0.36, mid, 0.7, 1.7));
        w.put(zone, Pulpit, way.quad(h[1] - self.wall - 1.45, mid - 1.9, 2.6, 0.8));
        if deep.min(wide) > 7.0 {
            // A forest of pillars, clear of the great domes.
            let domes: Vec<Span> = hall.iter().filter(|&&i| self.parts[i].short > 8.5 && self.parts.len() > 3).map(|&i| span(i)).collect();
            let (na, nb) = ((deep / 4.6).round().max(2.0), 2.0 * (wide / 9.4).round().max(1.0) + 1.0);
            for i in 1..na as usize {
                for j in 1..nb as usize {
                    let (a, b) = (h[0] + deep * i as f64 / na, h[2] + wide * j as f64 / nb);
                    if !domes.iter().any(|d| a > d[0] + 0.6 && a < d[1] - 0.6 && b > d[2] + 0.6 && b < d[3] - 0.6) {
                        w.put(zone, Pillar, round(way.at(a, b), 0.36));
                    }
                }
            }
            for d in domes {
                for (a, b) in [(d[0], d[2]), (d[0], d[3]), (d[1], d[2]), (d[1], d[3])] {
                    w.put(zone, Pillar, round(way.at(a, b), 0.7));
                }
            }
        }
        done.extend(hall);
        // The hall opens on its court.
        if all.iter().any(|i| !done.contains(i)) {
            for c in w.cells.iter_mut().filter(|c| c.zone == zone) {
                c.court = Some(at(-way.d.x, -way.d.y));
            }
        }
        // The arcades of the court.
        let walk = w.zone();
        for i in all {
            let p = &self.parts[i];
            if !done.contains(&i) && (p.short < 6.5 || p.floors < 2) {
                w.cell(walk, Porch, p.body, p.ring.clone());
                if let Some(c) = w.cells.last_mut() {
                    c.arcade = true;
                }
                done.push(i);
            }
        }
        done
    }
    fn temple(&self, w: &mut Work, open: &[usize], way: Way) {
        let main = &self.parts[self.main];
        let zone = w.zone();
        let s = way.span(open.iter().map(|&i| &self.parts[i].ring));
        let (long, wide, mid) = (s[1] - s[0], s[3] - s[2], (s[2] + s[3]) / 2.0);
        let round_one = main.is_round();
        // A deep temple of one outline has its porch inside it.
        let porch = if open.len() == 1 && !round_one && long > 9.0 && main.ring.len() < 6 && self.parts.len() < 3 { (0.2 * long).clamp(2.4, 5.0) } else { 0.0 };
        for &i in open {
            let p = &self.parts[i];
            if porch > 0.0 {
                let z = w.zone();
                w.cell(z, Porch, p.body, way.slice(&p.ring, s[0] - 9.0, s[0] + porch));
                if let Some(c) = w.cells.last_mut() {
                    c.arcade = true;
                }
            }
            w.cell(zone, Hall, p.body, way.slice(&p.ring, s[0] + porch, s[1] + 9.0));
        }
        let from = s[0] + porch;
        let deep = s[1] - from;
        // The god stands at the far end, where its step has room before the walls, slanted or not.
        let rings: Vec<&Vec<Point>> = open.iter().map(|&i| &self.parts[i].ring).collect();
        let hold = |a: f64, b: f64, size: f64| [a - size / 2.0 - 0.5, a + size / 2.0 + 1.35].iter().all(|&x| way.breadth(&rings, x, b).is_some_and(|(p, q)| (b - p).min(q - b) > size / 2.0 + 1.65));
        let clear = |p: Point| if rings.iter().any(|r| contains(r, p)) { rings.iter().flat_map(|r| edges(r)).map(|(a, b)| to_segment(p, a, b)).fold(f64::MAX, f64::min) } else { 0.0 };
        let full = (0.2 * wide).clamp(0.9, 3.0);
        let spot = [1.0, 0.75, 0.5, 0.35].into_iter().flat_map(|k| (0..40).map(move |n| (k * full, f64::from(n) * 0.35))).filter(|p| p.1 < 0.65 * deep).find_map(|(size, back)| {
            let a = s[1] - size / 2.0 - 1.4 - back;
            let there = way.breadth(&rings, a + size / 2.0 + 1.35, mid).map_or(mid, |(p, q)| (p + q) / 2.0);
            [mid, there].into_iter().find(|&b| hold(a, b, size) && (open.len() > 1 || clear(way.at(a, b)) > size / 2.0 + 1.3)).map(|b| (a, b, size))
        });
        let (god, axis, size) = spot.filter(|_| !round_one).unwrap_or_else(|| {
            if round_one {
                return ((s[0] + s[1]) / 2.0 + 0.12 * long, mid, full);
            }
            // A crooked temple: where there is the most room, rather far from the door.
            let all = || (0..400).map(|k| (s[0] + long * (f64::from(k % 20) + 0.5) / 20.0, s[2] + wide * (f64::from(k / 20) + 0.5) / 20.0));
            let (a, b) = all().max_by(|p, q| { let v = |t: &(f64, f64)| clear(way.at(t.0, t.1)).min(3.5) + 0.12 * t.0; v(p).total_cmp(&v(q)) }).unwrap();
            (a, b, (2.0 * (clear(way.at(a, b)) - 1.5)).clamp(0.6, full))
        });
        w.put(zone, Dais, way.quad(god, axis, size + 1.0, size + 1.6));
        w.put(zone, Statue, round(way.at(god, axis), size / 2.0));
        w.put(zone, Altar, way.quad(god - size - 1.0, axis, 0.7, (0.2 * wide).clamp(1.1, 2.4)));
        w.put(zone, Fire, round(way.at(god - size - 2.5, axis), 0.35));
        if wide > 7.0 && !round_one {
            // Pillars along both sides of the way to the god.
            let rows: &[f64] = if wide > 15.0 { &[0.2, 0.36] } else { &[0.3] };
            for a in places(from + 1.8, s[1] - 1.8, (0.32 * wide).clamp(2.8, 4.4)) {
                for k in rows.iter().flat_map(|k| [-k, *k]).filter(|k| (a - god).abs() > size / 2.0 + 0.9 || (mid + k * wide - axis).abs() > size / 2.0 + 1.2) {
                    w.put(zone, Pillar, round(way.at(a, mid + k * wide), 0.38));
                }
            }
        }
        for a in places(from + 1.6, god - size - 3.6, 1.5) {
            for k in [-1.0, 1.0] {
                w.put(zone, Rug, way.quad(a, axis + k * (0.11 * wide).max(0.8), 0.8, (0.14 * wide).max(0.8)));
            }
        }
        for k in [-1.0, 1.0] {
            w.put(zone, Shelf, way.quad(s[1] - 0.8 - 0.15 * f64::from(u8::from(round_one)), mid + k * 0.33 * wide, 0.5, 0.16 * wide));
        }
    }
    /// Seats in rings around the stage or the arena, as the town draws them wedge by wedge.
    fn seats(&self, w: &mut Work) -> Vec<usize> {
        let mut done = vec![];
        let all: Vec<Point> = self.parts.iter().flat_map(|p| p.ring.iter().copied()).collect();
        let f = Frame::of(&all);
        let mut heart = f.point((f.lo.x + f.hi.x) / 2.0, (f.lo.y + f.hi.y) / 2.0);
        let mut house: Vec<usize> = vec![];
        let stage = self.low.iter().filter(|p| !p.is_round() && p.area > 8.0).max_by(|a, b| a.area.total_cmp(&b.area)).filter(|_| self.family == Theatre);
        if let Some(stage) = stage {
            // The orchestra lies on the side of the seats; the stage building holds the stage on the others.
            let mass = centre(&self.parts.iter().map(|p| centre(&p.ring)).collect::<Vec<_>>());
            let far = |e: &(Point, Point)| { let m = lerp(e.0, e.1, 0.5); dist(m, mass) };
            if let Some((a, b)) = edges(&stage.ring).filter(|(a, b)| dist(*a, *b) > 0.7 * stage.long).min_by(|x, y| far(x).total_cmp(&far(y))) {
                heart = lerp(a, b, 0.5);
                let back = dir(heart, centre(&stage.ring));
                house = (0..self.parts.len()).filter(|&i| dot(back, at(centre(&self.parts[i].ring).x - heart.x, centre(&self.parts[i].ring).y - heart.y)) > 0.0).collect();
            }
        }
        let zone = w.zone();
        let mut inner: Vec<Point> = vec![];
        let least = |r: &[Point]| edges(r).map(|(a, b)| to_segment(heart, a, b)).fold(f64::MAX, f64::min);
        let ways = self.parts.len() / 9 + 1;
        for (i, p) in self.parts.iter().enumerate().filter(|(i, _)| !house.contains(i)) {
            w.cell(zone, Hall, p.body, p.ring.clone());
            done.push(i);
            // The side that looks at the heart, and the one behind it.
            let n = p.ring.len();
            let k = (0..n).min_by(|&x, &y| { let m = |k: usize| to_segment(heart, p.ring[k], p.ring[(k + 1) % n]); m(x).total_cmp(&m(y)) }).unwrap_or(0);
            let (a, b) = (p.ring[k], p.ring[(k + 1) % n]);
            let v = Way::new(dir(a, b));
            let out = Way::new(at(v.c.x, v.c.y));
            let t = out.span([&p.ring]);
            if least(&p.ring) < 0.55 * dist(heart, f.point(f.hi.x, (f.lo.y + f.hi.y) / 2.0)) || self.parts.len() < 14 {
                inner.extend([a, b]);
            }
            let rows = ((t[1] - t[0]) / 0.95).floor().max(1.0);
            let aisle = if i % ways == 0 { 0.5 } else { 0.03 };
            for r in 0..rows as usize {
                let from = t[0] + (t[1] - t[0]) * (r as f64 + 0.3) / rows;
                let bench = out.slice(&p.ring, from, from + 0.5);
                let s = out.span([&bench]);
                let bench = out.strip(&bench, s[2] + aisle, s[3] - aisle);
                if bench.len() > 2 {
                    w.put(zone, Tier, bench);
                }
            }
        }
        // The floor inside: sand, or the orchestra.
        let near = inner.iter().map(|&p| dist(p, heart)).fold(f64::MAX, f64::min);
        let mut ring: Vec<Point> = inner.into_iter().filter(|&p| dist(p, heart) < 2.4 * near).collect();
        ring.sort_by(|p, q| (p.y - heart.y).atan2(p.x - heart.x).total_cmp(&(q.y - heart.y).atan2(q.x - heart.x)));
        ring.dedup_by(|p, q| dist(*p, *q) < 0.1);
        let ring = tidy(&ring);
        if ring.len() > 2 {
            w.things.insert(0, (0, 0, Sand, ring));
        }
        done
    }
    /// A theatre under one roof: the stage at the far end, rows of seats before it.
    fn auditorium(&self, w: &mut Work, way: Way) {
        let main = &self.parts[self.main];
        let zone = w.zone();
        let s = way.span([&main.ring]);
        let (long, mid) = (s[1] - s[0], (s[2] + s[3]) / 2.0);
        let edge = s[1] - (0.27 * long).clamp(3.0, 14.0);
        let foyer = if long > 16.0 { (0.16 * long).clamp(3.0, 7.0) } else { 0.0 };
        if foyer > 0.0 {
            let z = w.zone();
            w.cell(z, Passage, main.body, way.slice(&main.ring, s[0] - 9.0, s[0] + foyer));
        }
        w.cell(zone, Hall, main.body, way.slice(&main.ring, s[0] + foyer, edge));
        let stage = way.slice(&main.ring, edge, s[1] + 9.0);
        w.cell(zone, Use::Stage, main.body, stage.clone());
        w.put(zone, Item::Stage, stage);
        for a in places(s[0] + foyer + 1.6, edge - 2.2, 1.15) {
            let Some((b0, b1)) = way.breadth(&[&main.ring], a, mid) else { continue };
            let (b0, b1) = (b0 + 1.3, b1 - 1.3);
            // Two ways through the rows of a wide house, one through those of a narrow one.
            let cuts: Vec<(f64, f64)> = if b1 - b0 > 13.0 { let q = (b1 - b0) * 0.27; vec![(b0, b0 + q - 0.6), (b0 + q + 0.6, b1 - q - 0.6), (b1 - q + 0.6, b1)] } else { vec![(b0, mid - 0.6), (mid + 0.6, b1)] };
            for (p, q) in cuts.into_iter().filter(|(p, q)| q - p > 0.7) {
                w.put(zone, Bench, way.quad(a, (p + q) / 2.0, 0.5, q - p));
            }
        }
    }
    /// From cold to hot along the axis: the changing room, the cold pool, the hot pool, the furnace.
    fn baths(&self, w: &mut Work, towers: &[usize], way: Way) -> Vec<usize> {
        let main = &self.parts[self.main];
        let mut line: Vec<(usize, Vec<Point>)> = (0..self.parts.len()).filter(|i| !towers.contains(i)).map(|i| (i, self.parts[i].ring.clone())).collect();
        let done: Vec<usize> = line.iter().map(|l| l.0).collect();
        let s = way.span([&main.ring]);
        if line.len() < 3 && s[1] - s[0] > 9.0 {
            let k = |t: f64| s[0] + (s[1] - s[0]) * t;
            line.retain(|l| l.0 != self.main);
            line.splice(0..0, [(self.main, way.slice(&main.ring, s[0] - 9.0, k(0.3))), (self.main, way.slice(&main.ring, k(0.3), k(0.68))), (self.main, way.slice(&main.ring, k(0.68), s[1] + 9.0))]);
        }
        line.retain(|l| l.1.len() > 2);
        line.sort_by(|p, q| way.a(centre(&p.1)).total_cmp(&way.a(centre(&q.1))));
        let great = line.iter().map(|l| signed_area(&l.1)).fold(0.0, f64::max);
        let last = line.iter().rposition(|l| signed_area(&l.1) > 0.3 * great).unwrap_or(0);
        let widest = way.span(line.iter().map(|l| &l.1));
        for (k, (i, ring)) in line.iter().enumerate() {
            let zone = w.zone();
            let t = way.span([ring]);
            let (l, b, area) = (t[1] - t[0], t[3] - t[2], signed_area(ring));
            let beside = ((t[2] + t[3]) - (widest[2] + widest[3])).abs() > 0.4 * (widest[3] - widest[2]);
            let kind = if k == 0 && line.len() > 1 { Hall } else if k > last { Workshop } else if k == last { Kitchen } else if beside || area < 0.35 * great { Parlour } else { Buttery };
            w.cell(zone, kind, self.parts[*i].body, ring.clone());
            let c = way.at((t[0] + t[1]) / 2.0, (t[2] + t[3]) / 2.0);
            match kind {
                Workshop => w.put(zone, Fire, round(c, 0.18 * l.min(b))),
                Hall => {
                    for q in [-1.0, 1.0] {
                        w.put(zone, Bench, way.quad(way.a(c), way.b(c) + q * (b / 2.0 - 0.95), l * 0.6, 0.45));
                    }
                    w.put(zone, Font, round(c, 0.7));
                }
                _ => {
                    let (x, y) = ((l - 3.0).min(0.62 * l), (b - 3.0).min(0.62 * b));
                    if x > 1.4 && y > 1.4 {
                        w.put(zone, Pool, if is_round(ring) { round(c, x.min(y) / 2.0) } else { way.quad(way.a(c), way.b(c), x, y) });
                    }
                    if b > 11.0 {
                        for a in places(t[0] + 1.2, t[1] - 1.2, 3.6) {
                            for q in [-1.0, 1.0] {
                                w.put(zone, Pillar, round(way.at(a, way.b(c) + q * (b / 2.0 - 1.3)), 0.32));
                            }
                        }
                    }
                    w.put(zone, Bench, way.quad(way.a(c), way.b(c) + b / 2.0 - 0.7, l * 0.5, 0.4));
                }
            }
        }
        done
    }
    /// Cells on both sides of a corridor, the guards at its head.
    fn prison(&self, w: &mut Work, way: Way) {
        let main = &self.parts[self.main];
        let s = way.span([&main.ring]);
        let (long, wide, mid) = (s[1] - s[0], s[3] - s[2], (s[2] + s[3]) / 2.0);
        let zone = w.zone();
        if long < 7.0 || wide < 4.5 {
            w.cell(zone, Cell, main.body, main.ring.clone());
            return;
        }
        let head = s[0] + (0.2 * long).clamp(3.2, 6.0);
        w.cell(zone, Hall, main.body, way.slice(&main.ring, s[0] - 9.0, head));
        self.furnish(w, zone);
        let hall = w.zone();
        let corridor = if wide > 7.0 { 2.0 } else { 1.5 };
        let rest = way.slice(&main.ring, head, s[1] + 9.0);
        let rows: Vec<(f64, f64)> = if wide > 7.0 { vec![(s[2] - 9.0, mid - corridor / 2.0), (mid + corridor / 2.0, s[3] + 9.0)] } else { vec![(s[2] + corridor, s[3] + 9.0)] };
        let way_in = if wide > 7.0 { (mid - corridor / 2.0, mid + corridor / 2.0) } else { (s[2] - 9.0, s[2] + corridor) };
        w.cell(hall, Passage, main.body, way.strip(&rest, way_in.0, way_in.1));
        let n = ((s[1] - head) / 2.7).round().max(1.0);
        for row in rows {
            for k in 0..n as usize {
                let a = |k: f64| head + (s[1] - head) * k / n;
                let z = w.zone();
                w.cell(z, Cell, main.body, way.strip(&way.slice(&rest, a(k as f64), a(k as f64 + 1.0)), row.0, row.1));
                self.furnish(w, z);
            }
        }
        self.storeys(w, zone, main, &[Dormitory]);
        for c in w.cells.iter_mut().filter(|c| c.zone > zone) {
            c.kinds.resize(main.floors.min(STOREYS), c.kinds[0]);
        }
    }
    /// The rooms above a cell, and the stairs to them.
    fn storeys(&self, w: &mut Work, zone: usize, part: &Part, upper: &[Use]) {
        let n = part.floors.min(STOREYS);
        for c in w.cells.iter_mut().filter(|c| c.zone == zone) {
            c.stairs = n > 1;
            for k in 1..n {
                c.kinds.push(upper[(k - 1).min(upper.len() - 1)]);
            }
        }
    }
    /// One room to a storey, for its whole height.
    fn tower(&self, w: &mut Work, i: usize, own: bool) {
        let p = &self.parts[i];
        let zone = w.zone();
        let n = ((p.eave / 4.2).round() as usize).max(p.floors).clamp(1, STOREYS);
        let hall = p.area > 70.0;
        let role = self.card.role.as_str();
        let kinds: &[Use] = match self.family {
            _ if !own && !role.contains("gate") => &[Use::Tower],
            Mill => &[Workshop, Store, Store],
            Watch if role.contains("dovecote") => &[Store],
            Watch if role.contains("lighthouse") => &[Store, Host, Use::Tower],
            Fort if hall => &[Hall, Host, Dormitory, Store],
            Fort => &[Hall, Dormitory, Store],
            _ => &[Hall, Dormitory, Use::Tower],
        };
        let kind = |k: usize| kinds[k.min(kinds.len() - 1)];
        w.cell(zone, kind(0), p.body, p.ring.clone());
        if let Some(c) = w.cells.last_mut() {
            c.stairs = n > 1;
            c.kinds = (0..n).map(kind).collect();
        }
        let c = centre(&p.ring);
        if own && self.family == Mill {
            w.put(zone, Millstone, round(c, (0.17 * p.short).clamp(0.6, 0.95)));
        }
        let top = n - 1;
        let last = if role.contains("lighthouse") { Some(Fire) } else if role.contains("observatory") { Some(Statue) } else if self.family == Church || role.contains("clock") || role.contains("drum") { Some(Bell) } else { None };
        if let Some(item) = last.filter(|_| n > 1) {
            w.things.push((top, zone, item, round(c, (0.16 * p.short).clamp(0.35, 1.2))));
        }
    }
    /// Rooms in a line, or cells along a corridor when the part is deep enough.
    fn range(&self, w: &mut Work, i: usize, ground: &[Use], upper: &[Use], rng: &mut Rng) {
        let p = &self.parts[i];
        let f = Frame::of(&p.ring);
        let floors = p.floors.min(STOREYS);
        // An arcade before the hall, and a covered way.
        if floors == 1 && p.short < 4.2 && p.long > 2.4 * p.short || p.area < 9.0 && p.eave < 5.0 && !p.is_round() {
            let z = w.zone();
            w.cell(z, Porch, p.body, p.ring.clone());
            if let Some(c) = w.cells.last_mut() {
                c.arcade = true;
            }
            return;
        }
        let first = i == self.main;
        let hub = if first { self.card.entrance } else { centre(&self.parts[self.main].ring) };
        let way = Way::new(f.u);
        let well = (first || floors > 1).then(|| (way.a(hub), if first { 4.8 } else { 3.8 }));
        let cut = if self.family == Stables || self.family == Market && floors < 2 { None } else { self.corridors(&p.ring, way, well, hub, rng) };
        if let Some(cut) = cut {
            // Stalls open on each other under the offices of a market.
            let up = usize::from(self.family == Market);
            if up > 0 {
                for (a, b) in shares(f.lo.x, f.hi.x, (p.short * 1.15).clamp(3.4, 9.0), rng) {
                    let z = w.zone();
                    w.cell(z, menu(ground, w.served), p.body, way.slice(&p.ring, a, b));
                    w.served += 1;
                    self.furnish(w, z);
                }
            }
            self.wing(w, p.body, way, cut, (up, floors), if first && self.family == Lodging { Hall } else { Passage }, ground, upper);
            return;
        }
        let from = w.cells.len();
        if p.long < 1.7 * p.short && p.area < 60.0 || p.ring.len() > 8 {
            let z = w.zone();
            w.cell(z, menu(ground, w.served), p.body, p.ring.clone());
            w.served += 1;
        } else {
            for (a, b) in shares(f.lo.x, f.hi.x, (p.short * 1.15).clamp(3.4, 9.0), rng) {
                let z = w.zone();
                w.cell(z, menu(ground, w.served), p.body, way.slice(&p.ring, a, b));
                w.served += 1;
            }
        }
        for k in from..w.cells.len() {
            let zone = w.cells[k].zone;
            for s in 1..floors {
                let use_ = if k == from && s + 1 < floors { Landing } else { menu(upper, k - from + s - 1) };
                w.cells[k].kinds.push(use_);
            }
            w.cells[k].stairs = floors > 1 && k == from;
            for s in 0..floors {
                self.furnish_at(w, zone, s);
            }
        }
    }

    /// A wing cut so that nobody crosses a room to reach another: the well across it, corridors along it, rooms on both
    /// sides of them, or on one side with the corridor towards `inner` in a narrow wing. `well` is its place along the way
    /// and its breadth. `None` where the wing is too narrow, too short or too crooked.
    fn corridors(&self, ring: &[Point], way: Way, well: Option<(f64, f64)>, inner: Point, rng: &mut Rng) -> Option<Vec<(Spot, Vec<Point>)>> {
        let own = ring.to_vec();
        if own.len() < 3 {
            return None;
        }
        let s = way.span([&own]);
        let (long, wide) = (s[1] - s[0], s[3] - s[2]);
        let (room, lone, both) = (3.0 + self.wall, 1.45 + self.wall, 1.75);
        if is_round(ring) || own.len() > 8 || signed_area(ring) < 0.8 * long * wide || wide < room + lone {
            return None;
        }
        let strips = if wide > 17.0 { (wide / 14.0).round() } else { 1.0 };
        let double = wide / strips >= 2.0 * room + both;
        let depth = if double { (wide / strips - both) / 2.0 } else { wide - lone };
        let size = (1.05 * depth).clamp(3.3, 7.5);
        // Several corridors need a hall that joins them.
        let well = well.or((strips > 1.0).then_some((s[0], 3.4)));
        let (mut w0, mut w1) = (s[0], s[0]);
        if let Some((a, breadth)) = well {
            w0 = (a - breadth / 2.0).clamp(s[0], (s[1] - breadth).max(s[0]));
            w1 = (w0 + breadth).min(s[1]);
            // No sliver beside it.
            if w0 - s[0] < 2.7 { w0 = s[0] }
            if s[1] - w1 < 2.7 { w1 = s[1] }
        }
        if long - (w1 - w0) < if double && w1 > w0 { 3.2 } else { 1.9 * size } {
            return None;
        }
        let slice = |a: f64, b: f64| way.slice(ring, if a <= s[0] { a - 1.0 } else { a }, if b >= s[1] { b + 1.0 } else { b });
        let strip = |r: &[Point], a: f64, b: f64| way.strip(r, if a <= s[2] + 0.01 { a - 1.0 } else { a }, if b >= s[3] - 0.01 { b + 1.0 } else { b });
        let mut out = vec![];
        if w1 > w0 {
            out.push((Spot::Well, slice(w0, w1)));
        }
        for (a, b) in [(s[0], w0), (w1, s[1])] {
            if b - a < 0.1 {
                continue;
            }
            for k in 0..strips as usize {
                let (lo, hi) = (s[2] + wide * k as f64 / strips, s[2] + wide * (k + 1) as f64 / strips);
                let (c0, c1) = if double {
                    // The two rows are not of one depth.
                    let c = (lo + hi) / 2.0 + (hi - lo - both - 2.0 * room) * rng.range(-0.28, 0.28);
                    (c - both / 2.0, c + both / 2.0)
                } else if way.b(inner) > (lo + hi) / 2.0 { (hi - lone, hi) } else { (lo, lo + lone) };
                if b - a < 1.5 * size && w1 > w0 {
                    // One room on each side opens on the well.
                    let rows = if double { vec![(lo, (c0 + c1) / 2.0), ((c0 + c1) / 2.0, hi)] } else { vec![(lo, hi)] };
                    out.extend(rows.into_iter().map(|(c, d)| (Spot::Room, strip(&slice(a, b), c, d))));
                    continue;
                }
                out.push((Spot::Corridor, strip(&slice(a, b), c0, c1)));
                for (c, d) in [(lo, c0), (c1, hi)].into_iter().filter(|r| r.1 - r.0 > 1.0) {
                    out.extend(shares(a, b, (1.05 * (d - c)).clamp(3.3, 7.5), rng).into_iter().map(|(p, q)| (Spot::Room, strip(&slice(p, q), c, d))));
                }
            }
        }
        out.retain(|(_, r)| r.len() > 2 && signed_area(r) > 1.2);
        Some(out)
    }
    /// The cells of a wing from its cut, for the storeys `from..to`.
    fn wing(&self, w: &mut Work, body: usize, way: Way, mut cut: Vec<(Spot, Vec<Point>)>, (from, to): (usize, usize), well: Use, ground: &[Use], upper: &[Use]) {
        let rooms = cut.iter().filter(|c| c.0 == Spot::Room).count();
        // The smallest of many rooms, or a slice of it: both parts keep their side on the corridor.
        let privy = (0..cut.len()).filter(|&k| rooms > 4 && cut[k].0 == Spot::Room).min_by(|&a, &b| signed_area(&cut[a].1).total_cmp(&signed_area(&cut[b].1)));
        if let Some(k) = privy {
            let s = way.span([&cut[k].1]);
            let long = (7.0 / (s[3] - s[2])).max(1.7 + self.wall / 2.0);
            if s[1] - s[0] > long + 2.7 {
                let rest = way.slice(&cut[k].1, s[0] - 1.0, s[1] - long);
                cut[k].1 = way.slice(&cut[k].1, s[1] - long, s[1] + 1.0);
                cut.push((Spot::Room, rest));
            }
        }
        let mut above = 0;
        for (k, (spot, ring)) in cut.into_iter().enumerate() {
            let zone = w.zone();
            let kinds = (from..to).map(|s| match spot {
                Spot::Well => if s > 0 { Landing } else { well },
                Spot::Corridor => if s > 0 { Gallery } else { Passage },
                Spot::Room if privy == Some(k) => Privy,
                Spot::Room => if s > 0 { menu(upper, above + s - 1) } else { menu(ground, w.served) },
            }).collect();
            if spot == Spot::Room && privy != Some(k) {
                above += 1;
                w.served += usize::from(from == 0);
            }
            w.cells.push(Cell { ring, body, zone, kinds, stairs: spot == Spot::Well && to > 1, arcade: false, court: None, up: from });
            for s in from..to {
                self.furnish_at(w, zone, s);
            }
        }
    }

    /// The great space of a secular building.
    fn great(&self, w: &mut Work, open: &[usize], ground: &[Use], upper: &[Use], rng: &mut Rng) -> Point {
        let main = &self.parts[self.main];
        let zone = w.zone();
        let f = Frame::of(&main.ring);
        let round_one = main.is_round();
        // The far end is the one away from the door.
        let e = self.card.entrance;
        let along = f.length() > 1.15 * f.depth();
        let way = if along { Way::new(if dot(f.u, e) > (f.lo.x + f.hi.x) / 2.0 { at(-f.u.x, -f.u.y) } else { f.u }) } else { self.way(&[self.main], 0.3) };
        let s = way.span([&main.ring]);
        let (mut from, mut to, mid) = (s[0], s[1], (s[2] + s[3]) / 2.0);
        let wide = s[3] - s[2];
        let main_use = match self.family {
            Market => Shop,
            Storehouse => Store,
            Stables => Stable,
            Mill => Workshop,
            Ward => Dormitory,
            _ => Hall,
        };
        // Service rooms across the near end of a building that has no other part for them.
        let alone = self.parts.len() - open.len() == 0 && !round_one && main.ring.len() < 7;
        let service: &[Use] = match self.family {
            Council | Palace | Fort => &[Kitchen, Store],
            Ward => &[Kitchen, Store],
            Library | School => &[Closet],
            Market => &[Closet, Store],
            Mill => &[Store],
            Storehouse if main.area > 160.0 => &[Closet],
            Stables if main.area > 60.0 => &[Tack],
            _ => &[],
        };
        // Beside the door of a hall, with the way in between them; at the far end of the others.
        let low_end = matches!(self.family, Council | Palace | Fort | Ward);
        let at_end = way.a(e) < s[0] + 0.3;
        let mut door: Option<Point> = None;
        if alone && main.area > 70.0 && to - from > 10.0 && !service.is_empty() && !(low_end && at_end && wide < 8.0) {
            let deep = (0.22 * (to - from)).clamp(2.8, 5.0);
            let end = if low_end { way.slice(&main.ring, s[0] - 9.0, s[0] + deep) } else { way.slice(&main.ring, s[1] - deep, s[1] + 9.0) };
            let mut lots: Vec<(Use, f64, f64)> = vec![];

            if low_end && at_end {
                let entry = way.b(e).clamp(s[2] + 3.9, (s[3] - 3.9).max(s[2] + 3.9));
                let half = self.wall + 0.75;
                door = Some(way.at(s[0] - 1.0, entry));
                lots.extend([(service[0], s[2] - 9.0, entry - half), (Passage, entry - half, entry + half), (service[1], entry + half, s[3] + 9.0)]);
            } else {
                let n = if wide > 5.6 { service.len() } else { 1 };
                let b = |k: usize| s[2] + wide * k as f64 / n as f64 + if k == 0 { -9.0 } else if k == n { 9.0 } else { 0.0 };
                lots.extend(service[..n].iter().enumerate().map(|(k, &kind)| (kind, b(k), b(k + 1))));
            }
            for (kind, b0, b1) in lots {
                let z = w.zone();
                w.cell(z, kind, main.body, way.strip(&end, b0, b1));
                self.furnish(w, z);
            }
            if low_end { from += deep } else { to -= deep }
        }
        // One walks into the great space, or the way to it, never through an office.
        let toward = if let Some(p) = door { p } else if at_end && (low_end || from == s[0]) || way.a(e) > s[1] { e } else { way.at(way.a(e).clamp(from + 1.4, (to - 1.4).max(from + 1.4)), way.b(e)) };
        // A long house: the great space keeps the half beside the door, the rest is rooms along a corridor.
        if alone && matches!(self.family, Palace | Fort | Council) && main.area > 200.0 && to - from > 1.7 * wide.max(8.0) {
            let end = from + (0.46 * (to - from)).max(1.05 * wide);
            if let Some(cut) = self.corridors(&way.slice(&main.ring, end, s[1] + 9.0), way, None, e, rng) {
                self.wing(w, main.body, way, cut, (0, 1), Passage, ground, upper);
                to = end;
            }
        }
        for &i in open {
            let p = &self.parts[i];
            w.cell(zone, main_use, p.body, if i == self.main { way.slice(&p.ring, if from > s[0] { from } else { s[0] - 9.0 }, if to < s[1] { to } else { s[1] + 9.0 }) } else { p.ring.clone() });
        }
        // Upstairs, for those that have it: the great space is as high as the house in the others.
        let above = if main.floors > 1 && matches!(self.family, Fort | Palace | School | Library) { self.corridors(&main.ring, way, Some((from + 1.95, 3.9)), e, rng) } else { None };
        if let Some(cut) = above {
            self.wing(w, main.body, way, cut, (1, main.floors.min(3)), Landing, ground, upper);
        } else if main.floors > 1 && matches!(self.family, Fort | Palace | Ward | Library | School | Storehouse | Mill) {
            let up: &[Use] = match self.family {
                Storehouse | Mill => &[Store],
                Library => &[Closet],
                School => &[Cell],
                Ward => &[Dormitory],
                _ => &[Host, Chamber],
            };
            let n = main.floors.min(3);
            if let Some(c) = w.cells.iter_mut().find(|c| c.zone == zone) {
                c.stairs = true;
                c.kinds.extend((1..n).map(|k| up[(k - 1).min(up.len() - 1)]));
            }
            for s in 1..n {
                self.furnish_at(w, zone, s);
            }
        }
        let aisles = self.pillars(w, zone, open, way, 4.4, 0.36);
        let deep = to - from;
        let posts = |w: &mut Work, least: f64, share: f64| {
            if !aisles && wide > least && !round_one {
                for a in places(from + 2.2, to - 2.2, 4.4) {
                    for k in [-share, share] {
                        w.put(zone, Pillar, round(way.at(a, mid + k * wide), 0.32));
                    }
                }
            }
        };
        let rows = |a: f64| way.breadth(&[&main.ring], a, mid).unwrap_or((mid, mid));
        let inset = self.wall.min(0.13 * wide.min(deep)).max(crate::OUTER_WALL) + 0.1;
        // Too small to walk around in: a heap in the round ones, the far wall of the others.
        if deep.min(wide) < 4.6 && deep < 5.0 && matches!(self.family, Storehouse | Stables) {
            let item = if self.family == Stables { Stall } else { Crates };
            let l = (deep - inset - self.wall.min(0.13 * wide) - 0.95).min(if at_end { 9.0 } else { deep / 2.0 - inset - 0.65 }).clamp(0.5, 1.7);
            w.put(zone, item, if round_one { round(way.at((from + to) / 2.0, mid), 0.13 * wide) } else { way.quad(to - inset - l / 2.0, mid, l, (wide - 2.0 * inset).min(3.0)) });
            return toward;
        }
        match self.family {
            Market => {
                // Stalls back to back, with ways between them.
                let n = (wide / 5.0).round().max(1.0);
                posts(w, 9.0, 0.5 / n.max(2.0) * (n.max(2.0) - 1.0).min(1.6));
                for a in places(from + 1.9, to - 1.9, 3.1) {
                    let (b0, b1) = rows(a);
                    let n = ((b1 - b0) / 5.0).round().max(1.0);
                    if n < 2.0 {
                        for b in [b0 + inset + 0.6, b1 - inset - 0.6] {
                            w.put(zone, Counter, way.quad(a, b, 2.2, 1.1));
                        }
                        continue;
                    }
                    for k in 0..=n as usize {
                        let b = b0 + (b1 - b0) * k as f64 / n;
                        if k > 0 {
                            w.put(zone, Counter, way.quad(a, (b - 0.62).min(b1 - inset - 0.6), 2.2, 1.0));
                        }
                        if k < n as usize {
                            w.put(zone, Counter, way.quad(a, (b + 0.62).max(b0 + inset + 0.6), 2.2, 1.0));
                        }
                    }
                }
            }
            Storehouse | Mill => {
                if self.family == Mill {
                    for a in places(from + 0.3 * deep, to - 0.3 * deep, 3.6) {
                        w.put(zone, Millstone, round(way.at(a, mid), 0.8));
                    }
                }
                posts(w, 9.0, 0.24);
                // Goods along the walls and in blocks, a cart way down the middle.
                for a in places(from + 1.6, to - 1.6, 2.5) {
                    let (b0, b1) = rows(a);
                    let d = (0.3 * wide).min(1.5);
                    w.put(zone, Crates, way.quad(a, b0 + inset + d / 2.0, (0.45 * deep).min(1.9), d));
                    w.put(zone, Crates, way.quad(a, b1 - inset - d / 2.0, (0.45 * deep).min(1.9), d));
                    for b in places(b0 + 4.4, mid - 2.2, 3.4).into_iter().chain(places(mid + 2.2, b1 - 4.4, 3.4)).filter(|_| wide > 13.2) {
                        w.put(zone, Crates, way.quad(a, b, 1.9, 2.0));
                    }
                }
            }
            Stables => {
                let (box_, depth) = ((deep - 2.0 * inset).min(1.7), (wide - 2.0 * inset - 0.5).min(2.3));
                for a in places(from + 1.3, to - 1.3, 1.75) {
                    let (b0, b1) = rows(a);
                    w.put(zone, Stall, way.quad(a, b0 + inset + depth / 2.0, box_, depth));
                    if b1 - b0 > 7.2 {
                        w.put(zone, Stall, way.quad(a, b1 - inset - 1.15, 1.7, 2.3));
                    }
                }
            }
            Ward | Library | School => {
                match self.family {
                    Ward => posts(w, 12.0, 0.22),
                    Library => posts(w, 12.0, 0.2),
                    _ => {}
                }
                w.rows(zone, self.family, way, [from, to, s[2], s[3]], &main.ring, inset, usize::MAX);
            }
            _ => {
                let throne = matches!(self.family, Palace);
                // A bank, a station: counters at the far end, benches for those who wait.
                if ["bank", "station", "post"].iter().any(|w| self.card.role.contains(w)) {
                    posts(w, 9.5, 0.3);
                    for b in places(mid - wide / 2.0 + 2.6, mid + wide / 2.0 - 2.6, 3.0) {
                        w.put(zone, Counter, way.quad(to - 2.6, b, 0.8, 2.4));
                    }
                    for a in places(from + 3.0, to - 6.0, 4.0) {
                        for b in places(mid - 0.3 * wide, mid + 0.3 * wide, 5.0) {
                            w.put(zone, Bench, way.quad(a, b, 0.5, 2.6));
                        }
                    }
                    return toward;
                }
                // The high table on its step, the long tables before it.
                let step_ = (0.17 * deep).clamp(2.0, 4.5);
                let high = way.slice(&main.ring, to - step_, if to < s[1] { to } else { to + 9.0 });
                if high.len() > 2 && !round_one {
                    w.put(zone, Dais, high);
                }
                if throne {
                    w.put(zone, Throne, way.quad(to - 1.3, mid, 1.0, 1.2));
                    let r = to - step_ - 0.5;
                    if r - from > 4.0 {
                        w.put(zone, Rug, way.quad((from + 1.2 + r) / 2.0, mid, r - from - 1.2, (0.2 * wide).clamp(1.0, 2.6)));
                    }
                    posts(w, 7.0, 0.32);
                    for k in [-1.0, 1.0] {
                        w.put(zone, Bench, way.quad((from + r) / 2.0, mid + k * (wide / 2.0 - self.wall - 0.4), 0.6 * (r - from), 0.5));
                    }
                    return toward;
                }
                w.put(zone, Table, way.quad(to - 0.52 * step_, mid, 0.9, (0.45 * wide).clamp(1.6, 5.0)));
                w.put(zone, Bench, way.quad(to - 0.52 * step_ + 0.85, mid, 0.4, (0.42 * wide).clamp(1.4, 4.8)));
                let fire = from + 0.42 * (deep - step_);
                let n = ((wide - 2.4) / 3.3).floor().max(1.0);
                let spots: Vec<(f64, f64)> = (0..n as usize).map(|k| mid + (k as f64 - (n - 1.0) / 2.0) * (wide - 1.6) / n).flat_map(|b| places(from + 2.7, to - step_ - 2.2, 4.6).into_iter().map(move |a| (a, b))).collect();
                let clear: Vec<(f64, f64)> = spots.iter().copied().filter(|(a, b)| (a - fire).abs() > 2.6 || (b - mid).abs() > 1.9).collect();
                // The fire in the middle where the tables leave room for it, or against the wall.
                let tables = if clear.is_empty() {
                    w.put(zone, Fire, way.quad(fire, rows(fire).0 + inset + 0.4, 1.7, 0.8));
                    spots
                } else {
                    w.put(zone, Fire, round(way.at(fire, mid), (0.07 * wide).clamp(0.45, 0.8)));
                    clear
                };
                for (a, b) in tables {
                    w.table(zone, way, a, b, 3.2);
                }
                posts(w, 9.5, 0.27);
            }
        }
        toward
    }
    fn furnish(&self, w: &mut Work, zone: usize) {
        self.furnish_at(w, zone, 0);
    }
    fn furnish_at(&self, w: &mut Work, zone: usize, storey: usize) {
        let Some(cell) = w.cells.iter().find(|c| c.zone == zone) else { return };
        let Some(kind) = cell.kind(storey) else { return };
        for (item, outline) in furniture(kind, &cell.ring, self.wall) {
            w.things.push((storey, zone, item, outline));
        }
    }
}

impl Work {
    /// Furniture rows independent of the building cut. Both the main hall and
    /// individual rooms in an edited plan use the same axis and pitches.
    fn rows(&mut self, zone: usize, family: Family, way: Way, [from, to, left, right]: Span, ring: &Vec<Point>, inset: f64, limit: usize) {
        let places = |a, b, step| spaced(a, b, step, limit);
        let (deep, wide, mid) = (to - from, right - left, (left + right) / 2.0);
        let rows = |a: f64| way.breadth(&[ring], a, mid).unwrap_or((mid, mid));
        match family {
            Ward => {
                for a in places(from + 1.3, to - 1.3, 1.75) {
                    let (b0, b1) = rows(a);
                    self.put(zone, Bed, way.quad(a, b0 + inset + 1.0, 0.95, 2.0));
                    if b1 - b0 > 6.4 {
                        self.put(zone, Bed, way.quad(a, b1 - inset - 1.0, 0.95, 2.0));
                    }
                }
                for a in places(from + 3.0, to - 3.0, 4.2).into_iter().filter(|_| wide > 8.4) {
                    self.table(zone, way, a, mid, 2.2);
                }
            }
            Library => {
                // Shelves across the far half, desks where the light is.
                let half = from + 0.45 * deep;
                for a in places(half, to - 1.0, 2.0) {
                    let (b0, b1) = rows(a);
                    for (p, q) in [(b0 + inset + 0.3, mid - 0.9), (mid + 0.9, b1 - inset - 0.3)] {
                        if q - p > 0.8 {
                            self.put(zone, Shelf, way.quad(a, (p + q) / 2.0, 0.6, q - p));
                        }
                    }
                }
                for a in places(from + 1.8, half - 1.8, 2.3) {
                    let (b0, b1) = rows(a);
                    for b in places(b0 + 2.0, b1 - 2.0, 2.8) {
                        self.put(zone, Desk, way.quad(a, b, 0.8, 1.7));
                        self.put(zone, Bench, way.quad(a - 0.7, b, 0.35, 1.3));
                    }
                }
            }
            School => {
                self.put(zone, Desk, way.quad(to - 1.7, mid, 0.8, 1.9));
                for a in places(from + 1.6, to - 4.0, 1.75) {
                    let (b0, b1) = rows(a);
                    for b in places(b0 + 1.6, b1 - 1.6, 2.4) {
                        self.put(zone, Desk, way.quad(a, b, 0.55, 1.6));
                        self.put(zone, Bench, way.quad(a - 0.6, b, 0.35, 1.5));
                    }
                }
            }
            _ => unreachable!(),
        }
    }
    fn pews(&mut self, zone: usize, way: Way, a: f64, mid: f64, b0: f64, b1: f64) {
        let gap = if b1 - b0 > 5.0 { 0.85 } else { 0.55 };
        for (p, q) in [(b0, mid - gap), (mid + gap, b1)] {
            if q - p > 0.7 {
                self.put(zone, Bench, way.quad(a, (p + q) / 2.0, 0.45, q - p));
            }
        }
    }
    /// A table along the way with its two benches.
    fn table(&mut self, zone: usize, way: Way, a: f64, b: f64, long: f64) {
        self.put(zone, Table, way.quad(a, b, long, 0.85));
        for k in [-0.75, 0.75] {
            self.put(zone, Bench, way.quad(a, b + k, long * 0.94, 0.35));
        }
    }
}

/// Furniture only, with the far end opposite the entrance. Leave posts and
/// structural features to the building planner. The room fitter checks every
/// proposal against the edited openings, stairs, routes and pinned objects.
pub(super) fn ordered(room: &Room, purpose: &str, wall: f64, entrance: Option<Point>, margin: f64) -> Vec<(Item, Vec<Point>)> {
    let ring = &room.outline;
    let family = match purpose {
        "classroom" => School,
        "library" => Library,
        "infirmary" => Ward,
        "nave" => Church,
        "refectory" => return furnishing_rows(Parlour, ring, wall + margin, 7),
        _ if room.kind == Dormitory => return furnishing_rows(Dormitory, ring, wall + margin, 15),
        _ => return vec![],
    };
    let f = Frame::of(ring);
    let reverse = entrance.is_some_and(|p| dot(f.u, p) > (f.lo.x + f.hi.x) / 2.0);
    let way = Way::new(if reverse { at(-f.u.x, -f.u.y) } else { f.u });
    let [start, end, left, right] = way.span([ring]);
    let (from, to, mid) = (start + margin, end - margin, (left + right) / 2.0);
    let mut w = Work::default();
    if family == Church {
        for a in spaced(from + 1.5, to - 1.5, 1.25, 31) {
            if let Some((b0, b1)) = way.breadth(&[ring], a, mid) {
                w.pews(0, way, a, mid, b0 + 1.05, b1 - 1.05);
            }
        }
    } else {
        w.rows(0, family, way, [from, to, left, right], ring, wall + 0.1, 7);
    }
    w.things.into_iter().map(|(_, _, item, outline)| (item, outline)).collect()
}

/// The few things that tell what a serving room is for.
pub fn furniture(kind: Use, ring: &[Point], wall: f64) -> Vec<(Item, Vec<Point>)> {
    furnishing_rows(kind, ring, wall, usize::MAX)
}
fn furnishing_rows(kind: Use, ring: &[Point], wall: f64, limit: usize) -> Vec<(Item, Vec<Point>)> {
    let places = |a, b, step| spaced(a, b, step, limit);
    let mut out = vec![];
    let f = Frame::of(ring);
    let way = Way::new(f.u);
    let (a0, a1, b0, b1) = (f.lo.x, f.hi.x, f.lo.y, f.hi.y);
    let (long, wide) = (a1 - a0, b1 - b0);
    let (a, b) = ((a0 + a1) / 2.0, (b0 + b1) / 2.0);
    let gap = wall + 0.15 + if is_round(ring) { 0.13 * wide } else { 0.0 };
    let mut line = |item: Item, deep: f64, size: f64, pitch: f64, both: bool| {
        for x in places(a0 + gap + size / 2.0, a1 - gap - size / 2.0, pitch) {
            out.push((item, way.quad(x, b0 + gap + deep / 2.0, size, deep)));
            if both && wide > 2.0 * deep + 2.0 {
                out.push((item, way.quad(x, b1 - gap - deep / 2.0, size, deep)));
            }
        }
    };
    match kind {
        Dormitory => line(Bed, 2.0, 0.95, 1.7, true),
        // The grain of a round granary, in one heap.
        Store | Loft | Lumber if is_round(ring) && wide < 5.0 => out.push((Crates, round(way.at(a, b), 0.13 * wide))),
        Store | Loft | Lumber => line(Crates, 1.0, 1.3, 1.9, true),
        Stable => line(Stall, 2.3, 1.7, 1.75, true),
        Shop => line(Counter, 0.8, 2.0, 3.0, false),
        Closet => {
            out.push((Shelf, way.quad(a, b0 + gap + 0.25, 0.6 * long, 0.5)));
            out.push((Desk, way.quad(a, b + 0.15 * wide, 1.5, 0.75)));
        }
        Kitchen => {
            out.push((Fire, way.quad(a, b0 + gap + 0.5, 1.8, 0.9)));
            out.push((Table, way.quad(a, b + 0.12 * wide, 1.9, 0.9)));
            out.push((Shelf, way.quad(a, b1 - gap - 0.2, 0.5 * long, 0.4)));
        }
        Chamber | Servants | Host => {
            out.push((Bed, way.quad(a0 + gap + 1.0, b0 + gap + 0.7, 2.0, if kind == Host { 1.6 } else { 1.0 })));
            out.push((Shelf, way.quad(a1 - gap - 0.3, b, 0.5, 1.1)));
        }
        Cell => {
            // Against whichever walls are clear of the door.
            for (x, y) in [(a0 + gap + 0.95, b0 + gap + 0.4), (a1 - gap - 0.95, b1 - gap - 0.4), (a1 - gap - 0.95, b0 + gap + 0.4), (a0 + gap + 0.95, b1 - gap - 0.4)] {
                out.push((Bed, way.quad(x, y, 1.9, 0.8)));
            }
        }
        // One room to live in: the fire in the middle, the beds around it.
        Hall if is_round(ring) => {
            out.push((Fire, round(way.at(a, b), (0.09 * wide).clamp(0.3, 0.7))));
            let (r, l) = (wide / 2.0 - wall - 0.65, (0.42 * wide).min(2.0));
            for t in [1.0, 2.0, 3.0, 4.0, 5.0_f64].into_iter().map(|k| k * std::f64::consts::TAU / 6.0) {
                let v = Way::new(at(-t.sin(), t.cos()));
                let p = way.at(a + r * t.cos(), b + r * t.sin());
                let p = at(p.x, p.y);
                let turn = Way::new(at(way.d.x * v.d.x + way.c.x * v.d.y, way.d.y * v.d.x + way.c.y * v.d.y));
                out.push((if t > 5.0 { Shelf } else { Bed }, turn.quad(turn.a(p), turn.b(p), l, if t > 5.0 { 0.5 } else { 0.85 })));
            }
        }
        Hall | Parlour => {
            // As many tables as there is room for.
            for x in places((a0 + gap + 2.6).min(a), (a1 - gap - 2.6).max(a), 5.0) {
                for y in places((b0 + gap + 1.6).min(b), (b1 - gap - 1.6).max(b), 3.6) {
                    let l = (0.45 * long).clamp(1.2, 3.2);
                    out.push((Table, way.quad(x, y, l, 0.85)));
                    for k in [-0.75, 0.75] {
                        out.push((Bench, way.quad(x, y + k, l * 0.92, 0.35)));
                    }
                }
            }
            // Where the stairs take the middle: a table in a corner, a rack along a wall.
            if long < 8.0 {
                out.push((Table, way.quad(a1 - gap - 0.5, b0 + gap + 0.8, 0.8, 1.4)));
                out.push((Table, way.quad(a0 + gap + 0.5, b1 - gap - 0.8, 0.8, 1.4)));
                out.push((Shelf, way.quad(a, b1 - gap - 0.2, 1.6, 0.4)));
            }
        }
        Workshop => {
            out.push((Table, way.quad(a, b0 + gap + 0.45, 0.55 * long, 0.8)));
            out.push((Crates, way.quad(a1 - gap - 0.6, b1 - gap - 0.6, 1.1, 1.1)));
        }
        _ => {}
    }
    out
}

/// A wall as thick as it is, on the inner side of an outline or astride a partition.
pub fn wall_band(b: &Border, wall: f64) -> Vec<Point> {
    band(b, wall, PARTITION)
}
pub(super) fn band(b: &Border, wall: f64, partition: f64) -> Vec<Point> {
    let v = Way::new(dir(b.p, b.q));
    let (l, a, c) = (b.length(), v.a(b.p), v.b(b.p));
    if b.b.is_none() { v.quad(a + l / 2.0, c + wall / 2.0, l, wall) } else { v.quad(a + l / 2.0, c, l, partition) }
}
/// Keeps what stands inside its room, clear of the walls, the doors, the stairs and the things before it.
pub fn fit(things: impl Iterator<Item = (usize, Item, Vec<Point>)>, rings: &[(usize, &[Point])], borders: &[Border], doors: &[Door], flights: &[Flight], wall: f64) -> Vec<Fitting> {
    let bands: Vec<Vec<Point>> = borders.iter().filter(|b| b.b.is_none_or(|j| rings[b.a].0 != rings[j].0)).map(|b| wall_band(b, wall)).collect();
    let ways: Vec<Vec<Point>> = doors.iter().map(|d| doors::clearance(d, wall, 2.0)).chain(flights.iter().map(|f| f.outline.clone())).chain(flights.iter().flat_map(|f| [round(f.foot, 0.45), round(f.head, 0.45)])).collect();
    let mut out: Vec<Fitting> = vec![];
    let mut solid: Vec<Vec<Point>> = vec![];
    let mut lost = false;
    for (zone, kind, outline) in things {
        let outline = tidy(&outline);
        if outline.len() < 3 {
            continue;
        }
        // The benches go with their table.
        if kind == Bench && lost {
            continue;
        }
        lost = false;
        if !kind.is_flat() || kind == Rug {
            let inside = |p: Point| rings.iter().any(|(z, r)| *z == zone && contains(r, p));
            let within = edges(&outline).all(|(p, q)| inside(p) && inside(lerp(p, q, 0.5)));
            let free = |list: &[Vec<Point>]| !list.iter().any(|o| overlap(&outline, o, 0.02));
            if !within || !free(&bands) || !free(&ways) || (kind != Tier && (kind != Rug || signed_area(&outline) < 2.8) && !free(&solid)) {
                lost = matches!(kind, Table | Desk);
                continue;
            }
            if kind != Tier && kind != Rug {
                solid.push(outline.clone());
            }
        }
        out.push(Fitting { kind, outline });
    }
    // What lies on the ground is drawn first.
    out.sort_by_key(|f| !f.kind.is_flat());
    out
}

/// A door in the side of a round tower, whatever the length of that side.
pub fn short_front(rings: &[Vec<Point>], entrance: Point, open: impl Fn(Point) -> bool) -> Option<(Point, Point, f64)> {
    let refs: Vec<&[Point]> = rings.iter().map(Vec::as_slice).collect();
    let all = doors::borders(&refs, open);
    let near = |least: f64, free: bool| all.iter().filter(|b| b.b.is_none() && b.length() > least && (b.free || !free)).min_by(|a, b| dist(lerp(a.p, a.q, 0.5), entrance).total_cmp(&dist(lerp(b.p, b.q, 0.5), entrance)));
    [(0.75, true), (0.75, false), (0.3, false)].into_iter().find_map(|(l, f)| near(l, f)).map(|b| (lerp(b.p, b.q, 0.5), dir(b.p, b.q), (b.length() - 0.05).min(1.1)))
}

/// The k-th room of a wing: the list, then its last two again and again.
fn menu(list: &[Use], k: usize) -> Use {
    if k < list.len() { list[k] } else { list[list.len() - 1 - (k - list.len()) % list.len().min(2)] }
}
fn door_bays(l: f64) -> usize {
    let n = (l / 2.6).round() as usize;
    if n % 2 == 0 { n + 1 } else { n }
}
/// Doors, stairs, windows and furniture, storey by storey.
fn finish(card: &Card, w: Work, name: &'static str, wall: f64, toward: Point) -> Plan {
    let bodies: Vec<Vec<Point>> = card.bodies.iter().map(|b| tidy(&b.outline)).filter(|r| r.len() > 2).collect();
    let shut = |p: Point| card.neighbours.iter().any(|n| contains(n, p));
    let open = |p: Point| !shut(p) && !bodies.iter().any(|b| contains(b, p));
    let rings: Vec<Vec<Point>> = w.cells.iter().filter(|c| c.up == 0).map(|c| c.ring.clone()).collect();
    let gap = |p: Point, ring: &[Point]| edges(ring).map(|(a, b)| to_segment(p, a, b)).fold(f64::MAX, f64::min);
    let front = doors::front_door(&rings, toward, open).filter(|f| dist(f.0, toward) < 9.0).or_else(|| short_front(&rings, toward, open)).or_else(|| doors::front_door(&rings, toward, open));
    let way_in = front.map_or(toward, |f| f.0);
    let all = bodies.iter().flatten().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)]);
    let flights: Vec<(usize, Flight)> = w.cells.iter().enumerate().filter(|(_, c)| c.stairs && c.up + c.kinds.len() > 1).filter_map(|(i, c)| flight(&c.ring, &Frame::of(&c.ring), way_in, wall).map(|f| (i, f))).collect();
    // A storey without a way up to it is not shown.
    let served = |c: &Cell| c.up == 0 || flights.iter().any(|f| w.cells[f.0].up > 0);
    let height = |i: usize| -> usize {
        let c = &w.cells[i];
        if c.up > 0 {
            return if served(c) { c.up + c.kinds.len() } else { 0 };
        }
        if c.kinds.len() < 2 || c.stairs && !flights.iter().any(|f| f.0 == i) { 1 } else { c.kinds.len() }
    };
    let fixed = Fixed { flights: flights.iter().map(|f| f.1.clone()).collect(), hearths: vec![], yard: at((all[0] + all[2]) / 2.0, (all[1] + all[3]) / 2.0), wall, given: card.outside.as_ref().map(|o| o.doors(&rings)).filter(|g| !g.is_empty()), holes: vec![] };
    let total = (0..w.cells.len()).map(height).max().unwrap_or(0);
    let mut storeys: Vec<Storey> = vec![];
    for s in 0..total {
        let here: Vec<usize> = (0..w.cells.len()).filter(|&i| height(i) > s && w.cells[i].up <= s).collect();
        let mut spaces: Vec<Space> = here.iter().map(|&i| {
            let c = &w.cells[i];
            Space { kind: c.kinds[s - c.up], part: if s > 0 && c.stairs { Cut::Stairs } else { Cut::Room }, body: c.body, area: 0.0, ring: c.ring.clone(), zone: c.zone }
        }).collect();
        let refs: Vec<&[Point]> = spaces.iter().map(|x| x.ring.as_slice()).collect();
        let borders = doors::borders(&refs, open);
        for (i, space) in spaces.iter_mut().enumerate() {
            let outer = borders.iter().filter(|b| b.a == i && b.b.is_none()).map(Border::length).sum();
            space.area = net_area(&space.ring, outer).max(0.5);
        }
        let arcade = |k: usize| w.cells[here[k]].arcade;
        let entry = if s > 0 { None } else { front.and_then(|(p, d, width)| (0..spaces.len()).min_by(|&a, &b| gap(p, &spaces[a].ring).total_cmp(&gap(p, &spaces[b].ring))).map(|cell| (cell, p, d, width))) };
        let entry = entry.map(|(cell, p, d, width)| (cell, if fixed.clear(p, d, width) { p } else { doors::beside(cell, &borders, &fixed, (p, d, width)).unwrap_or(p) }, d, if arcade(cell) && width > 1.0 { 1.9 } else if spaces[cell].area > 60.0 && width > 1.0 { 1.6 } else { width }));
        let mut found = doors::tree(&spaces, &borders, &fixed, entry, s == 0);
        // The open sides, on columns. A hall open on its court has no other door outside.
        let on_court = |k: usize, d: Point| w.cells[here[k]].court.is_some_and(|c| dot(at(d.y, -d.x), c) > 0.9);
        if s == 0 && borders.iter().any(|b| b.b.is_none() && b.free && b.length() > 2.7 && on_court(b.a, dir(b.p, b.q))) {
            found.retain(|x| x.front || x.rooms.1.is_some() || w.cells[here[x.rooms.0]].court.is_none());
        }
        let mut columns: Vec<Fitting> = vec![];
        if s == 0 {
            for b in borders.iter().filter(|b| b.b.is_none() && b.free && b.length() > 2.7 && (arcade(b.a) || on_court(b.a, dir(b.p, b.q)))) {
                let (l, d) = (b.length(), dir(b.p, b.q));
                let end = (wall + 0.1).min(0.2 * l);
                let entry = found.iter().position(|x| x.rooms == (b.a, None) && to_segment(x.at, b.p, b.q) < 0.1);
                let door = Door { at: lerp(b.p, b.q, 0.5), along: d, width: l - 2.0 * end, rooms: (b.a, None), front: entry.is_some_and(|k| found[k].front) };
                match entry {
                    Some(k) => found[k] = door,
                    None => found.push(door),
                }
                // An odd number of bays: one walks in by the middle one.
                let n = (door_bays(l - 2.0 * end)).max(1);
                for k in 1..n {
                    columns.push(Fitting { kind: Pillar, outline: round(step(step(b.p, d, end + (l - 2.0 * end) * k as f64 / n as f64), at(-d.y, d.x), wall / 2.0), (wall / 2.0).clamp(0.2, 0.34)) });
                }
            }
            // The seats look on the arena over no wall at all.
            if matches!(name, "arena" | "theatre") {
                let sand = w.things.iter().find(|t| t.2 == Sand).map(|t| &t.3);
                for b in borders.iter().filter(|b| b.b.is_none() && sand.is_some_and(|r| gap(lerp(b.p, b.q, 0.5), r) < 0.6)) {
                    found.push(Door { at: lerp(b.p, b.q, 0.5), along: dir(b.p, b.q), width: b.length(), rooms: (b.a, None), front: false });
                }
            }
        }
        // A hut too small for a wide leaf to turn in has a narrow door.
        for d in found.iter_mut().filter(|d| d.rooms.1.is_none() && spaces[d.rooms.0].area < 9.0) {
            d.width = d.width.min(0.75);
        }
        let zones: Vec<(usize, &[Point])> = spaces.iter().map(|x| (x.zone, x.ring.as_slice())).collect();
        let stairs: Vec<Flight> = flights.iter().filter(|f| height(f.0) > s).map(|f| f.1.clone()).collect();
        let own = |zone: usize| w.cells.iter().position(|c| c.zone == zone);
        // A tower and a serving room without a list of their own.
        let mut things: Vec<(usize, Item, Vec<Point>)> = w.things.iter().filter(|t| t.0 == s).map(|t| (t.1, t.2, t.3.clone())).collect();
        for &i in &here {
            let c = &w.cells[i];
            if own(c.zone) == Some(i) && !w.things.iter().any(|t| t.0 == s && t.1 == c.zone && t.2 != Millstone) {
                things.extend(furniture(c.kinds[s - c.up], &c.ring, wall).into_iter().map(|(item, outline)| (c.zone, item, outline)));
            }
        }
        let (below, things): (Vec<_>, Vec<_>) = things.into_iter().partition(|t| t.0 == 0);
        let grounds = below.into_iter().map(|(_, kind, outline)| Fitting { kind, outline }).collect();
        let mut furniture = fit(things.into_iter(), &zones, &borders, &found, &stairs, wall);
        furniture.append(&mut columns);
        let mut windows = doors::windows(&spaces, &borders, &found, &fixed);
        // The slits of a tower one shoots from.
        if card.role.starts_with("defence.") {
            windows.iter_mut().for_each(|x| x.width = x.width.min(0.4));
        }
        let alone = |z: usize| spaces.iter().filter(|x| x.zone == z).count() < 2;
        storeys.push(Storey { low: vec![],
            rooms: spaces.iter().map(|x| Room { kind: x.kind, body: x.body, outline: x.ring.clone(), area: x.area, zone: if alone(x.zone) { None } else { Some(x.zone) } }).collect(),
            windows,
            stairs: stairs.into_iter().map(|f| Stair { outline: f.outline, foot: f.foot, head: f.head }).collect(),
            hearths: vec![],
            doors: found,
            furniture,
            grounds,
            wall: Some(wall),
        });
    }
    Plan { storeys, recipe: name, attic: 0, skew: Skew::Axis, fallback: 1, score: 0.0, faults: vec![] }
}
