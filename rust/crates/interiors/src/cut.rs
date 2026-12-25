//! One body of a building, its axis, and the straight partitions that cut it into cells.
use crate::geometry::{Point, at, clip, dir, dist, dot, edges, lerp, quad, signed_area, step, tidy};
use crate::programme::{Want, chamber, need, small};
use crate::{OUTER_WALL, PARTITION, Skew, Use};
use magna_urbis_random::Rng;

/// A flight of steps: its box is `STAIR_W` wide; `CLEAR` m stay free at its foot and its head.
pub const STAIR_W: f64 = 1.05;
pub const CLEAR: f64 = 0.9;
const STAIR_L: [f64; 2] = [2.3, 3.0];
const GALLERY: f64 = 1.35;

/// The long axis of a body and its extent on it.
#[derive(Clone, Debug)]
pub struct Frame {
    pub u: Point,
    pub v: Point,
    pub lo: Point,
    pub hi: Point,
    /// Corners at (lo, lo), (hi, lo), (hi, hi), (lo, hi).
    corners: [Point; 4],
}

impl Frame {
    pub fn of(ring: &[Point]) -> Self {
        let extent = |d: Point| ring.iter().map(|&p| dot(d, p)).fold((f64::MAX, f64::MIN), |(a, b), t| (a.min(t), b.max(t)));
        let (mut best, mut least) = (at(1.0, 0.0), f64::MAX);
        for (a, b) in edges(ring).filter(|(a, b)| dist(*a, *b) > 1.0) {
            let u = dir(a, b);
            let ((p, q), (r, s)) = (extent(u), extent(at(-u.y, u.x)));
            // A long wall gives the axis before a slightly tighter box on a short one.
            let cost = (q - p) * (s - r) - 0.2 * dist(a, b);
            if cost < least {
                least = cost;
                best = if q - p >= s - r { u } else { at(-u.y, u.x) };
            }
        }
        let (u, v) = (best, at(-best.y, best.x));
        let ((u0, u1), (v0, v1)) = (extent(u), extent(v));
        let far = |a: f64, b: f64| *ring.iter().max_by(|p, q| (a * dot(u, **p) + b * dot(v, **p)).total_cmp(&(a * dot(u, **q) + b * dot(v, **q)))).unwrap();
        Self { u, v, lo: at(u0, v0), hi: at(u1, v1), corners: [far(-1.0, -1.0), far(1.0, -1.0), far(1.0, 1.0), far(-1.0, 1.0)] }
    }
    /// The same body read across.
    pub fn turned(&self) -> Self {
        let c = self.corners;
        Self { u: self.v, v: at(-self.u.x, -self.u.y), lo: at(self.lo.y, -self.hi.x), hi: at(self.hi.y, -self.lo.x), corners: [c[1], c[2], c[3], c[0]] }
    }
    pub fn length(&self) -> f64 {
        self.hi.x - self.lo.x
    }
    pub fn depth(&self) -> f64 {
        self.hi.y - self.lo.y
    }
    pub fn point(&self, u: f64, v: f64) -> Point {
        at(self.u.x * u + self.v.x * v, self.u.y * u + self.v.y * v)
    }
    /// The partition across the body at `t` m of its length, from its low side to its high side.
    fn across(&self, t: f64, skew: Skew) -> (Point, Point) {
        match skew {
            Skew::Axis => (self.point(t, self.lo.y), self.point(t, self.hi.y)),
            Skew::Warp => {
                let k = (t - self.lo.x) / self.length();
                (lerp(self.corners[0], self.corners[1], k), lerp(self.corners[3], self.corners[2], k))
            }
        }
    }
    /// The partition along the body at `t` m of its depth.
    fn along(&self, t: f64, skew: Skew) -> (Point, Point) {
        match skew {
            Skew::Axis => (self.point(self.lo.x, t), self.point(self.hi.x, t)),
            Skew::Warp => {
                let k = (t - self.lo.y) / self.depth();
                (lerp(self.corners[0], self.corners[3], k), lerp(self.corners[1], self.corners[2], k))
            }
        }
    }
}

/// The stairs of a body, in a segment of their own.
#[derive(Clone, Copy, Debug)]
struct Steps {
    /// Ends of the segment along the body, and of the part of its depth the stairs may use.
    from: f64,
    to: f64,
    low: f64,
    high: f64,
    /// Across the body (its usual way) or along it, in a shallow one.
    across: bool,
    /// Against the high end of the segment, and climbing towards the high side.
    far: bool,
    up: bool,
    /// Where the steps start in the depth of the body, 0 to 1 of the room left.
    slide: f64,
}

