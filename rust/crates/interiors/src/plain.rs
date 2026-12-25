//! Plans for every building the tables do not serve: a church, a palace, a barn, a tower, a very large house, and the
//! outlines no table fits in. A great room fills a body; a large body gets an entrance hall across it and rooms on both
//! sides of its corridors. No search: a plan costs next to nothing and always exists.
use crate::cut::{Flight, Frame, Part, STAIR_W};
use crate::doors::{self, Fixed, Space};
use crate::geometry::{Point, at, centre, clip, contains, dir, dist, dot, edges, quad, side, signed_area, step, tidy, to_segment};
use crate::programme::net_area;
use crate::{Card, OUTER_WALL, Plan, Room, Skew, Stair, Storey, Use, Use::*};
use magna_urbis_random::Rng;

struct Kind {
    name: &'static str,
    /// What the building is for: the great room, or the entrance hall.
    main: Use,
    /// Rooms of the ground floor and of the others, each once and then the last two again and again; none: one room to a body.
    ground: &'static [Use],
    upper: &'static [Use],
}
const fn kind(name: &'static str, main: Use, ground: &'static [Use], upper: &'static [Use]) -> Kind {
    Kind { name, main, ground, upper }
}
const HOUSE: Kind = kind("house", Hall, &[Kitchen, Parlour, Store, Chamber], &[Closet, Chamber, Chamber]);
/// The first one with a word of the role.
const KINDS: &[(&[&str], Kind)] = &[
    (&["monastery", "madrasa", "maristan", "hospital", "school", "university", "academy"], kind("public", Hall, &[Kitchen, Store, Parlour, Chamber], &[Parlour, Closet, Dormitory, Chamber])),
    (&["worship.", "chapel", "hermitage", "tomb", "basilica"], kind("worship", Hall, &[], &[])),
    (&["stable", "byre", "sheepfold", "caravan_pen"], kind("stable", Stable, &[], &[])),
    (&["storage.", "warehouse", "barn", "granary", "arsenal", "icehouse", "dovecote", "vault", "shed", "store"], kind("store", Store, &[], &[])),
    (&["caravanserai", "funduq", "dharamshala", "hotel", "inn", "tavern"], kind("lodging", Hall, &[Kitchen, Store, Chamber, Chamber], &[Chamber])),
    (&["bath", "hammam", "thermae", "fullonica"], kind("baths", Hall, &[Kitchen, Buttery, Parlour], &[Parlour])),
    (&["castle", "keep", "kasbah", "fort", "barracks", "prison"], kind("fort", Hall, &[Kitchen, Parlour, Store, Dormitory], &[Closet, Chamber, Dormitory])),
    (&["tower", "lighthouse", "beacon", "signal", "tollhouse", "gate"], kind("watch", Hall, &[], &[])),
    (&["palace", "yamen", "mansion"], kind("palace", Hall, &[Kitchen, Store, Servants, Parlour, Chamber], &[Host, Closet, Parlour, Chamber])),
    (&["stadium", "arena", "theatre", "circus", "odeon", "hippodrome", "ballcourt"], kind("arena", Hall, &[], &[])),
    (&["market", "souk", "bazaar", "mall", "macellum", "emporium", "taberna", "shop", "maidan"], kind("market", Shop, &[Store, Shop, Shop], &[Parlour, Store, Shop, Shop])),
    (&["craft.", "rural.", "factory"], kind("works", Workshop, &[], &[])),
    (&["civic.", "commerce.", "service.", "harbour."], kind("public", Hall, &[Store, Parlour, Chamber], &[Closet, Parlour, Chamber])),
    (&[""], HOUSE),
];

/// Storeys drawn at most, and the floor (m²) from which a body is worth dividing.
const STOREYS: u32 = 3;
const DIVIDED: f64 = 46.0;
const CORRIDOR: f64 = 1.8;

/// A part of a body with straight cuts through it.
struct Piece {
    body: usize,
    ring: Vec<Point>,
    frame: Frame,
    floors: usize,
}

/// Without the spikes a cut along a wall leaves behind: points where the outline turns back on itself.
fn clean(ring: &[Point]) -> Vec<Point> {
    let mut r = tidy(ring);
    while let Some(i) = (0..r.len()).find(|&i| {
        let (p, q, n) = (r[(i + r.len() - 1) % r.len()], r[i], r[(i + 1) % r.len()]);
        r.len() > 2 && dot(dir(p, q), dir(q, n)) < -0.9995
    }) {
        r.remove(i);
        r = tidy(&r);
    }
    r
}

