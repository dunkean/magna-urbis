//! A fortified precinct in local metres. The caller supplies the site and
//! connects its gate to an outside road, whether rural or urban.
use super::{Point, activities, at, dist, g};
use crate::{
    rng::Rng,
    settlements::{activities::ActivityBuilding, installations::Ground},
    urban::{Shape, parcels::standalone},
};

pub(super) const LANE_WIDTH: f64 = 4.5;
const COURT_JOIN: f64 = 20.0;
const WALL_CLEARANCE: f64 = 6.0;
const BUILDING_GAP: f64 = 2.5;

fn point(x: f64, y: f64) -> Point {
    Point { x, y }
}

#[derive(Clone, Copy)]
struct Rect {
    centre: Point,
    width: f64,
    depth: f64,
}

impl Rect {
    fn new(x: f64, y: f64, width: f64, depth: f64) -> Self {
        Self {
            centre: point(x, y),
            width,
            depth,
        }
    }

    fn shape(self, margin: f64) -> Shape {
        let (x, y) = (self.centre.x, self.centre.y);
        let (w, d) = (self.width * 0.5 + margin, self.depth * 0.5 + margin);
        g::rectangle(x - w, y - d, x + w, y + d)
    }

    fn overlaps(self, other: Self, gap: f64) -> bool {
        (self.centre.x - other.centre.x).abs() < (self.width + other.width) * 0.5 + gap
            && (self.centre.y - other.centre.y).abs() < (self.depth + other.depth) * 0.5 + gap
    }

    fn behind(self, width: f64, depth: f64, offset: f64) -> Self {
        Self::new(
            self.centre.x + offset,
            self.centre.y + (self.depth + depth) * 0.5 - COURT_JOIN,
            width,
            depth,
        )
    }

    fn beside(self, width: f64, depth: f64, side: f64, offset: f64) -> Self {
        Self::new(
            self.centre.x + side * ((self.width + width) * 0.5 - COURT_JOIN),
            self.centre.y + offset,
            width,
            depth,
        )
    }
}

struct Court {
    ground: Rect,
    parent: Option<usize>,
    junction: Point,
}

impl Court {
    fn new(ground: Rect, parent: Option<usize>) -> Self {
        Self {
            ground,
            parent,
            junction: ground.centre,
        }
    }
}

pub(in crate::urban) struct Fort {
    origin: Point,
    u: Point,
    v: Point,
    curtain: Shape,
    courts: Vec<Court>,
    lanes: Vec<Vec<Point>>,
    parade: Rect,
    castle: Rect,
    tower_house: bool,
    barracks_area: f64,
    population: u32,
}

impl Fort {
    pub(in crate::urban) fn generate(
        key: &str,
        culture: &str,
        origin: Point,
        angle: f64,
        population: u32,
        ground: &dyn Ground,
    ) -> Option<(Self, Yard)> {
        [false, true].into_iter().find_map(|extra_court| {
            let fort = Self::draft(key, origin, angle, population, ground, extra_court)?;
            let yard = fort.pack(culture, key, ground)?;
            Some((fort, yard))
        })
    }