/// A band of the depth of a run: rooms side by side, each up to a point of the length.
#[derive(Clone, Debug)]
struct Row {
    from: f64,
    to: f64,
    part: Part,
    rooms: Vec<(Use, f64)>,
}

/// A stretch of the length of a body, from wall to wall.
#[derive(Clone, Debug)]
struct Run {
    from: f64,
    to: f64,
    rows: Vec<Row>,
}

/// Every choice made for one body, storey by storey.
#[derive(Clone, Debug)]
pub struct Layout {
    pub skew: Skew,
    /// Cut on the short axis of the body.
    pub turned: bool,
    steps: Option<Steps>,
    floors: Vec<Vec<Run>>,
}

/// A flight as placed: its box and the free points at both ends.
#[derive(Clone, Debug)]
pub struct Flight {
    pub outline: Vec<Point>,
    pub foot: Point,
    pub head: Point,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Part {
    Room,
    Stairs,
    Gallery,
}

#[derive(Clone, Debug)]
pub struct Cell {
    pub ring: Vec<Point>,
    pub part: Part,
    pub kind: Use,
    /// Its run, its row and its rank there.
    pub seat: [usize; 3],
}

/// What a body is asked to hold.
pub struct Order<'a> {
    pub ground: &'a [Want],
    pub stairs: bool,
    /// Storeys with rooms, the ground floor included.
    pub storeys: usize,
    /// A family sleeps upstairs, not guests.
    pub home: bool,
    pub attic: bool,
    /// The bedroom under the roof.
    pub bed: Use,
    /// The stairs climb out of this room instead of a passage of their own.
    pub open: Option<Use>,
    /// The share of its box that the body fills: a pointed one holds less than its length and depth tell.
    pub fill: f64,
    /// Rooms of the first floor that must find a place beside the chambers.
    pub first: &'a [Want],
}

/// Along the body: a stack of rooms across its depth, or rooms in a row beside a passage of their own.
enum Block {
    Stack(Vec<Want>),
    Aisle(bool, Vec<Want>),
    /// Two rows on either side of a passage, in a deep body.
    Double(Vec<Want>, Vec<Want>),
}

/// Lengths that add up to `total`, each between its ends and near the wished one.
fn share(total: f64, parts: &[(f64, f64, f64)]) -> Option<Vec<f64>> {
    let sum = parts.iter().fold((0.0, 0.0, 0.0), |s, p| (s.0 + p.0, s.1 + p.1, s.2 + p.2));
    if total < sum.0 - 0.01 || total > sum.2 + 0.01 {
        return None;
    }
    let spare = total - sum.1;
    Some(parts.iter().map(|&(lo, ideal, hi)| ideal + spare * if spare > 0.0 { (hi - ideal) / (sum.2 - sum.1).max(1e-6) } else { (ideal - lo) / (sum.1 - sum.0).max(1e-6) }).collect())
}
/// The width of the walls round a room, on average.
const WALLS: f64 = 0.43;
/// Length that a room takes in a row of this depth.
fn length(w: &Want, depth: f64) -> (f64, f64, f64) {
    let least = need(w.kind).width + WALLS;
    let ideal = (w.ideal / depth).max(least);
    ((w.lo / depth).max(least).min(ideal), ideal, (w.hi / depth).max(ideal))
}
fn row_length(rooms: &[Want], depth: f64) -> (f64, f64, f64) {
    rooms.iter().map(|w| length(w, depth)).fold((0.0, 0.0, 0.0), |s, l| (s.0 + l.0, s.1 + l.1, s.2 + l.2))
}
/// Rooms of a row `total` long that starts at `from`, each up to a point of the length.
fn line(rooms: &[Want], depth: f64, from: f64, total: f64) -> Option<Vec<(Use, f64)>> {
    let mut at = from;
    let ends = share(total, &rooms.iter().map(|w| length(w, depth)).collect::<Vec<_>>())?;
    Some(rooms.iter().zip(ends).map(|(w, l)| { at += l; (w.kind, at) }).collect())
}
const AISLE: f64 = GALLERY + OUTER_WALL;

/// The width of the segment the stairs of this body take, and whether they climb across it.
fn flight_width(depth: f64, across: bool) -> f64 {
    if across && depth - 2.0 * OUTER_WALL >= STAIR_L[0] + 2.0 * CLEAR { STAIR_W + 1.25 } else { STAIR_L[0] + 2.0 * CLEAR + 0.2 }
}
/// Floor that the stairs take on every storey.
pub fn stairs_area(frame: &Frame) -> f64 {
    flight_width(frame.depth(), true) * frame.depth()
}