/// The convex parts of an outline, cut along its own walls.
fn convex(ring: Vec<Point>, depth: usize, out: &mut Vec<Vec<Point>>) {
    let n = ring.len();
    let bend = (0..n).filter(|&i| side(ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]) < -0.35).collect::<Vec<_>>();
    if depth > 0 && n <= 24 {
        // The cut that leaves the largest small part.
        let halves = |i: usize, along: usize| {
            let (a, b) = if along == 0 { (ring[(i + n - 1) % n], ring[i]) } else { (ring[i], ring[(i + 1) % n]) };
            (clean(&clip(&ring, a, b)), clean(&clip(&ring, b, a)))
        };
        let least = |h: &(Vec<Point>, Vec<Point>)| if h.0.len() < 3 || h.1.len() < 3 { 0.0 } else { signed_area(&h.0).min(signed_area(&h.1)) };
        let best = bend.iter().flat_map(|&i| [halves(i, 0), halves(i, 1)]).max_by(|a, b| least(a).total_cmp(&least(b)));
        if let Some((a, b)) = best.filter(|h| least(h) > 5.0) {
            convex(a, depth - 1, out);
            convex(b, depth - 1, out);
            return;
        }
    }
    out.push(ring);
}

/// The part of a ring between two lines of its length and two of its depth.
fn window(piece: &Piece, (a, b): (f64, f64), (c, d): (f64, f64)) -> Vec<Point> {
    let f = &piece.frame;
    let (l, h, lo, hi) = (f.lo.x, f.hi.x, f.lo.y, f.hi.y);
    let ring = clip(&piece.ring, f.point(a, hi), f.point(a, lo));
    let ring = clip(&ring, f.point(b, lo), f.point(b, hi));
    let ring = clip(&ring, f.point(l, c), f.point(h, c));
    clean(&clip(&ring, f.point(h, d), f.point(l, d)))
}
/// Uneven shares of a length, each about `size`.
fn shares(from: f64, to: f64, size: f64, rng: &mut Rng) -> Vec<(f64, f64)> {
    let n = ((to - from) / size).round().max(1.0) as usize;
    let weights: Vec<f64> = (0..n).map(|_| rng.range(0.78, 1.28)).collect();
    let all: f64 = weights.iter().sum();
    let mut t = from;
    weights.iter().map(|w| { let a = t; t += (to - from) * w / all; (a, t) }).collect()
}

/// The entrance hall of a piece, its corridors and its rooms, the same walls on every storey.
fn divide(piece: &Piece, door: Point, rng: &mut Rng) -> Vec<(Part, Vec<Point>)> {
    let f = &piece.frame;
    let (long, deep) = (f.length(), f.depth());
    let single = deep < 7.6;
    let wide = if single { (long * 0.32).clamp(4.0, 9.0) } else { (long * 0.2).clamp(3.4, 7.0) };
    if long < wide + 2.6 {
        return vec![(Part::Stairs, piece.ring.clone())];
    }
    let mut from = (dot(f.u, door) - wide / 2.0).clamp(f.lo.x, f.hi.x - wide);
    let mut to = from + wide;
    // A strip too narrow for a room goes to the hall.
    if from - f.lo.x < 2.6 {
        from = f.lo.x;
    }
    if f.hi.x - to < 2.6 {
        to = f.hi.x;
    }
    let mut out = vec![(Part::Stairs, window(piece, (from, to), (f.lo.y, f.hi.y)))];
    for (a, b) in [(f.lo.x, from), (to, f.hi.x)] {
        if b - a < 0.1 {
            continue;
        }
        if single {
            out.extend(shares(a, b, (deep * 0.95).max(3.4), rng).into_iter().map(|s| (Part::Room, window(piece, s, (f.lo.y, f.hi.y)))));
            continue;
        }
        let strips = (deep / 16.0).round().max(1.0);
        for k in 0..strips as usize {
            let (low, high) = (f.lo.y + deep * k as f64 / strips, f.lo.y + deep * (k + 1) as f64 / strips);
            let way = if high - low > 13.0 { CORRIDOR + 0.6 } else { CORRIDOR };
            // The two rows are not of one depth.
            let middle = (low + high) / 2.0 + (high - low - way - 5.6).max(0.0) * rng.range(-0.22, 0.22);
            let rows = [(low, middle - way / 2.0), (middle + way / 2.0, high)];
            let size = |r: (f64, f64)| ((r.1 - r.0) * 0.95).clamp(3.2, 9.0);
            // A lone room on each side opens on the hall.
            if b - a < size(rows[0]) * 1.5 {
                out.extend([(low, middle), (middle, high)].map(|r| (Part::Room, window(piece, (a, b), r))));
                continue;
            }
            out.push((Part::Gallery, window(piece, (a, b), (middle - way / 2.0, middle + way / 2.0))));
            for row in rows {
                out.extend(shares(a, b, size(row), rng).into_iter().map(|s| (Part::Room, window(piece, s, row))));
            }
        }
    }
    out.retain(|(_, ring)| ring.len() > 2 && signed_area(ring) > 1.2);
    out
}

