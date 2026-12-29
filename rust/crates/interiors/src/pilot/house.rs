//! One street range. Draw a distribution before sizing its rooms. A room can
//! only take its door from the common space reserved alongside it.
use crate::Use::{self, *};
use crate::cut::{Flight, Part, STAIR_W};
use crate::doors::{self, Fixed, Space};
use crate::geometry::{at, contains, dir, dist, dot, edges, quad, step, tidy, to_segment};
use crate::{Card, Door, OUTER_WALL, PARTITION, Plan, Point, Room, Skew, Stair, Storey};
use magna_urbis_random::Rng;

const RUN: f64 = 3.0;

struct Range {
    origin: Point,
    across: Point,
    back: Point,
    w: f64,
    d: f64,
}

impl Range {
    fn new(card: &Card, mirror: bool) -> Result<Self, String> {
        let ring = tidy(&card.bodies[0].outline);
        if ring.len() != 4 {
            return Err("Il faut un contour rectangulaire.".into());
        }
        let (i, (a, b)) = edges(&ring)
            .enumerate()
            .min_by_key(|&(_, (a, b))| {
                (
                    (to_segment(card.entrance, a, b) * 1000.).round() as i64,
                    -(dist(a, b) * 1000.).round() as i64,
                    (a.x * 1000.).round() as i64,
                    (a.y * 1000.).round() as i64,
                )
            })
            .unwrap();
        let across = dir(a, b);
        let back = at(-across.y, across.x);
        let w = dist(a, b);
        let d = dist(b, ring[(i + 2) % 4]);
        if !(4.0 - 1e-6..=18.).contains(&w)
            || !(6.0 - 1e-6..=20.).contains(&d)
            || [a, b]
                .iter()
                .any(|&p| !ring.iter().any(|&q| dist(step(p, back, d), q) < 0.0005))
        {
            return Err("Rectangle ou dimensions hors du profil de maison.".into());
        }
        Ok(Self {
            origin: if mirror { b } else { a },
            across: if mirror {
                at(-across.x, -across.y)
            } else {
                across
            },
            back,
            w,
            d,
        })
    }

    fn point(&self, x: f64, y: f64) -> Point {
        step(step(self.origin, self.across, x), self.back, y)
    }

    fn flight(&self, y: f64, reverse: bool) -> Flight {
        let left = OUTER_WALL + 0.01;
        let low = self.point(left + STAIR_W / 2., y - 0.55);
        let high = self.point(left + STAIR_W / 2., y + RUN + 0.55);
        let (foot, head) = if reverse { (high, low) } else { (low, high) };
        Flight {
            outline: quad(self.point(left, y), self.across, self.back, STAIR_W, RUN),
            foot,
            head,
        }
    }
}

struct Floor<'a> {
    site: &'a Range,
    spaces: Vec<Space>,
    links: Vec<(usize, usize)>,
}

impl<'a> Floor<'a> {
    fn new(site: &'a Range) -> Self {
        Self {
            site,
            spaces: vec![],
            links: vec![],
        }
    }

    fn room(
        &mut self,
        kind: Use,
        x: f64,
        y: f64,
        end: f64,
        rear: f64,
        via: Option<usize>,
    ) -> usize {
        let site = self.site;
        let inset = |outer| if outer { OUTER_WALL } else { PARTITION / 2. };
        let width = end - x - inset(x == 0.) - inset(end == site.w);
        let depth = rear - y - inset(y == 0.) - inset(rear == site.d);
        let id = self.spaces.len();
        if let Some(other) = via {
            self.links.push((other.min(id), other.max(id)));
        }
        self.spaces.push(Space {
            kind,
            body: 0,
            zone: 0,
            part: Part::Room,
            area: width * depth,
            ring: quad(site.point(x, y), site.across, site.back, end - x, rear - y),
        });
        id
    }

