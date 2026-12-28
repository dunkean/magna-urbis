//! A site is surveyed on the axes of its footprint. Keep its actual boundary for the
//! plan and fit the objects in a clear rectangle inside it, even in a bend or a disc.
use crate::cut::Frame;
use crate::geometry::{Point, at, contains, dir, dist, dot, edges, lerp, signed_area, to_segment};
use crate::{Card, Door, Fitting, Item::*, Plan, Room, Skew, Storey, Use};

struct Plot {
    frame: Frame,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

// The largest box of the frame's aspect ratio at a sample point. Distance to the
// nearest segment in scaled coordinates gives a safe square in that metric.
impl Plot {
    fn new(ring: &[Point], entrance: Point) -> Self {
        let frame = Frame::of(ring);
        let (w, h) = (frame.length().max(1e-6), frame.depth().max(1e-6));
        let scaled: Vec<_> = ring.iter().map(|&p| at((dot(p, frame.u) - frame.lo.x) / w, (dot(p, frame.v) - frame.lo.y) / h)).collect();
        let mut best = (0., 0.5, 0.5);
        for i in [5, 1, 2, 3, 4, 6, 7, 8, 9] {
            for j in [5, 1, 2, 3, 4, 6, 7, 8, 9] {
                let p = at(i as f64 / 10., j as f64 / 10.);
                if !contains(&scaled, p) {
                    continue;
                }
                let clear = edges(&scaled)
                    .map(|(a, b)| {
                        // Minimum L-infinity distance is at an endpoint or a diagonal crossing.
                        let d = |q: Point| (p.x - q.x).abs().max((p.y - q.y).abs());
                        let mut gap = d(a).min(d(b));
                        for sign in [-1., 1.] {
                            let cross = |q: Point| q.x - p.x + sign * (q.y - p.y);
                            let (u, v) = (cross(a), cross(b));
                            if u * v < 0. {
                                gap = gap.min(d(lerp(a, b, u / (u - v))))
                            }
                        }
                        gap
                    })
                    .fold(1., f64::min);
                if clear > best.0 {
                    best = (clear, p.x, p.y);
                }
                if best.0 >= 0.499 {
                    break;
                }
            }
            if best.0 >= 0.499 {
                break;
            }
        }
        let (r, x, y) = best;
        let (x, y) = (frame.lo.x + x * w, frame.lo.y + y * h);
        let sign = if dot(entrance, frame.v) > y { -1. } else { 1. };
        Self { frame, x, y, w: sign * 1.98 * r * w, h: sign * 1.98 * r * h }
    }
    fn point(&self, x: f64, y: f64) -> Point {
        self.frame.point(self.x + (x - 0.5) * self.w, self.y + (y - 0.5) * self.h)
    }
    fn rect(&self, x: f64, y: f64, w: f64, h: f64) -> Vec<Point> {
        vec![self.point(x - w / 2., y - h / 2.), self.point(x + w / 2., y - h / 2.), self.point(x + w / 2., y + h / 2.), self.point(x - w / 2., y + h / 2.)]
    }
    /// Round on the ground, whatever the shape of the site: `r` is a share of its short side.
    fn disc(&self, x: f64, y: f64, r: f64) -> Vec<Point> {
        let short = self.w.abs().min(self.h.abs());
        let (rx, ry) = (r * short / self.w.abs(), r * short / self.h.abs());
        (0..16)
            .map(|k| {
                let a = k as f64 * std::f64::consts::TAU / 16.;
                self.point(x + rx * a.cos(), y + ry * a.sin())
            })
            .collect()
    }
    // A site assembled from ranges or drums already has its layout. Each part
    // carries just the objects of its own rank, never a miniature of the whole.
    fn part(&self, out: &mut Vec<Fitting>, family: &str, index: usize, principal: bool, centre: Point) -> bool {
        let mut fill = |kind, outline: Vec<Point>| out.push(Fitting { kind, outline });
        match family {
            "barrow" if !principal => fill(Stone, self.rect(0.5, 0.5, 0.89, 0.67)),
            "stupa" if !principal => {
                fill(Path, self.rect(0.5, 0.5, 0.98, 0.96));
                for x in [0.09, 0.91] {
                    fill(Pillar, self.rect(x, 0.5, 0.08, 0.21));
                }
            }
            "forum" => {
                let inward = if (dot(centre, self.frame.v) - self.y) * self.h > 0. { 0.82 } else { 0.18 };
                for k in 0..5 {
                    let x = 0.1 + k as f64 * 0.2;
                    fill(Pillar, self.rect(x, inward, 0.05, 0.16));
                    fill(Counter, self.rect(x, 1. - inward, 0.16, 0.24));
                }
            }
            "kiln" if principal && self.frame.length() > 1.3 * self.frame.depth() => {
                fill(Logs, self.rect(0.25, 0.5, 0.32, 0.75));
                fill(Workbench, self.rect(0.75, 0.5, 0.32, 0.45));
            }
            "ghat" if index >= 3 => fill(Altar, self.rect(0.5, 0.5, 0.51, 0.43)),
            "ghat" => fill([LowerStep, Tread, UpperStep][index], self.rect(0.5, 0.5, 0.99, 0.98)),
            "stepwell" | "basin" => {
                let x = dot(centre, self.frame.u);
                let y = dot(centre, self.frame.v);
                let inward = if (y - self.y) * self.h > 0. { 1. } else { -1. };
                if self.frame.length() < 1.45 * self.frame.depth() && (x - self.x).abs() > self.w.abs() * 0.55 {
                    fill(Pillar, self.rect(0.5, 0.5, 0.5, 0.5));
                } else {
                    for (i, k) in [UpperStep, LandingSlab, Tread, LowerStep].into_iter().enumerate() {
                        fill(k, self.rect(0.5, 0.5 + inward * (i as f64 - 1.5) / 4., 0.99, 0.25));
                    }
                }
            }
            _ => return false,
        }
        true
    }