    fn draft(
        key: &str,
        origin: Point,
        angle: f64,
        population: u32,
        ground: &dyn Ground,
        extra_court: bool,
    ) -> Option<Self> {
        let (sin, cos) = angle.sin_cos();
        let (u, v) = (point(cos, sin), point(-sin, cos));
        let world = |p: Point| at(at(origin, u, p.x), v, p.y);
        // Keep the plan and the allocation draw stable as alternative sites
        // are tried. Terrain can change the court arrangement and its handedness.
        let mut rng = Rng::new(key).fork("garrison-plan");
        let people = population.clamp(24, 6_000);
        let scale = f64::from(people).sqrt();
        let width = (59.0 + 1.65 * scale) * rng.range(0.90, 1.12);
        let depth = (55.0 + 1.05 * scale) * rng.range(0.88, 1.12);
        let high = |x, y| ground.height_at(world(point(x, y)));
        let across = high(34.0, 25.0) - high(-34.0, 25.0);
        let rise = high(0.0, 55.0) - high(0.0, -45.0);
        let side = if across.abs() > 5.0 {
            across.signum()
        } else if rng.chance(0.5) {
            -1.0
        } else {
            1.0
        };
        let terraced = rng.chance(if rise > 12.0 { 0.72 } else { 0.22 });
        let winged = !terraced && rng.chance(0.48);
        let compact = !terraced && !winged && people < 1_300 && rng.chance(0.65);
        // A single ward holds the command buildings and the barracks itself.
        let room = if compact { 1.0 + scale * 0.005 } else { 1.0 };
        let first = Rect::new(
            0.0,
            -depth * 0.30,
            width * if terraced { 0.80 } else { room },
            depth * if winged { 0.82 } else { room },
        );
        let mut courts = vec![Court::new(first, None)];
        if terraced {
            let middle = first.behind(width, depth * 0.78, side * width * 0.23);
            courts.push(Court::new(middle, Some(0)));
        } else if winged {
            let wing = first.beside(width * 0.75, depth * 1.06, side, depth * 0.31);
            courts.push(Court::new(wing, Some(0)));
        }

        let command = if compact {
            0
        } else {
            let parent = courts.len() - 1;
            let command = courts[parent].ground.behind(
                (width * if terraced { 0.58 } else { 0.72 }).max(53.0),
                (depth * 0.68).max(54.0),
                side * width * (if terraced { -0.22 } else { 0.19 }),
            );
            courts.push(Court::new(command, Some(parent)));
            courts.len() - 1
        };
        // If the original courts cannot house the garrison on this ground,
        // add a ward and pack the whole precinct with the same area target.
        if people >= 1_300 || extra_court {
            let lower = first.beside(width * 0.70, depth * 0.84, -side, depth * 0.17);
            courts.push(Court::new(lower, Some(0)));
            if people >= 3_600 || extra_court && people >= 1_300 {
                let upper = lower.behind(width * 0.71, depth * 0.84, -side * width * 0.14);
                courts.push(Court::new(upper, Some(courts.len() - 1)));
            }
        }

        let ward = courts[command].ground;
        let tower_house = people < 180 || (terraced && rng.chance(0.30));
        let keep_width = (32.0 + scale * 0.48).min(ward.width - 18.0);
        let keep_depth = (26.0 + scale * 0.38).min(ward.depth - 23.0);
        let castle = Rect::new(
            ward.centre.x
                + side * (ward.width - keep_width - 16.0).max(0.0) * rng.range(0.18, 0.43),
            ward.centre.y + (ward.depth - keep_depth) * 0.5 - 8.0,
            keep_width,
            keep_depth,
        );
        if !compact {
            courts[command].junction =
                point(castle.centre.x, castle.centre.y - castle.depth * 0.5 - 6.0);
        } else {
            courts[0].junction.y =
                (castle.centre.y - castle.depth * 0.5 - 15.0).min(first.centre.y - 4.0);
        }
        let parade = Rect::new(
            courts[0].junction.x + rng.range(-0.15, 0.15) * first.width,
            courts[0].junction.y,
            first.width * rng.range(0.36, 0.52),
            first.depth * rng.range(0.24, 0.39),
        );

        let shapes: Vec<_> = courts.iter().map(|court| court.ground.shape(0.0)).collect();
        let mut outline = g::union(&shapes);
        if outline.len() != 1 {
            return None;
        }
        let mut curtain = outline.pop()?;
        // Shape the salients to suit the room outside the courts. A cut at a
        // re-entrant corner would add land outside the connected precinct.
        curtain.outer = chamfer(&curtain.outer, &mut rng, terraced);
        let entrance = point(
            first.centre.x + first.width * rng.range(-0.30, 0.30),
            first.centre.y - first.depth * 0.5,
        );
        let gate = edges(&curtain.outer)
            .map(|(a, b)| g::distance(entrance, a, b))
            .min_by(|a, b| a.0.total_cmp(&b.0))?
            .2;
        let mut lanes = vec![vec![gate, courts[0].junction]];
        for (i, court) in courts.iter().enumerate().skip(1) {
            let parent = court.parent?;
            let join = g::intersection(&shapes[parent], &shapes[i])
                .first()
                .map(g::centroid)?;
            lanes.push(vec![courts[parent].junction, join, court.junction]);
        }
        // The clipped curtain must still enclose the network of courts.
        if lanes.iter().any(|lane| {
            lane.windows(2)
                .any(|p| !g::segment_within(&curtain, p[0], p[1]))
        }) {
            return None;
        }
        Some(Self {
            origin,
            u,
            v,
            curtain,
            courts,
            lanes,
            parade,
            castle,
            tower_house,
            barracks_area: (f64::from(people)
                * Rng::new(key).fork("garrison-capacity").range(1.95, 2.45))
            .max(90.0),
            population: people,
        })
    }

