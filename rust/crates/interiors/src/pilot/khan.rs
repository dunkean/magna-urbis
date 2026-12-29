//! A gate between two street ranges, two returns and a long rear range.
//! Reserve the stairwells in the two tall ranges before dividing any storey.
//! The yard is an access region, never a room or a piece of covered floor.
use crate::cut::{CLEAR, Flight, Frame, Part, STAIR_W};
use crate::doors::{self, Fixed, Space};
use crate::geometry::{at, centre, contains, dist, dot, quad, signed_area, step, tidy};
use crate::{Card, Door, PARTITION, Plan, Point, Room, Skew, Stair, Storey, Use};
use magna_urbis_random::Rng;

const WALL: f64 = 0.45;
const STALL_ROW: f64 = 6. * 1.5;
const STALL_DEPTH_WITH_AISLE: f64 = 3. + 1.1;
const FLIGHT: f64 = 3.0;
const GALLERY: f64 = 1.85;
const SHAPE: &str = "Cinq ailes rectangulaires autour d’une cour attendues.";
const SIZE: &str = "Place insuffisante pour les circulations ou les locaux du caravansérail.";

/// Six adjacent bays with a common aisle along the courtyard.
pub(super) fn fits_stalls(rooms: &[Room]) -> bool {
    rooms.iter().filter(|r| r.kind == Use::Stable).any(|r| {
        let frame = Frame::of(&r.outline);
        r.area + 1e-6 >= STALL_ROW * STALL_DEPTH_WITH_AISLE
            && frame.length() - PARTITION + 1e-6 >= STALL_ROW
            && frame.depth() - 2. * WALL + 1e-6 >= STALL_DEPTH_WITH_AISLE
    })
}

fn reverse(d: Point) -> Point {
    at(-d.x, -d.y)
}

fn mm(x: f64) -> f64 {
    (x * 1000.).round() / 1000.
}

/// u runs along the range, v from the court towards the outer wall.
#[derive(Clone, Copy)]
struct Wing {
    id: usize,
    origin: Point,
    u: Point,
    v: Point,
    len: f64,
    depth: f64,
}

impl Wing {
    fn point(self, x: f64, y: f64) -> Point {
        step(step(self.origin, self.u, x), self.v, y)
    }

    fn ring(self, a: f64, b: f64, c: f64, d: f64) -> Vec<Point> {
        quad(self.point(a, c), self.u, self.v, b - a, d - c)
    }

    fn room(self, s: &mut Storey, kind: Use, x: (f64, f64), y: (f64, f64)) -> usize {
        let span = |(a, b): (f64, f64), length| {
            let left = if a == 0.0 { WALL } else { PARTITION / 2.0 };
            let right = if b == length { WALL } else { PARTITION / 2.0 };
            b - a - left - right
        };
        let i = s.rooms.len();
        s.rooms.push(Room {
            kind,
            body: self.id,
            outline: self.ring(x.0, x.1, y.0, y.1),
            area: span(x, self.len) * span(y, self.depth),
            zone: None,
        });
        i
    }

    fn bay(self, s: &mut Storey, kind: Use, a: f64, b: f64) -> usize {
        self.room(s, kind, (a, b), (0., self.depth))
    }

    fn door(self, s: &mut Storey, a: usize, b: usize, x: f64, y: f64) {
        s.doors.push(Door {
            at: self.point(x, y),
            along: self.v,
            width: 1.0,
            rooms: (a, Some(b)),
            front: false,
        });
    }

    fn yard(self, s: &mut Storey, room: usize, x: f64, width: f64, front: bool) {
        // Keep the room on the left of the outer door.
        let along = if self.u.x * self.v.y > self.u.y * self.v.x {
            self.u
        } else {
            reverse(self.u)
        };
        s.doors.push(Door {
            at: self.point(x, 0.),
            along,
            width,
            rooms: (room, None),
            front,
        });
    }

    fn stair(self, s: &mut Storey, a: f64, b: f64, up: bool) {
        // Slide towards an end wall without taking space from either landing.
        let margin = WALL + CLEAR + 0.05;
        let start = mm(if up { a + margin } else { b - margin - FLIGHT });
        let y = self.depth - WALL - STAIR_W - 0.05;
        let end = |x| self.point(x, y + STAIR_W / 2.);
        let low = end(start - CLEAR / 2.);
        let high = end(start + FLIGHT + CLEAR / 2.);
        s.stairs.push(Stair {
            outline: self.ring(start, start + FLIGHT, y, y + STAIR_W),
            foot: if up { low } else { high },
            head: if up { high } else { low },
        });
    }
}

