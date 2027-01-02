//! The walls between cells, and what opens in them: hearths first, then doors by rule, then windows.
use crate::cut::{CLEAR, Flight, Part};
use crate::geometry::{Point, at, contains, dir, dist, dot, edges, lerp, overlap, quad, side, step, to_segment};
use crate::{Door, OUTER_WALL, PARTITION, Use, Window};

#[derive(Clone, Debug)]
pub struct Space {
    pub kind: Use,
    pub part: Part,
    pub body: usize,
    pub ring: Vec<Point>,
    pub area: f64,
    /// Spaces of one zone are open to each other; 0: a room of its own.
    pub zone: usize,
}

/// A stretch of wall, the cell `a` on its left. `b` is absent on an outer wall, which is `free` when it looks on open ground.
#[derive(Clone, Debug)]
pub struct Border {
    pub a: usize,
    pub b: Option<usize>,
    pub p: Point,
    pub q: Point,
    pub free: bool,
}

impl Border {
    pub fn length(&self) -> f64 {
        dist(self.p, self.q)
    }
}

/// Two bodies of one building stand this far apart at most where a door joins them.
const JOINT: f64 = 0.3;

pub fn borders(rings: &[&[Point]], open: impl Fn(Point) -> bool) -> Vec<Border> {
    let mut out = vec![];
    let boxes: Vec<[f64; 4]> = rings.iter().map(|r| r.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)])).collect();
    let meet = |a: usize, b: usize| boxes[a][0] < boxes[b][2] + JOINT && boxes[b][0] < boxes[a][2] + JOINT && boxes[a][1] < boxes[b][3] + JOINT && boxes[b][1] < boxes[a][3] + JOINT;
    for (a, ring) in rings.iter().enumerate() {
        for (p, q) in edges(ring) {
            let (l, d) = (dist(p, q), dir(p, q));
            let mut taken: Vec<(f64, f64)> = vec![];
            for (b, other) in rings.iter().enumerate().filter(|&(b, _)| b != a && meet(a, b)) {
                for (r, s) in edges(other) {
                    if side(p, q, r).abs() > JOINT || side(p, q, s).abs() > JOINT || dot(d, dir(r, s)) > -0.995 {
                        continue;
                    }
                    let along = |k: Point| dot(d, at(k.x - p.x, k.y - p.y)).clamp(0.0, l);
                    let (from, to) = (along(s), along(r));
                    if to - from > 0.05 {
                        taken.push((from, to));
                        if a < b {
                            out.push(Border { a, b: Some(b), p: step(p, d, from), q: step(p, d, to), free: false });
                        }
                    }
                }
            }
            taken.sort_by(|x, y| x.0.total_cmp(&y.0));
            taken.push((l, l));
            let mut at_ = 0.0;
            for (from, to) in taken {
                if from - at_ > 0.05 {
                    outer(&mut out, a, step(p, d, at_), step(p, d, from), &open);
                }
                at_ = to.max(at_);
            }
        }
    }
    out
}

/// An outer wall in stretches that look on open ground and stretches that do not.
fn outer(out: &mut Vec<Border>, a: usize, p: Point, q: Point, open: &impl Fn(Point) -> bool) {
    let (l, d) = (dist(p, q), dir(p, q));
    let n = (l / 0.6).ceil().max(1.0) as usize;
    let away = at(d.y, -d.x);
    let mut start = 0;
    let state: Vec<bool> = (0..n).map(|k| open(step(lerp(p, q, (k as f64 + 0.5) / n as f64), away, 0.7))).collect();
    for k in 1..=n {
        if k == n || state[k] != state[start] {
            out.push(Border { a, b: None, p: lerp(p, q, start as f64 / n as f64), q: lerp(p, q, k as f64 / n as f64), free: state[start] });
            start = k;
        }
    }
}

/// What a door or a window keeps clear of.
#[derive(Default)]
pub struct Fixed {
    pub flights: Vec<Flight>,
    pub hearths: Vec<Vec<Point>>,
    /// The middle of the plot: a yard door opens on that side rather than on the street or the fields.
    pub yard: Point,
    /// Thickness (m) of the outer walls, when it is more than usual.
    pub wall: f64,
    /// The doors of the ground floor one sees from outside, when they are known: no other opens in an outer wall.
    pub given: Option<Vec<crate::outside::Given>>,
    /// Middle, way and width of everything that opens in those walls: no hearth stands there.
    pub holes: Vec<(Point, Point, f64)>,
}