    fn world(&self, p: Point) -> Point {
        at(at(self.origin, self.u, p.x), self.v, p.y)
    }

    pub(in crate::urban) fn perimeter(&self) -> Vec<Point> {
        self.curtain.outer.iter().map(|&p| self.world(p)).collect()
    }

    pub(super) fn lanes(&self) -> impl Iterator<Item = Vec<Point>> + '_ {
        self.lanes
            .iter()
            .map(|lane| lane.iter().map(|&p| self.world(p)).collect())
    }

    fn pack(&self, culture: &str, key: &str, ground: &dyn Ground) -> Option<Yard> {
        let mut rng = Rng::new(key).fork("garrison-allocation");
        let castle = self.castle;
        let (role, width, depth, position) = if self.tower_house {
            (
                "defence.keep",
                castle.width.min(29.0),
                castle.depth.min(27.5),
                point(castle.centre.x, castle.centre.y + 3.0),
            )
        } else {
            ("defence.castle", castle.width, castle.depth, castle.centre)
        };
        let mut castle_parts = standalone::parts(
            role,
            culture,
            self.world(position),
            self.u,
            self.v,
            width,
            depth,
            0.85,
            key,
        )?;
        if self.tower_house {
            let hall = Rect::new(
                castle.centre.x,
                castle.centre.y - castle.depth * 0.5 + 4.8,
                castle.width * 0.81,
                8.0,
            );
            castle_parts.push((self.world_shape(hall.shape(0.0)), "hall"));
        }
        if !castle_parts
            .iter()
            .all(|(shape, _)| activities::ground_fits(&shape.outer, culture, ground))
        {
            return None;
        }
        let mut dependencies = vec![];

        let mut pads = vec![];
        let long_ranges = rng.chance(0.47);
        for (index, court) in self.courts.iter().enumerate() {
            // Cadences and frontage directions belong to the court. A company
            // may occupy a long range, or the same ground may carry several
            // shorter barracks facing the lane or the open yard.
            let lengths = if long_ranges ^ (index > 0 && rng.chance(0.32)) {
                (23.0, 34.0)
            } else {
                (13.0, 21.0)
            };
            let length = rng.range(lengths.0, lengths.1);
            let depth = rng.range(7.5, 11.5);
            let along_x = rng.chance(0.5);
            court_pads(court, along_x, length, depth, 0.0, &mut rng, &mut pads);
            court_pads(
                court,
                !along_x,
                length.min(18.0),
                depth,
                12.0,
                &mut rng,
                &mut pads,
            );
        }
        pads.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut occupied = vec![];
        let mut free = vec![];
        let mut area = 0.0;
        for (_, pad) in pads {
            if !self.pad_clear(pad) || occupied.iter().any(|&p| pad.overlaps(p, BUILDING_GAP)) {
                continue;
            }
            let body = self.world_shape(pad.shape(0.0));
            if !activities::ground_fits(&body.outer, culture, ground) {
                continue;
            }
            if area < self.barracks_area {
                dependencies.push(("military_barracks", "barracks", body));
                area += pad.width * pad.depth;
                occupied.push(pad);
            } else {
                free.push(pad);
            }
        }
        // Steep ground can leave a row empty even after expanding the circuit.
        if area < self.barracks_area * 0.70 {
            return None;
        }
        let gate = self.lanes[0][0];
        let store_count = self.population.div_ceil(480).min(8);
        let mut logistics = vec![
            ("border_guardpost", "hall", gate),
            ("arsenal", "hall", castle.centre),
        ];
        logistics.extend((0..store_count).map(|i| {
            let court = &self.courts[i as usize % self.courts.len()];
            ("granary_ground", "barn", court.junction)
        }));
        if self.population > 300
            && rng.chance(0.70)
            && activities::allowed(culture, "military_stable")
        {
            logistics.push(("military_stable", "stable-range", gate));
        }
        if self.population > 450 && rng.chance(0.53) && activities::allowed(culture, "chapel_nave")
        {
            logistics.push(("chapel_nave", "nave", castle.centre));
        }
        for (role, label, near) in logistics {
            let Some((index, &pad)) = free
                .iter()
                .enumerate()
                .min_by(|(_, a), (_, b)| dist(near, a.centre).total_cmp(&dist(near, b.centre)))
            else {
                break;
            };
            let body = Rect::new(
                pad.centre.x,
                pad.centre.y,
                pad.width * 0.84,
                pad.depth * 0.84,
            );
            let body = self.world_shape(body.shape(0.0));
            free.swap_remove(index);
            if activities::ground_fits(&body.outer, culture, ground) {
                dependencies.push((role, label, body));
                free.retain(|p| !p.overlaps(pad, BUILDING_GAP));
            }
        }
        Some(Yard {
            castle_parts,
            dependencies,
        })
    }

    fn world_shape(&self, shape: Shape) -> Shape {
        Shape {
            outer: shape.outer.into_iter().map(|p| self.world(p)).collect(),
            holes: vec![],
        }
    }

    fn pad_clear(&self, pad: Rect) -> bool {
        if pad.overlaps(self.parade, 2.0) || pad.overlaps(self.castle, 3.0) {
            return false;
        }
        let ring = pad.shape(0.0).outer;
        if !edges(&ring).all(|(a, b)| g::segment_within(&self.curtain, a, b)) {
            return false;
        }
        let paved = pad.shape(LANE_WIDTH * 0.5 + 1.5);
        self.lanes.iter().flat_map(|lane| lane.windows(2)).all(|p| {
            !p.iter().any(|&v| g::contains(&paved, v))
                && edges(&paved.outer).all(|(a, b)| g::segment_hit(a, b, p[0], p[1]).is_none())
        })
    }
}

