//! Many draws of the same building, the best one kept.
use crate::check::{self, Fault};
use crate::cut::{self, Cell, Flight, Frame, Layout, Order};
use crate::doors::{self, Border, Fixed, Space};
use crate::geometry::{centre, Point, contains, dist, min_width, signed_area, tidy, within};
use crate::programme::{self, BodyRole, House, Place, Want, fit, need};
use crate::recipes::{self, Recipe};
use crate::typed::Facade;
use crate::{halls, plain};
use crate::{Card, Hearth, Plan, Room, Skew, Stair, Storey, Use};
use magna_urbis_random::Rng;

const DRAWS: usize = 300;
const TRIALS: usize = 700;
const PATIENCE: usize = 150;
const POOL: usize = 10;
/// Floor on the ground (m²) from which a building is drawn without a search, which would last for seconds; an
/// inn or a mansion has a longer list of rooms, and is worth the wait.
const VAST: f64 = 250.0;
const VAST_INN: f64 = 700.0;
/// How many of the best plans are worth mending.
const MENDED: usize = 2;

/// One set of choices: the rooms asked of each body, and how it is cut for them.
#[derive(Clone)]
struct Draft {
    ground: Vec<Vec<Want>>,
    first: Vec<Vec<Want>>,
    layouts: Vec<Layout>,
}

struct Building<'a> {
    recipe: &'static Recipe,
    /// The street wall the town draws, when it is known: its door, its openings and its stacks are given.
    facade: Option<&'a Facade>,
    /// Every opening of its walls, when the page tells them.
    outside: Option<&'a crate::outside::Outside>,
    given: Vec<crate::outside::Given>,
    /// Storeys with rooms, the attic left out.
    storeys: usize,
    main: usize,
    /// Bodies joined to the main one.
    near: Vec<bool>,
    bodies: Vec<Vec<Point>>,
    /// Their places on the card: a body too small for a room is left out.
    own: Vec<usize>,
    /// Each body on its long axis, and on its short one when it is nearly square.
    frames: Vec<[Frame; 2]>,
    floors: Vec<u32>,
    roles: Vec<BodyRole>,
    /// This body has stairs of its own.
    stairs: Vec<bool>,
    neighbours: Vec<Vec<Point>>,
    front: Option<(Point, Point, f64)>,
    yard: Point,
}