struct Yard {
    front: Wing,
    hall: Wing,
    rear: Wing,
    trades: Wing,
    shop: Wing,
}

impl Yard {
    fn read(card: &Card) -> Result<Self, &'static str> {
        if card.bodies.len() != 5 {
            return Err(SHAPE);
        }
        let mut frames = Vec::new();
        for body in &card.bodies {
            let ring = tidy(&body.outline);
            if ring.len() != 4 {
                return Err(SHAPE);
            }
            let f = Frame::of(&ring);
            if !(4.9..=8.).contains(&f.depth())
                || !(7.0..=40.).contains(&f.length())
                || (signed_area(&ring) - f.depth() * f.length()).abs() > 0.001
            {
                return Err(SHAPE);
            }
            frames.push((centre(&ring), f));
        }
        let mut ids = [0usize, 1, 2, 3, 4];
        ids.sort_by(|&a, &b| frames[b].1.length().total_cmp(&frames[a].1.length()));
        let rear_id = ids[0];
        let (origin, frame) = &frames[rear_id];
        // Orient the site towards the street, then towards the taller gatehouse.
        let towards = |d: Point, p: Point| {
            if dot(d, p) > dot(d, *origin) {
                d
            } else {
                reverse(d)
            }
        };
        let street = towards(frame.v, frames[ids[1]].0);
        let mut rest = [ids[1], ids[2], ids[3], ids[4]];
        let coord = |id: usize, d| dot(frames[id].0, d);
        rest.sort_by(|&a, &b| coord(b, street).total_cmp(&coord(a, street)));
        if card.bodies[rest[0]].floors == 2 {
            rest.swap(0, 1);
        }
        let across = towards(frame.u, frames[rest[0]].0);
        if coord(rest[2], across) < coord(rest[3], across) {
            rest.swap(2, 3);
        }
        let wing = |id: usize, u, v, floors| {
            let (c, f) = &frames[id];
            if card.bodies[id].floors != floors || dot(f.u, u).abs() < 1. - 1e-10 {
                return Err(SHAPE);
            }
            Ok(Wing {
                id,
                u,
                v,
                len: f.length(),
                depth: f.depth(),
                origin: step(step(*c, u, -f.length() / 2.), v, -f.depth() / 2.),
            })
        };
        let front = wing(rest[0], across, street, 3)?;
        let shop = wing(rest[1], reverse(across), street, 2)?;
        let hall = wing(rest[2], reverse(street), across, 2)?;
        let trades = wing(rest[3], reverse(street), reverse(across), 2)?;
        let rear = wing(rear_id, across, reverse(street), 3)?;
        for (f, side, x) in [(front, hall, rear.len), (shop, trades, 0.)] {
            if dist(f.point(f.len, 0.), side.point(0., side.depth)) > 1e-5
                || dist(side.point(side.len, side.depth), rear.point(x, 0.)) > 1e-5
            {
                return Err(SHAPE);
            }
            if f.len - side.depth < 3.8 || side.len < 12.0 {
                return Err(SIZE);
            }
        }
        let gate = rear.len - front.len - shop.len;
        let approach = dot(card.entrance, across) - dot(shop.origin, across);
        if gate < 2. || approach < 0.8 || approach > gate - 0.8 {
            return Err("Point d’approche hors du portail.");
        }
        if rear.len < 22.5
            || rear.depth < 5.
            || front.len < 9.5
            || hall.depth > 5.5
            || trades.depth > 5.5
        {
            return Err(SIZE);
        }
        Ok(Self {
            front,
            hall,
            rear,
            trades,
            shop,
        })
    }
}

/// Stair cuts and climbing direction are common to all floors.
struct Cores {
    reception: f64,
    rear_a: f64,
    rear_b: f64,
    front_up: bool,
    rear_up: bool,
}

impl Cores {
    fn draw(y: &Yard, rng: &mut Rng) -> Result<Self, &'static str> {
        let min_front = (y.front.len - y.hall.depth + GALLERY + 0.1).max(6.1);
        let max_front = y.front.len - 2.95;
        let min_rear = (y.rear.len - 12.).max(11.6);
        let max_rear = y.rear.len - y.hall.depth.max(5.) - 5.8;
        if max_front < min_front || max_rear < min_rear {
            return Err(SIZE);
        }
        let rear_a = mm(rng.range(min_rear, max_rear));
        Ok(Self {
            reception: mm(rng.range(min_front, max_front)),
            rear_a,
            rear_b: rear_a + 5.8,
            front_up: rng.chance(0.5),
            rear_up: rng.chance(0.5),
        })
    }

    fn place(&self, y: &Yard, s: &mut Storey, ground: bool) -> (usize, usize) {
        let kind = if ground { Use::Passage } else { Use::Landing };
        let front = y.front.bay(s, kind, 0., self.reception);
        let rear = y.rear.bay(s, kind, self.rear_a, self.rear_b);
        y.front.stair(s, 0., self.reception, self.front_up);
        y.rear.stair(s, self.rear_a, self.rear_b, self.rear_up);
        (front, rear)
    }
}