fn court_pads(
    court: &Court,
    along_x: bool,
    length: f64,
    depth: f64,
    penalty: f64,
    rng: &mut Rng,
    pads: &mut Vec<(f64, Rect)>,
) {
    let rect = court.ground;
    let (major, minor) = if along_x {
        (rect.width, rect.depth)
    } else {
        (rect.depth, rect.width)
    };
    let (major, minor) = (major - 2.0 * WALL_CLEARANCE, minor - 2.0 * WALL_CLEARANCE);
    let cols = rows(major, length, BUILDING_GAP + 1.0);
    for y in rows(minor, depth, BUILDING_GAP + 2.0) {
        for &x in &cols {
            let w = length * rng.range(0.84, 1.0);
            let d = depth * rng.range(0.86, 1.0);
            let (x, y, w, d) = if along_x { (x, y, w, d) } else { (y, x, d, w) };
            let pad = Rect::new(rect.centre.x + x, rect.centre.y + y, w, d);
            let score = penalty + dist(pad.centre, court.junction) * 0.12 + rng.range(0.0, 5.0);
            pads.push((score, pad));
        }
    }
}

fn rows(span: f64, body: f64, gap: f64) -> Vec<f64> {
    let count = ((span + gap) / (body + gap)).floor() as u32;
    let reach = (span - body) * 0.5;
    match count {
        0 => vec![],
        1 if reach > 3.0 => vec![-reach, 0.0, reach],
        1 => vec![0.0],
        _ => (0..count)
            .map(|i| reach * (2.0 * f64::from(i) / f64::from(count - 1) - 1.0))
            .collect(),
    }
}

