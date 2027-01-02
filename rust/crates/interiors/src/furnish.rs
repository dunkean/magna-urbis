//! The furniture of the rooms one lives and works in, by their use: beds and chests, tables and benches, counters,
//! workbenches, barrels, stalls. Each thing looks for its place along the walls or in the middle of its room, clear of the
//! doors, the stairs, the hearths and the walls, with room to stand before it. What `halls` has already filled is left alone.
use crate::geometry::{Point, at, centre, contains, dir, dist, dot, edges, lerp, overlap, quad, signed_area, step};
use crate::halls::{band, is_round};
pub(crate) mod atelier;
use crate::{Card, Fitting, Item, OUTER_WALL, PARTITION, Plan, Storey, Use, doors};
use Item::*;

/// Between a thing and the wall behind it, and the floor kept free before it.
const BACK: f64 = 0.04;
const BEFORE: f64 = 0.55;

/// A thing of the list of a room.
#[derive(Clone, Copy)]
enum Ask {
    /// Its back to a wall: length along it, depth, what it wants, and how many.
    Wall(Item, f64, f64, Wish, usize),
    /// In the middle, with a bench or stools on its long sides.
    Table(f64, f64, Option<Item>, usize),
    /// In the middle, facing the way in.
    Counter(f64, f64),
}
use Ask::{Counter as Bar, Table as Board, Wall as Side};
#[derive(Clone, Copy, PartialEq)]
enum Wish {
    /// In a corner, away from the doors.
    Corner,
    /// By a window.
    Light,
    /// Beside the hearth.
    Warm,
    /// At the head of a bed.
    ByBed,
    /// Next to its like, in a row.
    Row,
}
use Wish::*;