impl Fixed {
    /// The floor in front of a door at `at` (0.75 m on each side of the wall) is free.
    pub fn clear(&self, p: Point, along: Point, width: f64) -> bool {
        let across = at(-along.y, along.x);
        let zone = quad(step(step(p, along, -width / 2.0), across, -0.75), along, across, width, 1.5);
        !self.flights.iter().map(|f| &f.outline).chain(&self.hearths).any(|o| overlap(&zone, o, 0.03))
    }
}

/// A free place for a door of this width between two rooms.
pub fn spot(b: &Border, width: f64, fixed: &Fixed, taken: &[(Point, f64)]) -> Option<Point> {
    place(b, width, fixed, taken, |_, t| (t - 0.7).abs()).map(|p| p.0)
}

/// The best place for an opening on a border: the nearest to `wish` that is clear.
fn place(b: &Border, width: f64, fixed: &Fixed, taken: &[(Point, f64)], wish: impl Fn(Point, f64) -> f64) -> Option<(Point, Point, f64)> {
    let (l, d) = (b.length(), dir(b.p, b.q));
    let margin = width / 2.0 + if b.b.is_some() { 0.15 } else { OUTER_WALL.max(fixed.wall) + 0.05 };
    if l < 2.0 * margin {
        return None;
    }
    let n = ((l - 2.0 * margin) / 0.2).ceil() as usize;
    (0..=n)
        .map(|k| margin + (l - 2.0 * margin) * if n == 0 { 0.5 } else { k as f64 / n as f64 })
        .map(|t| (step(b.p, d, t), t))
        .map(|(p, t)| (p, d, wish(p, t.min(l - t))))
        // Only a better place is worth the look around it.
        .fold(None, |best: Option<(Point, Point, f64)>, x| {
            let better = best.as_ref().is_none_or(|b| x.2 < b.2) && taken.iter().all(|&(q, w)| dist(x.0, q) > (w + width) / 2.0 + 0.2) && fixed.clear(x.0, d, width);
            if better { Some(x) } else { best }
        })
}

const DOOR: f64 = 0.9;

fn hosts(kind: Use) -> &'static [Use] {
    use Use::*;
    match kind {
        Hall => &[Passage, Shop, Workshop],
        Passage => &[Hall, Passage, Shop, Gateway, Workshop],
        Kitchen => &[Hall, Passage, Buttery, Shop, Workshop],
        Buttery => &[Hall, Kitchen, Passage],
        Store => &[Kitchen, Shop, Workshop, Buttery, Passage, Hall, Brewhouse],
        Shop => &[Passage, Workshop, Hall],
        Workshop => &[Shop, Passage, Hall],
        Parlour => &[Hall, Passage],
        Host => &[Landing, Gallery, Passage, Hall, Kitchen],
        Stable => &[],
        Tack => &[Stable],
        Gateway => &[Passage],
        Brewhouse => &[Kitchen, Passage, Store],
        Privy => &[Landing, Gallery, Passage, Brewhouse],
        Landing => &[Gallery, Landing],
        Gallery => &[Landing, Gallery],
        Chamber | Dormitory => &[Gallery, Landing, Passage, Hall],
        Closet => &[Gallery, Landing, Parlour, Shop, Passage, Host, Chamber],
        Servants => &[Landing, Passage, Kitchen, Lumber],
        Lumber => &[Landing, Lumber, Servants],
        Loft => &[],
        // Only in the plans of `halls`, whose doors are those of `tree`.
        Ground | Court | Choir | Porch | Tower | Stage | Cell => &[],
    }
}