impl<'a> Building<'a> {
    fn of(card: &'a Card, recipe: &'static Recipe, facade: Option<&'a Facade>) -> Self {
        let kept: Vec<(Vec<Point>, u32, usize)> = card.bodies.iter().enumerate().map(|(i, b)| (tidy(&b.outline), b.floors, i)).filter(|(r, ..)| r.len() > 2 && signed_area(r) > if r.len() > 7 { 10.0 } else { 6.0 }).collect();
        let bodies: Vec<Vec<Point>> = kept.iter().map(|b| b.0.clone()).collect();
        let own = kept.iter().map(|b| b.2).collect();
        let floors: Vec<u32> = kept.iter().map(|b| b.1.clamp(1, 3)).collect();
        let shut = |p: Point| card.neighbours.iter().any(|n| contains(n, p));
        let given = card.outside.as_ref().map_or(vec![], |o| o.doors(&bodies));
        let first = given.iter().min_by(|a, b| dist(a.0, card.entrance).total_cmp(&dist(b.0, card.entrance))).copied();
        let front = facade.map(|f| f.door).or(first).or_else(|| doors::front_door(&bodies, card.entrance, |p| !shut(p) && !bodies.iter().any(|b| contains(b, p))));
        let n = bodies.len();
        // Bodies that a door can join.
        let rings: Vec<&[Point]> = bodies.iter().map(Vec::as_slice).collect();
        let mut joined = vec![false; n * n];
        for b in doors::borders(&rings, |_| true) {
            if let Some(j) = b.b.filter(|_| b.length() >= 1.3) {
                (joined[b.a * n + j], joined[j * n + b.a]) = (true, true);
            }
        }
        // An inn whose way in passes its stable has its front door on the front range all the same.
        let inn = card.role.contains("inn") && n > 2;
        let nearest = |p: Point| (0..n).min_by(|&a, &b| edge_distance(&bodies[a], p).total_cmp(&edge_distance(&bodies[b], p)));
        let front = match front {
            Some((p, _, _)) if inn && first.is_none() && nearest(p) == Some(n - 1) => doors::front_door(&bodies[..1], card.entrance, |p| !shut(p) && !bodies.iter().any(|b| contains(b, p))).or(front),
            _ => front,
        };
        let main = front.map_or(0, |(p, _, _)| (0..n).min_by(|&a, &b| edge_distance(&bodies[a], p).total_cmp(&edge_distance(&bodies[b], p))).unwrap_or(0));
        let part = |from: usize, use_: &dyn Fn(usize) -> bool| {
            let mut seen = vec![from];
            let mut k = 0;
            while k < seen.len() {
                for j in 0..n {
                    if joined[seen[k] * n + j] && use_(j) && !seen.contains(&j) {
                        seen.push(j);
                    }
                }
                k += 1;
            }
            seen
        };
        let house = if n > 0 { part(main, &|_| true) } else { vec![] };
        let mut roles: Vec<BodyRole> = (0..n).map(|i| if house.contains(&i) { BodyRole::House } else { BodyRole::Apart }).collect();
        if recipe.apart == Use::Stable {
            roles.iter_mut().filter(|r| **r == BodyRole::Apart).for_each(|r| *r = BodyRole::Stable);
        }
        if card.role.contains("inn") && n > 1 {
            // The town draws the front range first and the stable last (`monuments/utility.rs`).
            if signed_area(&bodies[n - 1]) > 18.0 {
                let i = n - 1;
                let rest: f64 = house.iter().filter(|&&j| j != i).map(|&j| signed_area(&bodies[j])).sum();
                if roles[i] == BodyRole::Apart || rest > 75.0 {
                    roles[i] = BodyRole::Stable;
                }
            }
        }
        let all = bodies.iter().flatten().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)]);
        let yard = crate::geometry::at((all[0] + all[2]) / 2.0, (all[1] + all[3]) / 2.0);
        // One stair in every part of the upper floor that hangs together.
        let mut stairs = vec![false; n];
        let mut served = vec![false; n];
        let frames: Vec<[Frame; 2]> = bodies.iter().map(|b| { let f = Frame::of(b); let t = f.turned(); [f, t] }).collect();
        let upper = |i: usize| floors[i] > 1 && roles[i] == BodyRole::House;
        for i in std::iter::once(main).chain(0..n).filter(|&i| i < n) {
            if roles[i] != BodyRole::House {
                stairs[i] = floors[i] > 1 && frames[i][0].length() > 5.0;
            } else if upper(i) && !served[i] {
                let group = part(i, &upper);
                let holds = |j: usize| frames[j][0].depth() >= 4.0 && frames[j][0].length() >= 5.4;
                let host = if holds(i) { i } else { group.iter().copied().filter(|&j| holds(j)).max_by(|&a, &b| signed_area(&bodies[a]).total_cmp(&signed_area(&bodies[b]))).unwrap_or(i) };
                stairs[host] = true;
                for j in group {
                    served[j] = true;
                }
            }
        }
        let storeys = (0..n).filter(|&i| roles[i] == BodyRole::House).map(|i| floors[i] as usize).max().unwrap_or(1);
        // A low house has stairs to its attic all the same.
        if storeys == 1 && n > 0 && card.outside.as_ref().is_none_or(|o| o.attic) && frames[main][0].depth() >= 4.7 && signed_area(&bodies[main]) > 30.0 {
            stairs[main] = true;
        }
        let near = (0..n).map(|i| i == main || joined[main * n + i]).collect();
        Self { recipe, facade, outside: card.outside.as_ref(), given, storeys, main, near, bodies, own, frames, floors, roles, stairs, neighbours: card.neighbours.clone(), front, yard }
    }

    /// The plan with the bodies of the card.
    fn placed(&self, mut plan: Plan) -> Plan {
        plan.storeys.iter_mut().flat_map(|s| &mut s.rooms).for_each(|r| r.body = self.own[r.body]);
        plan
    }

    fn attic(&self, body: usize) -> bool {
        self.outside.is_none_or(|o| o.attic) && self.roles[body] == BodyRole::House && self.floors[body] as usize == self.storeys && (self.storeys > 1 || self.stairs[body])
    }
    /// The stairs start in the leading room of a small building, and now and then of a larger one.
    fn open(&self, body: usize, rng: &mut Rng) -> bool {
        let all: f64 = self.bodies.iter().zip(&self.roles).filter(|b| *b.1 == BodyRole::House).map(|b| signed_area(b.0)).sum();
        body == self.main && (all < 0.7 * self.recipe.open || all < 1.4 * self.recipe.open && rng.chance(0.5))
    }

    fn cut(&self, i: usize, ground: &[Want], first: &[Want], skew: Skew, rng: &mut Rng) -> Option<Layout> {
        let area = signed_area(&self.bodies[i]);
        match self.roles[i] {
            BodyRole::House => {
                let turned = self.frames[i][0].length() < 1.5 * self.frames[i][0].depth() && rng.chance(0.5);
                let open = self.open(i, rng).then_some(self.recipe.lead);
                let order = Order { ground, stairs: self.stairs[i], storeys: self.floors[i] as usize, home: !self.recipe.lodges, attic: self.attic(i), bed: if self.storeys > 1 && self.recipe.servants { Use::Servants } else { Use::Chamber }, open, fill: (area / (self.frames[i][0].length() * self.frames[i][0].depth())).clamp(0.5, 1.0), first };
                let mut l = Layout::draw(&self.frames[i][usize::from(turned)], &order, skew, rng)?;
                l.turned = turned;
                // In a body with slanted walls the steps may stand outside.
                let inside = |p: &Point| contains(&self.bodies[i], *p) && edge_distance(&self.bodies[i], *p) > 0.15;
                let stands = l.flight(&self.frames[i][usize::from(turned)]).is_none_or(|f| f.outline.iter().chain([&f.foot, &f.head]).all(inside));
                stands.then_some(l)
            }
            BodyRole::Stable if area < 22.0 => Some(Layout::plain(&self.frames[i][0], Use::Store, None, self.stairs[i], rng)),
            BodyRole::Stable => Some(Layout::plain(&self.frames[i][0], Use::Stable, (area > 40.0 && rng.chance(0.8)).then_some(Use::Tack), self.stairs[i], rng)),
            BodyRole::Apart => {
                let kind = if area * 0.85 >= need(self.recipe.apart).area { self.recipe.apart } else { Use::Store };
                Some(Layout::plain(&self.frames[i][0], kind, (area > 13.0 && rng.chance(0.75)).then_some(Use::Privy), self.stairs[i], rng))
            }
        }
    }

    fn draft(&self, loose: bool, rng: &mut Rng) -> Option<Draft> {
        let n = self.bodies.len();
        let places: Vec<Option<Place>> = (0..n).map(|i| {
            let (f, area) = (&self.frames[i][0], signed_area(&self.bodies[i]));
            let steps = if !self.stairs[i] {
                0.0
            } else if i == self.main && area < self.recipe.open {
                // Stairs that climb out of a room take from the list only what makes that room larger than it asked.
                let lead = self.recipe.ground.iter().find(|a| a.kind == self.recipe.lead).map_or(0.0, |a| (a.share * area).max(a.size.0));
                (cut::lying_stairs(f) - lead).clamp(0.0, area * 0.4)
            } else {
                cut::stairs_area(f).min(area * 0.35)
            };
            (self.roles[i] == BodyRole::House).then(|| Place { free: area - steps, depth: f.depth() - 2.0 * crate::OUTER_WALL, near: self.near[i] })
        }).collect();
        let mut elsewhere = vec![];
        for i in 0..n {
            match self.roles[i] {
                BodyRole::Stable => elsewhere.extend([Use::Stable, Use::Tack, Use::Gateway]),
                BodyRole::Apart if self.recipe.apart == Use::Brewhouse => elsewhere.push(Use::Brewhouse),
                _ => {}
            }
        }
        let ground = programme::ground(self.recipe, &House { main: self.main, places: &places, elsewhere: &elsewhere }, loose, rng)?;
        let upper: f64 = (0..n).filter(|&i| self.roles[i] == BodyRole::House && self.floors[i] > 1).map(|i| signed_area(&self.bodies[i]) * 0.8).sum();
        let mut first = vec![vec![]; n];
        if upper > 0.0 {
            let host = (0..n).filter(|&i| self.floors[i] > 1 && self.stairs[i] && self.roles[i] == BodyRole::House).max_by(|&a, &b| signed_area(&self.bodies[a]).total_cmp(&signed_area(&self.bodies[b]))).unwrap_or(self.main);
            first[host] = programme::first(self.recipe, upper, rng);
            // One master of the house.
            if ground.iter().flatten().any(|w| w.kind == Use::Host) {
                first[host].retain(|w| w.kind != Use::Host);
            }
        }
        let skew = if rng.chance(0.5) { Skew::Axis } else { Skew::Warp };
        let layouts = (0..n).map(|i| self.cut(i, &ground[i], &first[i], skew, rng)).collect::<Option<Vec<_>>>()?;
        Some(Draft { ground, first, layouts })
    }

    fn spaces(&self, cells: Vec<Vec<Cell>>, upper: bool) -> (Vec<Space>, Vec<Border>) {
        let mut spaces: Vec<Space> = cells.into_iter().enumerate().flat_map(|(body, cells)| cells.into_iter().map(move |c| Space { kind: c.kind, part: c.part, body, area: 0.0, ring: c.ring, zone: 0 })).collect();
        let rings: Vec<&[Point]> = spaces.iter().map(|s| s.ring.as_slice()).collect();
        let borders = doors::borders(&rings, |p| !self.shut(p, upper) && !self.facade.is_some_and(|f| f.before(p)));
        for (i, s) in spaces.iter_mut().enumerate() {
            let outer = borders.iter().filter(|b| b.a == i && b.b.is_none()).map(Border::length).sum();
            s.area = programme::net_area(&s.ring, outer);
        }
        (spaces, borders)
    }

    fn shut(&self, p: Point, upper: bool) -> bool {
        self.neighbours.iter().any(|n| contains(n, p)) || upper && self.bodies.iter().any(|b| contains(b, p))
    }

    /// The plan of one set of choices, scored; faults count against it.
    fn build(&self, layouts: &[Layout], tight: f64, strict: bool, bar: usize) -> Option<Plan> {
        let n = layouts.len();
        let frames: Vec<&Frame> = layouts.iter().zip(&self.frames).map(|(l, f)| &f[usize::from(l.turned)]).collect();
        let flights: Vec<Option<Flight>> = layouts.iter().zip(&frames).map(|(l, f)| l.flight(f)).collect();
        let high = |i: usize| self.high(i, &layouts[i]);
        let total = (0..n).map(high).max().unwrap_or(1);
        let cells = |s: usize| (0..n).map(|i| if s < high(i) { layouts[i].cells(frames[i], &self.bodies[i], s) } else { vec![] }).collect::<Vec<_>>();
        let (low, walls) = self.spaces(cells(0), false);
        // A straight cut through a re-entrant corner bridges empty ground.
        if low.iter().any(|s| !within(&self.bodies[s.body], &s.ring)) {
            return None;
        }
        // The front door and the cell it opens in.
        let front = self.front.and_then(|(p, d, w)| {
            let wall = walls.iter().find(|b| b.b.is_none() && dist(b.p, p) + dist(p, b.q) < b.length() + 0.01 && dist(b.p, p) > w / 2.0 + 0.1 && dist(p, b.q) > w / 2.0 + 0.1);
            wall.map(|b| (b.a, p, d, w))
        });
        let mut fixed = Fixed { flights: flights.iter().enumerate().filter(|(i, _)| high(*i) > 1).filter_map(|(_, f)| f.clone()).collect(), hearths: vec![], yard: self.yard, wall: 0.0, given: (!self.given.is_empty()).then(|| self.given.clone()), holes: self.outside.map_or(vec![], |o| o.holes()) };
        // Nobody comes in against the steps: the door slides along its front.
        let mut score = 0.0;
        let front = front.map(|(cell, p, d, w)| {
            if fixed.clear(p, d, w) {
                return (cell, p, d, w);
            }
            let aside = if self.facade.is_some() || fixed.given.is_some() { None } else { doors::beside(cell, &walls, &fixed, (p, d, w)) };
            score -= if aside.is_none() { 25.0 } else { 0.0 };
            aside.map_or((cell, p, d, w), |q| (cell, q, d, w))
        });
        // Most drafts fall here, before anything opens in a wall.
        let welcomes = front.is_some_and(|f| {
            // Customers come in by the shop, guests by the hall.
            let kind = low[f.0].kind;
            kind == self.recipe.lead || kind == Use::Passage || kind == Use::Shop || kind == Use::Workshop && self.recipe.lead == Use::Hall
        });
        if strict && (!welcomes || low.iter().any(|s| s.area < need(s.kind).area * tight * 0.98)) {
            return None;
        }
        // The door of a facade stays where the street sees it.
        if let (Some(_), Some((_, p, d, w))) = (self.facade, front) && strict && !fixed.clear(p, d, w) {
            return None;
        }
        // Nor does it go further when the rooms do not join: hearths only make it harder.
        if strict && bar < usize::MAX {
            let (doors, reached) = doors::doors(&low, &walls, &fixed, front);
            let sketch = Storey { rooms: rooms(&low), doors, stairs: vec![], ..Storey::default() };
            if lost(&reached, 0).len() + check::outdoors(&sketch).len() > bar {
                return None;
            }
        }
        let upper: Vec<(Vec<Space>, Vec<Border>)> = (1..total).map(|s| self.spaces(cells(s), true)).collect();
        let above: Vec<Space> = upper.iter().flat_map(|u| u.0.iter().cloned()).collect();
        let cooks = low.iter().any(|s| s.kind == Use::Kitchen);
        let mut flues = usize::MAX;
        if let Some(facade) = self.facade {
            // The hearths stand under the stacks of the roof, and the partitions between the openings.
            for stack in &facade.hearths {
                if doors::stands(stack, &low, &above, &fixed, front.map(|f| (f.1, f.3))) { fixed.hearths.push(stack.clone()); } else { score -= 12.0; }
            }
            // A fire without a stack asks nothing of the floors over it.
            flues = fixed.hearths.len();
            for fire in &facade.fires {
                if doors::stands(fire, &low, &[], &fixed, front.map(|f| (f.1, f.3))) { fixed.hearths.push(fire.clone()); } else { score -= 12.0; }
            }
            score -= 15.0 * facade.cut(0, low.iter().map(|s| s.ring.as_slice())) as f64;
            for (k, (spaces, _)) in upper.iter().enumerate() { score -= 15.0 * facade.cut(k + 1, spaces.iter().map(|s| s.ring.as_slice())) as f64; }
            let warm = |kind: Use| low.iter().any(|s| s.kind == kind && fixed.hearths.iter().any(|h| contains(&s.ring, centre(h))));
            if !warm(if cooks { Use::Kitchen } else { self.recipe.lead }) { score -= 12.0; }
        }
        let wished = [(Use::Hall, 1.7), (Use::Kitchen, 1.7), (Use::Workshop, 1.7), (Use::Parlour, 1.2), (Use::Host, 1.2)];
        for (kind, wide) in wished.into_iter().filter(|_| self.facade.is_none()) {
            for cell in (0..low.len()).filter(|&i| low[i].kind == kind) {
                match doors::hearth(cell, &low, &above, &walls, &fixed, front.map(|f| (f.1, f.3)), wide) {
                    Some(ring) => fixed.hearths.push(ring),
                    None => score -= if kind == Use::Kitchen || kind == Use::Hall && !cooks { 12.0 } else if kind == Use::Hall { 8.0 } else { 1.0 },
                }
            }
        }
        if let Some(outside) = self.outside {
            // No partition ends in an opening, no step starts before a door.
            score -= 15.0 * outside.cut(0, low.iter().map(|s| s.ring.as_slice())) as f64;
            for (k, (spaces, _)) in upper.iter().enumerate() { score -= 15.0 * outside.cut(k + 1, spaces.iter().map(|s| s.ring.as_slice())) as f64; }
            score -= 25.0 * self.given.iter().filter(|g| !fixed.clear(g.0, g.1, g.2)).count() as f64;
        }
        // Flights that touch a storey, from below or to above.
        let steps = |s: usize| (0..n).filter(|&i| high(i) > s && high(i) > 1).filter_map(|i| flights[i].as_ref()).map(|f| Stair { outline: f.outline.clone(), foot: f.foot, head: f.head }).collect::<Vec<_>>();
        let (doors_low, reached) = doors::doors(&low, &walls, &fixed, front);
        let below = Storey { windows: doors::windows(&low, &walls, &doors_low, &fixed), rooms: rooms(&low), doors: doors_low, stairs: steps(0), hearths: hearths(&fixed.hearths, |_| true), ..Storey::default() };
        let attic = usize::from((0..n).any(|i| self.attic(i)));
        let mut below = below;
        if let Some(facade) = self.facade { facade.light(0, &mut below); }
        let mut plan = Plan { storeys: vec![below], recipe: self.recipe.name, attic, skew: layouts.first().map_or(Skew::Axis, |l| l.skew), fallback: 0, score: 0.0, faults: vec![] };
        let mut lost: Vec<Fault> = lost(&reached, 0);
        lost.extend(check::outdoors(&plan.storeys[0]));
        if lost.len() > bar {
            return None;
        }
        fixed.hearths.truncate(flues);
        for (k, (spaces, borders)) in upper.iter().enumerate() {
            let (doors, reached) = doors::doors(spaces, borders, &fixed, None);
            lost.extend(self::lost(&reached, k + 1));
            // Only the stacks that pass through this storey.
            let passes = |h: &[Point]| spaces.iter().any(|s| contains(&s.ring, crate::geometry::centre(h)));
            let mut storey = Storey { windows: doors::windows(spaces, borders, &doors, &fixed), rooms: rooms(spaces), doors, stairs: steps(k + 1), hearths: hearths(&fixed.hearths, passes), ..Storey::default() };
            if let Some(facade) = self.facade { facade.light(k + 1, &mut storey); }
            plan.storeys.push(storey);
        }
        let covered: Vec<f64> = (0..total).map(|s| (0..n).filter(|&i| s < high(i)).map(|i| signed_area(&self.bodies[i])).sum()).collect();
        plan.faults = check::sizes(&plan, self.recipe, &covered, tight);
        plan.faults.extend(lost);
        plan.score = score + merit(&plan, self.recipe) - 60.0 * plan.faults.len() as f64;
        Some(plan)
    }

    /// Rooms that are too small, too narrow or out of reach go to a neighbour, one at a time, as long as faults go with them.
    fn mend(&self, mut layouts: Vec<Layout>, mut plan: Plan, tight: f64) -> Plan {
        for _ in 0..12 {
            let mut better: Option<(Vec<Layout>, Plan)> = None;
            let rooms: Vec<(usize, usize)> = plan.faults.iter().filter_map(|f| match *f {
                Fault::TooSmall { storey, room } | Fault::TooNarrow { storey, room } | Fault::Unreached { storey, room } => Some((storey, room)),
                _ => None,
            }).take(4).collect();
            for (storey, room) in rooms {
                let Some((body, seat)) = self.seat(&layouts, storey, room) else { continue };
                for way in 0..cut::MERGES {
                    let mut next = layouts.clone();
                    if !next[body].merge(storey, seat, way) {
                        continue;
                    }
                    let Some(mut tried) = self.build(&next, tight, false, usize::MAX) else { continue };
                    let (most, score) = better.as_ref().map_or((plan.faults.len() - 1, f64::MIN), |b| (b.1.faults.len(), b.1.score));
                    // The walk only adds faults, and it is the long part.
                    if tried.faults.len() > most || tried.faults.len() == most && tried.score <= score {
                        continue;
                    }
                    self.walked(&mut tried);
                    if tried.faults.len() < most || tried.faults.len() == most && tried.score > score {
                        better = Some((next, tried));
                    }
                }
            }
            let Some(b) = better else { break };
            (layouts, plan) = b;
            if plan.faults.is_empty() {
                break;
            }
        }
        plan
    }

    /// Where a room of the plan comes from: its body, and its place in the cut of that body.
    fn seat(&self, layouts: &[Layout], storey: usize, room: usize) -> Option<(usize, [usize; 3])> {
        layouts.iter().enumerate().filter(|(i, l)| storey < self.high(*i, l)).flat_map(|(i, l)| l.cells(&self.frames[i][usize::from(l.turned)], &self.bodies[i], storey).into_iter().map(move |c| (i, c.seat))).nth(room)
    }

    /// The storeys of a body: its rooms, its attic, the loft of a stable.
    fn high(&self, i: usize, l: &Layout) -> usize {
        if self.roles[i] == BodyRole::House { l.storeys() } else if l.flight(&self.frames[i][usize::from(l.turned)]).is_some() { 2 } else { 1 }
    }

    /// Adds the faults that only a walk through the finished plan tells.
    fn walked(&self, plan: &mut Plan) {
        for f in check::walk(plan).into_iter().chain(check::blind(plan, |s, p| self.shut(p, s > 0))) {
            if !plan.faults.contains(&f) {
                plan.faults.push(f);
            }
        }
    }
}