/// The things of a room, the most telling first: what finds no place is left out. `sleeps`: nobody has a bedroom.
fn list(kind: Use, area: f64, recipe: &str, role: &str, fire: bool, sleeps: bool) -> Vec<Ask> {
    let few = |per: f64, most: usize| ((area / per) as usize).clamp(1, most);
    let warm = |mut asks: Vec<Ask>| { if !fire { asks.insert(0, Side(Fire, 1.3, 0.8, Corner, 1)); } asks };
    match (recipe,kind) {
        ("power", Use::Workshop) => return vec![Side(Pump, 2.0, 1.4, Row, few(10., 8)), Side(Desk, 1.4, 0.6, Light, 2)],
        ("waterTower", Use::Workshop) => return vec![Side(Pool, 2.4, 1.6, Row, few(12., 6)), Side(Pump, 1.0, 0.8, Row, 1)],
        ("growing", Use::Workshop) => return vec![Side(Crop, 2.4, 0.9, Row, few(4., 20)), Side(Trough, 1.2, 0.6, Corner, 2)],
        ("wash", Use::Workshop) => return vec![Side(Trough, 1.8, 0.9, Row, few(6., 10)), Side(Rack, 2., 0.6, Row, 3)],
        ("tomb", _) => return vec![Side(Grave, 2., 0.9, Row, few(9., 10)), Side(Altar, 1.4, 0.6, Corner, 1)],
        ("vault", _) => return vec![Side(Chest, 1.2, 0.7, Row, few(4., 12)), Side(Shelf, 1.5, 0.6, Row, 4)],
        ("office", Use::Hall | Use::Closet | Use::Parlour) => return vec![Side(Desk, 1.6, 0.8, Light, few(5., 9)), Side(Shelf, 1.4, 0.5, Row, 3)],
        ("gate", Use::Gateway) => return vec![Side(Rack, 1.5, 0.45, Row, 2)],
        _ => {}
    }
    match kind {
        Use::Hall if matches!(recipe, "inn" | "tavern" | "lodging") => vec![Side(Counter, 2.4, 0.65, Row, 1), Side(Barrel, 0.7, 0.7, Row, few(16.0, 3)), Board(2.2, 0.85, Some(Bench), few(9.0, 8)), Side(Bench, 1.4, 0.4, Warm, 1), Side(Shelf, 1.4, 0.4, Corner, 1), Board(0.9, 0.9, Some(Stool), 2)],
        Use::Hall if sleeps => warm(vec![Side(Bed, 1.9, 1.3, Corner, 1), Board(1.5, 0.8, Some(Bench), 1), Side(Chest, 0.9, 0.5, ByBed, 1), Side(Shelf, 1.1, 0.4, Corner, 1), Side(Bed, 1.8, 0.9, Corner, few(18.0, 3)), Board(0.8, 0.7, Some(Stool), 1), Side(Barrel, 0.6, 0.6, Corner, 1)]),
        Use::Hall => vec![Board(if area > 34.0 { 3.2 } else { 2.0 }, 0.85, Some(Bench), few(26.0, 4)), Side(Shelf, 1.5, 0.45, Corner, few(24.0, 2)), Side(Bench, 1.4, 0.4, Warm, 1), Side(Chest, 1.0, 0.5, Corner, few(20.0, 2)), Board(0.9, 0.8, Some(Stool), 1)],
        Use::Parlour => vec![Board(1.3, 0.8, Some(Stool), few(22.0, 3)), Side(Shelf, 1.3, 0.45, Corner, 1), Side(Bench, 1.5, 0.5, Light, 1), Side(Chest, 0.9, 0.5, Corner, 1)],
        Use::Kitchen => warm(vec![Board(1.6, 0.8, None, 1), Side(Shelf, 1.3, 0.4, Corner, few(9.0, 2)), Side(Barrel, 0.6, 0.6, Corner, few(7.0, 2)), Side(Table, 1.2, 0.6, Light, 1), Side(Stool, 0.4, 0.4, Warm, 1)]),
        Use::Buttery => vec![Side(Barrel, 0.65, 0.65, Row, few(2.2, 5)), Side(Shelf, 1.2, 0.4, Corner, few(4.0, 2)), Side(Table, 1.0, 0.55, Light, 1)],
        Use::Store => vec![Side(Crates, 1.2, 0.9, Corner, few(8.0, 5)), Side(Shelf, 1.4, 0.45, Row, few(8.0, 3)), Side(Barrel, 0.65, 0.65, Row, few(4.0, 6)), Side(Crates, 0.8, 0.7, Corner, few(9.0, 3))],
        Use::Shop => vec![Bar(if area > 16.0 { 2.4 } else { 1.7 }, 0.65), Side(Shelf, 1.5, 0.45, Row, few(7.0, 5)), Side(Crates, 0.9, 0.8, Corner, few(14.0, 3)), Side(Chest, 0.9, 0.5, Corner, 1), Side(Barrel, 0.6, 0.6, Corner, 1)],
        Use::Workshop => {
            let heat = ["smith", "forge", "bak", "brew", "glass", "potter", "dyer", "alchem", "foundry"].iter().any(|w| role.contains(w));
            let asks = vec![Side(Workbench, 2.0, 0.75, Light, few(18.0, 5)), Board(1.6, 0.9, None, few(30.0, 3)), Side(Shelf, 1.4, 0.45, Corner, few(18.0, 3)), Side(Crates, 1.0, 0.9, Corner, few(20.0, 3)), Side(Barrel, 0.65, 0.65, Corner, few(14.0, 3)), Side(Stool, 0.4, 0.4, Light, 1)];
            if heat { warm(asks) } else { asks }
        }
        Use::Host => vec![Side(Bed, 1.6, 2.0, Corner, 1), Side(Bed, 2.0, 1.4, Corner, 0), Side(Chest, 1.0, 0.5, ByBed, 1), Side(Shelf, 1.2, 0.5, Corner, 1), Side(Desk, 1.2, 0.6, Light, 1), Side(Stool, 0.4, 0.4, Light, 1), Side(Chest, 0.9, 0.5, Corner, few(16.0, 2))],
        Use::Chamber | Use::Servants => {
            let beds = if recipe == "public" || recipe == "watch" { 1 } else { few(if matches!(recipe, "inn" | "lodging") || kind == Use::Servants { 6.5 } else { 9.0 }, 4) };
            vec![Side(Bed, 1.95, 0.95, Corner, beds), Side(Chest, 0.8, 0.45, ByBed, beds), Side(Shelf, 1.0, 0.45, Corner, 1), Side(Table, 0.9, 0.5, Light, 1), Side(Stool, 0.4, 0.4, Light, 1)]
        }
        Use::Dormitory => vec![Side(Bed, 0.95, 1.95, Row, few(4.6, 16)), Side(Chest, 0.8, 0.45, Corner, few(9.0, 6)), Side(Stool, 0.4, 0.4, Light, 2)],
        Use::Closet if matches!(recipe, "mansion" | "public" | "palace" | "fort" | "library") => vec![Side(Desk, 1.3, 0.65, Light, 1), Side(Shelf, 1.3, 0.4, Row, few(5.0, 3)), Side(Chest, 0.8, 0.45, Corner, 1)],
        Use::Closet => vec![Side(Shelf, 1.2, 0.4, Row, few(3.0, 3)), Side(Chest, 0.8, 0.45, Corner, few(4.0, 2))],
        Use::Lumber => vec![Side(Crates, 1.1, 0.8, Corner, few(12.0, 4)), Side(Chest, 0.9, 0.5, Corner, few(12.0, 3)), Side(Barrel, 0.6, 0.6, Corner, few(18.0, 2))],
        Use::Loft => vec![Side(Crates, 1.5, 1.2, Corner, few(10.0, 6)), Side(Crates, 1.0, 0.8, Corner, few(14.0, 3))],
        Use::Stable => vec![Side(Stall, 1.65, 2.3, Row, few(7.5, 14)), Side(Barrel, 0.7, 0.7, Corner, 1), Side(Crates, 1.0, 0.8, Corner, few(30.0, 2))],
        Use::Tack => vec![Side(Shelf, 1.2, 0.4, Row, 2), Side(Bench, 1.1, 0.4, Corner, 1), Side(Chest, 0.8, 0.45, Corner, 1)],
        Use::Brewhouse => warm(vec![Side(Barrel, 1.1, 1.1, Row, few(9.0, 3)), Side(Barrel, 0.65, 0.65, Row, few(4.0, 5)), Board(1.5, 0.8, None, 1), Side(Crates, 1.0, 0.8, Corner, 1)]),
        Use::Gateway => vec![Side(Barrel, 0.65, 0.65, Corner, 2), Side(Crates, 1.0, 0.8, Corner, 1)],
        Use::Privy => vec![Side(Bench, 1.0, 0.5, Corner, 1), Side(Bench, 0.7, 0.45, Corner, 0)],
        Use::Landing | Use::Gallery | Use::Passage => vec![Side(Chest, 0.9, 0.45, Corner, few(14.0, 3))],
        Use::Cell => vec![Side(Bed, 1.9, 0.8, Corner, 1), Side(Stool, 0.35, 0.35, Corner, 1)],
        Use::Tower => vec![Side(Chest, 0.9, 0.5, Corner, 1), Side(Barrel, 0.6, 0.6, Corner, 1)],
        Use::Ground | Use::Court | Use::Choir | Use::Porch | Use::Stage => vec![],
    }
}