    fn lay(&self, out: &mut Vec<Fitting>, family: &str, main: bool, many: bool) {
        if self.w * self.h < 1e-8 {
            return;
        }
        let mut put = |kind, x, y, w, h| out.push(Fitting { kind, outline: if h == 0. { self.disc(x, y, w) } else { self.rect(x, y, w, h) } });
        let pair = [0.12, 0.88];
        match family {
            "grove" | "moot" | "stupa" | "well" | "monument" | "shrine" | "apiary" => {
                if many && family == "grove" {
                    put(if main { Altar } else { Tree }, 0.5, 0.5, 0.39, 0.);
                    return;
                }
                let (centre, rim) = match family {
                    "grove" => (Altar, Tree),
                    "moot" => (Tree, Bench),
                    "stupa" => (Stone, Pillar),
                    "well" => (Font, Stone),
                    "monument" => (Statue, Stone),
                    "apiary" => (Tree, Barrel),
                    _ => (Altar, Pillar),
                };
                if family == "stupa" {
                    put(Path, 0.5, 0.5, 0.44, 0.);
                }
                let n = if family == "well" { 12 } else { 8 };
                for k in 0..n {
                    if k == 0 && family != "well" {
                        continue;
                    }
                    let a = k as f64 * std::f64::consts::TAU / n as f64;
                    put(rim, 0.5 + 0.407 * a.sin(), 0.5 - 0.407 * a.cos(), if family == "grove" { 0.09 } else { 0.052 }, 0.);
                }
                put(centre, 0.5, 0.5, if family == "grove" { 0.11 } else { 0.25 }, 0.);
            }
            "stepwell" | "basin" | "ghat" | "steps" | "terrace" => {
                let steps = matches!(family, "steps" | "terrace");
                let end = if steps {
                    0.96
                } else if family == "stepwell" {
                    0.66
                } else {
                    0.38
                };
                if !steps {
                    put(Pool, 0.5, (1. + end) / 2., 0.92, 0.99 - end);
                }
                let flight = [UpperStep, LandingSlab, Tread, LowerStep];
                for (i, &kind) in flight.iter().enumerate() {
                    let y = (i as f64 + 0.5) * end / 4.;
                    let width = if family == "stepwell" && i != 1 { 0.45 } else { 0.92 };
                    put(if steps { flight[3 - i] } else { kind }, 0.5, y, width, end / 4.);
                }
            }
            "forum" | "plaza" | "arena" | "pit" => {
                if many && family == "arena" {
                    for i in 0..3 {
                        put(Tier, 0.5, 0.2 + i as f64 * 0.3, 0.94, 0.19);
                    }
                    return;
                }
                for x in pair {
                    if family == "forum" {
                        for i in 0..5 {
                            put(Pillar, if x < 0.5 { 0.23 } else { 0.77 }, 0.1 + i as f64 * 0.2, 0.033, 0.);
                        }
                        for i in 0..4 {
                            put(Counter, x, 0.2 + i as f64 * 0.2, 0.14, 0.14);
                        }
                    } else {
                        put(if family == "plaza" { Bench } else { Tier }, x, 0.5, 0.13, 0.86);
                    }
                }
                if family == "plaza" {
                    put(Font, 0.5, 0.5, 0.1, 0.);
                }
                if matches!(family, "arena" | "pit") {
                    put(Sand, 0.5, 0.5, 0.55, 0.87);
                }
            }
            "arch" => {
                if many {
                    put(Pier, 0.5, 0.5, 0.87, 0.84);
                } else {
                    put(Path, 0.5, 0.5, 0.45, 0.96);
                    for x in [0.16, 0.84] {
                        put(Pier, x, 0.5, 0.22, 0.82);
                    }
                }
            }
            "barrow" | "cache" | "tunnel" => {
                put(Path, 0.5, 0.24, 0.22, 0.47);
                for x in [0.35, 0.65] {
                    put(Stone, x, 0.23, 0.07, 0.45);
                }
                put(Dais, 0.5, 0.7, 0.28, 0.);
                put(
                    match family {
                        "barrow" => Grave,
                        "cache" => Crates,
                        _ => Path,
                    },
                    0.5,
                    0.71,
                    0.17,
                    0.34,
                );
            }
            "kiln" | "charcoal" | "pyre" => {
                put(Logs, 0.17, 0.46, 0.22, 0.72);
                put(if family == "pyre" { Fire } else { Furnace }, 0.65, 0.61, 0.28, 0.);
                put(Stokemouth, 0.65, 0.23, 0.21, 0.21);
            }
            "pen" | "fence" | "ruin" => {
                let wall = if family == "ruin" { Rubble } else { Rail };
                for x in [0.04, 0.96] {
                    put(wall, x, 0.52, 0.05, 0.91);
                }
                put(wall, 0.5, 0.95, 0.86, 0.05);
                for x in [0.2, 0.8] {
                    put(wall, x, 0.05, 0.37, 0.05);
                }
                if family == "pen" {
                    put(Trough, 0.22, 0.54, 0.16, 0.56);
                    put(Hay, 0.73, 0.69, 0.15, 0.);
                } else if family == "ruin" {
                    put(Rubble, 0.53, 0.73, 0.07, 0.42);
                    put(Rubble, 0.26, 0.52, 0.4, 0.06);
                    put(Rubble, 0.84, 0.4, 0.21, 0.07);
                    put(Stone, 0.33, 0.31, 0.07, 0.);
                }
            }
            "quarry" => {
                for (i, k) in [UpperStep, LandingSlab, Tread].iter().enumerate() {
                    put(*k, 0.5, 0.88 - i as f64 * 0.16, 0.94 - i as f64 * 0.12, 0.15);
                }
                put(Stone, 0.25, 0.2, 0.29, 0.2);
                put(Crates, 0.83, 0.24, 0.19, 0.22);
            }
            "crossing" | "landing" | "shipyard" | "channel" | "ropewalk" => {
                let water = matches!(family, "landing" | "shipyard" | "channel");
                put(if water { Pool } else { Path }, 0.5, 0.5, 0.98, 0.53);
                for y in pair {
                    put(
                        match family {
                            "shipyard" => Logs,
                            "ropewalk" => Rack,
                            _ => Rail,
                        },
                        0.5,
                        y,
                        0.92,
                        0.08,
                    );
                }
                match family {
                    "landing" => {
                        put(Stage, 0.32, 0.5, 0.61, 0.42);
                        for y in [0.32, 0.68] {
                            put(Pier, 0.6, y, 0.044, 0.);
                        }
                    }
                    "shipyard" => {
                        for y in [0.36, 0.64] {
                            put(Logs, 0.5, y, 0.71, 0.06);
                        }
                        put(Workbench, 0.08, 0.5, 0.11, 0.3);
                    }
                    "ropewalk" => {
                        for y in [0.36, 0.5, 0.64] {
                            put(Rope, 0.5, y, 0.93, 0.024);
                        }
                    }
                    "channel" => put(Rack, 0.71, 0.5, 0.12, 0.63),
                    _ => {}
                }
            }
            "garden" | "salt" | "cemetery" | "rack" => {
                let k = match family {
                    "garden" => Crop,
                    "salt" => Pool,
                    "rack" => Rack,
                    _ => Grave,
                };
                for i in 0..4 {
                    for y in [0.24, 0.76] {
                        put(k, 0.13 + i as f64 * 0.245, y, 0.19, 0.4);
                    }
                }
            }
            "stack" | "hay" | "trap" => {
                put(
                    match family {
                        "hay" => Hay,
                        "stack" => Stone,
                        _ => Rack,
                    },
                    0.5,
                    0.5,
                    0.42,
                    0.,
                );
            }
            "platform" => {
                put(Dais, 0.5, 0.5, 0.85, 0.8);
                put(Hay, 0.82, 0.71, 0.08, 0.);
            }
            _ => {
                for x in pair {
                    put(Tree, x, 0.8, 0.09, 0.);
                }
            }
        }
    }
}

// Unbuilt space between the stands, porticoes or terraces. This is ground,
// never a room. Stop at the nearest inner face in each of the four directions.
fn court(rooms: &[Room], centre: Point, principal: usize) -> Option<Vec<Point>> {
    let frame = Frame::of(&rooms[principal].outline);
    let extent = |axis: Point| {
        let p = dot(centre, axis);
        let mut lo = f64::NEG_INFINITY;
        let mut hi = f64::INFINITY;
        for r in rooms {
            let (a, b) = r.outline.iter().map(|&q| dot(q, axis)).fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), t| (a.min(t), b.max(t)));
            if b < p {
                lo = lo.max(b);
            }
            if a > p {
                hi = hi.min(a);
            }
        }
        (lo, hi)
    };
    let ((a, b), (c, d)) = (extent(frame.u), extent(frame.v));
    if !(b - a > 0.2 && d - c > 0.2 && (b - a + d - c).is_finite()) {
        return None;
    }
    Some(vec![frame.point(a, c), frame.point(b, c), frame.point(b, d), frame.point(a, d)])
}