/// Floor (m²) of a room that holds the stairs in a body too shallow to set them across: they lie along it, and the room is
/// as long as they are. 0 in a deeper body, where they stand in a corner of the room.
pub fn lying_stairs(frame: &Frame) -> f64 {
    let (depth, wide) = (frame.depth(), flight_width(frame.depth(), false));
    let beside = frame.length() - wide;
    // A body hardly longer than its stairs is that one room.
    if depth - 2.0 * OUTER_WALL >= STAIR_L[0] + 2.0 * CLEAR || beside < 1.8 { 0.0 } else { (wide + if beside > 4.0 { 1.2 } else { 0.0 }) * depth }
}

impl Layout {
    /// A stable with its ladder and its tack room, or a building of the yard with its privy.
    pub fn plain(frame: &Frame, kind: Use, aside: Option<Use>, ladder: bool, rng: &mut Rng) -> Self {
        let (a, b, lo, hi) = (frame.lo.x, frame.hi.x, frame.lo.y, frame.hi.y);
        let row = |rooms| vec![Run { from: a, to: b, rows: vec![Row { from: lo, to: hi, part: Part::Room, rooms }] }];
        let wide = aside.map(|k| (small(k).ideal / frame.depth()).max(need(k).width + WALLS + 0.1)).filter(|w| b - a > w + 3.2);
        let (first, start) = match (aside, wide) {
            (Some(k), Some(w)) if rng.chance(0.5) => (vec![(k, a + w), (kind, b)], a + w),
            (Some(k), Some(w)) => (vec![(kind, b - w), (k, b)], a),
            _ => (vec![(kind, b)], a),
        };
        let steps = ladder.then_some(Steps { from: start, to: b.min(start + 5.0), low: lo, high: hi, across: false, far: false, up: true, slide: 0.0 });
        Self { skew: Skew::Axis, turned: false, steps, floors: vec![row(first), row(vec![(Use::Loft, b)])] }
    }