    // One side of a common room. Share the remaining depth only after
    // accounting for every minimum, including the small end rooms.
    fn flank(
        &mut self,
        via: usize,
        x: f64,
        start: f64,
        end: f64,
        rooms: &[Use],
        rng: &mut Rng,
    ) -> Result<(), String> {
        let minimum = |kind| match kind {
            Privy | Closet => 1.45,
            Store => 1.85,
            Kitchen => 3.20,
            _ => 2.65,
        };
        let spare = end - start - rooms.iter().copied().map(minimum).sum::<f64>();
        if spare < -1e-6 {
            return Err("Profondeur insuffisante pour la desserte.".into());
        }
        let shares: Vec<_> = rooms
            .iter()
            .map(|kind| match kind {
                Privy | Closet => 0,
                Store => rng.int(2, 4),
                _ => rng.int(5, 9),
            })
            .collect();
        let total = shares.iter().sum::<u32>();
        let mut y = start;
        for (i, &kind) in rooms.iter().enumerate() {
            let next = if i + 1 == rooms.len() {
                end
            } else {
                mm(y + minimum(kind) + spare * f64::from(shares[i]) / f64::from(total))
            };
            // The shop can serve its own back store through the cross wall.
            let street = i == 0 && kind == Store && start > 0. && self.spaces[0].kind == Shop;
            self.room(
                kind,
                x,
                y,
                self.site.w,
                next,
                Some(if street { 0 } else { via }),
            );
            y = next;
        }
        Ok(())
    }

    fn finish(self, card: &Card, ground: bool, fixed: &Fixed) -> Result<Storey, String> {
        let rings: Vec<_> = self.spaces.iter().map(|s| s.ring.as_slice()).collect();
        let borders = doors::borders(&rings, |p| !card.neighbours.iter().any(|n| contains(n, p)));
        let mut doors = Vec::new();
        if ground {
            // Stay on the street frontage even when a party wall blocks part of it.
            let (at, along) = borders
                .iter()
                .filter(|b| {
                    b.a == 0
                        && b.b.is_none()
                        && b.free
                        && dot(dir(b.p, b.q), self.site.back).abs() < 1e-6
                        && to_segment(b.p, self.site.origin, self.site.point(self.site.w, 0.))
                            < 1e-6
                        && b.length() >= 1.7
                })
                .map(|b| {
                    let along = dir(b.p, b.q);
                    let t = dot(along, at(card.entrance.x - b.p.x, card.entrance.y - b.p.y));
                    (step(b.p, along, t.clamp(0.85, b.length() - 0.85)), along)
                })
                .min_by(|a, b| dist(a.0, card.entrance).total_cmp(&dist(b.0, card.entrance)))
                .ok_or("Façade d’entrée obstruée.")?;
            doors.push(Door {
                at,
                along,
                width: 1.,
                rooms: (0, None),
                front: true,
            });
        }
        for (a, b) in self.links {
            let wall = borders
                .iter()
                .find(|j| j.a == a && j.b == Some(b) && j.length() > 1.25)
                .ok_or("Mur disponible trop court pour la porte.")?;
            let along = dir(wall.p, wall.q);
            // Offset a jamb adjoining a thicker outside wall.
            let inset = |p| {
                if edges(&card.bodies[0].outline).any(|(u, v)| to_segment(p, u, v) < 0.001) {
                    OUTER_WALL
                } else {
                    PARTITION / 2.
                }
            };
            let at = step(
                wall.p,
                along,
                (wall.length() + inset(wall.p) - inset(wall.q)) / 2.,
            );
            if !fixed.clear(at, along, 0.9) {
                return Err("Escalier devant une porte.".into());
            }
            doors.push(Door {
                at,
                along,
                width: 0.9,
                rooms: (a, Some(b)),
                front: false,
            });
        }
        let windows = doors::windows(&self.spaces, &borders, &doors, fixed);
        let rooms = self
            .spaces
            .into_iter()
            .map(|mut s| {
                for f in &fixed.flights {
                    if contains(&s.ring, f.foot) {
                        s.area -= RUN * STAIR_W;
                    }
                }
                Room {
                    kind: s.kind,
                    body: s.body,
                    outline: s.ring,
                    area: s.area,
                    zone: None,
                }
            })
            .collect();
        let stairs = fixed
            .flights
            .iter()
            .map(|f| Stair {
                outline: f.outline.clone(),
                foot: f.foot,
                head: f.head,
            })
            .collect();
        Ok(Storey {
            rooms,
            doors,
            windows,
            stairs,
            ..Storey::default()
        })
    }
}