/// Doors of a storey. `front` is the wished front door, or `None` upstairs, where one arrives by the stairs.
/// Returns the doors and which spaces they reach.
pub fn doors(spaces: &[Space], borders: &[Border], fixed: &Fixed, front: Option<(usize, Point, Point, f64)>) -> (Vec<Door>, Vec<bool>) {
    let mut doors: Vec<Door> = vec![];
    let mut taken: Vec<(Point, f64)> = vec![];
    let mut reached = vec![false; spaces.len()];
    let corner = |_: Point, t: f64| (t - 0.7).abs();
    let ground = front.is_some();
    if let Some((cell, p, along, width)) = front {
        doors.push(Door { at: p, along, width, rooms: (cell, None), front: true });
        taken.push((p, width));
        reached[cell] = true;
    } else {
        for (i, s) in spaces.iter().enumerate() {
            reached[i] = s.part == Part::Stairs || s.kind == Use::Loft;
        }
    }
    let mut joints: Vec<Vec<(usize, &Border)>> = vec![vec![]; spaces.len()];
    for b in borders.iter().filter(|b| b.length() >= DOOR + 0.3) {
        if let Some(j) = b.b {
            joints[b.a].push((j, b));
            joints[j].push((b.a, b));
        }
    }
    // The wished links first, the nearest host on the list; then a yard door for what is left.
    loop {
        let mut best: Option<(usize, usize, usize, (Point, Point))> = None;
        for i in (0..spaces.len()).filter(|&i| !reached[i]) {
            let wished = hosts(spaces[i].kind);
            for &(j, b) in joints[i].iter().filter(|(j, _)| reached[*j]) {
                let Some(rank) = wished.iter().position(|&k| k == spaces[j].kind).filter(|&r| best.as_ref().is_none_or(|b| r < b.0)) else { continue };
                if let Some((p, d, _)) = place(b, DOOR, fixed, &taken, corner) {
                    best = Some((rank, i, j, (p, d)));
                }
            }
            if best.as_ref().is_some_and(|b| b.0 == 0) {
                break;
            }
        }
        if let Some((_, i, j, (at, along))) = best {
            doors.push(Door { at, along, width: DOOR, rooms: (i, Some(j)), front: false });
            taken.push((at, DOOR));
            reached[i] = true;
            continue;
        }
        if !ground {
            break;
        }
        let Some((i, (at, along), width)) = (0..spaces.len()).filter(|&i| !reached[i]).find_map(|i| {
            let width = match spaces[i].kind {
                Use::Gateway => 2.2,
                Use::Stable => 1.4,
                Use::Privy => DOOR,
                _ => 1.0,
            };
            outside(borders, i, fixed, &taken, width).map(|p| (i, p, width))
        }) else {
            break;
        };
        doors.push(Door { at, along, width, rooms: (i, None), front: false });
        taken.push((at, width));
        reached[i] = true;
    }
    if ground {
        extra(spaces, borders, fixed, &mut doors, &mut taken);
    }
    (doors, reached)
}

/// Doors of a plan without a table (`plain`): each room opens on the nearest one already reached, a corridor or a hall if
/// it can; two great rooms are joined by a wide arch.
pub fn tree(spaces: &[Space], borders: &[Border], fixed: &Fixed, front: Option<(usize, Point, Point, f64)>, ground: bool) -> Vec<Door> {
    let mut doors: Vec<Door> = vec![];
    let mut taken: Vec<(Point, f64)> = vec![];
    let mut reached: Vec<bool> = spaces.iter().map(|s| !ground && s.part == Part::Stairs).collect();
    let one = |a: usize, b: usize| a == b || spaces[a].zone > 0 && spaces[a].zone == spaces[b].zone;
    let reach = |reached: &mut Vec<bool>, i: usize| (0..spaces.len()).filter(|&j| one(i, j)).for_each(|j| reached[j] = true);
    for i in 0..spaces.len() {
        if reached[i] {
            reach(&mut reached, i);
        }
    }
    let way = |i: usize| matches!(spaces[i].kind, Use::Hall | Use::Passage | Use::Landing | Use::Gallery | Use::Shop | Use::Porch | Use::Choir);
    let great = |i: usize| spaces[i].area > 25.0 && matches!(spaces[i].kind, Use::Hall | Use::Shop | Use::Store | Use::Workshop | Use::Stable | Use::Kitchen | Use::Buttery);
    if let Some((cell, at, along, width)) = front {
        doors.push(Door { at, along, width, rooms: (cell, None), front: true });
        taken.push((at, width));
        reach(&mut reached, cell);
    }
    while let Some(lost) = reached.iter().position(|r| !r) {
        // A corridor first, or a room would be the way to it.
        let mut links: Vec<(i32, f64, &Border)> = borders.iter().filter_map(|b| {
            let j = b.b?;
            let (from, to) = if reached[b.a] && !reached[j] { (b.a, j) } else if reached[j] && !reached[b.a] { (j, b.a) } else { return None };
            Some((if way(from) { 0 } else { 2 } + if way(to) { 0 } else { 1 }, -b.length(), b))
        }).collect();
        links.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
        let link = links.iter().find_map(|(_, _, b)| {
            let j = b.b?;
            let arch = (b.length() - 0.8).min(5.0);
            // From the porch straight into the great space.
            let axial = [b.a, j].iter().any(|&i| spaces[i].kind == Use::Porch) && [b.a, j].iter().any(|&i| great(i));
            let widths = if axial { [1.6, DOOR, 0.7] } else if great(b.a) && great(j) && arch > 1.4 { [arch, DOOR, 0.7] } else { [DOOR, 0.8, 0.7] };
            widths.into_iter().find_map(|w| place(b, w, fixed, &taken, |_, t| if axial { (t - b.length() / 2.0).abs() } else if w > 1.4 { -t } else { (t - 0.7).abs() }).map(|(p, d, _)| (b.a, j, p, d, w)))
        });
        if let Some((a, b, at, along, width)) = link {
            doors.push(Door { at, along, width, rooms: (a, Some(b)), front: false });
            taken.push((at, width));
            reach(&mut reached, a);
            reach(&mut reached, b);
            continue;
        }
        // A part of its own: a door outside on the ground, its own way up above.
        if ground {
            let width = if matches!(spaces[lost].kind, Use::Stable | Use::Store | Use::Workshop) { 1.8 } else { 1.0 };
            if let Some((at, along)) = [width, 0.8].into_iter().find_map(|w| outside(borders, lost, fixed, &taken, w)) {
                doors.push(Door { at, along, width: width.min(1.0), rooms: (lost, None), front: doors.is_empty() });
                taken.push((at, width));
            }
        }
        reach(&mut reached, lost);
    }
    doors
}