fn edge_distance(ring: &[Point], p: Point) -> f64 {
    crate::geometry::edges(ring).map(|(a, b)| crate::geometry::to_segment(p, a, b)).fold(f64::MAX, f64::min)
}
fn lost(reached: &[bool], storey: usize) -> Vec<Fault> {
    reached.iter().enumerate().filter(|(_, r)| !**r).map(|(room, _)| Fault::Unreached { storey, room }).collect()
}
fn rooms(spaces: &[Space]) -> Vec<Room> {
    spaces.iter().map(|s| Room { kind: s.kind, body: s.body, outline: s.ring.clone(), area: s.area, zone: None }).collect()
}
fn hearths(rings: &[Vec<Point>], keep: impl Fn(&[Point]) -> bool) -> Vec<Hearth> {
    rings.iter().filter(|h| keep(h)).map(|h| Hearth { outline: h.clone() }).collect()
}

/// What makes a sound plan a good one: the wished neighbours, rooms of the right size and shape, light, little corridor.
fn merit(plan: &Plan, recipe: &Recipe) -> f64 {
    let mut score = 0.0;
    let ground = &plan.storeys[0];
    let joined = |i: usize, j: usize| ground.doors.iter().any(|d| d.rooms == (i, Some(j)) || d.rooms == (j, Some(i)));
    let find = |k: Use| (0..ground.rooms.len()).filter(move |&i| ground.rooms[i].kind == k);
    for &(a, b, worth) in recipe.near {
        if find(a).next().is_none() || find(b).next().is_none() {
            continue;
        }
        let direct = find(a).any(|i| find(b).any(|j| joined(i, j)));
        let around = || find(Use::Passage).any(|p| find(a).any(|i| joined(i, p)) && find(b).any(|j| joined(j, p)));
        score += if direct { worth } else if around() { 0.5 * worth } else { -worth };
    }
    // Customers step from the street into the shop, guests into the hall.
    if ground.doors.iter().any(|d| d.front && ground.rooms[d.rooms.0].kind == recipe.lead) {
        score += if recipe.lead == Use::Shop { 14.0 } else { 5.0 };
    }
    // Behind an outer door of their own: right for privies and stores, usual for lodgings round the yard of an inn.
    let yard = ground.rooms.iter().any(|r| r.kind == Use::Stable);
    for d in ground.doors.iter().filter(|d| d.rooms.1.is_none() && !d.front) {
        score -= match ground.rooms[d.rooms.0].kind {
            Use::Parlour | Use::Hall => 7.0,
            Use::Chamber => if yard { 1.0 } else { 7.0 },
            Use::Host | Use::Buttery | Use::Closet | Use::Servants => 5.0,
            Use::Store => 2.0,
            _ => 0.0,
        };
    }
    for storey in &plan.storeys {
        // A chimney fills a privy or a closet.
        for h in &storey.hearths {
            let c = centre(&h.outline);
            if storey.rooms.iter().any(|r| matches!(r.kind, Use::Privy | Use::Closet) && contains(&r.outline, c)) {
                score -= 20.0;
            }
        }
        for (i, r) in storey.rooms.iter().enumerate() {
            let doors = storey.doors.iter().filter(|d| d.rooms.0 == i || d.rooms.1 == Some(i)).count() as f64;
            let light = storey.windows.iter().filter(|w| w.room == i).count() as f64;
            let width = min_width(&r.outline).max(0.1);
            let long = (signed_area(&r.outline) / (width * width) - 1.9).max(0.0);
            let size = fit(r.area, need(r.kind).right);
            score += match r.kind {
                k if k == recipe.lead => 14.0 * size + 2.0 * light.min(4.0) + 3.0 * doors.min(3.0) - 5.0 * long,
                Use::Hall => 9.0 * size + 2.0 * light.min(3.0) + 1.5 * doors.min(2.0) - 4.0 * long,
                Use::Kitchen | Use::Workshop | Use::Shop => 8.0 * size + 1.5 * light.min(2.0) + 1.5 * doors.min(2.0) - 3.0 * long,
                Use::Parlour | Use::Host | Use::Dormitory => 5.0 * size + 1.5 * light.min(2.0) - 3.0 * long,
                Use::Chamber => 4.0 * size + 2.0 * light.min(2.0) - 3.0 - 3.0 * long,
                Use::Buttery | Use::Store | Use::Tack | Use::Closet => 2.0 * size - 2.5 * long,
                Use::Privy => 3.0 * size + light.min(1.0) - long,
                Use::Brewhouse | Use::Servants => 3.0 * size - long,
                Use::Gallery | Use::Landing | Use::Passage => -0.25 * r.area,
                Use::Stable | Use::Loft | Use::Lumber | Use::Gateway => 0.0,
                Use::Ground | Use::Court | Use::Choir | Use::Porch | Use::Tower | Use::Stage | Use::Cell => 0.0,
            };
        }
    }
    score
}