fn mm(m: f64) -> f64 {
    (m * 1000.).round() / 1000.
}

// In a cottage the hall includes the hearth. A deeper house can afford
// a distinct kitchen and a choice of where the private rooms branch off.
fn single(
    floor: &mut Floor<'_>,
    lead: Use,
    layout: &mut Rng,
    sizes: &mut Rng,
) -> Result<(), String> {
    let (w, d) = (floor.site.w, floor.site.d);
    if mm(w) < 5.9 || mm(d) < 7.8 {
        if lead == Shop {
            return Err("Place insuffisante pour isoler la boutique du logement.".into());
        }
        let y = mm(2.89 + (d - 6.) * 0.53 + sizes.range(0., 0.07));
        let x = mm(sizes.range(1.43, 1.51));
        floor.room(Hall, 0., 0., w, y, None);
        floor.room(Privy, 0., y, x, d, Some(0));
        floor.room(Chamber, x, y, w, d, Some(0));
    } else if lead == Hall && mm(w) >= 6. && mm(d) >= 8. && layout.chance(0.5) {
        let y = mm(d * sizes.range(0.475, 0.495));
        if layout.chance(0.5) {
            // Enter through a side lobby. Only the household passes through
            // the hall to the two back rooms.
            let x = mm(sizes.range(2., 2.05));
            let split = mm(w * 0.56);
            let stop = mm(y - sizes.range(1.5, 1.55));
            floor.room(Passage, 0., 0., x, stop, None);
            let hall = floor.room(Hall, x, 0., w, y, Some(0));
            floor.room(Privy, 0., stop, x, y, Some(0));
            floor.room(Chamber, 0., y, split, d, Some(hall));
            floor.room(Kitchen, split, y, w, d, Some(hall));
        } else {
            // A cross passage separates cooking and sleeping. With enough
            // frontage it serves a second bedroom beside the first.
            let x = mm(w * 0.55);
            let rear = mm(y + sizes.range(1.3, 1.4));
            let end = mm(w - sizes.range(1.5, 1.65));
            floor.room(Hall, 0., 0., x, y, None);
            floor.room(Kitchen, x, 0., w, y, Some(0));
            let passage = floor.room(Passage, 0., y, w, rear, Some(0));
            let split = if mm(w) >= 7.6 { mm(end / 2.) } else { end };
            floor.room(Chamber, 0., rear, split, d, Some(passage));
            if split < end {
                floor.room(Chamber, split, rear, end, d, Some(passage));
            }
            floor.room(Privy, end, rear, w, d, Some(passage));
        }
    } else if lead == Hall && layout.chance(0.5) {
        let x = mm(w * sizes.range(0.515, 0.525));
        floor.room(Hall, 0., 0., x, d, None);
        let mut rooms = vec![Kitchen, Privy, Chamber];
        if mm(d) >= 10. && layout.chance(0.7) {
            rooms.push(Chamber);
        }
        if layout.chance(0.5) {
            rooms.reverse();
        }
        floor.flank(0, x, 0., d, &rooms, sizes)?;
    } else {
        let y = mm(d * sizes.range(0.44, 0.47));
        let x = mm(w * 0.5 - sizes.range(0.56, 0.60));
        let right = mm(x + 1.35);
        let end = mm(d - sizes.range(1.65, 1.85));
        let separate = lead == Shop || mm(w) >= 7.6 && layout.chance(0.7);
        let span = if separate {
            mm(w - if lead == Shop { 1.8 } else { 2.8 })
        } else {
            w
        };
        floor.room(lead, 0., 0., span, y, None);
        if separate {
            floor.room(
                if lead == Shop { Store } else { Kitchen },
                span,
                0.,
                w,
                y,
                Some(0),
            );
        }
        let passage = floor.room(Passage, x, y, right, end, Some(0));
        floor.room(Privy, x, end, right, d, Some(passage));
        floor.room(Chamber, 0., y, x, d, Some(passage));
        floor.room(
            if separate && lead == Hall {
                Chamber
            } else {
                Kitchen
            },
            right,
            y,
            w,
            d,
            Some(passage),
        );
    }
    Ok(())
}