/// Stairs against a wall of the hall, far from the front door.
fn flight(ring: &[Point], frame: &Frame, front: Point) -> Option<Flight> {
    let (wide, inset) = (STAIR_W, OUTER_WALL + 0.02);
    let own = |d: Point| ring.iter().map(|&p| dot(d, p)).fold((f64::MAX, f64::MIN), |(a, b), t| (a.min(t), b.max(t)));
    let ((a, b), (c, d)) = (own(frame.u), own(frame.v));
    let inside = |p: &Point, gap: f64| contains(ring, *p) && edges(ring).all(|(q, r)| to_segment(*p, q, r) > gap);
    let mut best: Option<(f64, Flight)> = None;
    for long in [3.0, 2.3] {
        for (across, low, near) in (0..8).map(|k| (k & 1 > 0, k & 2 > 0, k & 4 > 0)) {
            let (w, h) = if across { (wide, long) } else { (long, wide) };
            // Room to turn at the end of the steps.
            let (gu, gv) = if across { (inset, inset + 0.9) } else { (inset + 0.9, inset) };
            let corner = frame.point(if low { a + gu } else { b - gu - w }, if near { c + gv } else { d - gv - h });
            let outline = quad(corner, frame.u, frame.v, w, h);
            let middle = centre(&outline);
            let climb = if across { frame.v } else { frame.u };
            let (foot, head) = (step(middle, climb, -long / 2.0 - 0.42), step(middle, climb, long / 2.0 + 0.42));
            if !outline.iter().all(|p| inside(p, 0.12)) || ![foot, head].iter().all(|p| inside(p, 0.3)) {
                continue;
            }
            let away = dist(middle, front);
            if away > 2.2 && best.as_ref().is_none_or(|b| away > b.0) {
                best = Some((away, Flight { outline, foot, head }));
            }
        }
        if best.is_some() {
            break;
        }
    }
    best.map(|b| b.1)
}