    pub fn draw(frame: &Frame, order: &Order, skew: Skew, rng: &mut Rng) -> Option<Self> {
        let (total, depth) = (frame.length(), frame.depth());
        let net = depth - 2.0 * OUTER_WALL;
        // Across: steps, free ends and a lane beside them; along the body when it is too shallow for that.
        let across = net >= STAIR_L[0] + 2.0 * CLEAR && !(net < 5.2 && rng.chance(0.25));
        let wide = flight_width(depth, across);
        let inner = order.open.filter(|&k| order.stairs && order.ground.iter().any(|w| w.kind == k));
        let stairs = order.stairs && inner.is_none() && total > wide + 2.6;
        let wider = |w: &Want| Want { kind: w.kind, lo: w.lo / order.fill, ideal: w.ideal / order.fill, hi: w.hi / order.fill };
        let mut wants: Vec<Want> = order.ground.iter().map(wider).collect();
        for i in (1..wants.len()).rev() {
            wants.swap(i, rng.int(0, i as u32) as usize);
        }
        // The end of a deep passage makes a privy, one over the other, or a small room of the service.
        let spare = net - STAIR_L[0] - 2.0 * CLEAR - PARTITION;
        let mut tail = None;
        if stairs && across && spare > 1.15 && rng.chance(0.8) {
            let kind = [Use::Privy, Use::Buttery, Use::Store].into_iter().find(|&k| wants.iter().any(|w| w.kind == k && w.lo / wide + OUTER_WALL < spare + 0.3) && rng.chance(0.7));
            let i = kind.and_then(|k| wants.iter().position(|w| w.kind == k));
            let below = i.map(|i| wants.remove(i));
            let deep = below.map_or(1.5, |w| w.ideal / wide).clamp(1.15 + OUTER_WALL, spare + OUTER_WALL);
            if below.is_some() || rng.chance(0.5) {
                tail = Some((rng.chance(0.5), deep, below.map(|w| w.kind)));
            }
        }
        let mut blocks = blocks(wants, depth, stairs, inner, rng)?;
        // The stable and its gateway at an end.
        if let Some(i) = blocks.iter().position(|b| matches!(b, Block::Stack(s) if s[0].kind == Use::Stable)) {
            let stable = blocks.remove(i);
            let gate = blocks.iter().position(|b| matches!(b, Block::Stack(s) if s[0].kind == Use::Gateway)).map(|i| blocks.remove(i));
            if rng.chance(0.5) {
                gate.into_iter().for_each(|g| blocks.insert(0, g));
                blocks.insert(0, stable);
            } else {
                blocks.extend(gate);
                blocks.push(stable);
            }
        }
        let long: Vec<(f64, f64, f64)> = blocks.iter().map(|b| match b {
            Block::Stack(rooms) => {
                let least = rooms.iter().map(|w| need(w.kind).width + WALLS).fold(0.0, f64::max);
                let sum = rooms.iter().fold((0.0, 0.0, 0.0), |s, w| (s.0 + w.lo, s.1 + w.ideal, s.2 + w.hi));
                let ideal = (sum.1 / depth).max(least);
                ((sum.0 / depth).max(least).min(ideal), ideal, (sum.2 / depth).max(ideal))
            }
            Block::Aisle(_, rooms) => row_length(rooms, depth - AISLE),
            Block::Double(p, q) => {
                let (a, b) = (row_length(p, (depth - GALLERY) / 2.0), row_length(q, (depth - GALLERY) / 2.0));
                let (lo, hi) = (a.0.max(b.0), a.2.min(b.2));
                (lo, ((a.1 + b.1) / 2.0).clamp(lo.min(hi), hi), hi)
            }
        }).collect();
        if long.iter().any(|l| l.0 > l.2) {
            return None;
        }
        let mut long = long;
        if let Some(k) = inner {
            // Its room is as wide as the well, and more.
            let i = blocks.iter().position(|b| matches!(b, Block::Stack(s) if s.len() == 1 && s[0].kind == k))?;
            let least = wide + if total > wide + 4.0 { 1.2 } else { 0.0 };
            long[i] = (long[i].0.max(least), long[i].1.max(least), long[i].2.max(least + 0.5));
        }
        let widths = share(if stairs { total - wide } else { total }, &long)?;
        let place = if stairs { rng.int(0, blocks.len() as u32) as usize } else { usize::MAX };
        let (lo, hi) = (frame.lo.y, frame.hi.y);
        let mut t = frame.lo.x;
        let mut ground = vec![];
        let mut steps = None;
        let well = |t: f64, wide: f64, kinds: (Use, Option<Use>)| {
            let mut rows = vec![];
            let (mut low, mut high) = (lo, hi);
            if let Some((top, deep, _)) = tail {
                let cut = if top { hi - deep } else { lo + deep };
                (low, high) = if top { (lo, cut) } else { (cut, hi) };
                if let Some(k) = kinds.1 {
                    rows.push(if top { Row { from: cut, to: hi, part: Part::Room, rooms: vec![(k, t + wide)] } } else { Row { from: lo, to: cut, part: Part::Room, rooms: vec![(k, t + wide)] } });
                }
            }
            let (from, to) = if kinds.1.is_some() { (low, high) } else { (lo, hi) };
            rows.push(Row { from, to, part: Part::Stairs, rooms: vec![(kinds.0, t + wide)] });
            (Run { from: t, to: t + wide, rows }, low, high)
        };
        for i in 0..=blocks.len() {
            if i == place {
                let (run, low, high) = well(t, wide, (Use::Passage, tail.and_then(|t| t.2)));
                ground.push(run);
                steps = Some(Steps { from: t, to: t + wide, low, high, across, far: rng.chance(0.5), up: rng.chance(0.5), slide: if rng.chance(0.6) { f64::from(rng.int(0, 1)) } else { rng.float() } });
                t += wide;
            }
            let Some(block) = blocks.get(i) else { break };
            let end = t + widths[i];
            if inner.is_some_and(|k| matches!(block, Block::Stack(s) if s.len() == 1 && s[0].kind == k)) {
                let from = if end - wide - t < 0.4 || rng.chance(0.5) { t } else { end - wide };
                steps = Some(Steps { from, to: from + wide, low: lo, high: hi, across, far: rng.chance(0.5), up: rng.chance(0.5), slide: f64::from(rng.int(0, 1)) });
            }
            ground.push(match block {
                Block::Stack(rooms) => Run { from: t, to: end, rows: stack(rooms, lo, hi)?.into_iter().map(|(k, a, b)| Row { from: a, to: b, part: Part::Room, rooms: vec![(k, end)] }).collect() },
                Block::Double(p, q) => {
                    let deep = (depth - GALLERY) / 2.0;
                    let row = |from: f64, to: f64, part, rooms| Row { from, to, part, rooms };
                    Run { from: t, to: end, rows: vec![row(lo, lo + deep, Part::Room, line(p, deep, t, widths[i])?), row(lo + deep, hi - deep, Part::Gallery, vec![(Use::Passage, end)]), row(hi - deep, hi, Part::Room, line(q, deep, t, widths[i])?)] }
                }
                Block::Aisle(top, rooms) => {
                    let rooms = line(rooms, depth - AISLE, t, widths[i])?;
                    let (a, b) = if *top { ((hi - AISLE, hi), (lo, hi - AISLE)) } else { ((lo, lo + AISLE), (lo + AISLE, hi)) };
                    Run { from: t, to: end, rows: vec![Row { from: a.0, to: a.1, part: Part::Gallery, rooms: vec![(Use::Passage, end)] }, Row { from: b.0, to: b.1, part: Part::Room, rooms }] }
                }
            });
            t = end;
        }
        if let Some(run) = ground.last_mut() {
            run.to = frame.hi.x;
        }
        // Above: the same well, and on either side of it chambers along a gallery.
        let mut floors = vec![ground];
        let below: Vec<f64> = floors[0].iter().map(|r| r.to).collect();
        for s in 1..order.storeys {
            let side = if depth >= 7.4 && rng.chance(0.65) { None } else { Some(rng.chance(0.5)) };
            let mut asked: Vec<Want> = if s == 1 { order.first.iter().filter(|w| tail.is_none() || w.kind != Use::Privy).map(wider).collect() } else { vec![] };
            let mut runs = vec![];
            let mut sides = vec![(frame.lo.x, frame.hi.x)];
            // Slivers beside the well join the landing.
            if let Some(st) = &mut steps {
                if s == 1 && inner.is_some() {
                    if st.from - frame.lo.x < 1.6 { st.from = frame.lo.x }
                    if frame.hi.x - st.to < 1.6 { st.to = frame.hi.x }
                }
            }
            if let Some(st) = steps {
                runs.push(well(st.from, st.to - st.from, (Use::Landing, tail.map(|t| if s == 1 { Use::Privy } else if t.2 == Some(Use::Privy) { Use::Privy } else { Use::Closet }))).0);
                sides = vec![(frame.lo.x, st.from), (st.to, frame.hi.x)];
            }
            sides.retain(|s| s.1 - s.0 > 0.05);
            sides.sort_by(|a, b| (b.1 - b.0).total_cmp(&(a.1 - a.0)));
            for (a, b) in sides {
                runs.push(lodging(frame, a, b, side, order.home, order.fill, &mut asked, &below, rng)?);
            }
            if asked.iter().any(|w| matches!(w.kind, Use::Privy | Use::Host | Use::Dormitory)) {
                return None;
            }
            floors.push(runs);
        }
        if order.attic {
            let mut runs = vec![];
            let mut sides = vec![(frame.lo.x, frame.hi.x)];
            if let Some(st) = steps {
                runs.push(Run { from: st.from, to: st.to, rows: vec![Row { from: lo, to: hi, part: Part::Stairs, rooms: vec![(Use::Landing, st.to)] }] });
                sides = vec![(frame.lo.x, st.from), (st.to, frame.hi.x)];
            }
            sides.retain(|s| s.1 - s.0 > 0.05);
            // The servants sleep beside the stairs, on the smaller side that holds a bed; the rest keeps what nobody throws away.
            let bed = (0..sides.len()).filter(|&i| steps.is_some() && (sides[i].1 - sides[i].0) * depth > 9.0).min_by(|&i, &j| (sides[i].1 - sides[i].0).total_cmp(&(sides[j].1 - sides[j].0)));
            for (i, &(a, b)) in sides.iter().enumerate() {
                let room = |k: Use, from: f64, to: f64, end: f64| Row { from, to, part: Part::Room, rooms: vec![(k, end)] };
                let area = (b - a) * depth;
                if bed != Some(i) || area <= 26.0 && sides.len() > 1 {
                    runs.push(Run { from: a, to: b, rows: vec![room(if bed == Some(i) { order.bed } else { Use::Lumber }, lo, hi, b)] });
                    continue;
                }
                // Too large for a bedroom: the servants take the half beside the stairs.
                let near = (b - a).min(34.0 / depth).max(2.6);
                let near = if b - a - near < 1.8 { b - a } else { near };
                let after = steps.is_some_and(|s| s.from >= b - 0.05);
                let (p, q) = if after { (b - near, b) } else { (a, a + near) };
                let m = lo + depth * rng.range(0.44, 0.52);
                let (k, l) = if rng.chance(0.5) { (order.bed, Use::Lumber) } else { (Use::Lumber, order.bed) };
                runs.push(Run { from: p, to: q, rows: vec![room(k, lo, m, q), room(l, m, hi, q)] });
                if near < b - a {
                    let (p, q) = if after { (a, b - near) } else { (a + near, b) };
                    runs.push(Run { from: p, to: q, rows: vec![room(Use::Lumber, lo, hi, q)] });
                }
            }
            floors.push(runs);
        }
        Some(Self { skew, turned: false, steps, floors })
    }