pub fn plan(card: &Card, recipe: &'static str, open: bool) -> Plan {
    let mut floor = Storey::default();
    let mut width: f64 = 0.3;
    let kind = if open {
        if matches!(recipe, "forum" | "plaza" | "arch" | "terrace" | "stepwell" | "ghat" | "basin" | "steps" | "stupa" | "shrine" | "monument") {
            Use::Court
        } else {
            Use::Ground
        }
    } else {
        crate::plain::lead(recipe)
    };
    for (body, b) in card.bodies.iter().enumerate() {
        let mut outline = b.outline.clone();
        let area = signed_area(&outline);
        if area < 0. {
            outline.reverse();
        }
        if outline.len() < 3 || area == 0. {
            continue;
        }
        let frame = Frame::of(&outline);
        width = width.min(0.1 * frame.depth().min(frame.length()));
        floor.rooms.push(Room { kind, body, outline, area: area.abs(), zone: open.then_some(1) });
    }
    floor.wall = Some(if open { 0. } else { width });
    let centre = if floor.rooms.is_empty() {
        at(0., 0.)
    } else {
        let mut c = at(0., 0.);
        for r in &floor.rooms {
            let p = crate::geometry::centre(&r.outline);
            c.x += p.x;
            c.y += p.y;
        }
        at(c.x / floor.rooms.len() as f64, c.y / floor.rooms.len() as f64)
    };
    let main = floor.rooms.iter().position(|r| contains(&r.outline, centre));
    let many = floor.rooms.len() > 1;
    let principal = (0..floor.rooms.len()).max_by(|&a, &b| floor.rooms[a].area.total_cmp(&floor.rooms[b].area)).unwrap_or(0);
    let paved = matches!(recipe, "forum" | "arena" | "basin" | "stepwell");
    let middle = if many && paved && main.is_none() { court(&floor.rooms, centre, principal) } else { None };
    if let Some(outline) = &middle {
        let kind = match recipe {
            "forum" => Path,
            "arena" => Sand,
            _ => Pool,
        };
        floor.grounds.push(Fitting { kind, outline: outline.clone() });
    }
    for (i, r) in floor.rooms.iter().enumerate() {
        if open {
            let plot = Plot::new(&r.outline, card.entrance);
            let divided = many && (!matches!(recipe, "basin" | "stepwell") || middle.is_some());
            if !divided || !plot.part(&mut floor.furniture, recipe, i, i == principal, centre) {
                plot.lay(&mut floor.furniture, recipe, Some(i) == main, many);
            }
        }
        let edge = edges(&r.outline).filter(|&(a, b)| dist(a, b) > 1e-8).min_by(|&(a, b), &(c, d)| {
            let cost = |a, b| to_segment(card.entrance, a, b) + 0.4 / dist(a, b);
            cost(a, b).total_cmp(&cost(c, d))
        });
        if let Some((a, b)) = edge {
            floor.doors.push(Door { at: lerp(a, b, 0.5), along: dir(a, b), width: 0.95_f64.min(0.6 * dist(a, b)), rooms: (i, None), front: false });
        }
    }
    if recipe == "grove" && many && main.is_none() {
        // The glade in the middle of a ring of distinct trees is not another building body.
        let radius = floor.rooms.iter().flat_map(|r| edges(&r.outline)).map(|(a, b)| to_segment(centre, a, b)).fold(1., f64::min) * 0.6;
        floor.grounds.push(Fitting {
            kind: Altar,
            outline: crate::geometry::quad(at(centre.x - radius, centre.y - radius), at(1., 0.), at(0., 1.), 2. * radius, 2. * radius),
        });
    }
    let distance = |d: &Door| dist(d.at, card.entrance);
    if let Some(front) = floor.doors.iter_mut().min_by(|a, b| distance(a).total_cmp(&distance(b))) {
        front.front = true;
    }
    if open {
        floor.doors.retain(|d| d.front);
    }
    Plan { storeys: vec![floor], recipe, attic: false, skew: Skew::Axis, fallback: if open { 0 } else { 1 }, score: 0., faults: vec![] }
}
