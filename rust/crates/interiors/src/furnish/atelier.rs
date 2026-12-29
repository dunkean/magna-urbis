//! Atelier adapters for the MU fitter. Keep editor-only state out of map plans.
use super::*;
use crate::{Room, halls};
use magna_urbis_random::Rng;
use serde::Deserialize;

#[derive(Deserialize)]
pub struct FurnishRequest {
    storey: EditedStorey,
    rooms: Vec<usize>,
    role: String,
    recipe: String,
    seed: String,
}

#[derive(Deserialize)]
struct EditedStorey {
    rooms: Vec<EditedRoom>,
    #[serde(default)]
    furniture: Vec<EditedFitting>,
    partition: Option<f64>,
    #[serde(default, rename = "looseWalls")]
    walls: Vec<Wall>,
    #[serde(flatten)]
    base: Storey,
}

#[derive(Deserialize)]
struct Wall {
    a: Point,
    b: Point,
}

#[derive(Deserialize)]
struct EditedRoom {
    #[serde(flatten)]
    room: Room,
    #[serde(default)]
    purpose: String,
    #[serde(rename = "furnishingSeed")]
    draw: Option<u32>,
}

#[derive(Deserialize)]
struct EditedFitting {
    #[serde(flatten)]
    fitting: Fitting,
    #[serde(default)]
    pinned: bool,
}

/// Only newly placed objects are returned. The editor keeps the original
/// pinned objects and unselected rooms, including their private metadata.
pub fn furnish_rooms(request: FurnishRequest) -> Result<Vec<Fitting>, String> {
    let FurnishRequest {
        storey,
        rooms,
        role,
        recipe,
        seed,
    } = request;
    let EditedStorey {
        mut base,
        rooms: edits,
        furniture,
        walls,
        partition,
    } = storey;
    let mut selected = vec![false; edits.len()];
    for i in rooms {
        *selected.get_mut(i).ok_or_else(|| format!("Unknown room {i}"))? = true;
    }
    let mut draws = vec![];
    for EditedRoom { mut room, purpose, draw } in edits {
        let area = signed_area(&room.outline);
        if area.abs() < 1e-8 || room.outline.iter().any(|p| p.x.abs().max(p.y.abs()) > 10_000.) {
            return Err("Invalid room outline".into());
        }
        if area < 0.0 {
            room.outline.reverse();
        }
        base.rooms.push(room);
        draws.push((purpose, draw));
    }
    for EditedFitting { fitting, pinned } in furniture {
        if fitting.outline.len() < 3 {
            continue;
        }
        let c = centre(&fitting.outline);
        if pinned || !base.rooms.iter().enumerate().any(|(i, r)| selected[i] && contains(&r.outline, c)) {
            base.furniture.push(fitting);
        }
    }
    base.hearths.retain(|h| h.outline.len() >= 3);
    for o in base
        .furniture
        .iter_mut()
        .chain(&mut base.grounds)
        .map(|f| &mut f.outline)
        .chain(base.hearths.iter_mut().map(|h| &mut h.outline))
        .chain(base.stairs.iter_mut().map(|s| &mut s.outline))
    {
        if signed_area(o) < 0.0 {
            o.reverse();
        }
    }
    let rings: Vec<&[Point]> = base.rooms.iter().map(|r| r.outline.as_slice()).collect();
    let borders: Vec<_> = doors::borders(&rings, |_| true)
        .into_iter()
        .filter(|b| {
            let zone = base.rooms[b.a].zone;
            zone.is_none() || b.b.is_none_or(|j| zone != base.rooms[j].zone)
        })
        .collect();
    let wall = base.wall.unwrap_or(OUTER_WALL);
    let mut found = vec![];
    for (i, (purpose, draw)) in draws.iter().enumerate() {
        if !selected[i] {
            continue;
        }
        let room = &base.rooms[i];
        let mut rng = Rng::new(&format!("{seed}/{i}/{purpose}/{}", draw.unwrap_or_default()));
        // Redraw the end margins, never the positions of individual desks.
        let edit = Edit {
            purpose,
            partition: partition.unwrap_or(PARTITION),
            walls: &walls,
            margin: rng.range(0.02, 0.22),
        };
        let needs = |fire| list(room.kind, room.area, &recipe, &role, fire, false);
        let mut items = furnish(&base, i, &borders, wall, Some(&edit), needs);
        if purpose == "library" && items.first().is_some_and(|f| f.kind == Shelf) {
            if let Some(k) = items.iter().position(|f| f.kind == Desk) {
                let desk = items.remove(k);
                items.insert(1, desk);
            }
        }
        found.extend(items);
    }
    found.truncate(1024_usize.saturating_sub(base.furniture.len()));
    Ok(found)
}