/// Each return has its full frontage on the court. In the rear range, the
/// first bay stands behind the return and only the stair end faces the court.
#[derive(Clone, Copy)]
struct Zone {
    wing: Wing,
    end: f64,
    exposed_from: f64,
    gate: Option<usize>,
}

impl Zone {
    fn stable(self, s: &mut Storey, rng: &mut Rng) {
        let w = self.wing;
        // Allow for a full end wall and half a partition beyond six 1.5 m stalls.
        let min_row = STALL_ROW + WALL + PARTITION / 2. + 0.01;
        let tack_width = mm(rng.range(1.95, (self.end - min_row).min(2.8)));
        let (row, tack, cut) = if rng.chance(0.5) {
            ((tack_width, self.end), (0., tack_width), tack_width)
        } else {
            let cut = mm(self.end - tack_width);
            ((0., cut), (cut, self.end), cut)
        };
        let stable = w.bay(s, Use::Stable, row.0, row.1);
        let gear = w.bay(s, Use::Tack, tack.0, tack.1);
        w.door(s, stable, gear, cut, 1.05);
        w.yard(
            s,
            stable,
            mm((row.0.max(self.exposed_from) + row.1) / 2.),
            2.,
            false,
        );
    }

    fn workshop(self, s: &mut Storey, rng: &mut Rng) {
        use Use::*;
        let w = self.wing;
        let privy_cut = mm(self.end - rng.range(1.95, 2.4));
        let privy = w.bay(s, Privy, privy_cut, self.end);
        w.yard(s, privy, mm((self.end + privy_cut) / 2.), 0.9, false);
        if let Some(gate) = self.gate {
            let split = mm(privy_cut * rng.range(0.42, 0.59));
            let other = if rng.chance(0.5) { Brewhouse } else { Shop };
            let (a, b) = if rng.chance(0.5) {
                (Workshop, other)
            } else {
                (other, Workshop)
            };
            let first = w.bay(s, a, 0., split);
            let second = w.bay(s, b, split, privy_cut);
            if rng.chance(0.5) {
                w.door(s, gate, first, 0., 1.1);
            } else {
                w.yard(s, first, mm(split / 2.), 1.3, false);
            }
            w.yard(s, second, mm((privy_cut + split) / 2.), 1.3, false);
        } else {
            // A sales counter gives the blind corner workshop its public access.
            let split = mm(self.exposed_from + rng.range(0., 0.5));
            let craft = w.bay(s, Workshop, 0., split);
            let counter = w.bay(s, Shop, split, privy_cut);
            w.door(s, craft, counter, split, 1.6);
            w.yard(s, counter, mm((split + privy_cut) / 2.), 1.3, false);
        }
    }

    /// Return the kitchen if it abuts the pantry at the rear stair.
    fn dining(
        self,
        s: &mut Storey,
        service: usize,
        beside_pantry: bool,
        rng: &mut Rng,
    ) -> Option<usize> {
        let w = self.wing;
        let length = mm(rng.range(7.5, self.end - 4.1));
        // At the rear the longer room must take the corner to reach the court.
        let kitchen_first = self.gate.is_some() && rng.chance(0.5);
        let (hall, kitchen, cut) = if kitchen_first {
            let cut = mm(self.end - length);
            ((cut, self.end), (0., cut), cut)
        } else {
            ((0., length), (length, self.end), length)
        };
        let common = w.bay(s, Use::Hall, hall.0, hall.1);
        // Keep the working kitchen facing the yard. A food store can take
        // the back strip only if both rooms retain their usable dimensions.
        let depth = mm(w.depth - 2.);
        let clear = depth - WALL - PARTITION / 2.;
        let cook = if clear >= 2.2 && clear * (kitchen.1 - kitchen.0 - WALL - PARTITION / 2.) >= 7.
        {
            let cook = w.room(s, Use::Kitchen, kitchen, (0., depth));
            let food = w.room(s, Use::Buttery, kitchen, (depth, w.depth));
            s.doors.push(Door {
                at: w.point(mm((kitchen.0 + kitchen.1) / 2.), depth),
                along: w.u,
                width: 0.9,
                rooms: (cook, Some(food)),
                front: false,
            });
            cook
        } else {
            w.bay(s, Use::Kitchen, kitchen.0, kitchen.1)
        };
        w.door(s, common, cook, cut, 1.5);
        if let Some(gate) = self.gate {
            w.door(s, gate, if kitchen_first { cook } else { common }, 0., 1.1);
        }
        // Only reception provides a public indoor approach. A shop cannot replace it.
        if !beside_pantry || kitchen_first || rng.chance(0.5) {
            w.yard(
                s,
                common,
                mm((hall.0.max(self.exposed_from) + hall.1) / 2.),
                1.3,
                false,
            );
        }
        if self.gate.is_none() {
            w.door(s, cook, service, self.end, 1.25);
        }
        let pantry = beside_pantry && !kitchen_first;
        let shop_side = self.gate.is_some() && !beside_pantry;
        if shop_side || rng.chance(0.5) {
            w.yard(s, cook, mm((kitchen.0 + kitchen.1) / 2.), 1.1, false);
        }
        pantry.then_some(cook)
    }
}