// The stair and its two clear ends occupy a single interval on both
// levels. The street room can either contain the stair or lead to it.
// Upstairs the landing also serves as a gallery along the bedrooms.
fn double(
    low: &mut Floor<'_>,
    high: &mut Floor<'_>,
    lead: Use,
    core: &mut Rng,
    layout: &mut Rng,
    sizes: &mut Rng,
) -> Result<Flight, String> {
    let (w, d) = (low.site.w, low.site.d);
    if mm(w) < 5.9 || mm(d) < 8.5 {
        return Err("Pas assez de place pour la volée et les deux paliers.".into());
    }
    // Both floors must agree on the stair, its clear ends and which
    // level contains the shopkeeper's kitchen, even on a partial reroll.
    let rear = core.chance(0.5);
    let shop = lead == Shop;
    let length = if !shop && mm(d) >= 9.8 && core.chance(0.65) {
        mm(core.range(6.55, 6.9))
    } else {
        mm(core.range(5.85, 6.1_f64.min(d - 2.65)))
    };
    let (start, end) = if rear {
        (mm(d - length), d)
    } else {
        (0., length)
    };
    let flight = low.site.flight(
        mm(start + core.range(1.4, length - RUN - 1.4)),
        core.chance(0.5),
    );
    let pantry = length >= 6.5 && layout.chance(0.7);
    let aisle = mm(sizes.range(2.60, 2.77));
    let x = if rear && !shop {
        mm(aisle + (w - 6.).max(0.) * 0.40)
    } else {
        mm(w * sizes.range(0.59, 0.62))
    };
    if shop && mm(w) >= 6. && mm(d) >= 9. && layout.chance(0.5) {
        if rear {
            // Stock at the street, leaving the full back for the household.
            let split = mm(w - sizes.range(1.7, 1.95));
            let hall_x = mm(w * 0.525);
            low.room(Shop, 0., 0., split, start, None);
            low.room(Store, split, 0., w, start, Some(0));
            let hall = low.room(Hall, 0., start, hall_x, d, Some(0));
            low.flank(hall, hall_x, start, d, &[Parlour, Privy], sizes)?;
        } else {
            // Domestic rooms share a side stair, clear of the sales room.
            let split = mm(sizes.range(2.95, 3.05));
            let stock = mm(end - sizes.range(1.65, 1.85));
            low.room(Shop, split, 0., w, stock, None);
            low.room(Store, split, stock, w, end, Some(0));
            let passage = low.room(Passage, 0., 0., split, end, Some(0));
            low.room(Privy, 0., end, 1.5, d, Some(passage));
            low.room(Kitchen, 1.5, end, w, d, Some(passage));
        }
    } else if !shop && mm(w) >= 7.6 && mm(d) >= 9.8 && layout.chance(0.5) {
        // Put a pantry beside the kitchen with its only door in the kitchen.
        let split = mm(w - sizes.range(1.7, 2.05));
        if rear {
            low.room(Hall, 0., 0., split, start, None);
            let passage = low.room(Passage, 0., start, x, d, Some(0));
            let kitchen = low.room(Kitchen, x, start, w, d - 1.5, Some(passage));
            low.room(Store, split, 0., w, start, Some(kitchen));
            low.room(Privy, x, d - 1.5, w, d, Some(passage));
        } else {
            let width = mm(w * 0.52);
            low.room(Hall, 0., 0., width, end, None);
            let kitchen = low.room(Kitchen, 0., end, split, d, Some(0));
            low.room(Store, split, end, w, d, Some(kitchen));
            low.flank(0, width, 0., end, &[Parlour, Privy], sizes)?;
        }
    } else {
        let access = if rear {
            low.room(lead, 0., 0., w, start, None);
            low.room(if shop { Hall } else { Passage }, 0., start, x, d, Some(0))
        } else {
            low.room(lead, 0., 0., x, end, None);
            let inner = if !shop && mm(w) >= 7.6 && !pantry {
                let split = mm(sizes.range(2.15, 2.55));
                low.room(Store, 0., end, split, d, Some(0));
                split
            } else {
                0.
            };
            low.room(
                if shop { Kitchen } else { Parlour },
                inner,
                end,
                w,
                d,
                Some(0),
            );
            0
        };
        let mut services = vec![if shop { Store } else { Kitchen }, Privy];
        if pantry {
            services.insert(1, Store);
        }
        if !shop && layout.chance(0.5) {
            services.reverse();
        }
        low.flank(access, x, start, end, &services, sizes)?;
    }

    // Stop the landing at the end of the stair bay to free a full-width
    // room on the opposite facade, or run the gallery the full depth.
    if layout.chance(0.5) {
        let (y, stop) = if rear { (0., start) } else { (end, d) };
        let kind = match (shop, rear) {
            (true, true) => Kitchen,
            (true, false) => Hall,
            _ => Parlour,
        };
        high.room(Landing, 0., start, aisle, end, None);
        high.room(kind, 0., y, w, stop, Some(0));
        let second = if shop && layout.chance(0.4) {
            Closet
        } else {
            Chamber
        };
        high.flank(0, aisle, start, end, &[Chamber, second], sizes)?;
        return Ok(flight);
    }

    let living = shop && !rear;
    let upper_x = if living {
        mm(w * sizes.range(0.52, 0.55))
    } else {
        aisle
    };
    high.room(
        if living { Hall } else { Landing },
        0.,
        0.,
        upper_x,
        d,
        None,
    );
    let mut rooms = vec![Chamber, Chamber];
    if shop && rear {
        rooms.insert(1, Kitchen);
    } else if layout.chance(0.5) {
        rooms.insert(1, Chamber);
    } else {
        rooms.insert(1, Closet);
    }
    high.flank(0, upper_x, 0., d, &rooms, sizes)?;
    Ok(flight)
}