/// Keep the placed footprints separate from massing. The wall stage only
/// needs the footprint and road plan to make the same siting decision.
pub(in crate::urban) struct Yard {
    castle_parts: Vec<(Shape, &'static str)>,
    dependencies: Vec<(&'static str, &'static str, Shape)>,
}

impl Yard {
    pub(in crate::urban) fn buildings(self, culture: &str, key: &str) -> Vec<ActivityBuilding> {
        let mut buildings =
            activities::labelled_buildings("defence.castle", culture, key, self.castle_parts);
        for (role, label, body) in self.dependencies {
            let seed = format!("{key}/garrison/{}", buildings.len());
            buildings.extend(activities::labelled_buildings(
                role,
                culture,
                &seed,
                vec![(body, label)],
            ));
        }
        buildings
    }
}

fn edges(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    ring.iter()
        .copied()
        .zip(ring.iter().copied().cycle().skip(1))
}

fn chamfer(ring: &[Point], rng: &mut Rng, terraced: bool) -> Vec<Point> {
    let ccw = g::signed(ring).is_sign_positive();
    let mut cut = Vec::new();
    for (i, &b) in ring.iter().enumerate() {
        let a = ring[(i + ring.len() - 1) % ring.len()];
        let c = ring[(i + 1) % ring.len()];
        let turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        let radius = dist(a, b).min(dist(b, c)) * 0.33;
        if turn.abs() > 0.01
            && turn.is_sign_positive() == ccw
            && radius > 4.0
            && rng.chance(if terraced { 0.85 } else { 0.57 })
        {
            let length = rng.range(4.0, 11.5).min(radius);
            cut.push(at(b, super::unit(b, a), length));
            cut.push(at(b, super::unit(b, c), length));
        } else {
            cut.push(b);
        }
    }
    cut
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::Surface;
    use std::collections::BTreeSet;

    #[test]
    fn the_same_garrison_can_have_different_courts_and_numbers_of_barracks() {
        let height = [120.0; 64];
        let wet = [0; 64];
        let flat = Surface {
            geometry: None,
            width: 3_000.0,
            n: 8,
            height: &height,
            water: &wet,
            interpolation: Default::default(),
        };
        let origin = point(1500.0, 1500.0);
        let mut court_counts = BTreeSet::new();
        let mut barracks_counts = BTreeSet::new();
        for i in 0..10 {
            let seed = format!("fort-variation-{i}");
            let (fort, yard) = Fort::generate(&seed, "european-organic", origin, 0.0, 980, &flat)
                .expect("connected courts");
            let yard = yard.buildings("european-organic", &seed);
            assert!(yard.iter().any(|b| b.look == "keep"), "{seed}");
            court_counts.insert(fort.courts.len());
            barracks_counts.insert(yard.iter().filter(|b| b.look == "barracks").count());
            let curtain = Shape {
                outer: fort.perimeter(),
                holes: vec![],
            };
            for (i, body) in yard.iter().enumerate() {
                let shape = Shape {
                    outer: body.ring.clone(),
                    holes: vec![],
                };
                assert!(
                    edges(&shape.outer).all(|(a, b)| g::segment_within(&curtain, a, b)),
                    "{seed}: {}",
                    body.look
                );
                for other in &yard[..i] {
                    let other = Shape {
                        outer: other.ring.clone(),
                        holes: vec![],
                    };
                    assert!(
                        g::intersection(&shape, &other)
                            .iter()
                            .map(g::area)
                            .sum::<f64>()
                            < 0.05,
                        "{seed}: overlapping bodies"
                    );
                }
            }
        }
        assert!(court_counts.len() >= 3, "{court_counts:?}");
        assert!(barracks_counts.len() >= 4, "{barracks_counts:?}");
    }

    #[test]
    fn a_larger_garrison_adds_ground_and_more_barracks() {
        let height = [120.0; 64];
        let wet = [0; 64];
        let flat = Surface {
            geometry: None,
            width: 3_000.0,
            n: 8,
            height: &height,
            water: &wet,
            interpolation: Default::default(),
        };
        let origin = point(1500.0, 1500.0);
        let measure = |population| {
            let seed = "the-same-garrison";
            let (fort, yard) =
                Fort::generate(seed, "european-organic", origin, 0.0, population, &flat)
                    .expect("connected courts");
            let yard = yard.buildings("european-organic", seed);
            let count = yard.iter().filter(|b| b.look == "barracks").count();
            let circuit = edges(&fort.curtain.outer)
                .map(|(a, b)| dist(a, b))
                .sum::<f64>();
            (count, circuit, fort.courts.len())
        };
        let small = measure(160);
        let large = measure(2_400);
        assert!(
            small.0 >= 1 && large.0 > small.0 * 3,
            "{small:?} -> {large:?}"
        );
        assert!(
            large.1 > small.1 * 1.4 && large.2 > small.2,
            "{small:?} -> {large:?}"
        );
    }
}