/// Rooms, stairs, hearths, doors and windows of a building. The same card and seed give the same plan.
pub fn plan(card: &Card, seed: &str) -> Plan {
    search(card, seed, None)
}

/// The same for a house whose street wall is given.
pub fn search(card: &Card, seed: &str, facade: Option<&Facade>) -> Plan {
    if let Some(plan) = halls::plan(card, seed) {
        return plan;
    }
    if card.bodies.iter().any(|b| b.single) {
        return plain::plan(card, seed);
    }
    // A yurt, a hut, a round tower: partitions would only cut it in useless slices.
    if card.bodies.iter().map(|b| tidy(&b.outline)).max_by(|a, b| signed_area(a).total_cmp(&signed_area(b))).is_some_and(|r| r.len() > 2 && halls::is_round(&r)) {
        return plain::plan(card, seed);
    }
    let floor: f64 = card.bodies.iter().map(|b| signed_area(&tidy(&b.outline)).abs()).sum();
    let Some(recipe) = recipes::of(&card.role, floor).filter(|r| floor < if matches!(r.name, "inn" | "tavern" | "mansion") { VAST_INN } else { VAST }) else { return plain::plan(card, seed) };
    let b = Building::of(card, recipe, facade);
    if b.bodies.is_empty() {
        return plain::plan(card, seed);
    }
    // A large building costs more to a draw, and more of its draws are sound: it gets fewer of them.
    let ease = (170.0 / floor).clamp(0.3, 1.0);
    let of = |most: usize| (most as f64 * ease) as usize;
    let (draws, trials, patience) = (of(DRAWS), of(TRIALS), of(PATIENCE));
    let rng = Rng::new(&format!("{}/{seed}", card.id));
    let mut last = None;
    // Where the usual rooms do not fit, asking for them again cost more than all the rest and seldom helped: smaller ones are tried.
    for (round, (fallback, tight)) in [(0, 1.0), (1, 0.7)].into_iter().enumerate() {
        let mut rng = rng.fork(&format!("draw:{round}"));
        let mut pool: Vec<(Draft, Plan)> = vec![];
        let keep = |pool: &mut Vec<(Draft, Plan)>, draft: Draft, plan: Plan| {
            let place = pool.partition_point(|p| p.1.score >= plan.score);
            if place < POOL {
                pool.insert(place, (draft, plan));
                pool.truncate(POOL);
            }
        };
        let (mut top, mut since) = (f64::MIN, 0);
        for k in 0..trials {
            // Enough once a sound plan has not been bettered for a while.
            if since > patience && top > 0.0 {
                break;
            }
            since += 1;
            let draft = if k < draws || pool.is_empty() {
                // A list that does not fit the walls costs nothing: ask again.
                (0..60).find_map(|_| b.draft(tight < 1.0, &mut rng))
            } else {
                // Cut one body again in one of the best plans, for the same rooms.
                let mut next = pool[rng.int(0, pool.len() as u32 - 1) as usize].0.clone();
                let i = rng.int(0, next.layouts.len() as u32 - 1) as usize;
                (0..20).find_map(|_| b.cut(i, &next.ground[i], &next.first[i], next.layouts[0].skew, &mut rng)).map(|l| {
                    next.layouts[i] = l;
                    next
                })
            };
            let Some(draft) = draft else { continue };
            let bar = pool.get(POOL - 1).map_or(usize::MAX, |p| p.1.faults.len());
            if let Some(mut plan) = b.build(&draft.layouts, tight, !pool.is_empty() || k + 1 < draws, bar) {
                // A new best plan is walked at once: a fault found at the end alone would be shared by the whole pool.
                if plan.score > top && plan.faults.is_empty() {
                    b.walked(&mut plan);
                    plan.score -= 60.0 * plan.faults.len() as f64;
                }
                if plan.score > top {
                    (top, since) = (plan.score, 0);
                }
                keep(&mut pool, draft, plan);
            }
        }
        // The walk decides among the best ones; what is wrong with the first of them is mended when a wall less will do.
        for (rank, (draft, mut plan)) in pool.into_iter().enumerate() {
            b.walked(&mut plan);
            if rank < MENDED && !plan.faults.is_empty() {
                plan = b.mend(draft.layouts, plan, tight);
            }
            plan.fallback = fallback;
            if plan.faults.is_empty() {
                return b.placed(plan);
            }
            if last.as_ref().is_none_or(|l: &Plan| plan.faults.len() < l.faults.len()) {
                last = Some(plan);
            }
        }
    }
    // A room a little small is still a room; one that cannot be reached is not.
    last.filter(|p| !p.faults.iter().any(|f| matches!(f, Fault::Unreached { .. } | Fault::NoFrontDoor | Fault::Missing { .. }))).map_or_else(|| plain::plan(card, seed), |p| b.placed(p))
}