pub(super) fn generate(card: &Card, seed: &str) -> Result<Plan, String> {
    generate_with_core(card, seed, seed)
}

pub(super) fn generate_with_core(card: &Card, seed: &str, core_seed: &str) -> Result<Plan, String> {
    let [body] = card.bodies.as_slice() else {
        return Err("Un seul corps est pris en charge.".into());
    };
    if !matches!(
        card.role.as_str(),
        "dwelling" | "dwelling.house" | "commerce.shop"
    ) || !(1..=2).contains(&body.floors)
    {
        return Err("Profil limité aux maisons et boutiques d’un ou deux niveaux.".into());
    }
    let recipe = crate::recipes::of(&card.role, 0.).ok_or("Rôle inconnu.")?;
    let stream = |s: &str| Rng::new(s).fork("pilot/house/v1").fork(&card.id);
    let rng = stream(seed);
    let mut layout = rng.fork("distribution");
    let mut sizes = rng.fork("dimensions");
    let mut core = stream(if body.floors == 2 { core_seed } else { seed }).fork("core");
    let site = Range::new(card, core.chance(0.5))?;
    let mut low = Floor::new(&site);
    let mut high = Floor::new(&site);
    let mut fixed = Fixed::default();
    if body.floors == 2 {
        fixed.flights.push(double(
            &mut low,
            &mut high,
            recipe.lead,
            &mut core,
            &mut layout,
            &mut sizes,
        )?);
    } else {
        single(&mut low, recipe.lead, &mut layout, &mut sizes)?;
    }
    let mut storeys = vec![low.finish(card, true, &fixed)?];
    if body.floors == 2 {
        storeys.push(high.finish(card, false, &fixed)?);
    }
    Ok(Plan {
        storeys,
        recipe: recipe.name,
        attic: false,
        skew: Skew::Axis,
        fallback: 0,
        score: 0.,
        faults: vec![],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Body, check, pilot};
    use std::collections::BTreeSet;

    fn sample(w: f64, d: f64, floors: u32, role: &str) -> Card {
        Card {
            id: "pilot/test".into(),
            role: role.into(),
            entrance: at(w / 2., -1.),
            neighbours: vec![],
            bodies: vec![Body {
                outline: vec![at(0., 0.), at(w, 0.), at(w, d), at(0., d)],
                floors,
                eave: None,
            }],
        }
    }

    #[test]
    fn bare_rooms_are_walkable_and_service_routes_vary() {
        // Count only connections between uses, ignoring mirrors and wall offsets.
        for (w, d, levels, role, minimum) in [
            (4., 6., 1, "dwelling", 1),
            (6., 8., 1, "dwelling", 4),
            (8., 10., 1, "dwelling.house", 4),
            (8., 10., 2, "dwelling", 6),
            (6., 9., 2, "commerce.shop", 6),
        ] {
            let card = sample(w, d, levels, role);
            let mut routes = BTreeSet::new();
            for seed in 0..96 {
                let plan = pilot::plan(&card, &seed.to_string()).unwrap();
                assert_eq!(plan.storeys.len(), levels as usize);
                assert!(!plan.attic && plan.fallback == 0);
                assert_eq!(
                    plan.recipe,
                    if role == "commerce.shop" {
                        "shop"
                    } else {
                        "house"
                    }
                );
                let mut links = vec![];
                for (i, s) in plan.storeys.iter().enumerate() {
                    assert!(s.furniture.is_empty() && !s.windows.is_empty());
                    assert_eq!(s.stairs.len(), levels as usize - 1);
                    for door in &s.doors {
                        if let (a, Some(b)) = door.rooms {
                            let (u, v) = (s.rooms[a].kind, s.rooms[b].kind);
                            links.push((i, u.min(v), u.max(v)));
                        }
                    }
                    for r in &s.rooms {
                        if matches!(r.kind, Chamber | Privy | Store) {
                            assert!(
                                r.area >= crate::programme::need(r.kind).area,
                                "{w}×{d} seed {seed} {r:?}"
                            );
                        }
                    }
                }
                links.sort_unstable();
                routes.insert(links);
                // pilot::plan has already checked the complete raster walk.
                assert!(check::outdoors(&plan.storeys[0]).is_empty());
            }
            assert!(routes.len() >= minimum, "{w}×{d} {role}: {routes:?}");
        }
    }

    #[test]
    fn locked_floor_still_serves_a_rerolled_floor() {
        for (w, d, role) in [(6., 9., "commerce.shop"), (8., 10., "dwelling")] {
            let card = sample(w, d, 2, role);
            for n in 0..16 {
                let core = n.to_string();
                let mut plan = generate(&card, &core).unwrap();
                let next = generate_with_core(&card, "other", &core).unwrap();
                let level = n % 2;
                plan.storeys[level] = next.storeys[level].clone();
                pilot::validate(&card, &plan).unwrap();
                assert!(check::walk(&plan).is_empty());
                assert_eq!(
                    plan.storeys
                        .iter()
                        .flat_map(|s| &s.rooms)
                        .filter(|r| r.kind == Kitchen)
                        .count(),
                    1
                );
            }
        }
    }

    #[test]
    fn street_axis_ignores_starting_corner_and_winding() {
        let mut card = sample(8., 10., 2, "dwelling");
        let turn = |p: Point| at(20. + 0.8 * p.x - 0.6 * p.y, 3. + 0.6 * p.x + 0.8 * p.y);
        card.entrance = turn(card.entrance);
        for p in &mut card.bodies[0].outline {
            *p = turn(*p);
        }
        let first = pilot::plan(&card, "42").unwrap();
        card.bodies[0].outline.rotate_left(1);
        card.bodies[0].outline.reverse();
        let other = pilot::plan(&card, "42").unwrap();
        assert_eq!(
            serde_json::to_string(&first).unwrap(),
            serde_json::to_string(&other).unwrap()
        );
    }

    #[test]
    fn blocked_frontage_is_not_silently_replaced_by_a_back_door() {
        let mut card = sample(6., 8., 1, "dwelling");
        card.neighbours
            .push(vec![at(0., 0.), at(0., -2.), at(6., -2.), at(6., 0.)]);
        assert!(generate(&card, "1").is_err());
    }
}