/// What a room leaves free, and what already stands in it.
struct Floor<'a> {
    ring: &'a [Point],
    /// Its walls, the ways through its doors, its stairs and hearths.
    shut: Vec<Vec<Point>>,
    solid: Vec<Vec<Point>>,
    /// The floor before each thing.
    before: Vec<Vec<Point>>,
    doors: Vec<Point>,
    windows: Vec<(Point, f64)>,
    fires: Vec<Point>,
    beds: Vec<Point>,
    /// Edited rooms can reserve the full window recess for high furniture.
    views: Vec<Vec<Point>>,
    margin: f64,
    slack: f64,
}
/// A place found: what stands there, the floor before it, and its middle.
struct Place {
    outline: Vec<Point>,
    before: Vec<Point>,
}
impl Floor<'_> {
    fn free(&self, ring: &[Point], lists: &[&[Vec<Point>]]) -> bool {
        lists.iter().all(|l| !l.iter().any(|o| overlap(ring, o, self.slack)))
    }
    fn lit(&self, item: Item, ring: &[Point]) -> bool {
        !matches!(item, Shelf | Crates | Fire | Rack | Furnace | Pump | Tree | Stall | Statue | Niche | Pulpit | Throne)
            || self.free(ring, &[&self.views])
    }
    fn holds(&self, ring: &[Point]) -> bool {
        edges(ring).all(|(p, q)| contains(self.ring, p) && contains(self.ring, lerp(p, q, 0.5)))
    }
    /// Along the walls: the best place for a thing `long` by `deep`. `walls`: each side of the room with its thickness.
    fn along(&self, item: Item, long: f64, deep: f64, wish: Wish, walls: &[(Point, Point, f64)], like: &[Point]) -> Option<Place> {
        let mut places: Vec<(f64, Point, Point, bool)> = vec![];
        for &(p, q, thick) in walls {
            let (l, u) = (dist(p, q), dir(p, q));
            let v = at(-u.y, u.x);
            // Out of the corner by the thickness of the wall beside it.
            let extra = self.margin.min(((l - long) / 2.0 - 0.12).max(0.0));
            let (from, to) = (0.12 + extra, l - long - 0.12 - extra);
            if to < from {
                continue;
            }
            // Nothing high before a window.
            let views: Vec<(f64, f64)> = if matches!(item, Shelf | Crates | Fire) { self.windows.iter().filter(|w| dot(at(w.0.x - p.x, w.0.y - p.y), v).abs() < 0.5).map(|w| (dot(at(w.0.x - p.x, w.0.y - p.y), u), w.1 / 2.0)).collect() } else { vec![] };
            let n = ((to - from) / 0.18).ceil().max(1.0) as usize;
            for k in 0..=n {
                let s = from + (to - from) * k as f64 / n as f64;
                let foot = step(step(p, u, s), v, thick + BACK);
                let middle = step(step(foot, u, long / 2.0), v, deep / 2.0);
                let near = |list: &[Point], most: f64| list.iter().map(|&d| dist(d, middle)).fold(most, f64::min);
                let mut worth = 0.3 * near(&self.doors, 4.0) - 0.35 * (s - from).min(to - s).min(3.0);
                worth -= match wish {
                    Corner => 0.0,
                    Light => 1.2 * self.windows.iter().map(|w| dist(w.0, foot)).fold(5.0, f64::min),
                    Warm => 2.0 * (near(&self.fires, 9.0) - 1.4).abs(),
                    ByBed => 1.5 * near(&self.beds, 9.0),
                    Row => if like.is_empty() { 0.0 } else { 1.1 * near(like, 9.0) },
                };
                if views.iter().any(|&(c, half)| c > s - half && c < s + long + half) {
                    worth -= 2.5;
                }
                places.push((worth, foot, u, s > to - s));
            }
        }
        // The first that is free, from the best.
        places.sort_by(|x, y| y.0.total_cmp(&x.0));
        places.into_iter().find_map(|(_, foot, u, far)| {
            let v = at(-u.y, u.x);
            let mut outline = quad(foot, u, v, long, deep);
            let before = quad(step(step(foot, v, deep), u, 0.05), u, v, long - 0.1, if matches!(item, Bed | Stall) { 0.45 } else { BEFORE });
            let free = self.holds(&outline) && self.lit(item, &outline) && self.holds(&before) && self.free(&outline, &[&self.solid, &self.before, &self.shut]) && self.free(&before, &[&self.solid]);
            // The pillow is at the first corner: in the corner of the room when the bed lies along its wall.
            if item == Bed && long > deep && far && outline.len() == 4 {
                outline.rotate_left(2);
            }
            free.then_some(Place { outline, before })
        })
    }
    /// In the middle of the room, `long` by `wide` with `gap` around it: the freest place, then the most central one.
    fn amid(&self, u: Point, long: f64, wide: f64, want: Option<Point>) -> Option<(Point, Point)> {
        let v = at(-u.y, u.x);
        let heart = want.unwrap_or_else(|| centre(self.ring));
        let n = (self.ring.iter().map(|&p| dist(p, heart)).fold(0.0, f64::max).min(14.0) / 0.4).ceil() as i32;
        let mut spots: Vec<(i32, i32)> = (-n..=n).flat_map(|i| (-n..=n).map(move |j| (i, j))).collect();
        spots.sort_by_key(|(i, j)| i * i + j * j);
        spots.into_iter().find_map(|(i, j)| {
            let c = step(step(heart, u, 0.4 * f64::from(i)), v, 0.4 * f64::from(j));
            let clear = contains(self.ring, c);
            [(u, v), (v, at(-u.x, -u.y))].into_iter().filter(|_| clear).find(|&(a, b)| {
                let ring = quad(step(step(c, a, -long / 2.0), b, -wide / 2.0), a, b, long, wide);
                self.holds(&ring) && self.free(&ring, &[&self.solid, &self.before, &self.shut])
            }).map(|(a, _)| (c, a))
        })
    }
}