    fn slab(&self, frame: &Frame, ring: &[Point], from: f64, to: f64) -> Vec<Point> {
        let (a, b) = frame.across(from, self.skew);
        let (c, d) = frame.across(to, self.skew);
        let low = if from > frame.lo.x + 0.01 { clip(ring, b, a) } else { ring.to_vec() };
        if to < frame.hi.x - 0.01 { clip(&low, c, d) } else { low }
    }
    fn band(&self, frame: &Frame, ring: &[Point], from: f64, to: f64) -> Vec<Point> {
        let (a, b) = frame.along(from, self.skew);
        let (c, d) = frame.along(to, self.skew);
        let low = if from > frame.lo.y + 0.01 { clip(ring, a, b) } else { ring.to_vec() };
        if to < frame.hi.y - 0.01 { clip(&low, d, c) } else { low }
    }

    /// Cells of a storey; the attic is the last one.
    pub fn cells(&self, frame: &Frame, ring: &[Point], storey: usize) -> Vec<Cell> {
        let mut cells = vec![];
        for (i, run) in self.floors[storey].iter().enumerate() {
            let slab = self.slab(frame, ring, run.from, run.to);
            for (j, row) in run.rows.iter().enumerate() {
                let band = self.band(frame, &slab, row.from, row.to);
                let mut from = run.from;
                for (k, &(kind, to)) in row.rooms.iter().enumerate() {
                    let to = if k + 1 == row.rooms.len() { run.to } else { to };
                    let ring = tidy(&self.slab(frame, &band, from, to));
                    if ring.len() > 2 && signed_area(&ring) > 0.05 {
                        cells.push(Cell { ring, part: row.part, kind, seat: [i, j, k] });
                    }
                    from = to;
                }
            }
        }
        cells
    }
    /// Takes one room out and gives its floor to a neighbour, one of `MERGES` ways; `false` when there is none that way.
    pub fn merge(&mut self, storey: usize, [i, j, k]: [usize; 3], way: usize) -> bool {
        let runs = &mut self.floors[storey];
        let plain = |r: &Run| r.rows.iter().all(|row| row.part == Part::Room);
        let rows = &runs[i].rows;
        if rows[j].part != Part::Room {
            return false;
        }
        let (long, alone) = (rows[j].rooms.len(), rows.len() == 1);
        match way {
            0 if long > 1 => _ = runs[i].rows[j].rooms.remove(k),
            1 if long > 1 && k > 0 => {
                let to = runs[i].rows[j].rooms.remove(k).1;
                runs[i].rows[j].rooms[k - 1].1 = to;
            }
            2 | 3 if long == 1 && !alone => {
                let gone = rows[j].clone();
                let Some(n) = (0..rows.len()).find(|&n| rows[n].part == Part::Room && if way == 2 { (rows[n].to - gone.from).abs() < 0.01 } else { (rows[n].from - gone.to).abs() < 0.01 }) else { return false };
                if way == 2 { runs[i].rows[n].to = gone.to } else { runs[i].rows[n].from = gone.from }
                runs[i].rows.remove(j);
            }
            4 | 5 if long == 1 && alone => {
                let (from, to) = (runs[i].from, runs[i].to);
                let Some(n) = (0..runs.len()).find(|&n| n != i && plain(&runs[n]) && if way == 4 { (runs[n].to - from).abs() < 0.01 } else { (runs[n].from - to).abs() < 0.01 }) else { return false };
                if way == 4 { runs[n].to = to } else { runs[n].from = from }
                runs.remove(i);
            }
            _ => return false,
        }
        true
    }
    pub fn storeys(&self) -> usize {
        self.floors.len()
    }