fn outside(borders: &[Border], i: usize, fixed: &Fixed, taken: &[(Point, f64)], width: f64) -> Option<(Point, Point)> {
    if let Some(given) = &fixed.given {
        return given.iter().filter(|g| !taken.iter().any(|t| dist(t.0, g.0) < 0.5)).find(|g| borders.iter().any(|b| b.a == i && b.b.is_none() && to_segment(g.0, b.p, b.q) < 0.05)).map(|g| (g.0, g.1));
    }
    borders.iter().filter(|b| b.a == i && b.b.is_none() && b.free).filter_map(|b| {
        let (d, y) = (dir(b.p, b.q), fixed.yard);
        place(b, width, fixed, taken, |p, t| (t - 1.2).abs() + if d.y * (y.x - p.x) - d.x * (y.y - p.y) > 0.0 { 0.0 } else { 50.0 })
    }).min_by(|x, y| x.2.total_cmp(&y.2)).map(|(p, d, _)| (p, d)).or_else(|| {
        // A round tower or granary has no straight wall as long as that: the door takes most of one of its sides.
        let own = || borders.iter().filter(|b| b.a == i);
        let round = own().count() > 6 && own().all(|b| b.b.is_none() && b.length() < 3.0);
        let b = own().filter(|b| b.free && b.length() > 0.7).min_by(|a, b| dist(lerp(a.p, a.q, 0.5), fixed.yard).total_cmp(&dist(lerp(b.p, b.q, 0.5), fixed.yard)))?;
        round.then(|| (lerp(b.p, b.q, 0.5), dir(b.p, b.q)))
    })
}

/// Ways round: a yard door for the passage and the kitchen, a second and a third exit for the hall.
fn extra(spaces: &[Space], borders: &[Border], fixed: &Fixed, doors: &mut Vec<Door>, taken: &mut Vec<(Point, f64)>) {
    let find = |kind: Use| (0..spaces.len()).filter(move |&i| spaces[i].kind == kind);
    for i in find(Use::Passage).chain(find(Use::Kitchen)).filter(|_| fixed.given.is_none()) {
        // One door of a room on the outside: not beside the front door.
        if doors.iter().any(|d| d.rooms == (i, None)) && spaces[i].kind != Use::Passage {
            continue;
        }
        let far = |p: Point| doors.iter().filter(|d| d.rooms.1.is_none()).all(|d| dist(d.at, p) > 3.0);
        if let Some((p, along)) = outside(borders, i, fixed, taken, 1.0).filter(|&(p, _)| far(p)) {
            doors.push(Door { at: p, along, width: 1.0, rooms: (i, None), front: false });
            taken.push((p, 1.0));
        }
    }
    for hall in find(Use::Hall) {
        for kind in [Use::Passage, Use::Kitchen, Use::Buttery, Use::Parlour, Use::Shop] {
            let exits = doors.iter().filter(|d| d.rooms.0 == hall || d.rooms.1 == Some(hall)).count();
            for j in find(kind).filter(|_| exits < 3) {
                let joined = doors.iter().any(|d| d.rooms == (hall, Some(j)) || d.rooms == (j, Some(hall)));
                let spot = borders.iter().filter(|b| (b.a == hall && b.b == Some(j)) || (b.a == j && b.b == Some(hall))).filter_map(|b| place(b, DOOR, fixed, taken, |_, t| (t - 0.7).abs())).min_by(|x, y| x.2.total_cmp(&y.2));
                if let (false, Some((p, along, _))) = (joined, spot) {
                    doors.push(Door { at: p, along, width: DOOR, rooms: (hall, Some(j)), front: false });
                    taken.push((p, DOOR));
                }
            }
        }
    }
}