/// The furniture of every room that has none yet.
pub fn complete(card: &Card, plan: &mut Plan) {
    let bedroom = plan.storeys.iter().flat_map(|s| &s.rooms).any(|r| matches!(r.kind, Use::Chamber | Use::Dormitory | Use::Host | Use::Servants));
    let home = matches!(plan.recipe, "house" | "farm" | "shop" | "craft");
    let recipe = plan.recipe;
    let upper = plan.storeys.len();
    for (s, storey) in plan.storeys.iter_mut().enumerate() {
        let wall = storey.wall.unwrap_or(OUTER_WALL);
        let rings: Vec<&[Point]> = storey.rooms.iter().map(|r| r.outline.as_slice()).collect();
        let borders = doors::borders(&rings, |_| true);
        let mut slept = bedroom || !home || s > 0 && upper > 1;
        let mut found = vec![];
        for (i, room) in storey.rooms.iter().enumerate() {
            // An open space is laid out by its own plan; a round room has its fire in the middle.
            if room.zone.is_some() && !home || is_round(&room.outline) && !crate::plain::special(recipe) || storey.furniture.iter().any(|f| contains(&room.outline, centre(&f.outline))) {
                continue;
            }
            let sleeps = !slept && room.kind == Use::Hall;
            slept |= sleeps;
            found.extend(furnish(storey, i, &borders, wall, None, |fire| list(room.kind, room.area, recipe, &card.role, fire, sleeps)));
        }
        storey.furniture.extend(found);
    }
}

