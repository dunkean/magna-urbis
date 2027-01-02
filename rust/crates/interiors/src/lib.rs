//! Floor plans of real buildings of a town: rooms, stairs, hearths, doors and windows inside the outline the map
//! already draws, storey by storey, up to the attic. Medieval England first.
//!
//! A building is a few bodies (street range, wing, kitchen, stable). Its table (`recipes`) gives the rooms it needs, their
//! sizes and their neighbours; `programme` shares them out between the bodies; each body is cut by straight partitions on
//! its own axis to hold its list (`cut`); doors follow written rules (`doors`); an independent walk through the plan names
//! every fault (`check`). `solve` keeps the best of many draws. A church, a theatre, a tower are not houses: `halls` lays
//! them out along their axis, with what they hold; `plain` serves whatever is left.
mod check;
mod cut;
mod doors;
mod furnish;
mod geometry;
mod halls;
mod plain;
mod programme;
mod recipes;
mod solve;
pub mod attic;
pub mod typed;
mod sites;
pub mod outside;
mod families;

pub mod street;

pub use check::Fault;
pub use geometry::Point;
pub use furnish::atelier::{FurnishRequest, furnish_rooms};

use serde::{Deserialize, Serialize};

/// What the town knows of a building.
#[derive(Clone, Debug, Deserialize)]
pub struct Card {
    pub id: String,
    pub role: String,
    pub bodies: Vec<Body>,
    /// Where people come from: the front door is on the wall nearest to it.
    #[serde(default)]
    pub entrance: Point,
    /// Walls of other buildings: no window or door opens against them.
    pub neighbours: Vec<Vec<Point>>,
    /// The street wall of a documented town house, when it is one.
    #[serde(default)]
    pub front: Option<typed::Front>,
    /// Every opening one sees in its walls: the plan has those and no other.
    #[serde(default)]
    pub outside: Option<outside::Outside>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Body {
    pub outline: Vec<Point>,
    pub floors: u32,
    /// Height (m) of its walls, when the town says it: a tower beside a nave, a terrace, a basin.
    #[serde(default)]
    pub eave: Option<f64>,
    /// Its walls on each storey over the ground floor, where they do not stand on those below.
    #[serde(default)]
    pub upper: Vec<Vec<Point>>,
    /// A tent, a hut: nothing divides it.
    #[serde(default)]
    pub single: bool,
}

/// How partitions meet an outline that is not square.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Skew {
    /// Square to the axis of the body.
    Axis,
    /// Turned little by little from one end wall to the other.
    Warp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Use {
    /// The common room of an inn, the living room of a house.
    Hall,
    Parlour,
    Passage,
    Kitchen,
    /// Drinks and tableware, beside the hall; the dairy of a farm.
    Buttery,
    Store,
    Shop,
    Workshop,
    /// The room of the master of the house.
    Host,
    Stable,
    Tack,
    Gateway,
    Brewhouse,
    Privy,
    Landing,
    Gallery,
    Chamber,
    Dormitory,
    /// Linen, or papers.
    Closet,
    /// Under the roof.
    Servants,
    Lumber,
    Loft,
    /// The far end of a church, around the altar.
    Choir,
    /// Open to the outside by its arches.
    Porch,
    Tower,
    Stage,
    Cell,
    Ground,
    Court,
}

/// What stands in the rooms, drawn on the plan and in 3D.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Item {
    /// Lie on the floor: one walks over them.
    Dais,
    Stage,
    Sand,
    Rug,
    Pool,
    Pillar,
    Altar,
    Pulpit,
    Niche,
    Statue,
    Font,
    Bench,
    /// A row of seats of an arena.
    Tier,
    Table,
    Desk,
    Shelf,
    Counter,
    Throne,
    Bed,
    Crates,
    Stall,
    Millstone,
    Fire,
    Bell,
    Chest,
    Barrel,
    Stool,
    Workbench,
    Tree,
    Rail,
    Trough,
    Hay,
    Logs,
    Rack,
    Stone,
    Rubble,
    Grave,
    Furnace,
    Stokemouth,
    Pump,
    Crop,
    Tread,
    LandingSlab,
    UpperStep,
    LowerStep,
    Rope,
    Path,
    Pier,
}
impl Item {
    pub fn is_flat(self) -> bool {
        matches!(self, Self::Dais | Self::Stage | Self::Sand | Self::Rug | Self::Pool)
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Fitting {
    pub kind: Item,
    pub outline: Vec<Point>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Room {
    pub kind: Use,
    pub body: usize,
    pub outline: Vec<Point>,
    /// Floor inside the walls (m²).
    pub area: f64,
    /// Rooms of one zone are one open space: no wall between them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zone: Option<usize>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Door {
    pub at: Point,
    pub along: Point,
    pub width: f64,
    /// Rooms on either side; an outer door has one.
    pub rooms: (usize, Option<usize>),
    pub front: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Window {
    pub at: Point,
    pub along: Point,
    pub width: f64,
    pub room: usize,
}

/// The same box on the storeys it joins: `foot` is the side one climbs from, `head` the side one arrives at.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Stair {
    pub outline: Vec<Point>,
    pub foot: Point,
    pub head: Point,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Hearth {
    pub outline: Vec<Point>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Storey {
    pub rooms: Vec<Room>,
    pub doors: Vec<Door>,
    pub windows: Vec<Window>,
    pub stairs: Vec<Stair>,
    pub hearths: Vec<Hearth>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub furniture: Vec<Fitting>,
    /// What lies around the rooms, or under them: a terrace, a basin, the sand of an arena.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub grounds: Vec<Fitting>,
    /// Where the slopes of the roof leave no room to stand.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub low: Vec<Vec<Point>>,
    /// Thickness (m) of its outer walls, when it is not `OUTER_WALL`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wall: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Plan {
    pub storeys: Vec<Storey>,
    /// The table it follows (`recipes`, `halls`, `plain`).
    pub recipe: &'static str,
    /// How many storeys stand under the roof, the last ones.
    pub attic: usize,
    pub skew: Skew,
    /// 0 for full size, 1 for a compact plan.
    pub fallback: u8,
    pub score: f64,
    pub faults: Vec<Fault>,
}

/// Rooms, stairs, hearths, doors, windows and furniture of a building. The same card and seed give the same plan.
pub fn plan(card: &Card, seed: &str) -> Plan {
    use geometry::{signed_area, tidy, within};
    let arrived = outside::arrival(card).map(|entrance| Card { entrance, ..card.clone() });
    let card = arrived.as_ref().unwrap_or(card);
    let (name, site) = families::of(&card.role).unwrap_or(("public", false));
    if site {
        return sites::plan(card, name, true);
    }
    // A very thin part has no room for a partition. Avoid the quadratic adjacency
    // search for fields of disconnected bodies and keep their original indices.
    let simple = || {
        let mut plan = sites::plan(card, name, false);
        outside::agree(card, &mut plan);
        furnish::complete(card, &mut plan);
        outside::fires(card, &mut plan);
        plan
    };
    if card.bodies.len() > 32 || card.bodies.iter().any(|b| {
        let ring = tidy(&b.outline);
        ring.len() < 3 || signed_area(&ring) < 1.5 || cut::Frame::of(&ring).depth() < 1.1
    }) {
        return simple();
    }
    // The searched plan, the one without a search, then a room to a body: a building always has its rooms, and they are furnished.
    let sound = |plan: &Plan| {
        let fits = |r: &Room| card.bodies.get(r.body).is_some_and(|b| within(&b.outline, &r.outline));
        plan.storeys.iter().all(|s| !s.rooms.is_empty() && s.rooms.iter().all(fits)) && plan.storeys.first().is_some_and(|s| s.doors.iter().any(|d| d.front))
    };
    let typed = card.front.as_ref().and_then(|front| typed::plan(card, front, seed));
    let walled = typed.is_none().then(|| outside::walled(card)).flatten();
    let inner = walled.as_ref().map_or(card, |(inner, _)| inner);
    let whole = |mut plan: Plan| {
        if let Some((_, kept)) = &walled { outside::restore(&mut plan, kept); }
        plan
    };
    let Some(mut plan) = typed.or_else(|| Some(whole(solve::plan(inner, seed)))).filter(sound).or_else(|| Some(whole(plain::plan(inner, seed))).filter(sound)) else { return simple() };
    outside::agree(card, &mut plan);
    furnish::complete(card, &mut plan);
    outside::fires(card, &mut plan);
    plan
}

/// Thickness (m) of an outer wall, inside the outline of the map, and of a partition.
pub const OUTER_WALL: f64 = 0.3;
pub const PARTITION: f64 = 0.15;
/// The side (m) of a square of the table.
pub const SQUARE: f64 = 1.5;

#[cfg(test)]
mod tests {
    use super::*;
    use geometry::at;

    fn body(x: f64, y: f64, w: f64, h: f64, floors: u32) -> Body {
        Body { outline: vec![at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)], floors, eave: None, upper: vec![], single: false }
    }
    fn tavern() -> Card {
        // Body on the street, kitchen and wing behind it, as `monuments/utility.rs` draws them; a neighbour on the left.
        let bodies = vec![body(0.0, 0.0, 12.0, 8.5, 2), body(0.0, 8.5, 5.0, 7.0, 1), body(5.0, 8.5, 5.0, 3.0, 1)];
        Card { id: "tavern".into(), role: "commerce.tavern".into(), bodies, entrance: at(6.0, -2.0), neighbours: vec![vec![at(-8.0, 0.0), at(0.0, 0.0), at(0.0, 12.0), at(-8.0, 12.0)]], front: None, outside: None }
    }

    #[test]
    fn every_role_has_a_named_plan_within_its_site() {
        use geometry::{contains, edges, lerp, to_segment};
        use serde_json::Value;
        let services: Value = serde_json::from_str(include_str!("../../core/src/urban/services.json")).unwrap();
        let activities: Value = serde_json::from_str(include_str!("../../core/src/urban/activities.json")).unwrap();
        let catalogue: Value = serde_json::from_str(include_str!("../../core/src/urban/catalogue.json")).unwrap();
        let mut roles = std::collections::BTreeSet::new();
        fn collect(v: &Value, roles: &mut std::collections::BTreeSet<String>) {
            match v {
                Value::Object(map) => {
                    if let Some(role) = v["role"].as_str() { roles.insert(role.to_owned()); }
                    for value in map.values() { collect(value, roles); }
                }
                Value::Array(values) => for value in values { collect(value, roles); },
                _ => {}
            }
        }
        collect(&services, &mut roles);
        collect(&activities, &mut roles);
        roles.extend(services["labels"].as_object().unwrap().keys().cloned());
        roles.extend(catalogue["farmstead"]["buildings"].as_object().unwrap().keys().map(|k| format!("rural.{k}")));
        roles.extend(activities["archetypes"].as_array().unwrap().iter().map(|v| format!("rural.{}",v["id"].as_str().unwrap())));
        roles.extend(["defence.gate", "defence.tower", "defence.castle.european", "rural.house", "rural.paddock", "rural.pen", "rural.fence", "rural.platform", "rural.threshing-floor", "rural.hedge", "rural.bank", "rural.lean-to", "rural.cultivation", "rural.room", "rural.covered-yard", "rural.wall", "dwelling.house.abandoned"].map(String::from));
        let rect = |x,y,w,h| body(x,y,w,h,1);
        let polygon = |points: &[(f64,f64)]| Body { outline: points.iter().map(|&(x,y)| at(x,y)).collect(), floors: 1, eave: None, upper: vec![], single: false };
        let discs = (0..10).map(|k| {
            let a = f64::from(k)*std::f64::consts::TAU/10.;
            let outline = (0..12).map(|i| {
                let b = f64::from(i)*std::f64::consts::TAU/12.;
                at(9.*a.cos()+1.6*b.cos(),9.*a.sin()+1.6*b.sin())
            }).collect();
            Body { outline, floors: 1, eave: None, upper: vec![], single: false }
        }).collect();
        let shapes = [
            vec![rect(0.,0.,12.,8.)],
            vec![polygon(&[(0.,0.),(11.,0.),(11.,5.),(5.,5.),(5.,9.),(0.,9.)])],
            vec![rect(0.,0.,14.,4.),rect(0.,10.,14.,4.),rect(0.,4.,4.,6.),rect(10.,4.,4.,6.)],
            discs, vec![rect(0.,0.,2.,2.)], vec![rect(0.,0.,12.,0.22)],
            vec![polygon(&[(0.,0.),(12.,0.),(12.,8.),(8.,8.),(7.,3.),(4.,4.),(3.,9.),(0.,9.)])],
        ];
        for role in roles {
            let (_, site) = families::of(&role).unwrap_or_else(|| panic!("unclassified {role}"));
            for (i,bodies) in shapes.iter().enumerate() {
                let card = Card {id: "all".into(), role: role.clone(), bodies: bodies.clone(), entrance: at(3.,-1.), neighbours: vec![], front: None, outside: None};
                let p = plan(&card,"0");
                assert!(p.fallback < 2 && !p.recipe.is_empty() && !p.storeys.is_empty(), "{role} shape {i}");
                assert!(p.storeys[0].doors.iter().any(|d| d.front), "{role} shape {i}");
                for floor in p.storeys {
                    assert!(!floor.rooms.is_empty(), "{role} shape {i}");
                    if site { assert!(floor.windows.is_empty() && floor.wall == Some(0.)); }
                    for room in floor.rooms {
                        let ring = &bodies[room.body].outline;
                        let inside = |p| contains(ring,p) || edges(ring).any(|(a,b)| to_segment(p,a,b)<1e-5);
                        assert!(room.area>0. && room.outline.len()>=3 && edges(&room.outline).all(|(a,b)| inside(a) && inside(lerp(a,b,0.5))), "{role} shape {i}: {:?}", room.kind);
                    }
                }
            }
        }
    }

    #[test]
    fn a_tavern_has_its_rooms_its_stairs_and_a_way_to_each() {
        for seed in 0..5 {
            let plan = plan(&tavern(), &seed.to_string());
            assert!(plan.faults.is_empty(), "draw {seed}: {:?}", plan.faults);
            assert_eq!(plan.storeys[0].stairs[0].outline, plan.storeys[1].stairs[0].outline);
            for w in plan.storeys.iter().flat_map(|s| &s.windows) {
                assert!(w.at.x > 0.01 || w.at.y > 12.0, "a window on the neighbour: {:?}", w.at);
            }
        }
    }

    #[test]
    fn a_house_and_a_shop_are_led_by_their_main_room() {
        for (role, main) in [("dwelling.house", Use::Hall), ("dwelling.shop", Use::Shop)] {
            let card = Card { id: role.into(), role: role.into(), bodies: vec![body(0.0, 0.0, 8.0, 10.0, 2)], entrance: at(4.0, -2.0), neighbours: vec![], front: None, outside: None };
            let plan = plan(&card, "0");
            assert!(plan.faults.is_empty(), "{role}: {:?}", plan.faults);
            let ground = &plan.storeys[0].rooms;
            let room = |kind| ground.iter().filter(|r| r.kind == kind).map(|r| r.area).fold(0.0, f64::max);
            assert!(room(main) > 0.0, "{role} without its main room");
            assert!(ground.iter().filter(|r| r.kind == Use::Parlour).all(|r| r.area < room(main)), "{role}: a parlour larger than the main room");
        }
    }

    #[test]
    fn every_building_has_a_way_to_each_of_its_rooms() {
        let round = Body { outline: (0..12).map(|k| f64::from(k) * std::f64::consts::TAU / 12.0).map(|a| at(4.0 * a.cos(), 4.0 * a.sin())).collect(), floors: 3, eave: None, upper: vec![], single: false };
        let bent = Body { outline: vec![at(0.0, 0.0), at(40.0, 0.0), at(40.0, 12.0), at(14.0, 12.0), at(14.0, 34.0), at(0.0, 34.0)], floors: 2, eave: None, upper: vec![], single: false };
        for (role, bodies) in [
            ("worship.parish", vec![body(0.0, 0.0, 9.0, 24.0, 1), body(2.0, 24.0, 5.0, 7.0, 1)]),
            ("civic.palace", vec![bent]),
            ("defence.tower", vec![round]),
            ("civic.arcology", vec![body(0.0, 0.0, 90.0, 60.0, 9)]),
            ("dwelling.house", vec![body(0.0, 0.0, 3.0, 2.8, 1)]),
        ] {
            let card = Card { id: role.into(), role: role.into(), bodies, entrance: at(5.0, -9.0), neighbours: vec![], front: None, outside: None };
            let plan = plan(&card, "0");
            assert!(plan.fallback < 2, "{role}: no plan");
            for (s, storey) in plan.storeys.iter().enumerate() {
                assert!(!storey.rooms.is_empty(), "{role}: storey {s} is empty");
                let own = storey.rooms.iter().enumerate().filter(|(_, r)| r.zone.is_none()).filter(|(i, r)| !storey.doors.iter().any(|d| d.rooms.0 == *i || d.rooms.1 == Some(*i)) && !(s > 0 && storey.rooms.len() == 1) && r.area > 4.0).count();
                assert_eq!(own, 0, "{role}: rooms without a door on storey {s}");
            }
            let floor: f64 = plan.storeys[0].rooms.iter().map(|r| geometry::signed_area(&r.outline)).sum();
            let ground: f64 = card.bodies.iter().map(|b| geometry::signed_area(&b.outline)).sum();
            assert!((floor / ground - 1.0).abs() < 0.03, "{role}: {floor} m² of rooms for {ground}");
        }
    }

    #[test]
    fn a_church_is_one_space_with_its_altar_at_the_far_end() {
        // A tower on the street, a nave between two aisles, a choir.
        let part = |x, y, w, h, eave| Body { eave: Some(eave), ..body(x, y, w, h, 1) };
        let bodies = vec![part(4.0, 0.0, 6.0, 6.0, 24.0), part(3.0, 6.0, 8.0, 26.0, 12.0), part(0.0, 6.0, 3.0, 26.0, 5.0), part(11.0, 6.0, 3.0, 26.0, 5.0), part(4.0, 32.0, 6.0, 8.0, 10.0)];
        let plan = plan(&Card { id: "church".into(), role: "worship.parish".into(), bodies, entrance: at(7.0, -3.0), neighbours: vec![], front: None, outside: None }, "0");
        let ground = &plan.storeys[0];
        let open: Vec<_> = ground.rooms.iter().filter(|r| matches!(r.kind, Use::Hall | Use::Choir)).collect();
        assert!(open.len() > 3 && open.iter().all(|r| r.zone == open[0].zone), "walls inside the church");
        let where_ = |kind| ground.furniture.iter().filter(|f| f.kind == kind).map(|f| geometry::centre(&f.outline)).collect::<Vec<_>>();
        assert!(where_(Item::Altar).iter().any(|p| p.y > 33.0), "no altar in the choir");
        assert!(where_(Item::Bench).len() > 10 && where_(Item::Pillar).len() > 6);
        assert!(ground.doors.iter().any(|d| d.front && d.at.y < 0.1), "the door is not under the tower");
    }

    #[test]
    fn a_gallery_on_posts_is_no_room() {
        let open = |a, b| outside::Opening { kind: outside::Kind::Open, floor: 0, a, b };
        let door = outside::Opening { kind: outside::Kind::Door, floor: 0, a: at(4.0, 3.0), b: at(5.0, 3.0) };
        let seen = vec![open(at(0.0, 2.7), at(0.0, 0.3)), open(at(0.3, 0.0), at(8.7, 0.0)), open(at(9.0, 0.3), at(9.0, 2.7)), door];
        for role in ["civic.customs", "worship.temple", "craft.smithy"] {
            let card = Card { id: role.into(), role: role.into(), bodies: vec![body(0.0, 0.0, 9.0, 3.0, 1), body(0.0, 3.0, 9.0, 8.0, 1)], entrance: at(4.5, -2.0), neighbours: vec![], front: None, outside: Some(outside::Outside { openings: seen.clone(), ..Default::default() }) };
            let made = plan(&card, "0");
            let ground = &made.storeys[0];
            let kinds: Vec<Use> = ground.rooms.iter().filter(|r| r.body == 0).map(|r| r.kind).collect();
            assert_eq!(kinds, [Use::Porch], "{role}");
            assert!(ground.doors.iter().any(|d| geometry::dist(d.at, at(4.5, 3.0)) < 0.5 && d.rooms.1.is_some()), "{role}: no door under the gallery");
        }
    }
    #[test]
    fn a_domed_mosque_is_one_hall_behind_its_arcade() {
        // A great dome between four half domes and four lower corner domes, an arcade before them, a minaret.
        let tall = |b: Body, eave: f64| Body { eave: Some(eave), ..b };
        let (at_x, at_y) = ([(-10.8, 4.4), (-6.4, 14.9), (8.5, 4.4)], [(-22.7, 4.4), (-18.3, 14.9), (-3.4, 4.4)]);
        let mut bodies: Vec<Body> = (0..9).map(|k| {
            let ((x, w), (y, h)) = (at_x[k / 3], at_y[k % 3]);
            tall(body(x, y, w, h, 1), if k == 4 { 16.7 } else if k % 2 == 1 { 11.4 } else { 8.4 })
        }).collect();
        bodies.push(tall(body(-10.8, 1.0, 23.7, 3.0, 1), 4.4));
        bodies.push(tall(body(13.0, -1.7, 2.6, 2.6, 14), 39.5));
        let arch = outside::Opening { kind: outside::Kind::Open, floor: 0, a: at(12.0, 4.0), b: at(-10.0, 4.0) };
        let card = Card { id: "domes".into(), role: "worship.mosque.friday".into(), bodies, entrance: at(0.0, 24.0), neighbours: vec![], front: None, outside: Some(outside::Outside { openings: vec![arch], ..Default::default() }) };
        let made = plan(&card, "0");
        let ground = &made.storeys[0];
        for body in 0..9 {
            assert!(ground.rooms.iter().any(|r| r.body == body && r.kind == Use::Hall), "bay {body} is no part of the hall");
        }
        assert!(ground.rooms.iter().any(|r| r.body == 9 && r.kind == Use::Porch));
        assert!(ground.doors.iter().any(|d| d.rooms.1.is_some_and(|b| [ground.rooms[d.rooms.0].kind, ground.rooms[b].kind].contains(&Use::Porch))));
    }
    #[test]
    fn what_stands_in_a_room_is_clear_of_its_walls() {
        let ring = |r: f64, n: u32| (0..n).map(|k| f64::from(k) * std::f64::consts::TAU / f64::from(n)).map(|a| at(r * a.cos(), r * a.sin())).collect::<Vec<_>>();
        for (role, r, n, eave) in [("defence.tower", 4.5, 16, 12.0), ("rural.ger", 4.0, 12, 2.2), ("storage.granary", 1.6, 12, 2.9), ("worship.temple", 7.0, 8, 6.0), ("commerce.tavern", 2.0, 12, 3.0)] {
            let card = Card { id: role.into(), role: role.into(), bodies: vec![Body { outline: ring(r, n), floors: 1, eave: Some(eave), upper: vec![], single: false }], entrance: at(0.0, -9.0), neighbours: vec![], front: None, outside: None };
            let plan = plan(&card, "0");
            let ground = &plan.storeys[0];
            assert!(ground.doors.iter().any(|d| d.front), "{role}: no door");
            assert!(!ground.furniture.is_empty(), "{role}: nothing in it");
            for f in &ground.furniture {
                assert!(f.outline.iter().all(|p| p.x.hypot(p.y) < r - 0.2), "{role}: {:?} in the wall", f.kind);
            }
        }
    }

    #[test]
    fn nothing_stands_in_a_doorway() {
        let one = |role: &str, bodies| Card { id: role.into(), role: role.into(), bodies, entrance: at(5.0, -3.0), neighbours: vec![], front: None, outside: None };
        // The last house is out of square: its rooms meet at sharp corners, a door of one beside the furniture of another.
        let askew = Body { outline: vec![at(0.0, 0.0), at(13.0, 2.5), at(11.0, 12.0), at(-2.0, 9.0)], floors: 2, eave: None, upper: vec![], single: false };
        let cards = [
            tavern(),
            one("dwelling.house", vec![body(0.0, 0.0, 8.0, 10.0, 2)]),
            one("dwelling.shop", vec![body(0.0, 0.0, 7.0, 12.0, 3)]),
            one("civic.townhall", vec![body(0.0, 0.0, 16.0, 11.0, 2)]),
            one("defence.castle", vec![body(0.0, 0.0, 12.0, 14.0, 3)]),
            one("storage.warehouse", vec![body(0.0, 0.0, 14.0, 9.0, 2)]),
            one("dwelling.house", vec![askew]),
        ];
        for card in &cards {
            for seed in 0..4 {
                let plan = plan(card, &seed.to_string());
                for (s, storey) in plan.storeys.iter().enumerate() {
                    let ways: Vec<_> = storey.doors.iter().map(|d| doors::clearance(d, storey.wall.unwrap_or(OUTER_WALL), 2.0)).collect();
                    // Pillars carry the arches they stand in.
                    for f in storey.furniture.iter().filter(|f| !f.kind.is_flat() && f.kind != Item::Pillar) {
                        assert!(!ways.iter().any(|w| geometry::overlap(&f.outline, w, 0.03)), "{} {seed}, storey {s}: {:?} in a doorway", card.role, f.kind);
                    }
                }
            }
        }
    }

    #[test]
    fn the_same_seed_gives_the_same_plan() {
        let read = |seed| serde_json::to_string(&plan(&tavern(), seed)).unwrap();
        assert_eq!(read("3"), read("3"));
        assert_ne!(read("3"), read("4"));
    }

    #[test]
    fn the_walk_notices_a_missing_door() {
        let mut plan = plan(&tavern(), "0");
        plan.storeys[1].doors.clear();
        assert!(check::walk(&plan).iter().any(|f| matches!(f, Fault::Unreached { storey: 1, .. })));
    }
}