pub(super) struct Edit<'a> {
    purpose: &'a str,
    pub(super) partition: f64,
    walls: &'a [Wall],
    pub(super) margin: f64,
}

fn block(a: Point, b: Point, width: f64) -> Vec<Point> {
    let u = dir(a, b);
    let v = at(-u.y, u.x);
    quad(step(a, v, -width / 2.0), u, v, dist(a, b), width)
}

impl Edit<'_> {
    pub(super) fn reserve(&self, floor: &mut Floor, walls: &mut Vec<(Point, Point, f64)>, storey: &Storey, i: usize) {
        // The small facets of a round tower are not separate straight walls.
        // Offer longer chords to the original wall scan. It still checks the
        // physical wall bands, windows, doors and all other obstructions.
        if is_round(floor.ring) {
            let heart = centre(floor.ring);
            for (p, q) in edges(floor.ring) {
                let middle = lerp(p, q, 0.5);
                let radius = dist(middle, heart);
                let half = (radius * 0.62).min(1.35);
                if half * 2.0 <= dist(p, q) || radius < 0.9 {
                    continue;
                }
                let u = dir(p, q);
                let inward = radius - (radius * radius - half * half).sqrt();
                walls.push((step(middle, u, -half), step(middle, u, half), storey.wall.unwrap_or(OUTER_WALL) + inward));
            }
        }
        let mut anchors = floor.doors.clone();
        for p in storey.stairs.iter().flat_map(|s| [s.foot, s.head]) {
            if contains(floor.ring, p) {
                anchors.push(p);
            }
            floor.shut.push(block(step(p, at(1., 0.), -0.5), step(p, at(1., 0.), 0.5), 1.0));
        }
        // Keep a direct 80 cm route to the nearest earlier entrance or landing.
        for (k, &a) in anchors.iter().enumerate().skip(1) {
            if let Some(&b) = anchors[..k].iter().min_by(|&&p, &&q| dist(a, p).total_cmp(&dist(a, q))) {
                if dist(a, b) > 0.1 {
                    floor.shut.push(block(a, b, 0.8));
                }
            }
        }
        for w in self.walls {
            if dist(w.a, w.b) < 0.05 {
                continue;
            }
            floor.shut.push(block(w.a, w.b, self.partition));
            if contains(floor.ring, lerp(w.a, w.b, 0.5)) {
                walls.extend([(w.a, w.b, self.partition / 2.), (w.b, w.a, self.partition / 2.)]);
            }
        }
        for w in storey.windows.iter().filter(|w| w.room == i) {
            let r = w.width / 2.0 + 0.05;
            floor
                .views
                .push(block(step(w.at, w.along, -r), step(w.at, w.along, r), 2.0 * storey.wall.unwrap_or(OUTER_WALL) + 1.0));
        }
        for f in storey.furniture.iter().chain(&storey.grounds) {
            if f.outline.len() < 3 || matches!(f.kind, Sand | Path | Dais) {
                continue;
            }
            floor.solid.push(f.outline.clone());
            if f.kind == Bed {
                floor.beds.push(centre(&f.outline));
            }
            if f.kind == Fire && contains(floor.ring, centre(&f.outline)) {
                floor.fires.push(centre(&f.outline));
            }
        }
    }

    pub(super) fn layout(&self, floor: &mut Floor, out: &mut Vec<Fitting>, s: &Storey, i: usize, wall: f64) {
        let room = &s.rooms[i];
        let entrance = s.doors.iter().filter(|d| d.rooms.0 == i || d.rooms.1 == Some(i)).max_by_key(|d| d.front).map(|d| d.at);
        let rows = halls::ordered(room, self.purpose, wall, entrance, self.margin);
        let mut rows = rows.into_iter().peekable();
        while let Some((kind, outline)) = rows.next() {
            // Keep each pupil's place and each dining table together with
            // its benches. A door can remove the set, never just the desk.
            let mut group = vec![Fitting { kind, outline }];
            if matches!(kind, Desk | Table) {
                while let Some((kind, outline)) = rows.next_if(|(kind, _)| *kind == Bench) {
                    group.push(Fitting { kind, outline });
                }
            }
            if group
                .iter()
                .all(|f| floor.holds(&f.outline) && floor.lit(f.kind, &f.outline) && floor.free(&f.outline, &[&floor.solid, &floor.shut]))
            {
                floor.solid.extend(group.iter().map(|f| f.outline.clone()));
                out.extend(group);
            }
        }
    }

    /// The remaining programme uses the ordinary MU wall, board and counter
    /// requests, including when a small room could not take a complete row.
    pub(super) fn needs(&self, out: &[Fitting], storey: &Storey, i: usize, ordinary: Vec<Ask>) -> Vec<Ask> {
        let room = &storey.rooms[i];
        let has = |kind| out.iter().any(|f| f.kind == kind) || storey.furniture.iter().any(|f| f.kind == kind && contains(&room.outline, centre(&f.outline)));
        let few = |per: f64, max| ((room.area / per) as usize).clamp(1, max);
        let shelves = Side(Shelf, 1.35, 0.45, Row, few(6., 6));
        let desk = Side(Desk, 1.35, 0.65, Light, 1);
        let bench = Side(Bench, 1.5, 0.44, Row, 1);
        let chest = Side(Chest, 0.9, 0.5, Corner, 1);
        let racks = Side(Rack, 1.5, 0.5, Row, few(8., 6));
        let mut asks = match self.purpose {
            "classroom" => vec![desk, bench],
            "refectory" => vec![Board(3.2, 0.85, Some(Bench), 1)],
            "library" => vec![shelves, desk],
            "archive" => vec![shelves, chest, desk],
            "burial" => vec![Side(Grave, 2., 0.9, Row, 1), Side(Statue, 0.8, 0.8, Corner, 2), Side(Niche, 0.8, 0.4, Row, 1)],
            "nave" => vec![bench, Side(Font, 0.85, 0.85, Corner, 1)],
            "sacristy" => vec![chest, shelves],
            "armoury" => vec![racks, chest],
            "guardroom" => vec![Board(2., 0.85, Some(Bench), 1), racks, chest],
            "office" => vec![desk, Side(Stool, 0.4, 0.4, Light, 1), shelves, chest],
            "infirmary" => vec![Side(Bed, 0.95, 1.95, Row, 2), Board(1.6, 0.8, None, 1)],
            "laboratory" => vec![Side(Workbench, 1.8, 0.75, Light, 1), shelves, Side(Furnace, 1.4, 1., Corner, 1), desk],
            "throne" => vec![Side(Throne, 1., 0.95, Corner, 1), bench],
            "bath" => vec![Side(Pool, 2.4, 1.6, Row, 1), bench],
            "prayer" => vec![Side(Rug, 2., 1.4, Row, few(6., 8)), Side(Niche, 0.8, 0.4, Corner, 1)],
            "reception" => vec![Bar(2., 0.65), Side(Counter, 1.7, 0.65, Row, 0), bench, desk],
            "sanctuary" => vec![Side(Altar, 1.6, 0.8, Row, 1), Side(Pulpit, 0.9, 0.8, Corner, 1), bench],
            _ if room.kind == Use::Dormitory && has(Bed) => vec![],
            _ if room.kind == Use::Choir => vec![Side(Altar, 1.6, 0.8, Row, 1), bench],
            _ if room.kind == Use::Stage => vec![Side(Stage, 3., 1.65, Row, 1)],
            _ => ordinary,
        };
        asks.retain(|ask| {
            !has(match *ask {
                Side(kind, ..) => kind,
                Board(..) => Table,
                Bar(..) => Counter,
            })
        });
        asks
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn rect(x: f64, y: f64, w: f64, h: f64) -> Vec<Point> {
        quad(at(x, y), at(1., 0.), at(0., 1.), w, h)
    }

    fn request(kind: &str, purpose: &str) -> Value {
        json!({
            "storey": {
                "rooms": [{"kind":kind, "purpose":purpose, "area":90, "body":0, "outline": rect(0.,0.,12.,8.)}],
                "doors": [{"at":at(0.,4.), "along":at(0.,1.), "width":1, "rooms":[0,null], "front":true}],
                "stairs": [], "windows": [], "hearths": []
            },
            "seed":"12", "recipe":"school", "role":"civic.academy", "rooms":[0]
        })
    }

    fn draw(value: &Value) -> Vec<Fitting> {
        furnish_rooms(serde_json::from_value(value.clone()).unwrap()).unwrap()
    }

    #[test]
    fn short_facets_do_not_leave_a_round_workshop_without_its_bench() {
        let mut r = request("workshop", "");
        let ring: Vec<_> = (0..32).map(|i| {
            let a = std::f64::consts::TAU * f64::from(i) / 32.0;
            at(4.0 + 4.0 * a.cos(), 4.0 + 4.0 * a.sin())
        }).collect();
        r["storey"]["rooms"][0]["outline"] = json!(ring);
        let items = draw(&r);
        assert!(items.iter().any(|f| f.kind == Workbench));
        assert!(items.iter().flat_map(|f| &f.outline).all(|p| dist(*p, at(4.,4.)) <= 4.0 - OUTER_WALL));
    }

    #[test]
    fn classroom_faces_one_teacher_with_regular_desk_and_bench_rows() {
        let request = request("parlour", "classroom");
        let items = draw(&request);
        assert_eq!(items[0].kind, Desk);
        let master = centre(&items[0].outline);
        assert!(master.x > 9. && (master.y - 4.).abs() < 0.001);
        assert!(items.len() >= 9);
        for pair in items[1..].chunks(2) {
            assert_eq!(pair[0].kind, Desk);
            assert_eq!(pair[1].kind, Bench);
            let d = centre(&pair[0].outline);
            let b = centre(&pair[1].outline);
            assert!(d.x < master.x && (d.y - b.y).abs() < 0.001 && (d.x - b.x - 0.6).abs() < 0.001);
        }
        assert_eq!(json!(items), json!(draw(&request)));
    }

    #[test]
    fn shared_hall_programmes_keep_tables_beds_and_shelves_in_rows() {
        let dining = draw(&request("hall", "refectory"));
        let tables: Vec<_> = dining.iter().filter(|f| f.kind == Table).collect();
        assert!(tables.len() >= 2);
        for table in &tables {
            assert!(dist(table.outline[0], table.outline[1]) > 3.);
        }
        assert_eq!(dining.iter().filter(|f| f.kind == Bench).count(), 2 * tables.len());
        let beds = draw(&request("dormitory", ""));
        assert!(beds.len() >= 6);
        assert!(beds.iter().all(|f| f.kind == Bed && (centre(&f.outline).y - 4.).abs() > 2.));
        let library = draw(&request("parlour", "library"));
        assert_eq!(library[0].kind, Shelf);
        assert_eq!(library[1].kind, Desk);
        assert!(library.iter().filter(|f| f.kind == Shelf).all(|f| centre(&f.outline).x > 5.));
    }

    #[test]
    fn preserves_access_routes_stairs_and_free_partitions_on_reversed_rings() {
        let mut r = request("dormitory", "");
        let s = &mut r["storey"];
        s["rooms"][0]["outline"].as_array_mut().unwrap().reverse();
        let doors = [0., 8.].map(|y| json!({"rooms":[0,null],"at":at(6.,y),"along":at(1.,0.),"width":1,"front":(y == 0.)}));
        s["doors"] = json!(doors);
        let stair = rect(1., 2., 1., 3.);
        s["stairs"] = json!([{"outline":stair,"foot":at(1.5,1.5),"head":at(1.5,5.5)}]);
        s["looseWalls"] = json!([{"a":at(9.,0.), "b":at(9.,5.)}]);
        s["partition"] = json!(0.4);
        let items = draw(&r);
        assert!(!items.is_empty());
        for f in items {
            assert!(!overlap(&f.outline, &rect(5.6, 0., 0.8, 8.), 0.));
            assert!(!overlap(&f.outline, &rect(8.8, 0., 0.4, 5.), 0.));
            assert!(!overlap(&f.outline, &stair, 0.));
        }
    }

    #[test]
    fn emits_only_new_fittings_in_selected_rooms_and_counts_pinned_beds() {
        let mut r = request("chamber", "");
        let bed = rect(1., 1., 2., 1.);
        r["storey"]["rooms"]
            .as_array_mut()
            .unwrap()
            .push(json!({"kind":"hall","body":1,"area":36,"outline":rect(12.,0.,6.,6.)}));
        r["storey"]["furniture"] = json!([{"kind":"bed","outline":bed,"pinned":true},
            {"kind":"altar","outline":rect(5.,3.,1.,1.)},{"kind":"bench","outline":rect(13.,3.,1.,1.)}]);
        let items = draw(&r);
        assert!(!items.is_empty());
        assert!(
            items
                .iter()
                .all(|f| !matches!(f.kind, Bed | Bench | Altar) && !overlap(&f.outline, &bed, 0.) && centre(&f.outline).x < 12.)
        );
        r["storey"]["rooms"][0]["furnishingSeed"] = json!(7);
        assert_ne!(json!(items), json!(draw(&r)));
        r["rooms"] = json!([5]);
        assert!(furnish_rooms(serde_json::from_value(r).unwrap()).is_err());
    }
}