/// A clear place for the front door in the same front of its room, within a few steps of the wished one.
pub fn beside(cell: usize, borders: &[Border], fixed: &Fixed, (p, d, width): (Point, Point, f64)) -> Option<Point> {
    borders
        .iter()
        .filter(|b| b.a == cell && b.b.is_none() && b.free)
        .filter(|b| { let u = dir(b.p, b.q); (u.x * d.x + u.y * d.y).abs() > 0.98 && ((b.p.x - p.x) * d.y - (b.p.y - p.y) * d.x).abs() < 0.3 })
        .filter_map(|b| place(b, width, fixed, &[], |q, _| dist(p, q)))
        .filter(|x| x.2 < 5.0)
        .min_by(|a, b| a.2.total_cmp(&b.2))
        .map(|x| x.0)
}

/// The front door: on the outer wall of the building nearest to where people come from.
pub fn front_door(bodies: &[Vec<Point>], entrance: Point, open: impl Fn(Point) -> bool) -> Option<(Point, Point, f64)> {
    let rings: Vec<&[Point]> = bodies.iter().map(Vec::as_slice).collect();
    let width = 1.1;
    let near = |b: &Border| place(b, width, &Fixed::default(), &[], |p, _| dist(p, entrance));
    let all = borders(&rings, open);
    let nearest = |free: bool| all.iter().filter(|b| b.b.is_none() && (b.free || !free)).filter_map(near).min_by(|x, y| x.2.total_cmp(&y.2));
    nearest(true).or_else(|| nearest(false)).map(|(p, d, _)| (p, d, width))
}