    /// The stairs as placed: the same box on every storey.
    pub fn flight(&self, frame: &Frame) -> Option<Flight> {
        let s = self.steps?;
        let (a, b) = (s.from, s.to);
        let inside = |v: f64, end: f64| if (v - end).abs() < 0.01 { OUTER_WALL } else { PARTITION / 2.0 };
        let (lo, hi) = (s.low + inside(s.low, frame.lo.y), s.high - inside(s.high, frame.hi.y));
        let wall = |edge: bool| if edge { OUTER_WALL } else { PARTITION / 2.0 };
        let (p, q) = (a + wall(a < frame.lo.x + 0.01), b - wall(b > frame.hi.x - 0.01));
        // (start, length) along the climb, (start) across it.
        let room = if s.across { hi - lo } else { q - p } - 2.0 * CLEAR;
        let long = room.min(STAIR_L[1]);
        if long < STAIR_L[0] - 0.05 {
            return None;
        }
        let from = CLEAR + (room - long) * s.slide;
        let (u, v) = (frame.u, frame.v);
        let (corner, w, h, climb) = if s.across {
            (frame.point(if s.far { q - STAIR_W } else { p }, lo + from), STAIR_W, long, v)
        } else {
            (frame.point(p + from, if s.far { hi - STAIR_W } else { lo }), long, STAIR_W, u)
        };
        let outline = quad(corner, u, v, w, h);
        let middle = step(step(corner, u, w / 2.0), v, h / 2.0);
        let (low, high) = (step(middle, climb, -long / 2.0 - CLEAR / 2.0), step(middle, climb, long / 2.0 + CLEAR / 2.0));
        Some(if s.up { Flight { outline, foot: low, head: high } } else { Flight { outline, foot: high, head: low } })
    }
}