/// Assign dining, crafts and stabling to the two returns and the rear bay.
/// Consecutive numeric draws change both public destinations, including at
/// the end of the cycle. A shallow return cannot take stalls plus a feed aisle.
fn assign(zones: [Zone; 3], site: &str, seed: &str, rng: &mut Rng) -> [Zone; 3] {
    let orders: [[usize; 3]; 6] = [
        [2, 1, 0],
        [1, 0, 2],
        [0, 1, 2],
        [1, 2, 0],
        [2, 0, 1],
        [0, 2, 1],
    ];
    // The site chooses both the initial permutation and the direction.
    // The draw then advances by one without reshuffling the eligible cycle.
    let mut site_rng = Rng::new(&format!("{site}/khan/zones"));
    let zones = orders[site_rng.int(0, 5) as usize].map(|i| zones[i]);
    let compatible: Vec<_> = orders
        .into_iter()
        .filter(|order| zones[order[2]].wing.depth + 1e-6 >= STALL_DEPTH_WITH_AISLE + 2. * WALL)
        .collect();
    // Yard::read guarantees that the rear bay can take the stable.
    let draw = seed.parse::<u32>().unwrap_or_else(|_| rng.next_u32());
    let count = compatible.len();
    let index = draw as usize % count;
    let index = if site_rng.chance(0.5) {
        (count - index) % count
    } else {
        index
    };
    compatible[index].map(|i| zones[i])
}

fn ground(y: &Yard, cores: &Cores, site: &str, seed: &str, rng: &mut Rng) -> Storey {
    use Use::*;
    let mut s = Storey::default();
    let (entry, service) = cores.place(y, &mut s, true);
    let Yard {
        front,
        hall,
        rear,
        trades,
        shop,
    } = *y;
    let office = front.bay(
        &mut s,
        if rng.chance(0.5) { Parlour } else { Host },
        cores.reception,
        front.len,
    );
    front.yard(&mut s, entry, mm((front.len - hall.depth) * 0.5), 1.4, true);
    front.door(&mut s, entry, office, cores.reception, 2.0);
    rear.yard(&mut s, service, cores.rear_a + 2.5, 1.2, false);

    let shop_end = mm(shop.len - trades.depth + rng.range(2., trades.depth - 2.85));
    let counter = shop.bay(&mut s, Shop, 0., shop_end);
    let back = shop.bay(
        &mut s,
        if rng.chance(0.5) { Store } else { Parlour },
        shop_end,
        shop.len,
    );
    shop.yard(
        &mut s,
        counter,
        mm((shop.len - trades.depth) * 0.5),
        1.3,
        false,
    );
    shop.door(&mut s, counter, back, shop_end, 2.3);

    let side = |wing: Wing, gate| Zone {
        wing,
        end: wing.len,
        exposed_from: 0.,
        gate: Some(gate),
    };
    let zones = [
        side(hall, entry),
        side(trades, counter),
        Zone {
            wing: rear,
            end: cores.rear_a,
            exposed_from: trades.depth,
            gate: None,
        },
    ];
    let [meals, craft, stalls] = assign(zones, site, seed, rng);
    stalls.stable(&mut s, rng);
    craft.workshop(&mut s, rng);
    let kitchen = meals.dining(&mut s, service, meals.wing.id == hall.id, rng);

    if let Some(cook) = kitchen {
        let span = (cores.rear_b, rear.len);
        let lobby = rear.room(&mut s, Passage, span, (0., 2.2));
        let pantry = rear.room(&mut s, Store, span, (2.2, rear.depth));
        rear.door(&mut s, service, lobby, cores.rear_b, 1.25);
        hall.door(&mut s, cook, lobby, hall.len, 1.65);
        s.doors.push(Door {
            at: rear.point(mm((cores.rear_b + rear.len) * 0.5), 2.2),
            along: rear.u,
            width: 1.0,
            rooms: (lobby, Some(pantry)),
            front: false,
        });
    } else {
        let store = rear.bay(&mut s, Store, cores.rear_b, rear.len);
        rear.door(&mut s, service, store, cores.rear_b, 1.25);
    }
    s
}

