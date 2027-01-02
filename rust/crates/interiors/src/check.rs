//! An independent reading of a finished plan: sizes, programme, and a walk of someone 0.6 m wide from the front door.
//! It shares nothing with the choices of the solver, so a fault here is a fault of the plan.
use crate::geometry::{Point, at, centre, contains, dist, dot, edges, min_width, overlap, signed_area, to_segment};
use crate::programme::need;
use crate::recipes::Recipe;
use crate::{OUTER_WALL, PARTITION, Plan, Storey, Use};
use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case", tag = "fault")]
pub enum Fault {
    /// The programme lacks this room.
    Missing { kind: Use },
    NoStairs,
    NoFrontDoor,
    /// Rooms do not add up to the building.
    Cover { storey: usize },
    TooSmall { storey: usize, room: usize },
    TooNarrow { storey: usize, room: usize },
    /// Nobody can walk there from the front door.
    Unreached { storey: usize, room: usize },
    /// The stairs or the kitchen are only reached through the yard.
    Outdoors { room: usize },
    /// As large as the room that should lead.
    Rival { room: usize },
    /// Doors of a store, a privy or a bedroom lead on to another room.
    StorePassage { storey: usize, room: usize },
    /// The box of the stairs moves, or meets a wall, between two storeys.
    StairsOff { storey: usize },
    /// A door or a window opens on a neighbour.
    Blind { storey: usize },
}

/// Faults of the lists alone; `walk` adds what only a walk tells.
pub fn sizes(plan: &Plan, recipe: &Recipe, floors: &[f64], tight: f64) -> Vec<Fault> {
    let mut out = vec![];
    let ground = &plan.storeys[0];
    for kind in recipe.ground.iter().filter(|a| a.must && (tight == 1.0 || a.kind == recipe.lead)).map(|a| a.kind) {
        if !ground.rooms.iter().any(|r| r.kind == kind) {
            out.push(Fault::Missing { kind });
        }
    }
    // A front door in a small wing leaves the leading room no choice: the last rounds let another be a little larger.
    let ratio = if tight < 1.0 { recipe.ratio.max(1.1) } else { recipe.ratio };
    let lead = ground.rooms.iter().filter(|r| r.kind == recipe.lead).map(|r| r.area).fold(0.0, f64::max);
    let home = ground.rooms.iter().find(|r| r.kind == recipe.lead).map(|r| r.body);
    for (room, r) in ground.rooms.iter().enumerate() {
        // A barn in the yard may be as large as it likes.
        if r.kind == Use::Store && Some(r.body) != home {
            continue;
        }
        if r.kind != recipe.lead && !matches!(r.kind, Use::Stable | Use::Gateway | Use::Brewhouse | Use::Passage) && r.area > lead * ratio {
            out.push(Fault::Rival { room });
        }
    }
    if plan.storeys.len() > 1 && ground.stairs.is_empty() {
        out.push(Fault::NoStairs);
    }
    if !ground.doors.iter().any(|d| d.front && matches!(ground.rooms[d.rooms.0].kind, Use::Hall | Use::Passage | Use::Shop | Use::Workshop)) {
        out.push(Fault::NoFrontDoor);
    }
    for (s, storey) in plan.storeys.iter().enumerate() {
        let sum: f64 = storey.rooms.iter().map(|r| signed_area(&r.outline).abs()).sum();
        if (sum - floors[s]).abs() > 0.01 * floors[s] + 0.3 {
            out.push(Fault::Cover { storey: s });
        }
        for (i, r) in storey.rooms.iter().enumerate() {
            let need = need(r.kind);
            if r.area < need.area * tight {
                out.push(Fault::TooSmall { storey: s, room: i });
            } else if min_width(&r.outline) - 0.4 < need.width * tight.sqrt() {
                out.push(Fault::TooNarrow { storey: s, room: i });
            }
            let to: Vec<usize> = storey.doors.iter().filter_map(|d| match d.rooms {
                (a, Some(b)) if a == i => Some(b),
                (a, Some(b)) if b == i => Some(a),
                _ => None,
            }).collect();
            if matches!(r.kind, Use::Store | Use::Privy | Use::Closet | Use::Chamber | Use::Host | Use::Dormitory | Use::Tack) && to.len() > 1 {
                out.push(Fault::StorePassage { storey: s, room: i });
            }
        }
        for flight in &storey.stairs {
            // A ladder to the attic starts where the stairs end.
            let meets = |s: usize| plan.storeys.get(s).is_some_and(|o| o.stairs.iter().any(|f| f.outline == flight.outline));
            let same = s == 0 || meets(s - 1) || meets(s + 1);
            let whole = storey.rooms.iter().any(|r| flight.outline.iter().chain([&flight.foot, &flight.head]).all(|&p| contains(&r.outline, p)));
            if !same || !whole {
                out.push(Fault::StairsOff { storey: s });
            }
        }
    }
    out
}