/// The ways of `Layout::merge`.
pub const MERGES: usize = 6;

/// Rooms of a stack across the depth: (use, from, to), each at least as deep as it needs.
fn stack(rooms: &[Want], lo: f64, hi: f64) -> Option<Vec<(Use, f64, f64)>> {
    let parts: Vec<(f64, f64, f64)> = rooms.iter().map(|w| {
        let least = need(w.kind).width + WALLS;
        let ideal = w.ideal.max(least);
        (least, ideal, w.hi.max(ideal) * 10.0)
    }).collect();
    let sum: f64 = parts.iter().map(|p| p.1).sum();
    let depths = share(hi - lo, &parts.iter().map(|p| { let x = p.1 * (hi - lo) / sum; (p.0, x.max(p.0), x.max(p.0) * 4.0) }).collect::<Vec<_>>())?;
    let mut t = lo;
    Some(rooms.iter().zip(depths).enumerate().map(|(i, (w, d))| {
        let from = t;
        t = if i + 1 == rooms.len() { hi } else { t + d };
        (w.kind, from, t)
    }).collect())
}

/// Rooms wide enough for the whole depth stand alone; small ones share a stretch of the body; lodgings may line a passage.
fn blocks(wants: Vec<Want>, depth: f64, stairs: bool, inner: Option<Use>, rng: &mut Rng) -> Option<Vec<Block>> {
    let mut out = vec![];
    let lodging = |k: Use| matches!(k, Use::Chamber | Use::Host | Use::Parlour | Use::Store);
    let (mut row, mut rest): (Vec<Want>, Vec<Want>) = (vec![], vec![]);
    let double = depth >= 8.4 && wants.iter().filter(|w| lodging(w.kind)).count() > 3 && rng.chance(0.85);
    let line = double || depth - AISLE >= 2.7 && wants.iter().filter(|w| w.kind == Use::Chamber).count() > 1 && rng.chance(if stairs { 0.8 } else { 0.6 });
    for w in wants {
        let l = w.ideal / if double { (depth - GALLERY) / 2.0 } else { (depth - AISLE).max(1.0) };
        if line && lodging(w.kind) && l > 1.7 && (w.kind == Use::Chamber || rng.chance(if double { 0.7 } else { 0.4 })) { row.push(w) } else { rest.push(w) }
    }
    let mut group: Vec<Want> = vec![];
    for w in rest {
        let alone = w.ideal / depth;
        let slim = depth / alone;
        if matches!(w.kind, Use::Stable | Use::Gateway) || inner == Some(w.kind) || w.kind == Use::Hall && (depth < 9.0 && (w.ideal > 19.0 || inner == Some(Use::Hall)) || rng.chance(0.7)) || slim < 2.0 || slim < 2.5 && rng.chance(0.3) {
            out.push(Block::Stack(vec![w]));
            continue;
        }
        group.push(w);
        let least: f64 = group.iter().map(|w| need(w.kind).width + WALLS).sum();
        if least > depth {
            // One too many for this depth.
            let last = group.pop().unwrap();
            if group.is_empty() {
                return None;
            }
            out.push(Block::Stack(std::mem::replace(&mut group, vec![last])));
        } else if group.len() > 1 && group.iter().map(|w| w.ideal).sum::<f64>() / depth >= rng.range(2.2, 3.6) || group.len() == 3 {
            out.push(Block::Stack(std::mem::take(&mut group)));
        }
    }
    if !group.is_empty() {
        out.push(Block::Stack(group));
    }
    if double && row.len() > 3 {
        // Two rows of about the same length.
        let (mut p, mut q, mut a, mut b) = (vec![], vec![], 0.0, 0.0);
        row.sort_by(|a, b| b.ideal.total_cmp(&a.ideal));
        for w in row {
            if a <= b { a += w.ideal; p.push(w) } else { b += w.ideal; q.push(w) }
        }
        for r in [&mut p, &mut q] {
            for i in (1..r.len()).rev() {
                r.swap(i, rng.int(0, i as u32) as usize);
            }
        }
        out.push(Block::Double(p, q));
    } else if !row.is_empty() {
        out.push(Block::Aisle(rng.chance(0.5), row));
    }
    for i in (1..out.len()).rev() {
        out.swap(i, rng.int(0, i as u32) as usize);
    }
    Some(out)
}