/// A row of sleeping rooms, each with a separate door on a common gallery.
/// The short return can run its gallery against either long wall.
fn row(
    s: &mut Storey,
    wing: Wing,
    a: f64,
    b: f64,
    outer: bool,
    rng: &mut Rng,
    cellar: bool,
) -> usize {
    let (gallery, rooms, cut) = if outer {
        let cut = wing.depth - GALLERY;
        ((cut, wing.depth), (0., cut), cut)
    } else {
        ((0., GALLERY), (GALLERY, wing.depth), GALLERY)
    };
    let passage = wing.room(s, Use::Gallery, (a, b), gallery);
    let max_count = ((b - a) / 2.9).floor().max(1.);
    let pitch = if cellar {
        rng.range(4.6, 8.)
    } else {
        rng.range(3.0, 4.25)
    };
    let count = ((b - a) / pitch).round().clamp(1., max_count) as usize;
    let mut from = a;
    for i in 0..count {
        let to = if i + 1 == count {
            b
        } else {
            mm(from + (b - from) / (count - i) as f64)
        };
        let kind = if cellar {
            Use::Store
        } else if i == 0 && count > 2 && rng.chance(0.35) {
            Use::Privy
        } else {
            Use::Chamber
        };
        let room = wing.room(s, kind, (from, to), rooms);
        s.doors.push(Door {
            at: wing.point(mm((from + to) / 2.), cut),
            along: wing.u,
            width: 0.95,
            rooms: (passage, Some(room)),
            front: false,
        });
        from = to;
    }
    passage
}

fn range_floor(y: &Yard, cores: &Cores, top: bool, cellar: bool, rng: &mut Rng) -> Storey {
    let row =
        |s: &mut Storey, wing, a, b, outer, rng: &mut Rng| row(s, wing, a, b, outer, rng, cellar);
    let mut s = Storey::default();
    let (entry, service) = cores.place(y, &mut s, false);
    let Yard {
        front,
        hall,
        rear,
        trades,
        shop,
    } = *y;
    let chamber = front.bay(
        &mut s,
        if cellar { Use::Buttery } else { Use::Chamber },
        cores.reception,
        front.len,
    );
    front.door(&mut s, entry, chamber, cores.reception, 1.5);
    let left = row(&mut s, rear, 0., cores.rear_a, false, rng);
    rear.door(&mut s, left, service, cores.rear_a, 1.1);
    if top {
        let suite = rear.bay(&mut s, Use::Chamber, cores.rear_b, rear.len);
        rear.door(&mut s, service, suite, cores.rear_b, 1.6);
    } else {
        let right = row(&mut s, rear, cores.rear_b, rear.len, false, rng);
        rear.door(&mut s, service, right, cores.rear_b, 1.1);
        let guests = row(&mut s, hall, 0., hall.len, false, rng);
        hall.door(&mut s, entry, guests, 0., 1.1);
        hall.door(&mut s, guests, right, hall.len, 1.1);

        let outer = rng.chance(0.5);
        let offset = if outer { trades.depth - 1.1 } else { 1.1 };
        let return_gallery = row(&mut s, trades, 0., trades.len, outer, rng);
        trades.door(&mut s, return_gallery, left, trades.len, offset);
        if rng.chance(0.5) {
            let street = row(&mut s, shop, 0., shop.len, false, rng);
            trades.door(&mut s, street, return_gallery, 0., offset);
        } else {
            // A shared dormitory replaces the private rooms and their corridor.
            let dorm = shop.bay(
                &mut s,
                if cellar { Use::Store } else { Use::Dormitory },
                0.,
                shop.len,
            );
            trades.door(&mut s, dorm, return_gallery, 0., offset);
        }
    }
    s
}