pub fn plan(card: &Card, seed: &str) -> Plan {
    let mut rng = Rng::new(&format!("{}/{seed}/plain", card.id));
    let kind = KINDS.iter().find(|(words, _)| words.iter().any(|w| card.role.contains(w))).map_or(&HOUSE, |k| &k.1);
    let bodies: Vec<Vec<Point>> = card.bodies.iter().map(|b| tidy(&b.outline)).collect();
    let mut pieces: Vec<Piece> = vec![];
    for (body, ring) in bodies.iter().enumerate().filter(|(_, r)| r.len() > 2 && signed_area(r) > 2.0) {
        let mut parts = vec![];
        convex(ring.clone(), if kind.ground.is_empty() { 0 } else { 5 }, &mut parts);
        let floors = card.bodies[body].floors.clamp(1, STOREYS) as usize;
        pieces.extend(parts.into_iter().map(|ring| Piece { body, frame: Frame::of(&ring), ring, floors }));
    }
    let shut = |p: Point| card.neighbours.iter().any(|n| contains(n, p));
    let rings: Vec<Vec<Point>> = pieces.iter().map(|p| p.ring.clone()).collect();
    let front = doors::front_door(&rings, card.entrance, |p| !shut(p) && !bodies.iter().any(|b| contains(b, p)));
    let gap = |p: Point, ring: &[Point]| edges(ring).map(|(a, b)| to_segment(p, a, b)).fold(f64::MAX, f64::min);
    let door = front.map_or(card.entrance, |f| f.0);
    let main = (0..pieces.len()).min_by(|&a, &b| gap(door, &rings[a]).total_cmp(&gap(door, &rings[b]))).unwrap_or(0);
    let cells: Vec<Vec<(Part, Vec<Point>)>> = pieces.iter().enumerate().map(|(i, p)| {
        let whole = kind.ground.is_empty() || signed_area(&p.ring) < DIVIDED || p.ring.len() > 8 || signed_area(&p.ring) < 0.55 * p.frame.length() * p.frame.depth();
        if whole { vec![(Part::Stairs, p.ring.clone())] } else { divide(p, if i == main { door } else { centre(&rings[main]) }, &mut rng) }
    }).collect();
    let flights: Vec<Option<Flight>> = pieces.iter().zip(&cells).map(|(p, c)| if p.floors > 1 { flight(&c[0].1, &p.frame, door) } else { None }).collect();
    let all = bodies.iter().flatten().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)]);
    let fixed = Fixed { flights: flights.iter().flatten().cloned().collect(), hearths: vec![], yard: at((all[0] + all[2]) / 2.0, (all[1] + all[3]) / 2.0) };
    let total = pieces.iter().map(|p| p.floors).max().unwrap_or(0);
    let mut storeys: Vec<Storey> = vec![];
    for s in 0..total {
        let menu = if s == 0 { kind.ground } else { kind.upper };
        let mut next = 0;
        let mut spaces: Vec<Space> = vec![];
        for (i, piece) in pieces.iter().enumerate().filter(|(_, p)| p.floors > s) {
            let first = spaces.len();
            for (part, ring) in &cells[i] {
                let hall = *part == Part::Stairs && (i == main || cells[i].len() > 1 || menu.is_empty());
                let use_ = match part {
                    Part::Stairs if hall && s == 0 => if i == main || menu.is_empty() { kind.main } else { Passage },
                    Part::Stairs if hall && !menu.is_empty() => Landing,
                    Part::Stairs if hall => kind.main,
                    Part::Gallery => if s == 0 { Passage } else { Gallery },
                    _ => { next += 1; let n = menu.len(); if next <= n { menu[next - 1] } else { menu[(n - 2) + (next - n) % 2] } }
                };
                spaces.push(Space { kind: use_, part: if s > 0 && flights[i].is_some() { *part } else { Part::Room }, body: piece.body, area: 0.0, ring: ring.clone() });
            }
            // The smallest of many rooms.
            let small = (first..spaces.len()).filter(|&k| cells[i][k - first].0 == Part::Room).min_by(|&a, &b| signed_area(&spaces[a].ring).total_cmp(&signed_area(&spaces[b].ring)));
            if let Some(k) = small.filter(|&k| spaces.len() - first > 4 && signed_area(&spaces[k].ring) < 16.0) {
                spaces[k].kind = Privy;
            }
        }
        let rings: Vec<&[Point]> = spaces.iter().map(|s| s.ring.as_slice()).collect();
        let borders = doors::borders(&rings, |p| !shut(p) && !bodies.iter().any(|b| contains(b, p)));
        for (i, space) in spaces.iter_mut().enumerate() {
            let outer = borders.iter().filter(|b| b.a == i && b.b.is_none()).map(doors::Border::length).sum();
            space.area = net_area(&space.ring, outer).max(0.5);
        }
        let entry = if s > 0 { None } else { front.and_then(|(p, d, w)| {
            let cell = (0..spaces.len()).min_by(|&a, &b| gap(p, &spaces[a].ring).total_cmp(&gap(p, &spaces[b].ring)))?;
            Some((cell, if fixed.clear(p, d, w) { p } else { doors::beside(cell, &borders, &fixed, (p, d, w)).unwrap_or(p) }, d, w))
        }) };
        let doors = doors::tree(&spaces, &borders, &fixed, entry, s == 0);
        storeys.push(Storey {
            windows: doors::windows(&spaces, &borders, &doors, &fixed),
            rooms: spaces.iter().map(|s| Room { kind: s.kind, body: s.body, outline: s.ring.clone(), area: s.area }).collect(),
            stairs: pieces.iter().zip(&flights).filter(|(p, _)| p.floors > s).filter_map(|(_, f)| f.as_ref()).map(|f| Stair { outline: f.outline.clone(), foot: f.foot, head: f.head }).collect(),
            hearths: vec![],
            doors,
        });
    }
    let fallback = if storeys.is_empty() { 2 } else { 1 };
    if storeys.is_empty() {
        storeys.push(Storey::default());
    }
    Plan { storeys, recipe: kind.name, attic: false, skew: Skew::Axis, fallback, score: 0.0, faults: vec![] }
}