/// A hearth against a wall of `cell`, its stack clear of everything on the storey above.
pub fn hearth(cell: usize, spaces: &[Space], above: &[Space], borders: &[Border], fixed: &Fixed, front: Option<(Point, f64)>, wide: f64) -> Option<Vec<Point>> {
    let deep = 0.65;
    let mut best: Option<(f64, Vec<Point>)> = None;
    let extent = |r: &[Point]| r.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)]);
    let own = extent(&spaces[cell].ring);
    let above: Vec<&Space> = above.iter().filter(|s| { let e = extent(&s.ring); e[0] < own[2] && own[0] < e[2] && e[1] < own[3] && own[1] < e[3] }).collect();
    for b in borders.iter().filter(|b| b.a == cell || b.b == Some(cell)) {
        // The cell on the left of the wall.
        let (p, q) = if b.a == cell { (b.p, b.q) } else { (b.q, b.p) };
        let (l, d) = (dist(p, q), dir(p, q));
        let inward = at(-d.y, d.x);
        let wall = if b.b.is_none() { OUTER_WALL } else { crate::PARTITION / 2.0 };
        let other = b.b.map(|o| if o == cell { b.a } else { o });
        if l < wide + 0.6 || other.is_some_and(|o| spaces[o].part == Part::Stairs) {
            continue;
        }
        let n = ((l - wide - 0.4) / 0.4).floor() as usize;
        for k in 0..=n {
            let t = 0.2 + (l - wide - 0.4) * if n == 0 { 0.5 } else { k as f64 / n as f64 };
            let ring = quad(step(step(p, d, t), inward, wall), d, inward, wide, deep);
            let middle = step(step(p, d, t + wide / 2.0), inward, wall + deep / 2.0);
            let reach = |f: &Flight| [f.foot, f.head].iter().any(|&e| dist(e, middle) < CLEAR + wide / 2.0);
            if !ring.iter().all(|&c| contains(&spaces[cell].ring, lerp(c, middle, 0.05)))
                || fixed.flights.iter().any(|f| overlap(&f.outline, &ring, 0.0) || reach(f))
                || fixed.hearths.iter().any(|h| overlap(h, &ring, 0.0))
                || fixed.holes.iter().any(|&(m, way, w)| dist(m, middle) < w / 2.0 + 1.6 && overlap(&ring, &quad(step(step(m, way, -w / 2.0), at(-way.y, way.x), -0.9), way, at(-way.y, way.x), w, 1.8), 0.03))
                || front.is_some_and(|(at, w)| dist(at, middle) < w / 2.0 + wide / 2.0 + 0.5)
                || above.iter().any(|s| s.part != Part::Room && overlap_any(&s.ring, &ring))
                || above.iter().any(|s| edges(&s.ring).any(|(a, b)| crosses(a, b, &ring)))
            {
                continue;
            }
            // A stack in the middle of a cross wall warms both sides; a window wall stays free.
            // Upstairs the stack stands against a wall, not in the middle of a chamber.
            let astray = above.iter().any(|s| contains(&s.ring, middle) && !matches!(s.kind, Use::Lumber | Use::Servants) && !edges(&s.ring).any(|(a, b)| to_segment(middle, a, b) < deep));
            let cramped = above.iter().any(|s| matches!(s.kind, Use::Privy | Use::Closet) && contains(&s.ring, middle));
            if (astray || cramped) && wide < 1.5 {
                continue;
            }
            let score = if astray { 3.0 } else { 0.0 } + if cramped { 2.0 } else { 0.0 } + (t + wide / 2.0 - l / 2.0).abs() / l + if b.b.is_some() { 0.0 } else if b.free { 0.8 } else { 0.2 };
            if best.as_ref().is_none_or(|b| score < b.0) {
                best = Some((score, ring));
            }
        }
    }
    best.map(|b| b.1)
}

/// A hearth under a stack of the roof: whole in one room, clear of the stairs, the front door and every wall above.
pub fn stands(ring: &[Point], spaces: &[Space], above: &[Space], fixed: &Fixed, front: Option<(Point, f64)>) -> bool {
    let middle = lerp(ring[0], ring[2], 0.5);
    spaces.iter().any(|s| s.part == Part::Room && ring.iter().all(|&c| contains(&s.ring, lerp(c, middle, 0.05))))
        && !fixed.flights.iter().any(|f| overlap(&f.outline, ring, 0.0) || [f.foot, f.head].iter().any(|&e| dist(e, middle) < CLEAR + 0.6))
        && !fixed.hearths.iter().any(|h| overlap(h, ring, 0.0))
        && !front.is_some_and(|(at, w)| dist(at, middle) < w / 2.0 + 0.9)
        && !above.iter().any(|s| s.part != Part::Room && overlap_any(&s.ring, ring) || edges(&s.ring).any(|(a, b)| crosses(a, b, ring)))
}

fn overlap_any(cell: &[Point], ring: &[Point]) -> bool {
    ring.iter().any(|&p| contains(cell, p))
}
/// A partition runs through the box, not along its side.
fn crosses(a: Point, b: Point, ring: &[Point]) -> bool {
    let c = lerp(ring[0], ring[2], 0.5);
    if to_segment(c, a, b) >= 1.0 {
        return false;
    }
    let inner: Vec<Point> = ring.iter().map(|&p| lerp(c, p, 0.7)).collect();
    let sides: Vec<f64> = inner.iter().map(|&p| side(a, b, p)).collect();
    sides.iter().any(|&s| s > 0.0) && sides.iter().any(|&s| s < 0.0)
}

/// The widest opening (m) that is still shut by a leaf.
const LEAF: f64 = 1.7;

/// The floor a doorway needs on both sides of its wall: the leaf turns in it, and one walks through. An opening too wide
/// for a leaf needs a little less, and past 3 m its middle is enough: `arch` metres of it.
pub fn clearance(door: &Door, wall: f64, arch: f64) -> Vec<Point> {
    opening_clearance(door, wall, arch, PARTITION, 0.0)
}
pub(super) fn opening_clearance(door: &Door, wall: f64, arch: f64, partition: f64, extra: f64) -> Vec<Point> {
    let leaf = if door.width > LEAF { 0.75 } else { door.width.clamp(0.75, 0.95) };
    let deep = leaf + if door.rooms.1.is_some() { partition / 2.0 } else { wall };
    let wide = if door.width > 3.0 { arch } else { door.width } + extra;
    let v = at(-door.along.y, door.along.x);
    quad(step(step(door.at, door.along, -wide / 2.0), v, -deep), door.along, v, wide, 2.0 * deep)
}