fn openings(card: &Card, s: &mut Storey) -> Result<(), &'static str> {
    s.wall = Some(WALL);
    let fixed = Fixed {
        wall: WALL,
        flights: s
            .stairs
            .iter()
            .map(|f| Flight {
                outline: f.outline.clone(),
                foot: f.foot,
                head: f.head,
            })
            .collect(),
        ..Fixed::default()
    };
    if s.rooms
        .iter()
        .any(|r| r.area < crate::programme::need(r.kind).area)
    {
        return Err(SIZE);
    }
    let spaces: Vec<Space> = s
        .rooms
        .iter()
        .map(|r| Space {
            part: Part::Room,
            kind: r.kind,
            ring: r.outline.clone(),
            area: r.area,
            body: r.body,
            zone: 0,
        })
        .collect();
    let rings: Vec<_> = spaces.iter().map(|r| r.ring.as_slice()).collect();
    let edges = doors::borders(&rings, |p| !card.neighbours.iter().any(|n| contains(n, p)));
    for d in &s.doors {
        let (a, b) = d.rooms;
        let found = edges.iter().any(|e| {
            let pair = e.a == a && e.b == b || Some(e.a) == b && e.b == Some(a);
            pair && (b.is_some() || e.free)
                && crate::geometry::to_segment(d.at, e.p, e.q) < 1e-5
                && dist(d.at, e.p).min(dist(d.at, e.q)) >= d.width / 2. + 0.1
        });
        if !found || !fixed.clear(d.at, d.along, d.width) {
            return Err("Passage obstrué dans le caravansérail.");
        }
    }
    s.windows = doors::windows(&spaces, &edges, &s.doors, &fixed);
    Ok(())
}

pub(super) fn generate(card: &Card, seed: &str) -> Result<Plan, String> {
    generate_with_core(card, seed, seed)
}

/// Keep stairwells aligned with levels locked to an earlier draw.
pub(super) fn generate_with_core(card: &Card, seed: &str, core_seed: &str) -> Result<Plan, String> {
    let yard = Yard::read(card)?;
    let rng = Rng::new(&format!("{}/khan/{seed}", card.id));
    let core_rng = Rng::new(&format!("{}/khan/{core_seed}", card.id));
    let cores = Cores::draw(&yard, &mut core_rng.fork("stairs"))?;
    let mut storeys = vec![
        ground(&yard, &cores, &card.id, seed, &mut rng.fork("ground")),
        range_floor(&yard, &cores, false, false, &mut rng.fork("first")),
        range_floor(&yard, &cores, true, false, &mut rng.fork("top")),
    ];
    for s in &mut storeys {
        openings(card, s)?;
    }
    Ok(Plan {
        storeys,
        recipe: "lodging",
        attic: false,
        skew: Skew::Axis,
        fallback: 0,
        score: 0.,
        faults: vec![],
    })
}