/// Rooms of the house one cannot walk to from the front door without going out.
pub fn outdoors(ground: &Storey) -> Vec<Fault> {
    let mut seen: Vec<usize> = ground.doors.iter().filter(|d| d.front).map(|d| d.rooms.0).collect();
    let mut k = 0;
    while k < seen.len() {
        for d in &ground.doors {
            if let (a, Some(b)) = d.rooms {
                for (from, to) in [(a, b), (b, a)] {
                    if from == seen[k] && !seen.contains(&to) {
                        seen.push(to);
                    }
                }
            }
        }
        k += 1;
    }
    let stairs = |i: usize| ground.stairs.iter().any(|f| contains(&ground.rooms[i].outline, f.foot));
    // A range across the gateway has stairs of its own, off the yard: the main ones are under the same roof as the hall.
    let climbs = ground.stairs.is_empty() || seen.iter().any(|&i| stairs(i));
    ground.rooms.iter().enumerate().filter(|(i, r)| !seen.contains(i) && (matches!(r.kind, Use::Hall | Use::Kitchen) || r.kind == Use::Passage && !climbs && stairs(*i))).map(|(room, _)| Fault::Outdoors { room }).collect()
}

const STEP: f64 = 0.15;
const REACH: i32 = 2;

struct Ground {
    x: f64,
    y: f64,
    w: usize,
    h: usize,
    /// Room of each point, `u16::MAX` outside or in a wall, a hearth or the stairs.
    room: Vec<u16>,
    free: Vec<bool>,
    seen: Vec<bool>,
}

impl Ground {
    fn of(storey: &Storey, outer: f64, partition: f64) -> Self {
        let all = storey.rooms.iter().flat_map(|r| &r.outline);
        let (x0, y0, x1, y1) = all.fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |(a, b, c, d), p| (a.min(p.x), b.min(p.y), c.max(p.x), d.max(p.y)));
        let (w, h) = (((x1 - x0) / STEP) as usize + 3, ((y1 - y0) / STEP) as usize + 3);
        let mut g = Self { x: x0 - STEP, y: y0 - STEP, w, h, room: vec![u16::MAX; w * h], free: vec![], seen: vec![false; w * h] };
        // A wall is an outer wall where no other room stands behind it.
        let walls: Vec<Vec<(Point, Point, f64)>> = storey.rooms.iter().enumerate().map(|(i, r)| edges(&r.outline).flat_map(|(p, q)| {
            let n = (dist(p, q) / 0.4).ceil().max(1.0) as usize;
            let d = crate::geometry::dir(p, q);
            (0..n).map(move |k| {
                let (a, b) = (crate::geometry::lerp(p, q, k as f64 / n as f64), crate::geometry::lerp(p, q, (k + 1) as f64 / n as f64));
                let m = crate::geometry::lerp(a, b, 0.5);
                let behind = at(m.x + d.y * 0.32, m.y - d.x * 0.32);
                let shared = storey.rooms.iter().enumerate().any(|(j, o)| j != i && contains(&o.outline, behind));
                (a, b, if shared { partition / 2.0 } else { outer })
            })
        }).collect()).collect();
        for (i, r) in storey.rooms.iter().enumerate() {
            let (a, b, c, d) = r.outline.iter().fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |(a, b, c, d), p| (a.min(p.x), b.min(p.y), c.max(p.x), d.max(p.y)));
            for j in ((b - g.y) / STEP) as usize..(((d - g.y) / STEP) as usize + 2).min(h) {
                for k in ((a - g.x) / STEP) as usize..(((c - g.x) / STEP) as usize + 2).min(w) {
                    let p = at(g.x + k as f64 * STEP, g.y + j as f64 * STEP);
                    if !contains(&r.outline, p) {
                        continue;
                    }
                    let solid = storey.hearths.iter().any(|h| contains(&h.outline, p)) || storey.stairs.iter().any(|s| contains(&s.outline, p));
                    let near = (outer + 0.4).max(0.8);
                    let wall = walls[i].iter().any(|&(a, b, t)| (p.x - a.x).abs() < near && (p.y - a.y).abs() < near && to_segment(p, a, b) < t)
                        && !storey.doors.iter().any(|o| {
                            let v = at(p.x - o.at.x, p.y - o.at.y);
                            let depth = if o.rooms.1.is_none() { outer.max(0.5) } else { 0.5 };
                            (o.rooms.0 == i || o.rooms.1 == Some(i)) && dot(v, o.along).abs() <= o.width / 2.0 && dot(v, at(-o.along.y, o.along.x)).abs() < depth
                        });
                    if !solid && !wall {
                        g.room[j * w + k] = i as u16;
                    }
                }
            }
        }
        // Room for a body: nothing solid nearer than 0.3 m.
        g.free = (0..w * h).map(|c| {
            let (x, y) = ((c % w) as i32, (c / w) as i32);
            g.room[c] != u16::MAX && [(REACH, 0), (-REACH, 0), (0, REACH), (0, -REACH), (1, 1), (-1, 1), (1, -1), (-1, -1)].iter().all(|&(a, b)| g.solid(x + a, y + b, storey))
        }).collect();
        g
    }
    /// Free, or outside the building in line with a door.
    fn solid(&self, x: i32, y: i32, storey: &Storey) -> bool {
        if x >= 0 && y >= 0 && (x as usize) < self.w && (y as usize) < self.h && self.room[y as usize * self.w + x as usize] != u16::MAX {
            return true;
        }
        let p = at(self.x + f64::from(x) * STEP, self.y + f64::from(y) * STEP);
        storey.doors.iter().any(|o| {
            let v = at(p.x - o.at.x, p.y - o.at.y);
            dot(v, o.along).abs() <= o.width / 2.0 + 0.01 && dot(v, at(-o.along.y, o.along.x)).abs() < 0.6
        })
    }
    fn walk(&mut self, from: Point, near: f64) {
        let (w, h) = (self.w, self.h);
        let mut stack: Vec<usize> = (0..w * h).filter(|&c| self.free[c] && !self.seen[c] && dist(from, at(self.x + (c % w) as f64 * STEP, self.y + (c / w) as f64 * STEP)) <= near).collect();
        for &c in &stack {
            self.seen[c] = true;
        }
        while let Some(c) = stack.pop() {
            for n in [c.wrapping_sub(1), c + 1, c.wrapping_sub(w), c + w] {
                if n < w * h && self.free[n] && !self.seen[n] {
                    self.seen[n] = true;
                    stack.push(n);
                }
            }
        }
    }
    fn stands(&self, p: Point) -> bool {
        (0..self.w * self.h).any(|c| self.seen[c] && dist(p, at(self.x + (c % self.w) as f64 * STEP, self.y + (c / self.w) as f64 * STEP)) < 0.3)
    }
}