fn furnish(storey: &Storey, i: usize, borders: &[doors::Border], wall: f64, edit: Option<&atelier::Edit<'_>>, asks: impl Fn(bool) -> Vec<Ask>) -> Vec<Fitting> {
    let room = &storey.rooms[i];
    let ring = room.outline.as_slice();
    let partition = edit.map_or(PARTITION, |e| e.partition);
    let own = |b: &&doors::Border| b.a == i || b.b == Some(i);
    // Its sides, the room on their left.
    let mut walls: Vec<(Point, Point, f64)> = borders.iter().filter(own).filter(|b| b.length() > 0.4).map(|b| {
        let thick = if b.b.is_none() { wall } else { partition / 2.0 };
        if b.a == i { (b.p, b.q, thick) } else { (b.q, b.p, thick) }
    }).collect();
    let mut shut: Vec<Vec<Point>> = borders.iter().filter(own).map(|b| band(b, wall, partition)).collect();
    let mine = |d: &&crate::Door| d.rooms.0 == i || d.rooms.1 == Some(i);
    // Those of the rooms beside it too: near a sharp corner their way reaches in here.
    shut.extend(storey.doors.iter().map(|d| if edit.is_some() {
        doors::opening_clearance(d, wall, d.width, partition, 0.1)
    } else { doors::clearance(d, wall, 3.0) }));
    let around = |p: Point, r: f64| (0..8).map(|k| f64::from(k) * std::f64::consts::TAU / 8.0).map(|t| at(p.x + r * t.cos(), p.y + r * t.sin())).collect::<Vec<_>>();
    for f in &storey.stairs {
        shut.push(f.outline.clone());
        shut.extend([around(f.foot, 0.5), around(f.head, 0.5)]);
    }
    let mut fires = vec![];
    for h in &storey.hearths {
        shut.push(h.outline.clone());
        let c = centre(&h.outline);
        // The floor before the fire.
        shut.push(around(c, 0.9));
        if dist(c, centre(ring)) < 30.0 && (contains(ring, c) || edges(ring).any(|(a, b)| crate::geometry::to_segment(c, a, b) < 0.6)) {
            fires.push(c);
        }
    }
    let frame = crate::cut::Frame::of(ring);
    // Its box: what stands elsewhere in the building does not matter.
    let walled = quad(frame.point(frame.lo.x, frame.lo.y), frame.u, frame.v, frame.length(), frame.depth());
    let mut floor = Floor {
        ring,
        shut: shut.into_iter().filter(|r| r.len() > 2 && overlap(r, &walled, 0.0)).collect(),
        solid: vec![],
        before: vec![],
        doors: storey.doors.iter().filter(mine).map(|d| d.at).collect(),
        windows: storey.windows.iter().filter(|w| w.room == i).map(|w| (w.at, w.width)).collect(),
        fires,
        beds: vec![],
        views: vec![],
        margin: edit.map_or(0.0, |e| e.margin),
        slack: if edit.is_some() { 0.0 } else { 0.02 },
    };
    let mut out: Vec<Fitting> = vec![];
    let (u, area) = (frame.u, signed_area(ring));
    let mut filled = 0.0;
    let needs = if let Some(edit) = edit {
        edit.reserve(&mut floor, &mut walls, storey, i);
        edit.layout(&mut floor, &mut out, storey, i, wall);
        filled = out.iter().map(|f| signed_area(&f.outline)).sum();
        edit.needs(&out, storey, i, asks(!floor.fires.is_empty()))
    } else {
        asks(!floor.fires.is_empty())
    };
    for ask in needs {
        match ask {
            Side(item, long, deep, wish, count) => {
                // Zero: only when the one before it found no place.
                let count = if count > 0 { count } else { usize::from(!out.iter().any(|f| f.kind == item)) };
                let mut like: Vec<Point> = vec![];
                for _ in 0..count {
                    // A room is made to be walked in.
                    if filled + long * deep > 0.4 * area {
                        break;
                    }
                    let place = floor.along(item, long, deep, wish, &walls, &like).or_else(|| if item == Bed && like.is_empty() { floor.along(item, deep, long, wish, &walls, &like) } else { None });
                    let Some(place) = place else { break };
                    let c = centre(&place.outline);
                    like.push(c);
                    if item == Bed {
                        floor.beds.push(c);
                    }
                    if item == Fire {
                        floor.fires.push(c);
                    }
                    filled += long * deep;
                    floor.solid.push(place.outline.clone());
                    floor.before.push(place.before);
                    let outline = if item == Barrel { around(c, long / 2.0) } else { place.outline };
                    out.push(Fitting { kind: item, outline });
                }
            }
            Board(long, wide, seats, count) => {
                // With its seats, and a way around them.
                let across = wide + if seats.is_some() { 1.0 } else { 0.0 };
                for k in 0..count {
                    let spot = [0.55, 0.35].into_iter().filter(|_| filled + long * across < 0.45 * area).find_map(|gap| floor.amid(u, long + 2.0 * gap, across + 2.0 * gap, None)).map(|p| (p, long))
                        .or_else(|| if k == 0 { floor.amid(u, 0.7 * long + 0.6, across + 0.6, None).map(|p| (p, 0.7 * long)) } else { None });
                    let Some(((c, a), long)) = spot else { break };
                    let b = at(-a.y, a.x);
                    let bar = |c: Point, l: f64, w: f64| quad(step(step(c, a, -l / 2.0), b, -w / 2.0), a, b, l, w);
                    out.push(Fitting { kind: Table, outline: bar(c, long, wide) });
                    for t in [-1.0, 1.0] {
                        let row = step(c, b, t * (wide / 2.0 + 0.27));
                        match seats {
                            Some(Bench) => out.push(Fitting { kind: Bench, outline: bar(row, 0.92 * long, 0.34) }),
                            Some(kind) => for x in if long > 1.2 { vec![-0.27 * long, 0.27 * long] } else { vec![0.0] } {
                                out.push(Fitting { kind, outline: bar(step(row, a, x), 0.38, 0.38) });
                            },
                            None => {}
                        }
                    }
                    filled += long * across;
                    // The next one leaves a way between the two.
                    floor.solid.push(bar(c, long + 0.5, across + 0.5));
                }
            }
            Bar(long, wide) => {
                // Between the customers and the goods: a step inside, across the way in.
                let front = storey.doors.iter().filter(mine).find(|d| d.front).or_else(|| storey.doors.iter().find(mine));
                let Some(door) = front else { continue };
                let v = at(-door.along.y, door.along.x);
                let v = if dot(v, at(centre(ring).x - door.at.x, centre(ring).y - door.at.y)) > 0.0 { v } else { at(-v.x, -v.y) };
                let want = step(door.at, v, wall + 2.1);
                let place = [(long, 0.7), (0.75 * long, 0.55), (0.6 * long, 0.45)].into_iter().find_map(|(l, gap)| floor.amid(door.along, l + 2.0 * gap, wide + 2.0 * gap, Some(want)).map(|p| (p, l)));
                let Some(((c, a), long)) = place else { continue };
                let b = at(-a.y, a.x);
                let ring = |l: f64, w: f64| quad(step(step(c, a, -l / 2.0), b, -w / 2.0), a, b, l, w);
                out.push(Fitting { kind: Counter, outline: ring(long, wide) });
                filled += long * wide;
                floor.solid.push(ring(long + 0.8, wide + 0.9));
            }
        }
    }
    out
}