/// Minimum floor area in m² for each successive automatic opening. Shared
/// with the workshop, which also generates rooms outside the native card.
fn window_limit(space: &Space) -> usize {
    use std::{collections::BTreeMap, sync::LazyLock};
    static LIMITS: LazyLock<BTreeMap<Use, Vec<f64>>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("window-limits.json")).expect("window area policy")
    });
    LIMITS.get(&space.kind).map_or(usize::MAX, |areas| areas.partition_point(|&a| a <= space.area))
}

pub fn windows(spaces: &[Space], borders: &[Border], doors: &[Door], fixed: &Fixed) -> Vec<Window> {
    // Choose among unobstructed sites across the whole room. Otherwise
    // every wall fragment adds a fresh quota, especially in corner rooms.
    let mut sites = vec![vec![]; spaces.len()];
    for b in borders.iter().filter(|b| b.b.is_none() && b.free) {
        let kind = spaces[b.a].kind;
        let (width, pitch) = match kind {
            Use::Hall | Use::Shop => (1.2, 2.4),
            Use::Gateway | Use::Porch | Use::Stage => continue,
            Use::Privy => (0.4, 4.0),
            Use::Store | Use::Buttery | Use::Tack | Use::Closet | Use::Stable | Use::Loft | Use::Lumber | Use::Servants | Use::Tower | Use::Cell => (0.6, 4.0),
            Use::Chamber | Use::Host => (0.7, 4.5),
            _ => (0.9, 3.5),
        };
        let l = b.length();
        let n = ((l - 0.4) / pitch).round().max(if l > width + 0.8 { 1.0 } else { 0.0 }) as usize;
        let d = dir(b.p, b.q);
        for k in 0..n {
            let p = step(b.p, d, l * (k as f64 + 0.5) / n as f64);
            let inside = step(p, at(-d.y, d.x), 0.6);
            let blocked = doors.iter().any(|o| dist(o.at, p) < (o.width + width) / 2.0 + 0.3)
                || fixed.hearths.iter().any(|h| contains(h, inside))
                || kind != Use::Passage && kind != Use::Landing && fixed.flights.iter().any(|f| contains(&f.outline, inside));
            if !blocked {
                let margin = dist(p,b.p).min(dist(p,b.q));
                sites[b.a].push((margin,Window { at: p, along: d, width, room: b.a }));
            }
        }
    }
    let mut out: Vec<Window> = Vec::new();
    for (room, mut choices) in sites.into_iter().enumerate() {
        let start = out.len();
        let limit = window_limit(&spaces[room]);
        if choices.len() <= limit {
            out.extend(choices.into_iter().map(|(_,window)| window));
            continue;
        }
        for _ in 0..limit {
            let score = |(margin, w): &(f64,Window)| {
                let nearest = out[start..].iter().map(|other| dist(w.at,other.at)).fold(12.0, f64::min);
                nearest + margin.min(4.0) * 0.3
            };
            let best = choices.iter().enumerate().max_by(|(_,a),(_,b)| score(a).total_cmp(&score(b))).unwrap().0;
            out.push(choices.remove(best).1);
        }
    }
    out
}

#[cfg(test)]
mod room_window_tests {
    use super::*;

    #[test]
    fn split_facades_share_one_allowance_even_for_six_window_candidates() {
        let mut room = Space { kind: Use::Chamber, part: Part::Room, body: 0, ring: vec![], area: 15., zone: 0 };
        let corners = [at(0.,0.),at(2.5,0.),at(5.,0.),at(5.,3.),at(2.5,3.),at(0.,3.)];
        let borders: Vec<_> = edges(&corners).map(|(p,q)| Border {a:0, b:None, p,q, free:true}).collect();
        let count = |s:&Space| windows(std::slice::from_ref(s),&borders,&[],&Fixed::default()).len();
        assert_eq!(count(&room),1);
        room.kind = Use::Store;
        room.area = 8.;
        assert_eq!(count(&room),0);
        room.kind = Use::Hall;
        room.area = 43.;
        assert_eq!(count(&room),3);
    }
}