pub fn walk(plan: &Plan) -> Vec<Fault> {
    walk_floors(&plan.storeys, &[])
}

/// The city generator uses the original constants. The standalone
/// workshop can additionally supply the actual edited wall thicknesses.
pub(crate) fn walk_floors(storeys: &[Storey], thickness: &[(f64, f64)]) -> Vec<Fault> {
    let mut out = vec![];
    let mut below: Vec<Point> = vec![];
    for (s, storey) in storeys.iter().enumerate() {
        let (outer, partition) = thickness.get(s).copied().unwrap_or((OUTER_WALL, PARTITION));
        let mut ground = Ground::of(storey, outer, partition);
        if s == 0 {
            // The yard joins the outer doors.
            for d in storey.doors.iter().filter(|d| d.rooms.1.is_none()) {
                ground.walk(d.at, 0.5);
            }
        } else {
            for &head in &below {
                ground.walk(head, 0.3);
            }
        }
        for i in 0..storey.rooms.len() {
            let (mut all, mut seen) = (0, 0);
            for c in 0..ground.room.len() {
                if ground.room[c] == i as u16 && ground.free[c] {
                    all += 1;
                    seen += usize::from(ground.seen[c]);
                }
            }
            if all == 0 || seen * 10 < all * 8 {
                out.push(Fault::Unreached { storey: s, room: i });
            }
        }
        let above = storeys.get(s + 1).map_or(&[][..], |n| &n.stairs);
        below = storey.stairs.iter().filter(|f| above.iter().any(|a| a.outline == f.outline) && ground.stands(f.foot)).map(|f| f.head).collect();
    }
    out
}

/// Openings that look into another building.
pub fn blind(plan: &Plan, shut: impl Fn(usize, Point) -> bool) -> Vec<Fault> {
    plan.storeys.iter().enumerate().filter(|(s, storey)| {
        let faces = |p: Point, d: Point, room: usize| {
            let c = centre(&storey.rooms[room].outline);
            let n = at(d.y, -d.x);
            let out = if dot(n, at(p.x - c.x, p.y - c.y)) > 0.0 { n } else { at(-n.x, -n.y) };
            shut(*s, at(p.x + out.x * 0.5, p.y + out.y * 0.5))
        };
        storey.windows.iter().any(|w| faces(w.at, w.along, w.room)) || storey.doors.iter().any(|d| d.rooms.1.is_none() && !d.front && faces(d.at, d.along, d.rooms.0))
            || storey.hearths.iter().any(|h| storey.stairs.iter().any(|s| overlap(&h.outline, &s.outline, 0.0)))
    }).map(|(storey, _)| Fault::Blind { storey }).collect()
}