/// The rooms of an upper storey on one side of the stairs. `side`: the gallery along the high or the low wall, or in the middle.
fn lodging(frame: &Frame, a: f64, b: f64, side: Option<bool>, home: bool, fill: f64, asked: &mut Vec<Want>, below: &[f64], rng: &mut Rng) -> Option<Run> {
    let (lo, hi, long) = (frame.lo.y, frame.hi.y, b - a);
    let depth = hi - lo;
    // Beside the landing itself: one room, or two or three across the depth.
    let near = long < 5.6 && (long < 3.4 || rng.chance(0.6));
    if near {
        let mut rooms: Vec<Want> = vec![];
        let area = long * depth;
        while let Some(i) = asked.iter().position(|w| w.kind != Use::Dormitory && need(w.kind).width + WALLS <= long) {
            if rooms.len() > 1 || area < 12.0 && !rooms.is_empty() {
                break;
            }
            rooms.push(asked.remove(i));
        }
        let taken: f64 = rooms.iter().map(|w| w.ideal).sum();
        let spare = area - taken;
        if spare > 8.0 && long > 2.4 {
            let n = (spare * fill / if home { 21.0 } else { 15.0 }).round().clamp(1.0, (3 - rooms.len().min(2)) as f64) as usize;
            (0..n).for_each(|_| rooms.push(chamber(home, rng)));
        } else if rooms.is_empty() {
            rooms.push(small(Use::Closet));
        }
        for i in (1..rooms.len()).rev() {
            rooms.swap(i, rng.int(0, i as u32) as usize);
        }
        return Some(Run { from: a, to: b, rows: stack(&rooms, lo, hi)?.into_iter().map(|(k, p, q)| Row { from: p, to: q, part: Part::Room, rooms: vec![(k, b)] }).collect() });
    }
    let bands = match side {
        Some(false) => vec![(lo, lo + AISLE, true), (lo + AISLE, hi, false)],
        Some(true) => vec![(lo, hi - AISLE, false), (hi - AISLE, hi, true)],
        None => {
            let m = (lo + hi) / 2.0;
            vec![(lo, m - GALLERY / 2.0, false), (m - GALLERY / 2.0, m + GALLERY / 2.0, true), (m + GALLERY / 2.0, hi, false)]
        }
    };
    let mut rows = vec![];
    for (p, q, gallery) in bands {
        if gallery {
            rows.push(Row { from: p, to: q, part: Part::Gallery, rooms: vec![(Use::Gallery, b)] });
            continue;
        }
        let deep = q - p;
        let mut rooms: Vec<Want> = vec![];
        let mut left = long;
        // Small rooms first, one or two to a row, then lodgings.
        for _ in 0..2 {
            if let Some(i) = asked.iter().position(|w| length(w, deep).1 < left - 2.4 && w.ideal / deep < left * 0.6) {
                let w = asked.remove(i);
                left -= length(&w, deep).1;
                rooms.push(w);
            }
        }
        let n = (left * deep * fill / if home { rng.range(17.0, 23.0) } else { rng.range(13.0, 16.5) }).round().max(1.0) as usize;
        (0..n).for_each(|_| rooms.push(chamber(home, rng)));
        for i in (1..rooms.len()).rev() {
            rooms.swap(i, rng.int(0, i as u32) as usize);
        }
        let ends = share(long, &rooms.iter().map(|w| { let l = length(w, deep); (l.0, l.1, l.2 * 1.25) }).collect::<Vec<_>>())?;
        let mut t = a;
        let n = rooms.len();
        let mut line = vec![];
        for (k, (w, l)) in rooms.iter().zip(ends).enumerate() {
            let mut end = if k + 1 == n { b } else { t + l };
            // A partition stands on the one below when it is near.
            if k + 1 < n && !matches!(w.kind, Use::Privy | Use::Closet) {
                if let Some(&c) = below.iter().find(|c| (**c - end).abs() < 0.7 && **c - t > need(w.kind).width + WALLS) {
                    end = c;
                }
            }
            line.push((w.kind, end));
            t = end;
        }
        rows.push(Row { from: p, to: q, part: Part::Room, rooms: line });
    }
    Some(Run { from: a, to: b, rows })
}