pub(super) fn extension(
    card: &Card,
    seed: &str,
    core_seed: &str,
    floor: i32,
    top: bool,
) -> Result<Storey, String> {
    let yard = Yard::read(card)?;
    let core_rng = Rng::new(&format!("{}/khan/{core_seed}", card.id));
    let cores = Cores::draw(&yard, &mut core_rng.fork("stairs"))?;
    let mut rng = Rng::new(&format!("{}/khan/{seed}/extra/{floor}", card.id));
    let mut s = range_floor(&yard, &cores, top, floor < 0, &mut rng);
    openings(card, &mut s)?;
    if floor < 0 {
        s.windows.clear();
    }
    Ok(s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Body, geometry::within};

    fn sample() -> Card {
        let body = |a, b, c, d, floors| Body {
            outline: vec![at(a, c), at(b, c), at(b, d), at(a, d)],
            floors,
            eave: None,
        };
        Card {
            id: "cour-2".into(),
            role: "commerce.caravanserai".into(),
            bodies: vec![
                body(-11.5, -1.75, 11., 16., 3),
                body(-11.5, 11.5, -7., -2., 3),
                body(1.75, 11.5, 11., 16., 2),
                body(-11.5, -6.5, -2., 11., 2),
                body(6.5, 11.5, -2., 11., 2),
            ],
            entrance: at(0., 16.5),
            neighbours: vec![],
        }
    }

    #[test]
    fn both_top_landings_are_walkable_and_no_floor_spans_the_yard() {
        let card = sample();
        let plan = generate(&card, "2").unwrap();
        assert_eq!(crate::check::walk(&plan), vec![]);
        assert_eq!(plan.storeys.len(), 3);
        for (s, gross) in plan.storeys.iter().zip([342.5, 342.5, 163.75]) {
            assert_eq!(s.stairs.len(), 2);
            assert!(
                s.rooms
                    .iter()
                    .all(|r| within(&card.bodies[r.body].outline, &r.outline))
            );
            let area: f64 = s.rooms.iter().map(|r| signed_area(&r.outline)).sum();
            assert!((area - gross).abs() < 1e-6);
            assert!(!s.windows.is_empty());
            assert!(s.furniture.is_empty());
            assert_eq!(s.wall, Some(WALL));
        }
        let top = &plan.storeys[2];
        for id in [0, 1] {
            assert!(top.stairs.iter().any(|f| {
                top.rooms
                    .iter()
                    .any(|r| r.body == id && r.kind == Use::Landing && contains(&r.outline, f.head))
            }));
        }
    }

    #[test]
    fn service_paths_and_sleeping_arrangements_vary_without_losing_capacity() {
        let card = sample();
        let mut combinations = std::collections::BTreeSet::new();
        for seed in 0..96 {
            let plan = generate(&card, &seed.to_string()).unwrap();
            let s = &plan.storeys[0];
            assert_eq!(s.doors.iter().filter(|d| d.front).count(), 1);
            let room = |kind| s.rooms.iter().position(|r| r.kind == kind).unwrap();
            let stable = &s.rooms[room(Use::Stable)];
            let aisle = 1.1;
            let stall_depth = 3.;
            let stall_row = 6. * 1.5;
            assert!(stable.area >= stall_row * (stall_depth + aisle));
            let bounds = Frame::of(&stable.outline);
            assert!(bounds.length() - PARTITION >= stall_row);
            assert!(bounds.depth() - 2. * WALL >= aisle + stall_depth);
            assert!(s.rooms[room(Use::Hall)].area >= 24.);
            let yard = |kind| s.doors.iter().any(|d| d.rooms == (room(kind), None));
            assert!(yard(Use::Stable) && yard(Use::Privy));
            let dorm = plan.storeys[1]
                .rooms
                .iter()
                .any(|r| r.kind == Use::Dormitory);
            combinations.insert((yard(Use::Kitchen), dorm));
            for level in &plan.storeys {
                for (i, r) in level.rooms.iter().enumerate() {
                    if r.kind == Use::Chamber {
                        assert!(r.area >= 5.5 && r.area < stable.area);
                    }
                    if matches!(r.kind, Use::Chamber | Use::Store | Use::Privy) {
                        let entrances = level
                            .doors
                            .iter()
                            .filter(|d| d.rooms.0 == i || d.rooms.1 == Some(i));
                        assert_eq!(entrances.count(), 1);
                    }
                }
            }
        }
        assert_eq!(combinations.len(), 4);
    }

    #[test]
    fn public_rooms_change_wings_and_service_routes_on_redraw() {
        use Use::*;
        use std::collections::BTreeSet;
        let card = sample();
        let mut assignments = BTreeSet::new();
        let mut routes = BTreeSet::new();
        let mut positions = [BTreeSet::new(), BTreeSet::new(), BTreeSet::new()];
        let mut previous: Option<[i32; 3]> = None;
        for seed in 0..96 {
            let plan = generate(&card, &seed.to_string()).unwrap();
            let s = &plan.storeys[0];
            let room = |kind| s.rooms.iter().position(|r| r.kind == kind).unwrap();
            // Classify absolute centres in the sample site. Changing wall cuts,
            // room indices or the names of the wings cannot pass this check.
            let wing = |kind| {
                let p = centre(&s.rooms[room(kind)].outline);
                if p.y < -2. {
                    0
                } else if p.x < -6.5 {
                    -1
                } else {
                    1
                }
            };
            let order = [wing(Hall), wing(Workshop), wing(Stable)];
            if let Some([hall, craft, _]) = previous {
                assert_ne!(hall, order[0], "hall stayed in place for {seed}");
                assert_ne!(craft, order[1], "workshop stayed in place for {seed}");
            }
            previous = Some(order);
            assignments.insert(order);
            if (2..=4).contains(&seed) {
                for (seen, zone) in positions.iter_mut().zip(order) {
                    assert!(seen.insert(zone), "repeated wing in draws 2–4");
                }
            }
            let connections = |kind| {
                let i = room(kind);
                s.doors
                    .iter()
                    .filter_map(|d| match d.rooms {
                        (a, b) if a == i => Some(b.map_or(Court, |j| s.rooms[j].kind)),
                        (a, Some(b)) if b == i => Some(s.rooms[a].kind),
                        _ => None,
                    })
                    .collect::<BTreeSet<_>>()
            };
            if wing(Hall) == 1 {
                assert!(connections(Hall).contains(&Court));
                assert!(connections(Kitchen).contains(&Court));
            }
            let kitchen = connections(Kitchen);
            assert!(kitchen.contains(&Hall));
            assert_eq!(connections(Buttery), BTreeSet::from([Kitchen]));
            assert!(kitchen.iter().any(|k| matches!(k, Court | Passage | Shop)));
            assert_eq!(connections(Tack), BTreeSet::from([Stable]));
            assert_eq!(connections(Privy), BTreeSet::from([Court]));
            routes.insert((kitchen, connections(Workshop)));
        }
        assert_eq!(assignments.len(), 6);
        assert!(routes.len() >= 4);
    }

    #[test]
    fn sites_have_distinct_starting_assignments() {
        let mut card = sample();
        let mut orders = std::collections::BTreeSet::new();
        for site in 0..16 {
            card.id = format!("cour-{site}");
            let plan = generate(&card, "0").unwrap();
            let rooms = &plan.storeys[0].rooms;
            orders.insert(
                [Use::Hall, Use::Workshop]
                    .map(|kind| rooms.iter().find(|r| r.kind == kind).unwrap().body),
            );
        }
        assert!(orders.len() >= 3);
    }

    #[test]
    fn wide_return_leaves_usable_rear_frontage() {
        let mut card = sample();
        for p in &mut card.bodies[4].outline {
            if p.x == 6.5 {
                p.x = 6.;
            }
        }
        for seed in 0..6 {
            let plan = generate(&card, &seed.to_string()).unwrap();
            let ground = &plan.storeys[0];
            for d in &ground.doors {
                if d.rooms.1.is_none() && ground.rooms[d.rooms.0].body == 1 {
                    assert!(d.at.x + d.width / 2. + 0.1 <= 6.);
                }
            }
        }
    }

    #[test]
    fn shallow_returns_leave_the_stalls_in_the_rear_range() {
        let mut card = sample();
        for body in &mut card.bodies[3..] {
            for p in &mut body.outline {
                if p.x.abs() == 6.5 {
                    p.x = p.x.signum() * 6.55;
                }
            }
        }
        for seed in ["2", "3", "4"] {
            let plan = generate(&card, seed).unwrap();
            let rooms = &plan.storeys[0].rooms;
            assert!(fits_stalls(rooms));
            assert!(rooms.iter().any(|r| r.kind == Use::Stable && r.body == 1));
        }
    }

    #[test]
    fn frozen_stairwells_allow_a_new_ground_below_existing_rooms() {
        let card = sample();
        let mut original = generate(&card, "2").unwrap();
        let mut redrawn = generate_with_core(&card, "3", "2").unwrap();
        for (old, new) in original.storeys.iter().zip(&redrawn.storeys) {
            assert_eq!(
                serde_json::to_value(&old.stairs).unwrap(),
                serde_json::to_value(&new.stairs).unwrap()
            );
        }
        original.storeys[0] = redrawn.storeys.remove(0);
        super::super::validate(&card, &original).unwrap();
        assert_eq!(crate::check::walk(&original), vec![]);
    }

    #[test]
    fn a_wider_site_keeps_the_entrance_and_the_real_boundaries() {
        let mut card = sample();
        for body in &mut card.bodies {
            for p in &mut body.outline {
                p.x *= 1.08;
            }
        }
        let plan = generate(&card, "2").unwrap();
        assert!(
            plan.storeys
                .iter()
                .flat_map(|s| &s.rooms)
                .all(|r| within(&card.bodies[r.body].outline, &r.outline))
        );
        card.entrance.x = 6.;
        assert!(generate(&card, "2").is_err());
    }

    #[test]
    fn the_site_frame_follows_the_ranges_not_their_indices() {
        let mut card = sample();
        let expected = generate(&card, "2").unwrap();
        let turn = |p: Point| at(13. - p.y, 37. + p.x);
        card.entrance = turn(card.entrance);
        card.bodies.reverse();
        for body in &mut card.bodies {
            body.outline = body.outline.iter().rev().map(|&p| turn(p)).collect();
            body.outline.rotate_left(1);
        }
        let actual = generate(&card, "2").unwrap();
        for (a, b) in expected.storeys.iter().zip(actual.storeys) {
            assert_eq!(
                (a.rooms.len(), a.doors.len()),
                (b.rooms.len(), b.doors.len())
            );
            for (p, q) in a.rooms.iter().zip(b.rooms) {
                assert_eq!((p.kind, 4 - p.body), (q.kind, q.body));
                assert!(within(&card.bodies[q.body].outline, &q.outline));
            }
            for (p, q) in a.doors.iter().zip(b.doors) {
                assert_eq!(p.rooms, q.rooms);
                assert!(dist(turn(p.at), q.at) < 1e-6);
            }
        }
        card.bodies[0].floors = 3;
        assert!(generate(&card, "2").is_err());
    }
}
